import { config } from '../config.js'
import { summarizeRejection } from '../services/consent.js'
import {
  IntegrationUnavailableError,
  NotImplementedByProviderError,
  type ConversationAnalysis,
  type SpeechAIProvider,
} from './types.js'

const TIMELINE_PATTERNS = [/next year/i, /this year/i, /within (\w+)/i, /after (12th|intermediate|graduation)/i]

function buildAnalysis(transcript: string): ConversationAnalysis {
  const text = transcript.trim()
  const rejection = summarizeRejection(text)
  const highInterest = /(very interested|definitely|please send|want to join|keen)/i.test(text)
  const lowInterest = /(not interested|no longer|already admitted|not looking)/i.test(text)
  const interestLevel = lowInterest ? 'low' : highInterest ? 'high' : text ? 'medium' : null
  const timeline = TIMELINE_PATTERNS.map((pattern) => pattern.exec(text)?.[0]).find(Boolean) ?? null
  const summary = text
    ? text.split(/(?<=[.!?])\s+/).slice(0, 3).join(' ').slice(0, 500)
    : 'No conversation content was provided.'
  return {
    summary,
    interestLevel,
    budgetConcern: /(fee|cost|expensive|budget|afford)/i.test(text) ? true : null,
    admissionTimeline: timeline,
    followUpRecommendation: interestLevel === 'high'
      ? 'Send requested programme, fee and hostel information and schedule a counsellor call.'
      : interestLevel === 'low'
        ? 'Do not schedule further outreach unless the student re-engages.'
        : 'Confirm college and course preference on the next follow-up.',
    rejection,
  }
}

class MockSpeechAIProvider implements SpeechAIProvider {
  name = 'mock'
  live = false

  async transcribeAudio(): Promise<{ text: string; mock: boolean }> {
    return { text: '', mock: true }
  }

  async generateSpeech(): Promise<{ audio: Buffer; mock: boolean }> {
    return { audio: Buffer.alloc(0), mock: true }
  }

  async analyzeConversation(transcript: string): Promise<ConversationAnalysis> {
    return buildAnalysis(transcript)
  }
}

class SarvamSpeechAIProvider implements SpeechAIProvider {
  name = 'sarvam'
  live = true

  constructor(private readonly apiKey: string, private readonly baseUrl: string) {}

  async transcribeAudio(audio: Buffer, language = 'te-IN'): Promise<{ text: string; mock: boolean }> {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(audio)]), 'recording.wav')
    form.append('model', 'saarika:v2')
    form.append('language_code', language)
    const response = await fetch(`${this.baseUrl}/speech-to-text`, {
      method: 'POST',
      headers: { 'api-subscription-key': this.apiKey },
      body: form,
      signal: AbortSignal.timeout(60_000),
    })
    const result = await response.json() as { transcript?: string; detail?: string }
    if (!response.ok || typeof result.transcript !== 'string') {
      throw new IntegrationUnavailableError(`Sarvam transcription failed: ${result.detail ?? `HTTP ${response.status}`}`)
    }
    return { text: result.transcript, mock: false }
  }

  async generateSpeech(text: string, language: string): Promise<{ audio: Buffer; mock: boolean }> {
    const response = await fetch(`${this.baseUrl}/text-to-speech`, {
      method: 'POST',
      headers: {
        'api-subscription-key': this.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, target_language_code: language, speaker: 'meera' }),
      signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok) {
      throw new IntegrationUnavailableError(`Sarvam text-to-speech failed with HTTP ${response.status}.`)
    }
    return { audio: Buffer.from(await response.arrayBuffer()), mock: false }
  }

  async analyzeConversation(): Promise<ConversationAnalysis> {
    // The conversation-analysis contract is ready, but Sarvam's recommend
    // endpoint must be verified against the customer's account before use.
    throw new NotImplementedByProviderError('sarvam', 'analyzeConversation')
  }
}

export function getSpeechAIProvider(): SpeechAIProvider {
  if (config.SPEECH_AI_PROVIDER === 'mock') return new MockSpeechAIProvider()
  if (config.SPEECH_AI_PROVIDER === 'disabled') {
    throw new IntegrationUnavailableError('Speech AI is disabled by configuration.')
  }
  if (!config.SPEECH_AI_API_KEY) {
    throw new IntegrationUnavailableError('SPEECH_AI_API_KEY is required for Sarvam integration.')
  }
  return new SarvamSpeechAIProvider(config.SPEECH_AI_API_KEY, config.SPEECH_AI_BASE_URL)
}

export { MockSpeechAIProvider, buildAnalysis }
