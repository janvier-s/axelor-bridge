# Changelog

## 0.3.2

- Autorisation en un clic des nouveaux serveurs Axelor depuis une notification VS Code (origine exacte ou `https://*.domaine`), sans avoir à éditer `axelorBridge.allowedOrigins` à la main.
- Suppression des domaines tiers codés en dur dans `axelorBridge.allowedOrigins` (seul `http://localhost:8080` reste pré-autorisé par défaut ; l'extension Chrome se connecte sans réglage via son origine d'extension).

## 0.3.1

- Le mode XML Axelor colore les blocs CDATA en JPQL, JavaScript ou Groovy selon leur balise. Les chemins des fichiers et leur historique sont conservés.
- Le script du pont 0.3.1 complète les champs après `self.`, une relation ou un alias de `FROM` ou `JOIN` dans les domaines JPQL.

## 0.3.0

- Une commande permet de transférer le serveur entre deux fenêtres quand le pont est libre.
- Ctrl+Espace et le survol utilisent le moteur partagé avec l’éditeur autonome. F12 retrouve les déclarations locales simples.
- La commande d’aperçu affiche jusqu’à dix lignes à la demande. Utilisez le script du pont 0.3.0 pour l’assistance et l’aperçu.

## 0.2.1

- Bouton du navigateur : survol et clic plus discrets, aux couleurs du thème.
- Message « VS Code est injoignable » sur deux lignes.

## 0.2.0

- Le bouton du navigateur est une icône dans l'en-tête du panneau, aux couleurs du thème d'Axelor, avec états survol, focus et clic.
- Le langage déclaré par une action (`<script language="groovy">`) est utilisé pour le fichier dans VS Code.
- Extension Chrome : active d'office sur les pages Axelor, avec une option pour la désactiver.

## 0.1.3

- Readme : nouvelle section « Autre serveur Axelor » (réglages du navigateur et de VS Code).

## 0.1.2

- Les fichiers du champ « action XML » avec l'éditeur amélioré sont enregistrés en `.xml` (et non `.xml.txt`).

## 0.1.1

- Les sous-domaines génériques `https://*.exemple.com` sont acceptés dans `axelorBridge.allowedOrigins`.

## 0.1.0

Première version. Fork de GhostText pour VS Code 1.4.1 :

- Bouton « Modifier dans VS Code » sur les éditeurs de code d'Axelor.
- Fichiers réels avec historique (Git local) et restauration d'instantanés.
- Détection des enregistrements d'autres personnes, diff et « Recharger et appliquer ».
- Enregistrement dans Axelor depuis VS Code (optionnel).
- Serveur limité à `127.0.0.1`, origines Axelor autorisées, garde-fous contre les textes vides.
- Interface en français.
