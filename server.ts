import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createDataVeilApp } from './serverApp.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = createDataVeilApp();

  if (!isProduction) {
    // Development: mount Vite as middleware on the same port (3000)
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Production: serve pre-built SPA from dist/
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    const mode =
      (process.env.DATAVEIL_MOCK_MODE ?? '').toLowerCase() === 'true' ||
      !process.env.UPSTREAM_BASE_URL
        ? 'mock'
        : 'upstream';
    // Log only non-secret startup metadata
    console.log(`DataVeil gateway listening on http://localhost:${PORT} (mode: ${mode})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DataVeil server:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
