import Capacitor
import SwiftUI

/// Capacitor's view with the plugins that live in this project.
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(KarteiFilesPlugin())
    }
}

struct CapacitorView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> CAPBridgeViewController {
        AppViewController()
    }

    func updateUIViewController(_ controller: CAPBridgeViewController, context: Context) {}
}
