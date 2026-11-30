import Foundation
import Capacitor
import Network
import UIKit

/// Équivalent iOS du plugin Android `ReadingTools` de Novely.
///
/// Méthodes appelées par le code web :
/// - `setChapterTextZoom({ reading })` : sur Android, neutralise l'agrandissement
///   du texte imposé par le système. WKWebView ne l'applique pas : rien à faire.
/// - `libraryReady()` : sur Android, libère l'écran de démarrage. Rien à faire ici.
/// - `offlineEnvironment()` -> `{ wifi, freeBytes }`
/// - `downloadBookOnWifi({ url, sha256, bytes })` + événement `wifiBookProgress`
/// - `saveDocument({ source, name, type })` -> `{ saved }`
///
/// Le plugin ajoute aussi le geste « glisser depuis le bord gauche » qui
/// déclenche la même action que le bouton retour Android.
@objc(ReadingToolsPlugin)
public class ReadingToolsPlugin: CAPPlugin, CAPBridgedPlugin, UIGestureRecognizerDelegate {
    public let identifier = "ReadingToolsPlugin"
    public let jsName = "ReadingTools"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setChapterTextZoom", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "libraryReady", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "offlineEnvironment", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloadBookOnWifi", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveDocument", returnType: CAPPluginReturnPromise)
    ]

    private let pathMonitor = NWPathMonitor()
    private let pathQueue = DispatchQueue(label: "fr.applire.perso.network")
    private let stateLock = NSLock()
    private var downloads: [String: WifiBookDownload] = [:]
    private var exporter: DocumentExporter?

    override public func load() {
        pathMonitor.start(queue: pathQueue)
        DispatchQueue.main.async { [weak self] in
            self?.installBackGesture()
        }
    }

    deinit {
        pathMonitor.cancel()
    }

    // MARK: - Lecture

    @objc func setChapterTextZoom(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func libraryReady(_ call: CAPPluginCall) {
        call.resolve()
    }

    // MARK: - Réseau et espace libre

    private var isOnWifi: Bool {
        let path = pathMonitor.currentPath
        guard path.status == .satisfied, !path.isExpensive, !path.isConstrained else { return false }
        return path.usesInterfaceType(.wifi) || path.usesInterfaceType(.wiredEthernet)
    }

    private func freeBytes() -> Double {
        let url = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        if let values = try? url.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]),
           let important = values.volumeAvailableCapacityForImportantUsage, important > 0 {
            return Double(important)
        }
        if let values = try? url.resourceValues(forKeys: [.volumeAvailableCapacityKey]),
           let available = values.volumeAvailableCapacity {
            return Double(available)
        }
        return 0
    }

    @objc func offlineEnvironment(_ call: CAPPluginCall) {
        call.resolve([
            "wifi": isOnWifi,
            "freeBytes": freeBytes()
        ])
    }

    // MARK: - Téléchargement d'un tome en Wi-Fi

    @objc func downloadBookOnWifi(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"),
              let url = URL(string: urlString),
              url.scheme?.lowercased() == "https" else {
            call.reject("Adresse du tome invalide.")
            return
        }
        guard let sha256 = call.getString("sha256"),
              sha256.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil else {
            call.reject("Identifiant du tome invalide.")
            return
        }
        let expectedBytes = Int64(call.getDouble("bytes") ?? 0)

        guard isOnWifi else {
            call.reject("Le Wi-Fi n’est pas disponible. Le tome sera préparé plus tard.")
            return
        }

        let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        // Même emplacement que Filesystem / Directory.Data utilisé par le code web.
        let destination = documents
            .appendingPathComponent("novely", isDirectory: true)
            .appendingPathComponent("livres", isDirectory: true)
            .appendingPathComponent(sha256 + ".epub.part")

        stateLock.lock()
        if downloads[sha256] != nil {
            stateLock.unlock()
            call.reject("Ce tome est déjà en cours de préparation.")
            return
        }
        let download = WifiBookDownload(
            destination: destination,
            expectedBytes: expectedBytes,
            onProgress: { [weak self] received in
                self?.notifyListeners("wifiBookProgress", data: [
                    "sha256": sha256,
                    "bytes": Double(received)
                ])
            },
            onFinish: { [weak self] error in
                guard let self = self else { return }
                self.stateLock.lock()
                self.downloads[sha256] = nil
                self.stateLock.unlock()
                if let error = error {
                    call.reject(error.localizedDescription)
                } else {
                    call.resolve()
                }
            }
        )
        downloads[sha256] = download
        stateLock.unlock()
        download.start(url: url)
    }

    // MARK: - Enregistrement d'un document (sauvegarde, export)

    @objc func saveDocument(_ call: CAPPluginCall) {
        guard let source = call.getString("source"),
              source.range(of: "^novely-document-[a-fA-F0-9-]{36}\\.tmp$", options: .regularExpression) != nil else {
            call.reject("Document source invalide.")
            return
        }
        let rawName = call.getString("name") ?? "novely.json"
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        let sourceURL = caches.appendingPathComponent(source)
        guard FileManager.default.fileExists(atPath: sourceURL.path) else {
            call.reject("Document introuvable.")
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self, let presenter = self.topViewController() else {
                call.reject("Impossible d’ouvrir la fenêtre d’enregistrement.")
                return
            }
            do {
                let exporter = try DocumentExporter(source: sourceURL, fileName: rawName) { [weak self] saved in
                    self?.exporter = nil
                    call.resolve(["saved": saved])
                }
                self.exporter = exporter
                exporter.present(from: presenter)
            } catch {
                call.reject("Le document n’a pas pu être préparé : \(error.localizedDescription)")
            }
        }
    }

    private func topViewController() -> UIViewController? {
        var top = bridge?.viewController
        while let presented = top?.presentedViewController {
            top = presented
        }
        return top
    }

    // MARK: - Geste retour (équivalent du bouton retour Android)

    private func installBackGesture() {
        guard let webView = bridge?.webView else { return }
        let gesture = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(handleBackGesture(_:)))
        gesture.edges = .left
        gesture.delegate = self
        webView.addGestureRecognizer(gesture)
    }

    @objc private func handleBackGesture(_ gesture: UIScreenEdgePanGestureRecognizer) {
        guard gesture.state == .ended, let view = gesture.view else { return }
        let translation = gesture.translation(in: view)
        let velocity = gesture.velocity(in: view)
        guard translation.x > 60 || velocity.x > 500, abs(translation.y) < max(80, translation.x) else { return }
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        // Le code web écoute `backButton` sur le plugin App, comme sur Android.
        bridge?.plugin(withName: "App")?.notifyListeners("backButton", data: ["canGoBack": false])
    }

    public func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        true
    }
}
