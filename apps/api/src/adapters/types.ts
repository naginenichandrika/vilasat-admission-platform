export class IntegrationUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IntegrationUnavailableError'
  }
}

export class NotImplementedByProviderError extends IntegrationUnavailableError {
  constructor(provider: string, operation: string) {
    super(`${provider} does not have a verified "${operation}" implementation yet. Configure and test it before enabling live traffic.`)
    this.name = 'NotImplementedByProviderError'
  }
}

export interface OutboundMessage {
  to: string
  body?: string
  templateName?: string
  language?: string
  variables?: string[]
  mediaUrl?: string
  mediaKind?: 'image' | 'video' | 'document'
}

export interface SendResult {
  providerMessageId: string
  status: 'sent' | 'queued'
  mock: boolean
}

export interface DeliveryStatus {
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'unknown'
  detail?: string
}

export interface WhatsAppProvider {
  name: string
  live: boolean
  sendText(message: OutboundMessage): Promise<SendResult>
  sendTemplate(message: OutboundMessage): Promise<SendResult>
  sendMedia(message: OutboundMessage): Promise<SendResult>
  getDeliveryStatus(providerMessageId: string): Promise<DeliveryStatus>
}

export interface InitiateCallInput {
  to: string
  callerIdentity: string
  campaignId?: string
  metadata?: Record<string, string>
}

export interface InitiateCallResult {
  providerCallId: string
  status: 'queued' | 'in_progress' | 'simulated'
  live: boolean
}

export interface TelephonyProvider {
  name: string
  live: boolean
  initiateCall(input: InitiateCallInput): Promise<InitiateCallResult>
  getCallStatus(providerCallId: string): Promise<{ status: string; durationSeconds?: number }>
  terminateCall(providerCallId: string): Promise<void>
}

export interface ConversationAnalysis {
  summary: string
  interestLevel: 'low' | 'medium' | 'high' | null
  budgetConcern: boolean | null
  admissionTimeline: string | null
  followUpRecommendation: string | null
  rejection: { reason: string; summary: string } | null
}

export interface SpeechAIProvider {
  name: string
  live: boolean
  transcribeAudio(audio: Buffer, language?: string): Promise<{ text: string; mock: boolean }>
  generateSpeech(text: string, language: string): Promise<{ audio: Buffer; mock: boolean }>
  analyzeConversation(transcript: string): Promise<ConversationAnalysis>
}

export interface CrmLeadPayload {
  organizationId: string
  studentId: string
  fullName: string
  phone: string
  email: string | null
  city: string | null
  status: string
  source: string
  preferredCourse: string | null
  rejectionReason: string | null
  updatedAt: string
}

export interface CrmPushResult {
  externalRecordId: string | null
  mock: boolean
  response: Record<string, unknown>
}

export interface CrmProvider {
  name: string
  live: boolean
  pushLead(payload: CrmLeadPayload): Promise<CrmPushResult>
}

export interface UploadTarget {
  provider: string
  key: string
  uploadUrl: string | null
  publicUrl: string | null
  mock: boolean
}

export interface ObjectStorageProvider {
  name: string
  live: boolean
  createUploadTarget(input: { organizationId: string; fileName: string; mimeType: string }): Promise<UploadTarget>
}
