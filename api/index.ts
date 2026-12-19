import type { Request, Response } from 'express';
import { createApiApp } from '../server.ts';
import { flushStore, initStore } from '../server/store.ts';

const app = createApiApp();

export default async function handler(req: Request, res: Response): Promise<void> {
  await initStore(true);

  await new Promise<void>((resolve, reject) => {
    res.on('finish', () => resolve());
    res.on('close', () => resolve());
    res.on('error', (err) => reject(err));
    app(req, res);
  });

  await flushStore();
}
