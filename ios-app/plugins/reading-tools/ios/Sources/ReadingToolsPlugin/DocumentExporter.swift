import Foundation
import UIKit

/// Ouvre la fenêtre « Enregistrer dans Fichiers » d'iOS pour un document
/// (sauvegarde Novely, export du carnet…), comme le sélecteur Android.
final class DocumentExporter: NSObject, UIDocumentPickerDelegate {
    private let exportFolder: URL
    private let exportURL: URL
    private let completion: (Bool) -> Void
    private var done = false

    init(source: URL, fileName: String, completion: @escaping (Bool) -> Void) throws {
        let safeName = DocumentExporter.sanitize(fileName)
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("novely-export-" + UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let target = folder.appendingPathComponent(safeName)
        try FileManager.default.copyItem(at: source, to: target)
        self.exportFolder = folder
        self.exportURL = target
        self.completion = completion
        super.init()
    }

    func present(from presenter: UIViewController) {
        let picker = UIDocumentPickerViewController(forExporting: [exportURL], asCopy: true)
        picker.delegate = self
        picker.modalPresentationStyle = .formSheet
        presenter.present(picker, animated: true)
    }

    private func complete(_ saved: Bool) {
        guard !done else { return }
        done = true
        try? FileManager.default.removeItem(at: exportFolder)
        completion(saved)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        complete(!urls.isEmpty)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        complete(false)
    }

    private static func sanitize(_ name: String) -> String {
        let forbidden = CharacterSet(charactersIn: "/\\:?%*|\"<>\u{0}")
        let cleaned = name.components(separatedBy: forbidden).joined(separator: "-")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if cleaned.isEmpty || cleaned == "." || cleaned == ".." {
            return "novely.json"
        }
        return String(cleaned.prefix(120))
    }
}
