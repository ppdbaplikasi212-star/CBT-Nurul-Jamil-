import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createCbtApp } from './worker/app';
import { createLocalD1Database } from './worker/localD1';
import { seedInitialDataIfEmpty } from './worker/seed';
import type { WorkerEnv } from './worker/types';

const PORT = 3000;
const ROOT_DIR = process.cwd();

async function startServer() {
  const expressApp = express();
  expressApp.set('trust proxy', 1);

  // Initialize local D1-compatible SQLite database directly from schema.sql
  const db = await createLocalD1Database(
    path.join(ROOT_DIR, 'schema.sql'),
    path.join(ROOT_DIR, 'cbt_local_dev.sqlite')
  );
  await seedInitialDataIfEmpty(db);

  const honoApp = createCbtApp();
  const workerEnv: WorkerEnv = {
    DB: db,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
    SUPER_ADMIN_EMAIL: process.env.SUPER_ADMIN_EMAIL || 'admin@mtsn3bombana.sch.id',
    JWT_SECRET: process.env.JWT_SECRET || '',
    PROKTOR_LOCAL_PASSCODE: process.env.PROKTOR_LOCAL_PASSCODE || '',
  };

  // Bridge all /api/* routes cleanly into the exact Cloudflare Worker Hono app
  expressApp.all('/api/*', async (req, res) => {
    try {
      const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
      const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
      const fullUrl = `${protocol}://${host}${req.originalUrl}`;

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) headers.set(k, v.join(', '));
        else headers.set(k, v);
      }

      let bodyBuffer: Buffer | undefined;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        bodyBuffer = Buffer.concat(chunks);
      }

      const webReq = new Request(fullUrl, {
        method: req.method,
        headers,
        body: bodyBuffer && bodyBuffer.length > 0 ? new Uint8Array(bodyBuffer) : undefined,
      });

      const webRes = await honoApp.fetch(webReq, workerEnv);

      res.status(webRes.status);
      webRes.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'set-cookie') {
          res.append('Set-Cookie', value);
        } else {
          res.setHeader(key, value);
        }
      });

      const outBuf = Buffer.from(await webRes.arrayBuffer());
      res.send(outBuf);
    } catch (err) {
      console.error('Express-to-Worker bridge error:', err);
      res.status(500).json({ error: 'Terjadi kesalahan saat memproses permintaan API.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    expressApp.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    expressApp.use(express.static(distDir));
    expressApp.get('*', (_req, res) => {
      const idx = path.join(distDir, 'index.html');
      if (fs.existsSync(idx)) {
        res.sendFile(idx);
      } else {
        res.status(404).send('Build dist tidak ditemukan. Jalankan npm run build terlebih dahulu.');
      }
    });
  }

  expressApp.listen(PORT, '0.0.0.0', () => {
    console.log(`CBT Asesmen Madrasah — MTs Nurul Jamil Bombana berjalan di http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server CBT:', err);
  process.exit(1);
});
