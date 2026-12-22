# Axelor Bridge

Modifier le code d'Axelor Studio dans VS Code.

- `extension/` : extension VS Code (fork de GhostText pour VS Code).
- `userscript/` : userscript Tampermonkey « Axelor ↔ VS Code bridge ».
- `shared/` : protocole et règles communes.
- Userscript : [Greasy Fork](https://greasyfork.org/en/scripts/611985-axelor-vs-code-bridge). Extension : [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=Janvier.axelor-bridge).
- Installation : [docs/install.md](docs/install.md). Contrôles manuels : [docs/e2e-checklist.md](docs/e2e-checklist.md).

## Construction locale

Avec Node.js 20 ou plus récent et npm, lancez `npm ci`, `npm run build`, `npm run lint` et `npm test`. La suite d’intégration lance VS Code dans un profil de test. Pour contrôler le script autonome seul après compilation, lancez `node userscript/test/standalone.cjs`.

| Fichier dans `userscript/dist/` | Utilisation |
| --- | --- |
| `axelor-codeeditor.user.js` | L’éditeur autonome fonctionne sans VS Code ni pont. |
| `axelor-vscode-bridge.user.js` | Le pont communique avec l’extension VS Code. L’éditeur autonome est facultatif. |

Les deux scripts embarquent le moteur de `userscript/src/engine.js`. Vérifiez les correspondances Tampermonkey de chaque script avant de recharger la page.

## Assistance dans VS Code

Installez ensemble l’extension et le script du pont en version 0.3.1. Dans un fichier Groovy ou XML connecté, utilisez Ctrl+Espace ou tapez un point après `__repo__(SaleOrder).all()`. Les suggestions incluent les méthodes, les champs accessibles, les relations, les extraits et les attributs XML. Le moteur reconnaît le Groovy dans les blocs CDATA des scripts Groovy. Survolez `__repo__` pour afficher l’aide. F12 recherche les déclarations locales simples, par exemple `def commande`, dans le fichier actif.

Fermez les fichiers du pont après avoir sauvegardé vos modifications. Rechargez la fenêtre VS Code et la page Axelor, puis rouvrez le champ. Le mode **XML Axelor** conserve le chemin de l’historique, même pour un fichier nommé `.js` ou `.groovy`. Les autres fichiers XML gardent leur mode habituel.

Dans le CDATA de `<domain>`, vérifiez la couleur des mots-clés JPQL et des paramètres comme `:critere`. Tapez `self.` dans une vue avec un modèle déclaré, puis essayez une relation ou un alias de `FROM` ou `JOIN`. Les suggestions dépendent du modèle et des droits de la session connectée. Dans le CDATA de `<script>`, la coloration suit `language="js"`, `language="javascript"` ou `language="groovy"`. Le pont ne lance pas ces scripts.

La commande **Axelor Bridge : Aperçu des données** propose un modèle puis un champ simple, ou l’identifiant seul. Elle affiche jusqu’à dix lignes en lecture seule. La page effectue les requêtes avec sa session. Le pont ne conserve pas les lignes de l’aperçu. Les champs masqués, sensibles, chiffrés, volumineux et relationnels sont exclus de ce choix.

La première fenêtre écoute sur le port configuré. Fermez les fichiers et connexions du pont dans cette fenêtre, puis lancez **Axelor Bridge : Recevoir dans cette fenêtre** dans la fenêtre voulue. Avec une ancienne version, utilisez **Arrêter le serveur** dans la première fenêtre puis **Démarrer le serveur** dans la seconde.

Licence MIT. Basé sur [GhostText pour VS Code](https://github.com/fregante/GhostText-for-VSCode) de Federico Brigante (voir `extension/license.txt`).
