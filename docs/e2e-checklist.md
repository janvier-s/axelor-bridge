# Liste de vérification de bout en bout

À exécuter sur un vrai serveur Axelor avant de se fier au bridge. Utilisez une fiche dont vous
pouvez vous permettre de modifier le code (en local : MetaAction 6552,
`#/ds/action-meta-actions/edit/6552`) et **enregistrez d'abord son texte actuel**, pour pouvoir le
remettre à la fin.

## Préparation

1. Compiler et empaqueter (depuis la racine du dépôt) :
   ```sh
   npm install
   npm run build
   npm run package -w extension     # écrit dist/axelor-bridge-<version>.vsix
   ```
   Le script lance `vsce package --no-dependencies`. Le drapeau est obligatoire : l'extension est
   empaquetée par esbuild, et sans lui vsce parcourt le workspace npm et échoue
   (`invalid relative path: extension/../...`).
2. VS Code : `code --install-extension dist/axelor-bridge-<version>.vsix`. Si un autre programme utilise le port, configurez un port libre dans les deux outils. L'extension écoute uniquement sur `127.0.0.1` (pas sur les autres interfaces réseau) ;
   la page se connecte à `http://127.0.0.1:<port>`.
3. Navigateur : installez `userscript/dist/axelor-vscode-bridge.user.js` dans Tampermonkey. Ajoutez
   l'adresse de votre serveur dans Tampermonkey : ouvrez le script, onglet **Paramètres** →
   **Correspondances utilisateur** → Ajouter (par ex. `https://erp.example.com/*`) ; ne modifiez pas
   `@match`, une mise à jour du script le réinitialiserait. Ajoutez la même origine au réglage VS
   Code `axelorBridge.allowedOrigins`.
   **Port :** la page utilise 4001, sauf si `localStorage['axelorBridge.port']` du site indique
   autre chose. Si vous avez modifié `axelorBridge.serverPort`, définissez le même port pour chaque
   site Axelor dans la console de sa page : `localStorage.setItem('axelorBridge.port', '<port>')`,
   puis rechargez la page (le diagnostic « Autre chose répond sur le port … » renvoie aussi ici).
   Chrome peut demander une fois, à la première connexion, si le site peut accéder aux appareils de
   votre réseau local (Local Network Access) : autorisez-le, sinon la page affiche « Le navigateur a
   bloqué l'accès à VS Code ».
4. Facultatif, pour accélérer les vérifications : `axelorBridge.pollSeconds` = 5.
5. Sauvegardez la fiche (autre terminal, n'importe quel client REST) :
   `POST /callback` avec `{"username": ..., "password": ...}`, puis
   `GET /ws/rest/com.axelor.meta.db.MetaAction/<id>` avec le cookie de session et l'en-tête
   `X-CSRF-Token` (valeur du cookie `CSRF-TOKEN`). Conservez la valeur `xml`.

## Liste de vérification

Ouvrez la vue formulaire de la fiche dans Axelor (le mode lecture convient).

- [ ] **Connexion.** Cliquez sur « Modifier dans VS Code » sous l'éditeur de code. Le bouton affiche
  « Connecté à VS Code (cliquer pour arrêter) » et VS Code ouvre `<id>-<nom>.xml.xml` avec le même
  texte.
- [ ] **Édition dans les deux sens.** Tapez dans VS Code : l'éditeur Axelor suit (un formulaire en
  lecture seule passe tout seul en mode édition). Tapez dans l'éditeur Axelor : le fichier VS Code
  suit.
- [ ] **Cmd+S dans VS Code** (avec `axelorBridge.saveToAxelor` désactivé) : la page reste connectée,
  le texte Axelor est inchangé et la fiche n'est pas enregistrée (version inchangée).
- [ ] **Fermer l'onglet VS Code.** La page affiche « Déconnecté de VS Code. » ; le texte et le
  formulaire Axelor ne sont pas touchés.
- [ ] **Quitter VS Code avec Cmd+Q** (reconnectez-vous d'abord ; *à vérifier à la main sur le vrai
  serveur*). Même résultat : Axelor intact, le bouton redevient « Modifier dans VS Code ».
- [ ] **Enregistrer dans Axelor** (bouton Enregistrer de la barre d'outils) pendant la connexion. La
  fiche s'enregistre, le bouton indique toujours « Connecté », la frappe dans VS Code atteint
  toujours Axelor, et aucun deuxième onglet VS Code ne s'ouvre. Aucun avertissement « a enregistré
  cette fiche » ne suit (c'était votre propre enregistrement). *À vérifier à la main sur le vrai
  serveur* : si votre Axelor redessine l'éditeur de code après l'enregistrement, la session doit se
  rattacher au nouvel éditeur (toujours connecté, les modifications circulent toujours) sans ouvrir
  de deuxième onglet VS Code.
- [ ] **Modification distante.** Depuis une autre session (autre profil de navigateur, ou REST :
  `POST /ws/rest/<model>/<id>` avec `{"data": {"id": <id>, "version": <current>, "xml": "..."}}`),
  modifiez le code. Dans l'intervalle de sondage, VS Code avertit « <utilisateur> a enregistré cette
  fiche le <heure> » avec **Afficher le diff** et **Recharger et appliquer** (*cliquez à la main sur
  les boutons de la notification sur le vrai serveur*). Afficher le diff ouvre « (Axelor) ↔ VS
  Code » avec le texte du serveur à gauche.
- [ ] **Enregistrer dans Axelor.** Activez `axelorBridge.saveToAxelor`, modifiez dans VS Code, Cmd+S.
  La barre d'état affiche « Enregistré dans Axelor (vN) » et la version de la fiche a augmenté de
  un. Cmd+S sans changement (formulaire en mode édition) répond aussi « Enregistré » après ~1,5 s,
  sans nouvelle version.
- [ ] **Enregistrement périmé.** Faites une modification distante (étape précédente), puis modifiez
  et faites Cmd+S dans VS Code. La boîte de dialogue « Modification concurrente détectée » d'Axelor
  est fermée par le bridge, VS Code ouvre le diff et propose **Recharger et appliquer**. Cliquez
  dessus : la barre d'état indique que le formulaire Axelor est en cours de rechargement ; Axelor
  s'actualise (le bridge confirme tout seul « Les modifications en cours
  seront perdues », et aucune autre boîte de dialogue), puis affiche votre texte VS Code. **Votre
  fichier VS Code doit toujours contenir votre texte** (pas celui du serveur). Cmd+S de nouveau :
  « Enregistré dans Axelor », version en hausse de un.
- [ ] **Afficher l'historique / Restaurer un instantané.** Palette de commandes → « Axelor Bridge :
  Afficher l'historique » : une liste d'instantanés (open, axelor-save, remote-save avec versions) ;
  en choisir un ouvre un diff avec le texte actuel. « Axelor Bridge : Restaurer un instantané » : le
  texte choisi apparaît dans le fichier VS Code et, après actualisation, dans l'éditeur Axelor.
  Relisez-le et enregistrez (Cmd+S avec l'enregistrement dans Axelor activé, ou dans Axelor) : le
  texte restauré est enregistré, pas celui que vous aviez avant.
- [ ] **Restauration dans VS Code.** Tapez dans Axelor (le fichier VS Code devient non enregistré),
  puis exécutez dans VS Code « Fichier : Restaurer le fichier ». Le texte Axelor ne change pas ; VS
  Code avertit « fichier restauré depuis le disque ; Axelor a conservé son texte » et propose
  **Recharger et appliquer**.
- [ ] **VS Code arrêté.** Quittez VS Code (ou exécutez « Axelor Bridge : Arrêter le serveur ») et
  cliquez sur « Modifier dans VS Code » : la page affiche « VS Code est injoignable sur le port
  <port>. VS Code est-il ouvert avec l'extension Axelor Bridge ? ».
- [ ] **Fins de ligne** (seulement si vos fiches utilisent CRLF) : avec une fiche CRLF, connectez-vous :
  le formulaire reste en mode lecture et n'est pas modifié. Modifiez dans VS Code, Cmd+S avec
  l'enregistrement dans Axelor activé : « Enregistré », pas de conflit, et le texte stocké a toujours
  des CRLF partout.
- [ ] **Restaurez** le texte d'origine de la fiche et vérifiez-le octet par octet via REST.

## Résultats sur AOS 9.1.15 local (2026-12-19)

Exécuté par un agent : VS Code 1.151.1 isolé (`extension/.vscode-test`, profil jetable, port 4101,
sondage 5 s) piloté via `scripts/e2e/` (WorkspaceEdit, `workbench.action.files.save`,
`closeActiveEditor`, commandes `axelorBridge.*`) ; le userscript compilé évalué dans le navigateur
intégré d'Orca sur `http://localhost:8080` (port de la page forcé à 4101) ; les clics et la frappe
dans Axelor étaient de vraies entrées du navigateur ; les modifications distantes étaient des
mises à jour REST depuis une seconde session. Les boutons de notification de VS Code (« Afficher le
diff », « Recharger et appliquer ») et les choix de QuickPick ont été actionnés par le pilote via le
crochet `ui` de test de l'extension au lieu d'un clic de souris ; le chemin de code après la réponse
est le vrai.

Trois points sont approximés et doivent être **vérifiés à la main sur le vrai serveur** : quitter
VS Code avec Cmd+Q, cliquer sur les boutons de notification et de QuickPick, et le rattachement après
que Axelor a redessiné l'éditeur à l'enregistrement (AOS 9.1.15 ne le redessine pas, donc ce code n'a
jamais tourné).

Premier tour de corrections (même jour, après relecture) : fins de ligne et Restaurer un instantané
corrigés (`bf32061`, `d342078`) ; connexion avec une fiche CRLF, enregistrement périmé avec Recharger
et appliquer, Restaurer un instantané et enregistrement ont été relancés pour de vrai (lignes
marquées « relancé »).

| Point | Résultat | Notes |
| --- | --- | --- |
| Connexion | Réussi, après correction | Le premier essai a échoué : le ping n'avait pas d'en-tête CORS, donc le `fetch` de la page était bloqué et chaque connexion affichait « VS Code est injoignable ». Corrigé dans `583ca95`. |
| Édition dans les deux sens | Réussi | VS Code → Axelor a fait passer le formulaire en lecture seule en mode édition ; la vraie frappe dans Monaco a atteint VS Code. |
| Cmd+S dans VS Code (enregistrement dans Axelor désactivé) | Réussi | Connecté, texte Axelor intact, version de la fiche inchangée. |
| Fermer l'onglet VS Code | Réussi | Toast « Déconnecté de VS Code. » ; texte et formulaire Axelor intacts. |
| Quitter VS Code | Réussi (approximé ; vérifier Cmd+Q à la main) | VS Code est sorti via le lanceur de tests (arrêt normal, pas Cmd+Q). Axelor intact ; l'historique a survécu au redémarrage. |
| Enregistrer dans Axelor | Réussi (rattachement approximé ; vérifier à la main) | Version incrémentée, toujours connecté, pas de deuxième onglet, pas d'avertissement. AOS 9.1.15 a gardé le même élément d'éditeur et le même modèle à l'enregistrement, donc le code de rattachement n'a pas été exercé. |
| Modification distante via REST | Réussi (clic sur bouton approximé ; vérifier à la main) | Avertissement après ~5 s (« Admin a enregistré cette fiche le … ») ; Afficher le diff a ouvert « (Axelor) ↔ VS Code ». Contenu du diff non inspecté à l'œil. |
| Enregistrer dans Axelor (la version augmente) | Réussi | v12, v14, … ; l'enregistrement sans changement a répondu ok après 1,6 s avec la version inchangée. |
| Enregistrement périmé → diff + Recharger et appliquer → enregistrement | Réussi, après correction (relancé sur CRLF) | Boîte de conflit détectée et fermée en moins de 0,3 s ; diff ouvert. Le premier essai a perdu les modifications VS Code : l'Actualiser d'Axelor est une modification, pas un vidage, donc le texte du serveur a été envoyé à VS Code puis enregistré. Corrigé dans `dfe52fa` ; le relancement a gardé le texte local et l'a enregistré (v10). Relancé sur une fiche CRLF après `bf32061` : Recharger et appliquer terminé en 1,1 s (contre 2 × 5 s), texte local conservé, v20 enregistrée. |
| Afficher l'historique / Restaurer un instantané | Réussi (relancé après `d342078` ; choix du QuickPick approximé) | Premier essai : Axelor a reçu l'instantané mais le fichier VS Code a gardé l'ancien texte (corrigé). Relancement : restaurer l'instantané v17 l'a placé dans le fichier VS Code et dans Axelor ; Cmd+S n'a envoyé aucun ancien texte et a enregistré l'instantané (v21). |
| VS Code arrêté → diagnostic | Réussi | Après avoir quitté VS Code comme après « Arrêter le serveur ». |
| Connexion avec une fiche CRLF | Réussi (relancé après `bf32061`) | Premier essai : la connexion a réécrit chaque fin de ligne et rendu le formulaire modifié. Relancement, avec le fichier déjà ouvert en LF et avec un fichier neuf : rien renvoyé à la connexion, formulaire resté en lecture, CRLF conservé. |
| Enregistrement CRLF / sans saut de ligne final | Réussi (relancé) | AOS stocke le texte tel quel (aucun saut de ligne ajouté) ; modification + Cmd+S depuis un document LF enregistrés avec CRLF partout (v17, v20, v21), signalés ok, pas comme un conflit. |
| Confirmation de grosse suppression | Réussi (en plus) | Remplacer le texte dans VS Code a demandé « supprime plus de la moitié du code. L'appliquer ? » ; l'écarter a gardé le texte d'Axelor et VS Code a averti. |
| Délais : stabilisation 400 ms, enregistrement sans changement 1,5 s | Tient | L'actualisation arrive ~0,6 s après le clic ; la stabilisation suffisait, y compris sur les fiches CRLF depuis `bf32061`. |
| Chemin d'actualisation (`item:more` → `item:refresh`) | Réussi | Depuis le mode édition (modifié, boîte de confirmation acceptée) et depuis le mode lecture. |
| Fiche restaurée | Réussi | Le `xml` de MetaAction 6552 est identique à l'original octet pour octet (version 15 après le premier essai, version 22 après le premier tour de corrections). |

### Problèmes connus (non corrigés)

1. **Cmd+S pendant que le formulaire est en mode lecture** (enregistrement dans Axelor activé, rien
   de modifié) affiche « échec de l'enregistrement dans Axelor : le formulaire est en mode lecture
   seule ».
2. Les fins de ligne mixtes d'une même fiche sont uniformisées (CRLF si le texte en contient) dès que
   le texte passe par VS Code.

## Assistance et fenêtres

1. Vérifiez le script autonome seul avec VS Code fermé. Dans un éditeur Groovy, tapez `__repo__(` puis Ctrl+Espace. Désactivez ensuite l’éditeur autonome et chargez le pont seul.
2. Ouvrez deux fenêtres VS Code. La seconde doit reconnaître la première sans erreur. Vérifiez que le transfert est refusé avec un fichier relié, puis accepté après fermeture des connexions et fichiers du pont.
3. Dans un fichier relié, vérifiez les suggestions Groovy et XML, l’aide au survol, F12 sur une variable locale et l’aperçu limité à dix lignes. Répétez en thème clair et sombre. Vérifiez que les menus restent absents des impressions.
4. Contrôlez un fichier ordinaire sans connexion. Le pont ne doit lui proposer aucune suggestion.
5. Pour revenir en arrière, restaurez les versions précédentes du script et de l’extension, puis rechargez les fenêtres et la page.
