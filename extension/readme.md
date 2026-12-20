# Axelor Bridge

Modifiez le code d'Axelor Studio (actions Groovy, XML, JPQL, etc.) dans VS Code au lieu de l'éditeur du navigateur.

Axelor Bridge est un fork de [GhostText pour VS Code](https://github.com/fregante/GhostText-for-VSCode) de Federico Brigante. Il parle le même protocole que GhostText et y ajoute ce qu'il faut pour Axelor.

## Comment ça marche

1. Installez cette extension dans VS Code.
2. Installez le userscript « Axelor ↔ VS Code bridge » dans Tampermonkey, depuis [Greasy Fork](https://greasyfork.org/en/scripts/611985-axelor-vs-code-bridge).
3. Dans Axelor, ouvrez une fiche avec un champ de code : le bouton **Modifier dans VS Code** apparaît sur l'éditeur.
4. Le champ s'ouvre dans VS Code. Ce que vous tapez est envoyé à la page, et inversement.

## Autre serveur Axelor

Par défaut, le bridge fonctionne sur `http://localhost:8080`, `https://*.aos.pok.biz` et `https://*.aos.pok.mobi`. Pour votre propre serveur (par exemple `https://erp.exemple.com`), deux réglages sont nécessaires :

1. **Navigateur** : Tampermonkey → le script « Axelor ↔ VS Code bridge » → Réglages → **Correspondances utilisateur** → ajoutez `https://erp.exemple.com/*`.
2. **VS Code** : dans le réglage `axelorBridge.allowedOrigins`, ajoutez `https://erp.exemple.com` (sans le chemin). `https://*.exemple.com` autorise tous les sous-domaines.

Sans le premier réglage, le bouton n'apparaît pas. Sans le second, VS Code refuse la connexion. Seul `http://localhost:8080` est accepté en HTTP simple ; les autres serveurs doivent utiliser HTTPS, ou être ajoutés à `allowedOrigins` à vos risques.

## Fonctions

- **Historique** : chaque état du champ est enregistré (Git local). Commandes `Axelor Bridge : Afficher l'historique` et `Axelor Bridge : Restaurer un instantané`.
- **Enregistrer dans Axelor** (désactivé par défaut) : Cmd/Ctrl+S dans VS Code clique sur Enregistrer dans Axelor.
- **Détection des enregistrements d'autres personnes** : VS Code vous prévient quand quelqu'un d'autre enregistre la fiche, avec un diff et « Recharger et appliquer ».
- **Garde-fous** : un texte vide n'est jamais envoyé ; la suppression de plus de la moitié du code demande une confirmation.
- Le serveur n'écoute que sur `127.0.0.1` et n'accepte que les origines Axelor autorisées.

## Réglages

| Réglage | Défaut | Rôle |
| --- | --- | --- |
| `axelorBridge.serverPort` | `4001` | Port du serveur local |
| `axelorBridge.allowedOrigins` | `["http://localhost:8080", "https://*.aos.pok.biz", "https://*.aos.pok.mobi", "https://aos.pok.biz", "https://aos.pok.mobi"]` | Adresses Axelor autorisées |
| `axelorBridge.saveToAxelor` | `false` | Enregistrer dans Axelor à chaque enregistrement du fichier |
| `axelorBridge.pollSeconds` | `30` | Fréquence de détection des enregistrements d'autres personnes |

## Important

- Désactivez l'extension officielle GhostText : elle utilise le même port (4001).
- `editor.formatOnSave` peut modifier le texte avant l'envoi à Axelor.

Guide d'installation complet : <https://github.com/janvier-s/axelor-bridge/blob/main/docs/install.md>

Code source et signalement de bogues : <https://github.com/janvier-s/axelor-bridge>

## Licence

MIT. Basé sur GhostText pour VS Code, © Federico Brigante.
