export default class WebhookService {
  constructor({ webhookUrl, logger }) {
    this.webhookUrl = webhookUrl;
    this.logger = logger;
  }

  isEnabled() {
    return Boolean(this.webhookUrl);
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
        const responseBody = await response.text().catch(() => '');
        this.logger.warn(
          {
            statusCode: response.status,
            responseBody
          },
          'Webhook delivery failed'
        );
        return false;
      }

      return true;
    } catch (error) {
      this.logger.error({ err: error, webhookUrl: this.webhookUrl }, 'Webhook request failed');
      return false;
    }
  }
}
