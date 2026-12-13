const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(__dirname));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (_req, res) => {
  const candidates = [
    path.join(__dirname, 'vr_oyunu.html'),
    path.join(__dirname, 'index.html'),
    path.join(__dirname, 'public', 'vr_oyunu.html'),
    path.join(__dirname, 'public', 'index.html')
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      return res.sendFile(file);
    }
  }
  const files = fs.readdirSync(__dirname);
  res.status(404).send(`Oyun HTML dosyasi bulunamadi. Klasordeki dosyalar: ${files.join(', ')}`);
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// roomCode -> Map<playerId, ws>
const rooms = new Map();
let nextId = 1;

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function broadcast(roomCode, payload, excludeId = null) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const raw = JSON.stringify(payload);
  for (const [pid, client] of room.entries()) {
    if (pid !== excludeId && client.readyState === 1) {
      client.send(raw);
    }
  }
}

wss.on('connection', (ws) => {
  const playerId = String(nextId++);
  let currentRoom = null;

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    if (msg.type === 'create_room') {
      const code = (msg.roomCode || '').trim().toUpperCase() || generateRoomCode();
      if (!rooms.has(code)) rooms.set(code, new Map());
      currentRoom = code;
      rooms.get(code).set(playerId, ws);
      ws.send(JSON.stringify({ type: 'room_joined', roomCode: code, playerId }));
    } else if (msg.type === 'join_room') {
      const code = (msg.roomCode || '').trim().toUpperCase();
      if (!code || !rooms.has(code)) {
        ws.send(JSON.stringify({ type: 'error', message: 'Oda bulunamadı!' }));
        return;
      }
      currentRoom = code;
      rooms.get(code).set(playerId, ws);
      ws.send(JSON.stringify({ type: 'room_joined', roomCode: code, playerId }));
    } else if (msg.type === 'state_update' && currentRoom) {
      broadcast(currentRoom, {
        type: 'state_update',
        playerId,
        state: msg.state
      }, playerId);
    } else if (msg.type === 'reset_map' && currentRoom) {
      broadcast(currentRoom, { type: 'reset_map', playerId }, playerId);
    }
  });

  ws.on('close', () => {
    if (currentRoom && rooms.has(currentRoom)) {
      const room = rooms.get(currentRoom);
      room.delete(playerId);
      broadcast(currentRoom, { type: 'player_left', playerId });
      if (room.size === 0) {
        rooms.delete(currentRoom);
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`VR.com sunucusu port ${PORT} üzerinde çalışıyor`);
});