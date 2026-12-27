import Capacitor
import UIKit

/// Files from other apps ("Teilen", "Öffnen mit") and to a place the person picks.
/// Counterpart of `KarteiFilesPlugin.java`, interface in `apps/web/src/platform/karteiFiles.ts`.
@objc(KarteiFilesPlugin)
class KarteiFilesPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "KarteiFilesPlugin"
    let jsName = "KarteiFiles"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "discard", returnType: CAPPluginReturnPromise)
    ]

    private enum FileError: Error {
        case outsideCache
        case notReceived
        case tooLarge
    }

    /// As on Android (`IncomingFiles.java`): larger than any deck we know.
    private static let maxBytes = 2 * 1024 * 1024 * 1024

    private let io = DispatchQueue(label: "de.amoplex.kartei.files")
    private var saving: CAPPluginCall?

    private var cache: URL { FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0] }
    private var incoming: URL { cache.appendingPathComponent("incoming", isDirectory: true) }
    /// Where iOS puts the copy of a file that another app opens with us.
    private var inbox: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Inbox", isDirectory: true)
    }

    override func load() {
        // Copies of an earlier run that nobody picked up.
        let folder = incoming
        io.async { try? FileManager.default.removeItem(at: folder) }
        // Capacitor holds the address back until the plugins are loaded, also at a cold start.
        NotificationCenter.default.addObserver(
            self, selector: #selector(opened(_:)), name: .capacitorOpenURL, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func opened(_ notification: Notification) {
        // Other addresses belong to the sign-in with the browser.
        guard let object = notification.object as? [String: Any],
              let url = object["url"] as? URL, url.isFileURL else { return }
        io.async { self.copyIn(url) }
    }

    private func copyIn(_ source: URL) {
        let files = FileManager.default
        let folder = incoming.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let name = FileNames.safe(source.lastPathComponent)
        let target = folder.appendingPathComponent(name)
        let scoped = source.startAccessingSecurityScopedResource()
        defer {
            if scoped { source.stopAccessingSecurityScopedResource() }
            // The copy iOS made for us; the original of the other app is never touched.
            if contains(inbox, source) { try? files.removeItem(at: source) }
        }
        do {
            // Another app could name one of our own files.
            guard !contains(cache, source) else { throw FileError.outsideCache }
            try files.createDirectory(at: folder, withIntermediateDirectories: true)
            var coordination: NSError?
            var failure: Error?
            NSFileCoordinator().coordinate(readingItemAt: source, options: [], error: &coordination) { url in
                do {
                    // No size: a folder or something else that is not a plain file.
                    guard let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                          size <= Self.maxBytes else { throw FileError.tooLarge }
                    try files.copyItem(at: url, to: target)
                } catch { failure = error }
            }
            if let error = coordination ?? failure { throw error }
            // Kept until the web app listens: the file may have started the app.
            notifyListeners(
                "fileReceived", data: ["path": target.absoluteString, "name": name],
                retainUntilConsumed: true)
        } catch {
            CAPLog.print("KarteiFiles: receiving a file failed", error)
            try? files.removeItem(at: folder)
            notifyListeners("fileFailed", data: [:], retainUntilConsumed: true)
        }
    }

    private func contains(_ folder: URL, _ file: URL) -> Bool {
        let root = folder.resolvingSymlinksInPath().path + "/"
        return file.resolvingSymlinksInPath().path.hasPrefix(root)
    }

    /// The file behind a path from the web app, only inside our cache.
    private func cacheFile(_ call: CAPPluginCall) throws -> URL {
        guard let path = call.getString("path"), let url = URL(string: path), url.isFileURL,
              contains(cache, url) else { throw FileError.outsideCache }
        return url.resolvingSymlinksInPath()
    }

    @objc func discard(_ call: CAPPluginCall) {
        io.async {
            do {
                let folder = try self.cacheFile(call).deletingLastPathComponent()
                let parent = folder.deletingLastPathComponent().path
                guard parent == self.incoming.resolvingSymlinksInPath().path else {
                    throw FileError.notReceived
                }
                try FileManager.default.removeItem(at: folder)
                call.resolve()
            } catch {
                call.reject("discarding the file failed", nil, error)
            }
        }
    }

    /// The dialog names the copy after the file itself, `name` and `mime` are only for Android.
    @objc func save(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.saving == nil else { return call.reject("already saving") }
            do {
                let file = try self.cacheFile(call)
                guard let controller = self.bridge?.viewController else {
                    return call.reject("no window")
                }
                let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
                picker.delegate = self
                self.saving = call
                controller.present(picker, animated: true)
            } catch {
                call.reject("saving failed", nil, error)
            }
        }
    }

    private func finishSaving(_ saved: Bool) {
        saving?.resolve(["saved": saved])
        saving = nil
    }
}

extension KarteiFilesPlugin: UIDocumentPickerDelegate {
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finishSaving(true)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishSaving(false)
    }
}
