import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    /// Raccourci de l'icône (appui long) : même adresse que le raccourci Android.
    private static let resumeShortcutType = "fr.applire.perso.resume"
    private static let resumeURL = URL(string: "novely://reading/resume")!

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = CAPBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)

        // Lancement à froid depuis le raccourci « Reprendre la lecture » :
        // l'adresse est lue par App.getLaunchUrl() au démarrage du code web.
        if connectionOptions.shortcutItem?.type == SceneDelegate.resumeShortcutType {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: SceneDelegate.resumeURL)
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        guard shortcutItem.type == SceneDelegate.resumeShortcutType else {
            completionHandler(false)
            return
        }
        // Application déjà ouverte : déclenche l'événement appUrlOpen.
        completionHandler(ApplicationDelegateProxy.shared.application(UIApplication.shared, open: SceneDelegate.resumeURL))
    }
}
