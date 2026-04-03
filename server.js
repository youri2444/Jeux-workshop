// =============================================================================
//  SERVER.JS – Serveur HTTP + WebSocket
// =============================================================================
//
//  Même architecture que le template :
//    - le grand écran ouvre /
//    - le téléphone ouvre /controller
//    - le serveur relaie simplement les messages WebSocket
//
// =============================================================================

const os = require('os');
const express = require('express');
const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

function getLocalIpAddress() {
  const nets = os.networkInterfaces();

  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      const isIPv4 = net.family === 'IPv4' || net.family === 4;
      if (isIPv4 && !net.internal) {
        return net.address;
      }
    }
  }

  return null;
}

app.get('/controller-url', (req, res) => {
  const ip = getLocalIpAddress();
  const host = ip || req.hostname || 'localhost';
  const protocol = req.protocol || 'http';
  res.json({
    controllerUrl: `${protocol}://${host}:${PORT}/controller`
  });
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'game.html'));
});

app.get('/controller', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'controller.html'));
});

const clients = new Set();

wss.on('connection', (ws) => {
  clients.add(ws);
  console.log(`Nouveau client connecté. Total : ${clients.size}`);

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data);
    } catch (e) {
      console.warn('Message invalide reçu (non-JSON), ignoré.');
      return;
    }

    console.log(`Message reçu : type="${msg.type || ''}" pseudo="${msg.pseudo || ''}"`);

    for (const client of clients) {
      if (client !== ws && client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify(msg));
      }
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    console.log(`Client déconnecté. Total : ${clients.size}`);
  });

  ws.on('error', (err) => {
    console.error('Erreur WebSocket :', err.message);
    clients.delete(ws);
  });
});

function getLocalIpAddresses() {
  const nets = os.networkInterfaces();
  const results = [];

  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      const isIPv4 = net.family === 'IPv4' || net.family === 4;
      if (isIPv4 && !net.internal) {
        results.push({ name, address: net.address });
      }
    }
  }

  return results;
}

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log('─────────────────────────────────────────');
  console.log(`Serveur démarré sur http://localhost:${PORT}`);
  console.log(`Jeu (grand écran) : http://localhost:${PORT}/`);
  console.log(`Manette locale : http://localhost:${PORT}/controller`);

  const localIps = getLocalIpAddresses();

  if (localIps.length) {
    console.log('');
    console.log('Ouvre la manette sur ton téléphone avec une de ces adresses :');
    for (const { name, address } of localIps) {
      console.log(`- [${name}] http://${address}:${PORT}/controller`);
    }
  } else {
    console.log('');
    console.log('Aucune IP réseau locale détectée.');
  }

  console.log('─────────────────────────────────────────');
});
