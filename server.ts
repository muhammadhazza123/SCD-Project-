import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createClinicCareApp } from './server/app.ts';

async function startServer() {
  const { app, config } = createClinicCareApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { ws: false as const } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`ClinicCare server listening on http://localhost:${config.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ClinicCare server:', err);
  process.exit(1);
});
