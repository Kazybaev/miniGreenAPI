import { mkdir, rm } from 'fs/promises';

export async function ensureSessionDir(sessionDir) {
  await mkdir(sessionDir, { recursive: true });
}

export async function clearSessionDir(sessionDir) {
  await rm(sessionDir, { recursive: true, force: true });
  await ensureSessionDir(sessionDir);
}
