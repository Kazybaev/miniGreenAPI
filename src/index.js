import http from 'http';
import express from 'express';
import cors from 'cors';
import pino from 'pino';
import { Server } from 'socket.io';
import config from './config.js';
import MessageStore from './whatsapp/messageStore.js';
import WhatsAppClient from './whatsapp/client.js';
import WebhookService from './services/webhook.service.js';
import createApiRouter from './routes/api.routes.js';
import createUiRouter from './routes/ui.routes.js';

const logger = pino({
  name: 'mini-green-api',
  level: config.logLevel
});

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const messageStore = new MessageStore({ maxMessages: config.maxMessages });
const webhookService = new WebhookService({
  webhookUrl: config.webhookUrl,
  logger: logger.child({ module: 'webhook' })
});
const whatsappClient = new WhatsAppClient({
  config,
  io,
  logger: logger.child({ module: 'whatsapp' }),
  messageStore,
  webhookService
});

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(express.static(config.publicDir));
app.use('/', createUiRouter({ publicDir: config.publicDir }));
app.use('/api', createApiRouter({ whatsappClient, messageStore }));

io.on('connection', (socket) => {
  socket.emit('status:update', whatsappClient.getState());
  socket.emit('qr:update', whatsappClient.getQrCode());
  socket.emit('messages:history', messageStore.getMessages());
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: `Route not found: ${req.method} ${req.originalUrl}`
  });
});

app.use((error, _req, res, _next) => {
  logger.error({ err: error }, 'Unhandled request error');
  res.status(error.statusCode || 500).json({
    success: false,
    error: error.message || 'Internal server error'
  });
});

server.listen(config.port, () => {
  logger.info({ port: config.port }, 'Mini Green API server started');
});

whatsappClient.init().catch((error) => {
  logger.error({ err: error }, 'Failed to initialize WhatsApp client');
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down Mini Green API');
  await whatsappClient.shutdown();
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'Failed to close HTTP server cleanly');
      process.exit(1);
    }

    process.exit(0);
  });
}

process.on('SIGINT', () => {
  shutdown('SIGINT').catch((error) => {
    logger.error({ err: error }, 'Shutdown failed');
    process.exit(1);
  });
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM').catch((error) => {
    logger.error({ err: error }, 'Shutdown failed');
    process.exit(1);
  });
});

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});
