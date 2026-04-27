export default class WebhookService {
  constructor({ webhookUrl, logger }) {
    this.webhookUrl = webhookUrl;
    this.logger = logger;
  }

  isEnabled() {
    return Boolean(this.webhookUrl);
  }

  static extractClientPhone(payload) {
    if (payload?.clientPhone) {
      return payload.clientPhone;
    }

    const source = String(payload?.from || payload?.chatId || '');
    if (source.endsWith('@lid')) {
      return null;
    }

    const phone = source.split('@')[0].replace(/\D/g, '');
    return phone || null;
  }

  async sendMessageReceived(payload) {
    if (!this.isEnabled()) {
      return false;
    }

    try {
      const response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        this.logger.warn(
          {
            clientPhone: WebhookService.extractClientPhone(payload),
            statusCode: response.status
          },
          'Webhook delivery failed'
        );
        return false;
      }

      return true;
    } catch (error) {
      this.logger.error(
        {
          clientPhone: WebhookService.extractClientPhone(payload),
          webhookUrl: this.webhookUrl,
          error: error?.message || String(error)
        },
        'Webhook request failed'
      );
      return false;
    }
  }
}
