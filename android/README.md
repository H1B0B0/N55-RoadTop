# N55 pour Android

Cette application affiche le tableau de bord embarqué sur le téléphone. Elle lit le Vgate iCar Pro 4.0 en Bluetooth classique. Si le MMI accepte la recopie AutoLink, il peut afficher l’écran du téléphone. La recopie et une éventuelle transmission des gestes dépendent du MMI. L’application ne publie aucun service Android Auto et n’installe rien dans l’iDrive.

## Construire le projet

Pour récupérer l’APK de test depuis GitHub Actions, suis le [guide d’installation](../README.md). L’essai sur voiture reste à faire. Android 12 est le minimum pour le téléphone.

Pour compiler à partir du dépôt, commence par lancer `python3 build.py` à la racine du projet pour générer la page embarquée. Prévois Android Studio avec la plateforme Android 16 (API 36), les outils de compilation 35.0.0 et un JDK 17 ou 21.

Sur Mac ou Linux, depuis ce dossier, exécuter `sh build.sh`. Le script reconnaît les emplacements habituels du SDK et du JDK d’Android Studio sur Mac. Pour un autre emplacement, définir `ANDROID_HOME` et `JAVA_HOME`. Si Gradle 8.13 manque, il télécharge la distribution officielle dans un répertoire temporaire, vérifie son empreinte SHA-256 puis l’utilise pour cette compilation. La résolution initiale du plugin Android 8.13.2 et de ses dépendances a besoin d’Internet sur l’ordinateur. L’application installée ne demande aucun accès au réseau.

Autre possibilité, ouvrir le dossier `android` comme projet Gradle dans Android Studio, choisir une installation locale de Gradle 8.13 si demandé et lancer la configuration `app` sur un téléphone. Le projet est fourni sans binaire de wrapper. Après compilation, l’APK de test se trouve dans `app/build/outputs/apk/debug/app-debug.apk`.

La page `app/src/main/assets/N55.html` doit être autonome. Le projet refuse une compilation si les identifiants du pont JavaScript attendu sont absents. Seule la page de confiance livrée avec ces sources doit être employée.

## Premier essai à l’arrêt

1. Brancher le Vgate, mettre le contact puis associer **ANDROID-VLINK** dans les réglages Bluetooth du téléphone. Fermer les autres applications OBD. Le nom IOS-VLINK concerne l’autre interface de l’adaptateur.
2. Ouvrir N55, sélectionner la connexion Bluetooth et accepter la permission « Appareils à proximité ». Le programme vérifie qu’un seul périphérique déjà associé porte ce nom. Il ne lance aucune recherche.
3. Vérifier la sortie du mode démo. Comparer les relevés, chacun à son tour, avec une application de référence. Une mesure non prise en charge reste absente. La lecture peut ne fournir ni huile ni pression selon le calculateur.
4. Si les mesures arrivent sur le téléphone, essayer ensuite la recopie AutoLink du MMI, véhicule immobilisé. Démarrer la recopie avant de revenir dans N55. Garder N55 visible. Au passage en arrière-plan, la connexion est coupée et une nouvelle action est nécessaire pour reprendre.
5. La lecture s’arrête automatiquement après 15 minutes. Pour finir plus tôt, déconnecter la lecture. Une autre application peut alors reprendre le Vgate.

Si aucune mesure n’arrive, vérifier que le Vgate est réveillé, que le nom associé est bien ANDROID-VLINK et que la permission est accordée. Le profil série Bluetooth classique SPP et la variante CAN visée doivent tous deux fonctionner. Aucun basculement automatique vers un autre protocole.

## Lire les défauts confirmés

Véhicule à l’arrêt et contact mis, terminer le relevé en direct puis demander la lecture des défauts. La commande peut être annulée. La liaison se ferme après la réponse. Les deux modes de lecture sont exclusifs.

N55 envoie une seule demande OBD 03 après la configuration du Vgate. Seule la réponse CAN 7E8 du moteur est analysée. Les codes proviennent du diagnostic OBD standard et concernent les défauts confirmés. Cette lecture ne couvre ni les autres calculateurs BMW, ni les défauts en attente ou permanents. N55 ne propose aucun effacement.

Le bouton appelle `window.N55Android.readCodes()`. Le résultat contient un tableau, par exemple `{"codes":["P0301","P0171"]}`. Le tableau vide exige une réponse valide du moteur annonçant zéro code. Une réponse manquante, tronquée, incohérente ou mal ordonnée produit `{"codesError":"…"}`. Un résultat vide ne garantit pas l’absence de problème mécanique.

## Passer à BimmerLink ou MHD

Les raccourcis ouvrent les applications déjà installées. Ils ferment d’abord la session OBD de N55 et attendent la libération de la connexion Bluetooth, pendant cinq secondes au maximum. Si l’application est absente, désactivée ou si la fermeture reste incertaine, N55 affiche un message et laisse la lecture arrêtée. Un appui supplémentaire pendant la fermeture est ignoré.

- Dans **BimmerLink**, choisir manuellement le diagnostic ou la commande du clapet si la fonction est disponible sur cette voiture. Un clapet d’origine compatible est nécessaire.
- Dans **MHD Flasher**, vérifier les fonctions disponibles pour le moteur, la licence, la cartographie et l’adaptateur utilisés. Le raccourci ne confirme pas la prise en charge du Vgate par MHD.

Au retour, libérer l’adaptateur dans l’autre application avant de relancer explicitement la lecture dans N55. Aucun geste, paramètre, relevé ou ordre de commande n’est transmis à ces applications. N55 ne programme aucun calculateur.

Les appels sans argument `window.N55Android.openBimmerLink()` et `window.N55Android.openMHD()` visent exclusivement les identifiants Android `io.sgsoftware.bimmerlink` et `com.mhd.flasher.fseries`. Le pont vérifie le nom du paquet de l’activité de lancement. Il ne valide pas la signature des applications installées. En cas d’échec, la page reçoit `{"handoffError":"…"}` via `window.receiveOBD`.

## Mesures en direct

Le mode continu utilise `window.N55Android.start()`. L’appel `window.N55Android.stop()` annule la lecture continue ou ponctuelle, même pendant une demande d’autorisation. Les réponses sérialisées sont transmises à `window.receiveOBD`, sous forme de mesure partielle `{"data":{"rpm":1726}}` ou d’erreur `{"error":"…"}`. Les valeurs périmées et l’affichage sont gérés par la page. Les fichiers CSV restent réservés au navigateur classique.

Le lecteur vérifie l’identité ELM avec ATI. Il configure temporairement le lecteur avec ATD, ATM0, ATTP6, ATCAF1 et ATH1. Il attend au moins 320 ms entre deux envois. Il accepte les réponses moteur 7E8 sur CAN 11 bits à 500 kbit/s et vérifie leur longueur. En mode continu, il interroge uniquement les pages de disponibilité 00, 20, 40 et les PID annoncés du service OBD 01.

| PID | Mesure | Unité |
|---|---|---|
| 05 | Liquide de refroidissement | °C |
| 5C | Huile moteur | °C |
| 0C | Régime | tr/min |
| 0D | Vitesse | km/h |
| 0F | Admission | °C |
| 33 | Pression atmosphérique | bar absolu |
| 0B | Pression du collecteur | bar absolu |

Le logiciel n’actionne aucun clapet et ne modifie aucun calculateur. Un cycle de sept mesures prend au minimum 2,24 secondes. Cette cadence ne permet pas de mesurer les pics brefs. Le tableau de bord est expérimental et ne remplace pas l’instrumentation du véhicule.

## Vérification sans voiture

Exécuter `sh test.sh` avec un JDK 17 ou 21. Le test compile et exerce le vrai lecteur ELM sur un flux synthétique, contrôle les intervalles, l’annulation, les réponses malformées et les unités. Il contrôle le décodage du service 03, les quatre familles de codes, le réassemblage ISO-TP, la fermeture avant ouverture d’une autre application, le retour en arrière-plan, les XML, la permission unique et la syntaxe Java de l’activité. La vérification syntaxique ne valide ni les API Android, ni les permissions sur appareil, ni le matériel.

## Documentation

- [BimmerLink sur Google Play](https://play.google.com/store/apps/details?id=io.sgsoftware.bimmerlink)
- [MHD Flasher sur Google Play](https://play.google.com/store/apps/details?id=com.mhd.flasher.fseries)
- [Visibilité ciblée des applications Android](https://developer.android.com/training/package-visibility/declaring)
- [Vgate iCar Pro 4.0 et nom Bluetooth sous Android](https://www.vgatemall.com/products-detail/i-9/)
- [Connexion RFCOMM Android](https://developer.android.com/develop/connectivity/bluetooth/connect-bluetooth-devices)
- [Fiche technique ELM327](https://www.elmelectronics.com/wp-content/uploads/2017/01/ELM327DS.pdf)
- [Table des PID OBD](https://www.csselectronics.com/pages/obd2-pid-table-on-board-diagnostics-j1979)
- [Plugin Android pour Gradle](https://developer.android.com/build/releases/about-agp)
- [Empreintes officielles Gradle](https://gradle.org/release-checksums/)
