export type CommunicationChannel = 'call' | 'whatsapp' | 'email' | 'sms'

export interface ConsentState {
  /** Explicit opt-in recorded on the student record. */
  consent: boolean
  /** Current consent row per channel, when present. */
  channelConsent?: 'opted_in' | 'opted_out'
  /** Explicit opt-out always wins, even if an import set consent=true. */
  optedOut?: boolean
  preferences?: Record<string, unknown>
}

export interface ConsentDecision {
  allowed: boolean
  reason: 'allowed' | 'no_consent' | 'opted_out' | 'channel_disabled'
}

export function canContact(channel: CommunicationChannel, state: ConsentState): ConsentDecision {
  if (state.optedOut || state.channelConsent === 'opted_out') {
    return { allowed: false, reason: 'opted_out' }
  }
  if (state.preferences?.[channel] === false) {
    return { allowed: false, reason: 'channel_disabled' }
  }
  if (state.channelConsent === 'opted_in') {
    return { allowed: true, reason: 'allowed' }
  }
  return state.consent
    ? { allowed: true, reason: 'allowed' }
    : { allowed: false, reason: 'no_consent' }
}

export function normalizePhone(value: string): string {
  return value.replace(/[^0-9]/g, '').slice(-10)
}

const REJECTION_KEYWORDS: Array<{ reason: string; patterns: RegExp[] }> = [
  { reason: 'High fees', patterns: [/fee/i, /expensive/i, /costly/i, /afford/i, /budget/i] },
  { reason: 'Location concerns', patterns: [/far/i, /distance/i, /near(er)? home/i, /location/i, /hostel/i] },
  { reason: 'Already admitted elsewhere', patterns: [/already (admitted|joined|enrolled)/i, /another college/i] },
  { reason: 'Parent disagreement', patterns: [/parent/i, /father/i, /mother/i, /family/i] },
  { reason: 'Different college preference', patterns: [/prefer .*college/i, /different college/i] },
  { reason: 'Different course preference', patterns: [/different course/i, /other course/i, /branch/i] },
  { reason: 'Not eligible', patterns: [/eligib/i, /marks/i, /percentage/i] },
  { reason: 'Admission timing', patterns: [/next year/i, /timing/i, /late/i] },
  { reason: 'No longer interested', patterns: [/not interested/i, /no longer/i] },
]

/**
 * Deterministic stand-in for AI rejection summarisation. Returns null when the
 * transcript does not establish a reason, so a reason is never invented.
 */
export function summarizeRejection(transcript: string): { reason: string; summary: string } | null {
  const text = transcript.trim()
  if (!text) return null
  const matched = REJECTION_KEYWORDS
    .map((entry) => ({ entry, score: entry.patterns.filter((pattern) => pattern.test(text)).length }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)[0]
  if (!matched) return null
  const sentences = text.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 280)
  return { reason: matched.entry.reason, summary: sentences }
}
