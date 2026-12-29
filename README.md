# Mes mails

Page statique pour lire et trier une boîte Gmail. Elle parle directement à l'API Gmail
depuis le navigateur : ni serveur, ni mot de passe, ni mail dans ce dépôt.

## Installation

1. **Google Cloud** : sur https://console.cloud.google.com, créer un projet, puis activer
   l'« API Gmail » (API et services > Bibliothèque).
2. **Écran de consentement** (Google Auth Platform) : type « Externe », puis ajouter sa
   propre adresse dans Audience > Utilisateurs tests.
3. **Identifiant** : Clients > Créer un client > Application Web. Dans « URI de redirection
   autorisés », mettre l'adresse exacte de la page, barre oblique finale comprise :
   `https://thomasq37.github.io/mes-mails/`
4. Copier l'identifiant client dans `config.js` (`CLIENT_ID`). Il n'est pas secret. Le
   « code secret du client », lui, ne sert pas et ne doit pas être mis ici.
5. **GitHub Pages** : Settings > Pages > Deploy from a branch > `main` / `/ (root)`.

Le ménage quotidien et les désabonnements sont faits par un autre dépôt, avec GitHub
Actions. Les choix de newsletters passent par un mail de Gmail, sous le libellé
`Reglages Mes mails`.

## Bulle et notifications

L'onglet Ménage permet d'inscrire l'appareil. Sur iPhone, la page doit d'abord être ajoutée à
l'écran d'accueil, avec « Ouvrir comme app web » activé. Les notifications sont envoyées,
chiffrées, par un script Google privé que Gmail prévient à chaque nouveau mail.

## Suggestions d'adresses

Elles viennent des 400 derniers mails envoyés (lus peu à peu, en fond) et des expéditeurs trouvés dans Gmail. La liste est
gardée dans le navigateur (`localStorage`) et effacée à la déconnexion.
