export default class MessageStore {
  constructor({ maxMessages = 50 } = {}) {
    this.maxMessages = maxMessages;
    this.maxProcessedIds = 5000;
    this.maxRawMessages = 1000;
    this.messages = [];
    this.processedMessageIds = new Set();
    this.processedOrder = [];
    this.rawMessages = new Map();
    this.rawMessageOrder = [];
  }

  static buildRawKey(chatId, messageId) {
    return `${chatId || ''}:${messageId || ''}`;
  }

  static buildProcessedKey(message) {
    const remoteJid = message?.key?.remoteJid || '';
    const participant = message?.key?.participant || '';
    const id = message?.key?.id || '';
    return `${remoteJid}:${participant}:${id}`;
  }

  hasProcessedMessage(messageKey) {
    return this.processedMessageIds.has(messageKey);
  }

  markProcessedMessage(messageKey) {
    if (!messageKey || this.processedMessageIds.has(messageKey)) {
      return;
    }

    this.processedMessageIds.add(messageKey);
    this.processedOrder.push(messageKey);

    if (this.processedOrder.length > this.maxProcessedIds) {
      const oldest = this.processedOrder.shift();
      if (oldest) {
        this.processedMessageIds.delete(oldest);
      }
    }
  }

  storeIncomingMessage(message) {
    this.messages.unshift(message);
    this.messages = this.messages.slice(0, this.maxMessages);
  }

  storeMessageContent({ chatId, id, message }) {
    if (!chatId || !id || !message) {
      return;
    }

    const key = MessageStore.buildRawKey(chatId, id);
    this.rawMessages.set(key, message);
    this.rawMessageOrder.push(key);

    if (this.rawMessageOrder.length > this.maxRawMessages) {
      const oldest = this.rawMessageOrder.shift();
      if (oldest) {
        this.rawMessages.delete(oldest);
      }
    }
  }

  getMessageContent(chatId, id) {
    if (!chatId || !id) {
      return undefined;
    }

    return this.rawMessages.get(MessageStore.buildRawKey(chatId, id));
  }

  getMessages() {
    return [...this.messages];
  }

  clear() {
    this.messages = [];
    this.processedMessageIds.clear();
    this.processedOrder = [];
    this.rawMessages.clear();
    this.rawMessageOrder = [];
  }
}
