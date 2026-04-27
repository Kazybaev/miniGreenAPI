import whatsappWeb from 'whatsapp-web.js';
import QRCode from 'qrcode';
import { clearSessionDir, ensureSessionDir } from './session.js';
import MessageStore from './messageStore.js';

const { Client, LocalAuth } = whatsappWeb;

const LEGACY_PERSONAL_SUFFIX = '@s.whatsapp.net';
const API_PERSONAL_SUFFIX = '@c.us';
const GROUP_SUFFIX = '@g.us';
const LID_SUFFIX = '@lid';

function toIsoTimestamp(timestamp) {
  if (!timestamp) {
    return new Date().toISOString();
  }

  const numericValue = Number(timestamp);

  return new Date(numericValue * 1000).toISOString();
}

function extractPhone(userId) {
  let serializedId = '';

  if (typeof userId === 'string') {
    serializedId = userId;
  } else if (userId?._serialized) {
    serializedId = userId._serialized;
  } else if (userId?.user || userId?.server) {
    serializedId = `${userId?.user || ''}@${userId?.server || ''}`;
  }

  if (!serializedId) {
    return null;
  }

  return serializedId.split('@')[0].split(':')[0] || null;
}

function isPhoneJid(chatId) {
  return chatId.endsWith(API_PERSONAL_SUFFIX) || chatId.endsWith(LEGACY_PERSONAL_SUFFIX);
}

function uniqueValues(values) {
  return [...new Set(values.filter(Boolean))];
}

function getMessageId(message) {
  return message?.id?._serialized || message?.id?.id || null;
}

function buildLastError(message, statusCode = null) {
  return {
    statusCode,
    message: String(message || 'Unknown WhatsApp error')
  };
}

export function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

export function phoneToChatId(phone) {
  const normalizedPhone = normalizePhone(phone);
  return normalizedPhone ? `${normalizedPhone}${API_PERSONAL_SUFFIX}` : '';
}

export function normalizeExternalChatId(chatId) {
  const normalized = String(chatId || '').trim();

  if (!normalized) {
    return '';
  }

  if (!normalized.includes('@')) {
    return phoneToChatId(normalized);
  }

  if (normalized.endsWith(LEGACY_PERSONAL_SUFFIX)) {
    return normalized.replace(LEGACY_PERSONAL_SUFFIX, API_PERSONAL_SUFFIX);
  }

  return normalized;
}

export function toExternalChatId(chatId) {
  if (!chatId) {
    return '';
  }

  if (chatId.endsWith(LEGACY_PERSONAL_SUFFIX)) {
    return chatId.replace(LEGACY_PERSONAL_SUFFIX, API_PERSONAL_SUFFIX);
  }

  return chatId;
}

function isSupportedChatId(chatId) {
  return (
    chatId.endsWith(API_PERSONAL_SUFFIX) ||
    chatId.endsWith(GROUP_SUFFIX) ||
    chatId.endsWith(LID_SUFFIX)
  );
}

export default class WhatsAppClient {
  constructor({ config, io, logger, messageStore, webhookService }) {
    this.config = config;
    this.io = io;
    this.logger = logger;
    this.messageStore = messageStore instanceof MessageStore ? messageStore : new MessageStore();
    this.webhookService = webhookService;
    this.client = null;
    this.currentQr = null;
    this.startPromise = null;
    this.reconnectTimer = null;
    this.reconnectDelayMs = 3000;
    this.clientPhoneCache = new Map();
    this.state = {
      status: 'disconnected',
      phone: null,
      lastConnection: null,
      lastError: null
    };
  }

  getState() {
    return { ...this.state };
  }

  getQrCode() {
    return {
      qr: this.currentQr?.dataUrl || null,
      status: this.currentQr ? 'qr' : this.state.status
    };
  }

  emitStatus() {
    this.io.emit('status:update', this.getState());
  }

  emitQr() {
    this.io.emit('qr:update', {
      qr: this.currentQr?.dataUrl || null,
      status: this.currentQr ? 'qr' : this.state.status
    });
  }

  updateState(status, extra = {}) {
    this.state = {
      ...this.state,
      ...extra,
      status
    };
    this.emitStatus();
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  cacheClientPhone(identifier, phone) {
    const normalizedIdentifier = normalizeExternalChatId(identifier);
    const normalizedPhone = normalizePhone(phone);

    if (!normalizedIdentifier || !normalizedPhone) {
      return;
    }

    this.clientPhoneCache.set(normalizedIdentifier, normalizedPhone);
  }

  getCachedClientPhone(...identifiers) {
    for (const identifier of identifiers) {
      const normalizedIdentifier = normalizeExternalChatId(identifier);
      if (!normalizedIdentifier) {
        continue;
      }

      const cachedPhone = this.clientPhoneCache.get(normalizedIdentifier);
      if (cachedPhone) {
        return cachedPhone;
      }

      if (isPhoneJid(normalizedIdentifier)) {
        const directPhone = normalizePhone(extractPhone(normalizedIdentifier));
        if (directPhone) {
          this.cacheClientPhone(normalizedIdentifier, directPhone);
          return directPhone;
        }
      }
    }

    return null;
  }

  async resolveClientPhone(client, ...identifiers) {
    const normalizedIdentifiers = uniqueValues(
      identifiers.map((identifier) => normalizeExternalChatId(identifier))
    );

    const cachedPhone = this.getCachedClientPhone(...normalizedIdentifiers);
    if (cachedPhone) {
      return cachedPhone;
    }

    const lidIds = normalizedIdentifiers.filter((identifier) => identifier.endsWith(LID_SUFFIX));
    if (!lidIds.length || typeof client?.getContactLidAndPhone !== 'function') {
      return null;
    }

    try {
      const mappings = await client.getContactLidAndPhone(lidIds);

      for (const mapping of mappings || []) {
        const lid = normalizeExternalChatId(mapping?.lid);
        const phoneJid = normalizeExternalChatId(mapping?.pn);
        const resolvedPhone = normalizePhone(extractPhone(phoneJid));

        if (lid && resolvedPhone) {
          this.cacheClientPhone(lid, resolvedPhone);
        }

        if (phoneJid && resolvedPhone) {
          this.cacheClientPhone(phoneJid, resolvedPhone);
        }
      }
    } catch (error) {
      this.logger.warn(
        {
          identifiers: lidIds,
          error: error?.message || String(error)
        },
        'Failed to resolve WhatsApp lid to phone number'
      );
    }

    return this.getCachedClientPhone(...normalizedIdentifiers);
  }

  scheduleReconnect(delayMs = this.reconnectDelayMs) {
    if (this.reconnectTimer) {
      return;
    }

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.init().catch((error) => {
        this.logger.error({ err: error }, 'WhatsApp reconnect failed');
        this.scheduleReconnect();
      });
    }, delayMs);
  }

  async init() {
    if (this.startPromise) {
      return this.startPromise;
    }

    if (this.client) {
      return;
    }

    this.startPromise = this.createClient();

    try {
      await this.startPromise;
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to initialize WhatsApp web client');
      this.updateState('disconnected', {
        lastError: buildLastError(error.message)
      });
      this.scheduleReconnect();
      throw error;
    } finally {
      this.startPromise = null;
    }
  }

  async createClient() {
    await ensureSessionDir(this.config.sessionDir);
    this.updateState('connecting', { lastError: null });

    const client = new Client({
      authStrategy: new LocalAuth({
        clientId: 'mini-green-api',
        dataPath: this.config.sessionDir
      }),
      authTimeoutMs: 60000,
      takeoverOnConflict: true,
      takeoverTimeoutMs: 0,
      qrMaxRetries: 0,
      deviceName: 'Mini Green API',
      browserName: 'Chrome',
      puppeteer: {
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
      }
    });

    this.client = client;
    this.bindClientEvents(client);
    await client.initialize();
  }

  bindClientEvents(client) {
    client.on('qr', async (qr) => {
      if (client !== this.client) {
        return;
      }

      try {
        const qrDataUrl = await QRCode.toDataURL(qr, {
          margin: 1,
          width: 320
        });

        this.currentQr = {
          raw: qr,
          dataUrl: qrDataUrl
        };

        this.updateState('qr', { lastError: null });
        this.emitQr();
        this.logger.info('WhatsApp QR generated');
      } catch (error) {
        this.logger.error({ err: error }, 'Failed to render WhatsApp QR code');
      }
    });

    client.on('authenticated', () => {
      if (client !== this.client) {
        return;
      }

      this.logger.info('WhatsApp session authenticated');
      if (!this.currentQr) {
        this.updateState('connecting', { lastError: null });
      }
    });

    client.on('ready', () => {
      if (client !== this.client) {
        return;
      }

      this.currentQr = null;
      this.emitQr();
      this.updateState('connected', {
        phone: extractPhone(client.info?.wid),
        lastConnection: new Date().toISOString(),
        lastError: null
      });
      this.logger.info({ phone: this.state.phone }, 'WhatsApp client connected');
    });

    client.on('change_state', (waState) => {
      if (client !== this.client) {
        return;
      }

      this.logger.info({ waState }, 'WhatsApp client state changed');

      if (waState === 'OPENING' || waState === 'PAIRING' || waState === 'TIMEOUT') {
        if (!this.currentQr) {
          this.updateState('connecting');
        }
      } else if (
        waState === 'UNPAIRED' ||
        waState === 'UNPAIRED_IDLE' ||
        waState === 'CONFLICT' ||
        waState === 'DEPRECATED_VERSION' ||
        waState === 'PROXYBLOCK' ||
        waState === 'SMB_TOS_BLOCK' ||
        waState === 'TOS_BLOCK'
      ) {
        this.updateState('connecting');
      }
    });

    client.on('auth_failure', async (message) => {
      if (client !== this.client) {
        return;
      }

      this.logger.warn({ message }, 'WhatsApp authentication failure');
      this.currentQr = null;
      this.emitQr();
      this.client = null;
      this.updateState('disconnected', {
        phone: null,
        lastError: buildLastError(message)
      });

      await this.destroyClient(client);
      await clearSessionDir(this.config.sessionDir);
      this.scheduleReconnect(1000);
    });

    client.on('disconnected', async (reason) => {
      if (client !== this.client) {
        return;
      }

      const reasonMessage =
        typeof reason === 'string' ? reason : reason?.message || 'WhatsApp client disconnected';

      this.logger.warn({ reason: reasonMessage }, 'WhatsApp client disconnected');
      this.currentQr = null;
      this.emitQr();
      this.client = null;
      this.updateState('disconnected', {
        phone: null,
        lastError: buildLastError(reasonMessage)
      });

      await this.destroyClient(client);
      this.scheduleReconnect();
    });

    client.on('message', async (message) => {
      try {
        await this.processIncomingMessage(client, message);
      } catch (error) {
        this.logger.error({ err: error }, 'Failed to handle WhatsApp messages');
      }
    });
  }

  async processIncomingMessage(client, message) {
    if (client !== this.client || !message || message.fromMe || message.isStatus) {
      return;
    }

    const messageId = getMessageId(message);
    const processedKey = messageId || `${message.from}:${message.timestamp}:${message.body}`;

    if (!processedKey || this.messageStore.hasProcessedMessage(processedKey)) {
      return;
    }

    this.messageStore.markProcessedMessage(processedKey);

    const chatId = normalizeExternalChatId(message.from);
    if (!chatId || !isSupportedChatId(chatId)) {
      this.logger.warn(
        {
          rawFrom: message.from,
          normalizedChatId: chatId,
          messageId,
          type: message.type
        },
        'Skipping unsupported incoming WhatsApp chat id'
      );
      return;
    }

    const fromId = normalizeExternalChatId(message.author || message.from);
    const clientPhone =
      (await this.resolveClientPhone(client, fromId, chatId)) ||
      (isPhoneJid(fromId) ? normalizePhone(extractPhone(fromId)) : null) ||
      (isPhoneJid(chatId) ? normalizePhone(extractPhone(chatId)) : null) ||
      null;
    const payload = {
      id: messageId || processedKey,
      chatId,
      from: fromId,
      clientPhone,
      text: String(message.body || ''),
      timestamp: toIsoTimestamp(message.timestamp),
      fromMe: false
    };

    this.messageStore.storeIncomingMessage(payload);
    this.messageStore.storeMessageContent({
      chatId,
      id: payload.id,
      message: message.rawData || { body: payload.text }
    });

    this.logger.info(
      {
        clientPhone: payload.clientPhone,
        messageId: payload.id
      },
      'Incoming WhatsApp message'
    );

    this.io.emit('message:new', payload);

    await this.webhookService.sendMessageReceived({
      event: 'message.received',
      chatId: payload.chatId,
      from: payload.from,
      clientPhone: payload.clientPhone,
      text: payload.text,
      messageId: payload.id,
      timestamp: payload.timestamp
    });
  }

  async sendMessage({ chatId, message }) {
    if (!this.client || this.state.status !== 'connected') {
      throw new Error('WhatsApp client is not connected');
    }

    const normalizedChatId = normalizeExternalChatId(chatId);
    const response = await this.client.sendMessage(normalizedChatId, message);
    const messageId = getMessageId(response);
    const clientPhone =
      (await this.resolveClientPhone(this.client, normalizedChatId)) ||
      (isPhoneJid(normalizedChatId) ? normalizePhone(extractPhone(normalizedChatId)) : null) ||
      null;

    if (messageId) {
      this.messageStore.storeMessageContent({
        chatId: normalizedChatId,
        id: messageId,
        message: response?.rawData || { body: message }
      });
    }

    this.logger.info(
      {
        clientPhone,
        messageId
      },
      'Outgoing WhatsApp message sent'
    );

    return {
      success: true,
      messageId,
      chatId: normalizedChatId
    };
  }

  async restart() {
    this.clearReconnectTimer();
    this.currentQr = null;
    this.emitQr();
    this.updateState('connecting', { lastError: null });
    await this.releaseCurrentClient();
    await this.init();
    return this.getState();
  }

  async logout() {
    this.clearReconnectTimer();
    this.currentQr = null;
    this.emitQr();
    await this.releaseCurrentClient({ logout: true, clearSession: true });
    this.updateState('disconnected', { phone: null, lastError: null });
    await this.init();
    return this.getState();
  }

  async shutdown() {
    this.clearReconnectTimer();
    await this.releaseCurrentClient();
  }

  async releaseCurrentClient({ logout = false, clearSession = false } = {}) {
    const currentClient = this.client;
    this.client = null;

    await this.destroyClient(currentClient, { logout });

    if (clearSession) {
      await clearSessionDir(this.config.sessionDir);
    }
  }

  async destroyClient(client, { logout = false } = {}) {
    if (!client) {
      return;
    }

    if (logout) {
      try {
        await client.logout();
      } catch (error) {
        this.logger.warn({ err: error }, 'WhatsApp logout failed, clearing session locally');
      }
    }

    try {
      await client.destroy();
    } catch (error) {
      this.logger.warn({ err: error }, 'Failed to destroy WhatsApp web client cleanly');
    }
  }
}
