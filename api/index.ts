import type { Request, Response } from 'express';
import { createApiApp } from '../server/app.ts';
import { flushStore, initStore } from '../server/store.ts';

const app = createApiApp();

export default async function handler(req: Request, res: Response): Promise<void> {
  try {
    await initStore(true);

    await new Promise<void>((resolve, reject) => {
      res.on('finish', () => resolve());
      res.on('close', () => resolve());
      res.on('error', (err) => reject(err));
      app(req, res);
    });

    await flushStore();
  } catch (err) {
    console.error('[Vercel API error]', err);
    if (!res.headersSent) {
      const message = err instanceof Error ? err.message : 'Erro interno no servidor.';
      res.status(500).json({ error: message });
    }
  }
}
