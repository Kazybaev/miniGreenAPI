import { Router } from 'express';
import { normalizeExternalChatId, phoneToChatId } from '../whatsapp/client.js';

export default function createApiRouter({ whatsappClient, messageStore }) {
  const router = Router();

  router.get('/status', (_req, res) => {
    res.json(whatsappClient.getState());
  });

  router.get('/qr', (_req, res) => {
    const qrPayload = whatsappClient.getQrCode();

    if (!qrPayload.qr) {
      return res.status(404).json({
        qr: null,
        status: whatsappClient.getState().status,
        error: 'QR code is not available right now'
      });
    }

    return res.json(qrPayload);
  });

  router.post('/send-message', async (req, res) => {
    const chatIdCandidate = req.body.chatId || phoneToChatId(req.body.phone);
    const chatId = normalizeExternalChatId(chatIdCandidate);
    const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';

    if (!chatId) {
      return res.status(400).json({
        success: false,
        error: 'chatId or phone is required'
      });
    }

    if (!message) {
      return res.status(400).json({
        success: false,
        error: 'message is required'
      });
    }

    const result = await whatsappClient.sendMessage({ chatId, message });
    return res.json(result);
  });

  router.get('/messages', (_req, res) => {
    res.json(messageStore.getMessages());
  });

  router.post('/logout', async (_req, res) => {
    const state = await whatsappClient.logout();
    res.json({
      success: true,
      status: state.status
    });
  });

  router.post('/restart', async (_req, res) => {
    const state = await whatsappClient.restart();
    res.json({
      success: true,
      status: state.status
    });
  });

  return router;
}
