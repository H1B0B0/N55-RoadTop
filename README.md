# N55 Road Top · v0.3

Tableau de bord expérimental pour la BMW M135i F20 de 2013 gris anthracite. N55 tourne sur le téléphone Android ou dans un navigateur. Le Vgate iCar Pro 4.0 transmet les mesures du moteur au téléphone. Le boîtier Road Top NBT ID4 peut recopier l’écran si sa version prend en charge AutoLink.

**N55 ne modifie ni l’iDrive ni le calculateur.** La lecture sur cette voiture et la recopie sur ce boîtier restent à valider à l’arrêt. Les instruments et alertes BMW restent la référence.

![Aperçu de l’accueil N55 en simulation](docs/apercu.png)

## 1. Choisir comment démarrer

| Objectif | Point de départ |
|---|---|
| Voir l’interface sans voiture | Décompresse le ZIP de distribution ou l’artefact `N55-Web` et ouvre `N55.html` dans Chrome. |
| Lire le Vgate avec un téléphone Android 12 ou plus récent | Récupère l’APK de test avec GitHub Actions ou compile-le sur Mac. |
| Lire la voiture avec le câble ENET | Utilise le projet complet sur Mac et le serveur local décrit plus bas. |

Le ZIP **Code → Download ZIP** de GitHub contient les sources. Les deux copies de `N55.html` sont générées et restent hors de Git. Si tu as seulement les sources, suis les étapes Mac pour les créer ou télécharge les artefacts d’une exécution réussie.

### Récupérer l’APK ou la page web sur GitHub

1. Connecte-toi à GitHub avec un compte qui peut lire le dépôt. Ouvre **Actions → Vérifier et construire**.
2. Choisis une exécution réussie correspondant à la version souhaitée. Si aucune n’est disponible et que tu as les droits d’écriture, utilise **Run workflow** si le bouton apparaît, choisis la branche puis confirme.
3. Dans **Summary → Artifacts**, télécharge **N55-Android-debug** pour l’APK ou **N55-Web** pour la page autonome. Décompresse l’archive choisie. Un artefact expiré nécessite une nouvelle exécution.
4. Sur ton téléphone, ouvre le fichier `.apk` dans **Fichiers**. Vérifie sa provenance et suis les indications d’Android pour installer **N55**. Si Android demande une autorisation d’installation pour Fichiers, limite-la à cette application et retire-la après l’installation. Garde Play Protect activé.

L’APK est une version de test. L’exécution GitHub ne l’installe ni sur ton téléphone ni sur le boîtier. Voir [télécharger les artefacts GitHub](https://docs.github.com/fr/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) et [installer une application Android](https://support.google.com/android/answer/9457058?hl=fr).

### Préparer le projet sur Mac

1. Décompresse le projet complet. Ouvre **Terminal**, saisis `cd` suivi d’un espace, glisse le dossier contenant `build.py` dans la fenêtre et valide.
2. Avec [Python 3.9 ou plus récent](https://www.python.org/downloads/macos/), lance les commandes suivantes pour générer la page et ouvrir la démo.

```sh
python3 build.py
open N55.html
```

3. Pour compiler aussi l’APK, installe [Android Studio](https://developer.android.com/studio). Dans **SDK Manager**, sélectionne **Android SDK Platform 36** puis **SDK Tools → Show Package Details → Android SDK Build-Tools 35.0.0**. Utilise un JDK 17 ou 21. Le script détecte le JDK fourni par Android Studio à son emplacement habituel.
4. Depuis le même dossier, lance `sh Compiler-Android.command`. La première compilation nécessite Internet pour Gradle et ses dépendances.
5. Si la compilation réussit, le Finder sélectionne `android/app/build/outputs/apk/debug/app-debug.apk`. Transfère ce fichier sur ton téléphone et ouvre-le dans **Fichiers**. Le [guide Android](android/README.md) détaille les prérequis.

## 2. Essayer la démo

Ouvre N55 en paysage. **Démo** indique deux minutes de valeurs fictives. Touche l’état en haut à droite ou l’icône Bluetooth pour ouvrir les sources. Le bouton **Lecture et fichiers** (triangle au-dessus d’une ligne) déplie le lecteur pour avancer dans le relevé.

| Icône du menu latéral | À essayer |
|---|---|
| Accueil | Touche une mesure pour la remplacer. Les boutons **Clapets** et **Diagnostic** sont près de la voiture. |
| Jauges | Personnalise les neuf mesures, les unités et le style. Les alertes d’huile et de liquide concernent les mesures directes et sont désactivées à chaque ouverture. |
| Perf. | Règle les repères de chauffe et de régime. Avance la démo à **00:35** pour voir les chronos simulés. Les chronos requièrent une simulation ou un fichier avec au plus 0,25 s entre deux vitesses. |
| Courbes | Touche le nom d’un capteur pour le changer ou un point de la courbe pour revoir cet instant. |
| Session | Consulte les extrêmes, la durée et les avertissements. Le navigateur propose l’export CSV hors connexion OBD. |

Dans le navigateur, essaie **Importer un CSV** avec [le relevé fictif fourni](N55-SIMULATION-MHD.csv). **Photo de la voiture** remplace l’illustration localement jusqu’au rechargement. Ces options de fichiers sont réservées à la version web.

## 3. Afficher N55 sur le Road Top

1. Voiture stationnée, teste d’abord la démo sans adaptateur OBD. Dans les sources de N55, **Affichage Road Top** ouvre le guide.
2. Sur le boîtier, sélectionne **AutoLink** ou la recopie Android. Suis les indications du boîtier. Si la connexion est filaire, branche un câble USB de données sur le port du boîtier.
3. Autorise le partage d’écran sur Android, ouvre N55 et garde-le visible en paysage. Les notifications peuvent aussi apparaître. Vérifie que le menu et les mesures sont lisibles sur l’écran BMW.
4. Pour revenir à l’iDrive, arrête la recopie sur le téléphone puis utilise la commande habituelle de bascule du boîtier vers l’écran BMW. Vérifie ce retour avant de passer au direct.

N55 ne crée aucune tuile Android Auto ni entrée iDrive. La molette et la recopie dépendent du [modèle Road Top](https://roadtop.com/en-ca/products/bmw-nbt-evo-wireless-carplay). Si seule l’image est transmise, utilise le téléphone à l’arrêt.

## 4. Lire le moteur à l’arrêt

1. Ferme les autres lecteurs OBD, dont BimmerLink et MHD. Branche le [Vgate iCar Pro 4.0](https://www.vgatemall.com/products-detail/i-9/) sur la prise OBD et mets le contact. Le moteur peut rester arrêté pour tester la liaison.
2. Dans les réglages Bluetooth d’Android, associe **ANDROID-VLINK**. L’APK utilise le Bluetooth classique. Si tu veux recopier l’écran, établis d’abord la liaison AutoLink.
3. Dans N55, ouvre les sources et choisis **Vgate iCar Pro → Lancer la lecture**. Autorise **Appareils à proximité**. Les données fictives disparaissent. **Vgate** apparaît dès la première mesure acceptée.
4. Vérifie les valeurs disponibles. Un tiret signifie que la mesure manque ou date d’au moins cinq secondes. Compare à l’arrêt avec un lecteur de référence, une application à la fois.
5. Ouvre le menu de la source en haut à droite puis touche **Déconnecter** avant de changer d’application. La session s’arrête aussi après 15 minutes ou au passage en arrière-plan. Au retour, relance manuellement la lecture.

**Sur Mac avec ENET**, débranche le Vgate et branche le câble. Lance `sh Demarrer.command` dans le dossier complet après génération de la page. Garde le Terminal ouvert. Sur la page locale `127.0.0.1`, choisis **Câble ENET** puis saisis l’adresse `169.254.x.x` de la passerelle BMW fournie par ton outil de diagnostic. L’adresse du Mac est différente. La prise en charge OBD sur ENET reste expérimentale. Déconnecte la session puis arrête le serveur avec **Ctrl+C**.

## 5. Connaître les limites

- **Mesures** — Le service OBD 01 lit les capteurs annoncés par le moteur. Sept mesures prennent au minimum 2,24 secondes. Des pics brefs peuvent échapper au relevé. Le calcul Δ collecteur soustrait la pression atmosphérique à la pression absolue du collecteur. Le canal turbo et la température de boîte proviennent uniquement de la démo ou des fichiers compatibles.
- **Diagnostic** — Après déconnexion, **Lire les défauts** lance une vraie lecture ponctuelle via le Vgate, même si tu consultais la démo. Le service OBD 03 interroge uniquement les défauts confirmés du moteur. Une absence de réponse est un échec. Aucun code n’est effacé.
- **Clapets** — N55 ignore leur position et ne les actionne pas. L’APK libère la connexion puis peut ouvrir [BimmerLink](https://play.google.com/store/apps/details?id=io.sgsoftware.bimmerlink) ou [MHD Flasher](https://mhdtuning.com/products/mhd-super-license-for-n55) si l’application est installée. Les commandes s’effectuent dans l’autre application, selon le montage et sa compatibilité. Un boîtier indépendant peut exiger sa propre télécommande.
- **MHD+** — Le menu Live dépend de la cartographie déjà installée et d’un adaptateur pris en charge. La compatibilité du Vgate avec MHD reste à confirmer. N55 n’effectue ni flash, ni codage, ni changement de cartographie, ni commande de refroidissement.

## Dépannage

| Symptôme | Vérification |
|---|---|
| Aucun artefact dans Actions | Vérifie la connexion à GitHub, les droits de lecture, la fin de l’exécution et la date d’expiration. |
| Android refuse une mise à jour de test | Deux compilations peuvent avoir des [signatures de débogage](https://developer.android.com/studio/publish/app-signing) différentes. Réutilise la même clé de test pour les mises à jour. |
| La démo fonctionne mais le Vgate reste invisible | Vérifie l’appairage **ANDROID-VLINK**, la permission Bluetooth et les autres lecteurs. La version web exige [Web Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth) et une interface BLE compatible. |
| AutoLink manque ou l’écran reste noir | Vérifie le menu et la notice du MMI, le câble USB de données et l’autorisation de partage d’écran. Essaie la démo sur le téléphone seul. |
| Une température manque | Le moteur peut ne pas exposer ce capteur par OBD standard. L’application laisse alors un tiret. |

## Vérifier les sources sans voiture

Après modification, `python3 build.py` régénère `N55.html` et `android/app/src/main/assets/N55.html`. Les tests ci-dessous utilisent des données et périphériques simulés avec Node.js 20 ou plus récent, Python 3.9+ et un JDK 17 ou 21.

```sh
python3 build.py
node --test test/*.test.js
python3 -B -m unittest discover -s test -p 'test_*.py'
sh android/test.sh
```

Police [Inter sous licence SIL OFL](fonts/OFL.txt).
