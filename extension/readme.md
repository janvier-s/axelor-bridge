# Axelor Bridge

Modifiez le code d'Axelor Studio (actions Groovy, XML, JPQL, etc.) dans VS Code au lieu de l'éditeur du navigateur.

Axelor Bridge est un fork de [GhostText pour VS Code](https://github.com/fregante/GhostText-for-VSCode) de Federico Brigante. Il parle le même protocole que GhostText et y ajoute ce qu'il faut pour Axelor.

## Comment ça marche

1. Installez cette extension dans VS Code.
2. Installez le userscript « Axelor ↔ VS Code bridge » dans Tampermonkey, depuis [Greasy Fork](https://greasyfork.org/en/scripts/611985-axelor-vs-code-bridge).
3. Dans Axelor, ouvrez une fiche avec un champ de code : le bouton **Modifier dans VS Code** apparaît sur l'éditeur.
4. Le champ s'ouvre dans VS Code. Ce que vous tapez est envoyé à la page, et inversement.

## Autre serveur Axelor

Par défaut, seul `http://localhost:8080` est pré-autorisé côté VS Code.

- **Avec l'extension Chrome Axelor Bridge** : rien à configurer côté VS Code, la connexion passe par l'extension (comme GhostText).
- **Avec le userscript Tampermonkey** :
  1. **Navigateur** : Tampermonkey → le script « Axelor ↔ VS Code bridge » → Réglages → **Correspondances utilisateur** → ajoutez `https://erp.exemple.com/*`.
  2. **VS Code** : au premier clic sur **Modifier dans VS Code**, une notification propose d'autoriser le serveur (ou `https://*.exemple.com`) en un clic et l'enregistre dans `axelorBridge.allowedOrigins`.

Vous pouvez aussi gérer la liste manuellement dans `axelorBridge.allowedOrigins` (`https://*.exemple.com` autorise tous les sous-domaines). Seul `http://localhost:8080` est accepté en HTTP simple par défaut ; les autres serveurs doivent utiliser HTTPS, ou être autorisés à vos risques.

## Fonctions

- **Historique** : chaque état du champ est enregistré (Git local). Commandes `Axelor Bridge : Afficher l'historique` et `Axelor Bridge : Restaurer un instantané`.
- **Enregistrer dans Axelor** (désactivé par défaut) : Cmd/Ctrl+S dans VS Code clique sur Enregistrer dans Axelor.
- **Détection des enregistrements d'autres personnes** : VS Code vous prévient quand quelqu'un d'autre enregistre la fiche, avec un diff et « Recharger et appliquer ».
- **Garde-fous** : un texte vide n'est jamais envoyé ; la suppression de plus de la moitié du code demande une confirmation.
- Le serveur n'écoute que sur `127.0.0.1` et n'accepte que les origines Axelor autorisées.

## Assistance dans VS Code

Installez ensemble l’extension et le script du pont en version 0.3.1. Dans un fichier Groovy ou XML connecté, utilisez Ctrl+Espace ou tapez un point après `__repo__(SaleOrder).all()`. Les suggestions incluent les méthodes, les champs accessibles, les relations, les extraits et les attributs XML. Le moteur reconnaît le Groovy dans les blocs CDATA des scripts Groovy. Survolez `__repo__` pour afficher l’aide. F12 recherche les déclarations locales simples, par exemple `def commande`, dans le fichier actif.

Fermez les fichiers du pont après avoir sauvegardé vos modifications. Rechargez la fenêtre VS Code et la page Axelor, puis rouvrez le champ. Le mode **XML Axelor** conserve le chemin de l’historique, même pour un fichier nommé `.js` ou `.groovy`. Les autres fichiers XML gardent leur mode habituel.

Dans le CDATA de `<domain>`, vérifiez la couleur des mots-clés JPQL et des paramètres comme `:critere`. Tapez `self.` dans une vue avec un modèle déclaré, puis essayez une relation ou un alias de `FROM` ou `JOIN`. Les suggestions dépendent du modèle et des droits de la session connectée. Dans le CDATA de `<script>`, la coloration suit `language="js"`, `language="javascript"` ou `language="groovy"`. Le pont ne lance pas ces scripts.

La commande **Axelor Bridge : Aperçu des données** propose un modèle puis un champ simple, ou l’identifiant seul. Elle affiche jusqu’à dix lignes en lecture seule. La page effectue les requêtes avec sa session. Le pont ne conserve pas les lignes de l’aperçu. Les champs masqués, sensibles, chiffrés, volumineux et relationnels sont exclus de ce choix.

La première fenêtre écoute sur le port configuré. Fermez les fichiers et connexions du pont dans cette fenêtre, puis lancez **Axelor Bridge : Recevoir dans cette fenêtre** dans la fenêtre voulue. Avec une ancienne version, utilisez **Arrêter le serveur** dans la première fenêtre puis **Démarrer le serveur** dans la seconde.

## Réglages

| Réglage | Défaut | Rôle |
| --- | --- | --- |
| `axelorBridge.serverPort` | `4001` | Port du serveur local |
| `axelorBridge.allowedOrigins` | `["http://localhost:8080"]` | Adresses Axelor autorisées (complétée en un clic à la connexion) |
| `axelorBridge.saveToAxelor` | `false` | Enregistrer dans Axelor à chaque enregistrement du fichier |
| `axelorBridge.pollSeconds` | `30` | Fréquence de détection des enregistrements d'autres personnes |

## Important

- Si un autre programme occupe le port, choisissez le même port libre dans le navigateur et dans VS Code.
- `editor.formatOnSave` peut modifier le texte avant l'envoi à Axelor.

Guide d'installation complet : <https://github.com/janvier-s/axelor-bridge/blob/main/docs/install.md>

Code source et signalement de bogues : <https://github.com/janvier-s/axelor-bridge>

## Licence

MIT. Basé sur GhostText pour VS Code, © Federico Brigante.
