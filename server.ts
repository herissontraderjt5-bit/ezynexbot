import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import type { LiveEvent } from './src/types.ts';
import { createApiApp, resolveSessionUser } from './server/app.ts';
import { setBroadcaster, startScheduler } from './server/scheduler.ts';
import { buildAppStatePayload, flushStore, getStore, initStore } from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function bootstrap(): Promise<void> {
  await initStore();

  const wsClients = new Map<WebSocket, string>(); // socket -> userId

  function broadcastToUser(userId: string, event: LiveEvent): void {
    const payload = JSON.stringify(event);
    for (const [client, ownerId] of wsClients.entries()) {
      if (ownerId === userId && client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  function broadcastUserState(userId: string): void {
    const user = getStore().users.find((u) => u.id === userId);
    if (!user) return;
    broadcastToUser(userId, { type: 'state:sync', payload: buildAppStatePayload(userId) });
  }

  function disconnectUserSockets(userId: string): void {
    for (const [client, ownerId] of wsClients.entries()) {
      if (ownerId === userId) {
        client.close(4001, 'Session revoked');
        wsClients.delete(client);
      }
    }
  }

  const app = createApiApp({ broadcastUserState, disconnectUserSockets });
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket, req) => {
    const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const token = reqUrl.searchParams.get('token') ?? undefined;
    const user = resolveSessionUser(token);
    if (!user) {
      socket.close(4001, 'Unauthorized');
      return;
    }
    wsClients.set(socket, user.id);
    const initial: LiveEvent = { type: 'state:sync', payload: buildAppStatePayload(user.id) };
    socket.send(JSON.stringify(initial));

    socket.on('close', () => {
      wsClients.delete(socket);
    });
    socket.on('error', () => {
      wsClients.delete(socket);
    });
  });

  setBroadcaster(broadcastToUser);
  startScheduler();

  // Vite middleware in dev, static dist in production
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Rota não encontrada.' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`EZYNEX-BOT server running on http://localhost:${PORT}`);
  });

  const shutdown = async () => {
    await flushStore();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void bootstrap();
