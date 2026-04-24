import path from 'path';
import { Router } from 'express';

export default function createUiRouter({ publicDir }) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  return router;
}
