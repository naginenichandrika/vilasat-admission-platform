import { randomUUID } from 'node:crypto'
import { config } from '../config.js'
import {
  IntegrationUnavailableError,
  type DeliveryStatus,
  type OutboundMessage,
  type SendResult,
  type WhatsAppProvider,
} from './types.js'

class MockWhatsAppProvider implements WhatsAppProvider {
  name = 'mock'
  live = false

  private record(message: OutboundMessage): SendResult {
    return {
      providerMessageId: `mock-wa-${randomUUID()}`,
      status: 'sent',
      mock: true,
    }
  }

  async sendText(message: OutboundMessage): Promise<SendResult> {
    return this.record(message)
  }

  async sendTemplate(message: OutboundMessage): Promise<SendResult> {
    return this.record(message)
  }

  async sendMedia(message: OutboundMessage): Promise<SendResult> {
    return this.record(message)
  }

  async getDeliveryStatus(): Promise<DeliveryStatus> {
    return { status: 'delivered', detail: 'Mock adapter reports delivery locally only.' }
  }
}

interface MetaResponse {
  messages?: Array<{ id?: string }>
  error?: { message?: string }
}

class MetaCloudWhatsAppProvider implements WhatsAppProvider {
  name = 'meta_cloud'
  live = true

  constructor(
    private readonly token: string,
    private readonly phoneNumberId: string,
    private readonly version: string,
  ) {}

  private async post(payload: Record<string, unknown>): Promise<SendResult> {
    const response = await fetch(`https://graph.facebook.com/${this.version}/${this.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
      signal: AbortSignal.timeout(15_000),
    })
    const result = await response.json() as MetaResponse
    const id = result.messages?.[0]?.id
    if (!response.ok || !id) {
      throw new IntegrationUnavailableError(
        `WhatsApp Cloud API rejected the message: ${result.error?.message ?? `HTTP ${response.status}`}`,
      )
    }
    return { providerMessageId: id, status: 'sent', mock: false }
  }

  async sendText(message: OutboundMessage): Promise<SendResult> {
    return this.post({
      to: message.to,
      type: 'text',
      text: { preview_url: false, body: message.body ?? '' },
    })
  }

  async sendTemplate(message: OutboundMessage): Promise<SendResult> {
    return this.post({
      to: message.to,
      type: 'template',
      template: {
        name: message.templateName,
        language: { code: message.language ?? 'en' },
        components: (message.variables?.length ?? 0) > 0
          ? [{ type: 'body', parameters: message.variables!.map((value) => ({ type: 'text', text: value })) }]
          : undefined,
      },
    })
  }

  async sendMedia(message: OutboundMessage): Promise<SendResult> {
    const kind = message.mediaKind ?? 'image'
    return this.post({
      to: message.to,
      type: kind,
      [kind]: { link: message.mediaUrl, caption: message.body },
    })
  }

  async getDeliveryStatus(providerMessageId: string): Promise<DeliveryStatus> {
    // Cloud API delivery state arrives through webhooks; polling is not exposed.
    return { status: 'unknown', detail: `Status for ${providerMessageId} is updated by webhook events.` }
  }
}

export function getWhatsAppProvider(): WhatsAppProvider {
  if (config.WHATSAPP_PROVIDER === 'mock') return new MockWhatsAppProvider()
  if (config.WHATSAPP_PROVIDER === 'disabled') {
    throw new IntegrationUnavailableError('WhatsApp delivery is disabled by configuration.')
  }
  if (!config.WHATSAPP_ACCESS_TOKEN || !config.WHATSAPP_PHONE_NUMBER_ID) {
    throw new IntegrationUnavailableError(
      'WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required for live WhatsApp delivery.',
    )
  }
  return new MetaCloudWhatsAppProvider(
    config.WHATSAPP_ACCESS_TOKEN,
    config.WHATSAPP_PHONE_NUMBER_ID,
    config.WHATSAPP_API_VERSION,
  )
}

export { MockWhatsAppProvider }
