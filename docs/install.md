# Installation

## 1. Extension VS Code

1. Dans VS Code, ouvrez l'onglet Extensions (Cmd+Shift+X).
2. Si un autre service utilise déjà le port 4001, choisissez un port libre pour le pont.
3. Cherchez « Axelor Bridge » (éditeur : Janvier) et cliquez sur Installer.
4. Le serveur démarre à l'ouverture de VS Code. Sinon, ouvrez la palette (Cmd+Shift+P) et lancez `Axelor Bridge : Démarrer le serveur`.

## 2. Userscript (navigateur)

1. Installez l'extension [Tampermonkey](https://www.tampermonkey.net/).
2. Installez le script « Axelor ↔ VS Code bridge » depuis [Greasy Fork](https://greasyfork.org/en/scripts/611985-axelor-vs-code-bridge) et acceptez l'installation dans Tampermonkey.
3. Par défaut, le script s'exécute sur `http://localhost:8080`, `https://*.aos.pok.biz` et `https://*.aos.pok.mobi` (et les domaines nus `aos.pok.biz` et `aos.pok.mobi`). Pour un autre serveur Axelor : Tampermonkey → le script → Réglages → **Correspondances utilisateur** → ajoutez l'adresse, par exemple `https://erp.exemple.com/*`.
4. Dans VS Code, ajoutez la même adresse (sans le chemin) à `axelorBridge.allowedOrigins`, par exemple `https://erp.exemple.com` ; `https://*.exemple.com` autorise tous les sous-domaines.
5. Chrome peut demander l'accès au réseau local : acceptez une seule fois.

## 3. Utilisation

1. Ouvrez une fiche Axelor avec un champ de code (par exemple Studio → Actions).
2. Cliquez sur **Modifier dans VS Code** sur l'éditeur : le champ s'ouvre dans VS Code.
3. Pour enregistrer dans Axelor depuis VS Code, activez `axelorBridge.saveToAxelor`, puis faites Cmd+S.
4. Si quelqu'un d'autre enregistre la fiche, VS Code l'affiche : « Afficher le diff » ou « Recharger et appliquer ».

## Assistance dans VS Code

Installez ensemble l’extension et le script du pont en version 0.3.0. Dans un fichier Groovy ou XML connecté, utilisez Ctrl+Espace ou tapez un point après `__repo__(SaleOrder).all()`. Les suggestions incluent les méthodes, les champs accessibles, les relations, les extraits et les attributs XML. Le moteur reconnaît le Groovy dans les blocs CDATA des scripts Groovy. Survolez `__repo__` pour afficher l’aide. F12 recherche les déclarations locales simples, par exemple `def commande`, dans le fichier actif.

La commande **Axelor Bridge : Aperçu des données** propose un modèle puis un champ simple, ou l’identifiant seul. Elle affiche jusqu’à dix lignes en lecture seule. La page effectue les requêtes avec sa session. Le pont ne conserve pas les lignes de l’aperçu. Les champs masqués, sensibles, chiffrés, volumineux et relationnels sont exclus de ce choix.

La première fenêtre écoute sur le port configuré. Fermez les fichiers et connexions du pont dans cette fenêtre, puis lancez **Axelor Bridge : Recevoir dans cette fenêtre** dans la fenêtre voulue. Avec une ancienne version, utilisez **Arrêter le serveur** dans la première fenêtre puis **Démarrer le serveur** dans la seconde.

## À savoir

- `editor.formatOnSave` modifie le texte à l'enregistrement : désactivez-le pour ces fichiers si besoin.
- Les fichiers et l'historique sont dans le dossier de stockage de l'extension (commandes `Afficher l'historique` et `Restaurer un instantané`).
- Port 4001 pris : changez `axelorBridge.serverPort` dans VS Code, puis, dans la console du navigateur sur la page Axelor, `localStorage['axelorBridge.port'] = '4002'` (même port).

## Dépannage

- « VS Code est injoignable » : vérifiez que le serveur écoute et que les deux ports correspondent.
- Le bouton n'apparaît pas : vérifiez que Tampermonkey exécute le script sur cette adresse (correspondances utilisateur).
- La console du navigateur (Cmd+Option+J) affiche les étapes avec le préfixe `[Axelor ↔ VS Code]`.
