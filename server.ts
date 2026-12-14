import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApp } from './server/app';
import { getDb } from './server/db';
import { seedDatabase } from './server/seed';
import { attachWebSocketServer } from './server/ws';

async function startServer() {
  const db = getDb();
  seedDatabase(db);

  const app = createApp(db);
  const httpServer = http.createServer(app);
  const realtime = attachWebSocketServer(httpServer, db);

  // Re-attach realtime hub to app by creating routes with hub
  const liveApp = createApp(db, realtime);
  httpServer.removeAllListeners('request');
  httpServer.on('request', liveApp);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    liveApp.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    liveApp.use(express.static(distDir));
    liveApp.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Pedro Hall Unified Platform listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Pedro Hall server:', err);
  process.exit(1);
});
