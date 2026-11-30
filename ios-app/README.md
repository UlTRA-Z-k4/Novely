# Novely pour iPhone

La version iPhone reprend **exactement le même code** que l'APK Android publiée
(mêmes écrans, thèmes, liseuse, commentaires, GIF, catalogue, sauvegardes).
Seules les parties propres à Android ont été refaites pour iOS.

## Ce qui a été adapté

| Sur Android | Sur iPhone |
| --- | --- |
| Module natif `ReadingTools` (Kotlin) | Même module réécrit en Swift : `plugins/reading-tools` |
| Téléchargement du prochain tome en Wi-Fi | Identique, jamais en données mobiles |
| Espace libre avant téléchargement | Identique |
| Enregistrer une sauvegarde (sélecteur de fichiers Android) | Fenêtre « Enregistrer dans Fichiers » d'iOS |
| Bouton retour du téléphone | Glisser depuis le bord gauche de l'écran |
| Raccourci « Reprendre la lecture » | Appui long sur l'icône → Reprendre la lecture |
| Mises à jour par fichier APK | Mises à jour par fichier IPA (même écran **Mon espace → Mises à jour**) |
| Clavier qui redimensionne l'écran | Identique (plugin Keyboard en mode natif) |

Les textes de l'application qui parlaient d'Android sont adaptés dans
`scripts/prepare-web.mjs` (liste `PATCHES`).

## Comment l'IPA est fabriquée (sans Mac)

Le workflow `.github/workflows/ios.yml` tourne sur un Mac de GitHub :

1. il télécharge l'APK de la version voulue depuis les publications GitHub et vérifie son empreinte SHA-256 ;
2. il en extrait le code web et applique les adaptations iOS ;
3. il compile l'application avec Xcode 26 et produit `Novely-X.Y.Z.ipa` (non signée) ;
4. il ajoute l'IPA à la publication GitHub, à côté de l'APK.

Il se lance **tout seul à chaque nouvelle publication vX.Y.Z**, ou à la main :
onglet **Actions → Novely iOS → Run workflow**.

## Installer sur l'iPhone depuis un PC Windows (gratuit)

1. Sur le PC, installe **iTunes** et **iCloud** depuis le site d'Apple (pas les versions du Microsoft Store),
   puis **Sideloadly** (sideloadly.io).
2. Télécharge `Novely-X.Y.Z.ipa` depuis la publication GitHub.
3. Branche l'iPhone en USB et accepte « Faire confiance à cet ordinateur ».
4. Dans Sideloadly : glisse l'IPA, entre ton identifiant Apple, clique **Start**.
5. Sur l'iPhone : **Réglages → Général → VPN et gestion de l'appareil** → fais confiance à ton identifiant Apple.
   Sur iOS 16 ou plus, active aussi **Réglages → Confidentialité et sécurité → Mode développeur**.

Avec un identifiant Apple gratuit, l'application doit être réinstallée tous les 7 jours
(Sideloadly peut le faire automatiquement quand l'iPhone est sur le même Wi-Fi que le PC).
**Réinstaller par-dessus ne supprime ni les livres ni la progression.**
Avec un compte Apple Developer (99 €/an), la signature dure un an et TestFlight devient possible.

## Travailler sur le projet

```powershell
npm ci
node scripts/prepare-web.mjs --version 0.29.0   # ou --apk chemin\Novely-0.29.0.apk
npx cap sync ios
npm run preview                                  # aperçu du code web adapté sur http://127.0.0.1:4173
```

Si une nouvelle version Android modifie un passage adapté, `prepare-web.mjs`
s'arrête avec le nom de l'adaptation à mettre à jour, au lieu de produire une
application à moitié adaptée.
