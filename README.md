# Jeu d'empilement physique - WebSocket + téléphone

Adapté au **même modèle de structure et de lancement** que le template `p5play_brawler_example` :
- `server.js` sert le jeu principal et la page manette
- `/` = grand écran
- `/controller` = téléphone
- WebSocket pour envoyer les commandes en temps réel

---

## Structure du projet

```text
physics-stack-websocket-game/
|- server.js                 Serveur Node.js (HTTP + WebSocket)
|- package.json              Dépendances npm
|- lancer-le-serveur.bat     Lancement rapide sous Windows
`- public/
   |- game.html              Page grand écran
   |- game.css               Styles de la page jeu
   |- game.js                Logique du jeu + physique Matter.js
   |- controller.html        Page manette (téléphone)
   |- controller.css         Styles de la manette
   `- controller.js          Logique manette + WebSocket
```

---

## Lancer le projet

Prérequis :
- Node.js installé (v16+ recommandé)

Étapes :
1. Ouvrir un terminal dans ce dossier.
2. Installer les dépendances :

```bash
npm install
```

3. Démarrer le serveur :

```bash
node server.js
```

ou

```bash
npm start
```

4. Ouvrir le jeu sur l'écran principal :
- `http://localhost:3000/`

5. Ouvrir la manette sur le téléphone :
- `http://[IP-de-votre-machine]:3000/controller`

Exemple :
- `http://192.168.1.24:3000/controller`

Sous Windows, vous pouvez aussi lancer `lancer-le-serveur.bat`.

---

## Contrôles

### Desktop
- `←` : déplacer à gauche
- `→` : déplacer à droite
- `Z` : rotation anti-horaire
- `↑`, `X` ou `Espace` : rotation horaire
- `↓` : chute plus rapide
- `R` : recommencer

### Téléphone
- `LEFT` : déplacer à gauche
- `RIGHT` : déplacer à droite
- `ROTATE LEFT` : rotation anti-horaire
- `ROTATE RIGHT` : rotation horaire
- `DROP` : chute plus rapide
- `RESTART` : recommencer

---

## Mécanique du jeu

- Les pièces tombent continuellement depuis le haut.
- Elles sont inspirées des formes Tetris : carré, T, L, J, I, S et Z.
- Le joueur peut les déplacer à gauche/droite et les tourner par pas de **90°**.
- La tour repose sur une base centrale.
- La physique est gérée avec **Matter.js** : si le poids est mal réparti, la pile peut basculer et provoquer une chute en chaîne.
- Le rebond a été réduit au minimum : les pièces doivent glisser / basculer, pas rebondir.

---

## Architecture

- `server.js` sert les fichiers statiques et relaie les messages WebSocket.
- `public/game.js` contient toute la logique du jeu et de la simulation physique.
- `public/controller.js` envoie les commandes depuis le téléphone.
- Le serveur est un **relay simple** : il ne calcule pas les règles, il diffuse juste les messages aux autres clients.

---

## Dépendances

| Package | Rôle |
|---|---|
| `express` | Serveur HTTP |
| `ws` | Serveur WebSocket |
| `matter.js` (CDN) | Physique 2D |
