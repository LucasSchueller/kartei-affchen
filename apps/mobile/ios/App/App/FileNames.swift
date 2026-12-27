import Foundation

/// File names that come from other apps are untrusted: they never decide on a folder.
/// Same rules as `FileNames.java`; checked by `ios/checks/main.swift`.
enum FileNames {
    private static let fallback = "datei"
    private static let maxLength = 120

    static func safe(_ name: String?) -> String {
        guard let name else { return fallback }
        let last = name.split(omittingEmptySubsequences: false) { $0 == "/" || $0 == "\\" }.last ?? ""
        let cleaned = String(last.unicodeScalars.map { scalar -> Character in
            let forbidden = CharacterSet.controlCharacters.contains(scalar)
                || ":*?\"<>|".unicodeScalars.contains(scalar)
            return forbidden ? "_" : Character(scalar)
        }).trimmingCharacters(in: .whitespaces)
        // Keep the ending: the import recognises some files by it.
        let short = String(cleaned.suffix(maxLength))
        return short.allSatisfy { $0 == "." } ? fallback : short
    }
}
