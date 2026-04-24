import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const config = Object.freeze({
  port: parsePositiveInt(process.env.PORT, 3000),
  webhookUrl: process.env.WEBHOOK_URL?.trim() || '',
  logLevel: process.env.LOG_LEVEL?.trim() || 'info',
  sessionDir: path.resolve(projectRoot, process.env.SESSION_DIR?.trim() || './sessions'),
  maxMessages: parsePositiveInt(process.env.MAX_MESSAGES, 50),
  publicDir: path.join(__dirname, 'public'),
  projectRoot
});

export default config;
