import Foundation

/// Télécharge un tome uniquement en Wi-Fi (pas de données mobiles),
/// puis le place à l'emplacement `.epub.part` attendu par le code web,
/// qui vérifie ensuite son empreinte et le renomme.
final class WifiBookDownload: NSObject, URLSessionDownloadDelegate {
    private let destination: URL
    private let expectedBytes: Int64
    private let onProgress: (Int64) -> Void
    private let onFinish: (Error?) -> Void
    private var session: URLSession?
    private var lastReport = Date.distantPast
    private var finished = false
    private let lock = NSLock()

    init(destination: URL, expectedBytes: Int64, onProgress: @escaping (Int64) -> Void, onFinish: @escaping (Error?) -> Void) {
        self.destination = destination
        self.expectedBytes = expectedBytes
        self.onProgress = onProgress
        self.onFinish = onFinish
    }

    func start(url: URL) {
        let config = URLSessionConfiguration.default
        config.allowsCellularAccess = false
        config.allowsExpensiveNetworkAccess = false
        config.allowsConstrainedNetworkAccess = false
        config.waitsForConnectivity = false
        config.timeoutIntervalForRequest = 60
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        let session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
        self.session = session
        var request = URLRequest(url: url)
        request.setValue("Novely (https://github.com/UlTRA-Z-k4/Novely)", forHTTPHeaderField: "User-Agent")
        session.downloadTask(with: request).resume()
    }

    private func finish(_ error: Error?) {
        lock.lock()
        if finished {
            lock.unlock()
            return
        }
        finished = true
        lock.unlock()
        session?.finishTasksAndInvalidate()
        session = nil
        onFinish(error)
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        let now = Date()
        guard now.timeIntervalSince(lastReport) > 0.25 else { return }
        lastReport = now
        onProgress(totalBytesWritten)
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        if let http = downloadTask.response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            finish(DownloadError.message("Le serveur a refusé le téléchargement (HTTP \(http.statusCode))."))
            return
        }
        // Le fichier temporaire est supprimé dès le retour de cette méthode : on le déplace tout de suite.
        let fm = FileManager.default
        do {
            try fm.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
            if fm.fileExists(atPath: destination.path) {
                try fm.removeItem(at: destination)
            }
            try fm.moveItem(at: location, to: destination)
            let size = (try? fm.attributesOfItem(atPath: destination.path)[.size] as? NSNumber)?.int64Value ?? 0
            if expectedBytes > 0 && size != expectedBytes {
                try? fm.removeItem(at: destination)
                finish(DownloadError.message("Le tome reçu est incomplet. Réessaie le téléchargement."))
                return
            }
            onProgress(size)
            finish(nil)
        } catch {
            finish(error)
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let error = error as? URLError,
           error.networkUnavailableReason != nil || error.code == .notConnectedToInternet {
            finish(DownloadError.message("Le Wi-Fi n’est plus disponible. Le tome sera préparé plus tard."))
        } else if let error = error {
            finish(error)
        } else {
            // Normalement déjà terminé par didFinishDownloadingTo.
            finish(DownloadError.message("Le téléchargement a été interrompu."))
        }
    }
}

enum DownloadError: LocalizedError {
    case message(String)

    var errorDescription: String? {
        switch self {
        case .message(let text): return text
        }
    }
}
