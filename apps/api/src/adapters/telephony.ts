import { randomUUID } from 'node:crypto'
import { config } from '../config.js'
import {
  IntegrationUnavailableError,
  NotImplementedByProviderError,
  type InitiateCallInput,
  type InitiateCallResult,
  type TelephonyProvider,
} from './types.js'

class MockTelephonyProvider implements TelephonyProvider {
  name = 'mock'
  live = false

  async initiateCall(input: InitiateCallInput): Promise<InitiateCallResult> {
    return {
      providerCallId: `mock-call-${randomUUID()}`,
      status: 'simulated',
      live: false,
    }
  }

  async getCallStatus() {
    return { status: 'simulated', detail: 'No real call exists.' }
  }

  async terminateCall() {
    // Nothing to terminate in mock mode.
  }
}

interface ExotelResponse {
  Call?: { Sid?: string; Status?: string }
  RestException?: { Message?: string }
}

class ExotelTelephonyProvider implements TelephonyProvider {
  name = 'exotel'
  live = true

  constructor(
    private readonly apiKey: string,
    private readonly apiSecret: string,
    private readonly accountSid: string,
    private readonly subdomain: string,
  ) {}

  private get authorization(): string {
    return `Basic ${Buffer.from(`${this.apiKey}:${this.apiSecret}`).toString('base64')}`
  }

  async initiateCall(input: InitiateCallInput): Promise<InitiateCallResult> {
    // Assumption: Exotel Connect API with a verified caller identity. This must
    // be validated against the customer's Exotel account before live use.
    const body = new URLSearchParams({
      From: input.to,
      To: input.callerIdentity,
      CallerId: input.callerIdentity,
      CallType: 'trans',
    })
    const response = await fetch(
      `https://${this.subdomain}/v1/Accounts/${this.accountSid}/Calls/connect.json`,
      {
        method: 'POST',
        headers: {
          Authorization: this.authorization,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(15_000),
      },
    )
    const result = await response.json() as ExotelResponse
    const sid = result.Call?.Sid
    if (!response.ok || !sid) {
      throw new IntegrationUnavailableError(
        `Exotel rejected the call: ${result.RestException?.Message ?? `HTTP ${response.status}`}`,
      )
    }
    return { providerCallId: sid, status: 'queued', live: true }
  }

  async getCallStatus(providerCallId: string) {
    const response = await fetch(
      `https://${this.subdomain}/v1/Accounts/${this.accountSid}/Calls/${providerCallId}.json`,
      { headers: { Authorization: this.authorization }, signal: AbortSignal.timeout(15_000) },
    )
    const result = await response.json() as ExotelResponse
    if (!response.ok) {
      throw new IntegrationUnavailableError(`Exotel status lookup failed with HTTP ${response.status}.`)
    }
    return { status: result.Call?.Status ?? 'unknown' }
  }

  async terminateCall(): Promise<void> {
    throw new NotImplementedByProviderError('exotel', 'terminateCall')
  }
}

export function getTelephonyProvider(): TelephonyProvider {
  if (config.TELEPHONY_PROVIDER === 'mock') return new MockTelephonyProvider()
  if (config.TELEPHONY_PROVIDER === 'disabled') {
    throw new IntegrationUnavailableError('Outbound telephony is disabled by configuration.')
  }
  if (!config.TELEPHONY_API_KEY || !config.TELEPHONY_API_SECRET
    || !config.TELEPHONY_ACCOUNT_SID || !config.TELEPHONY_SUBDOMAIN) {
    throw new IntegrationUnavailableError(
      'TELEPHONY_API_KEY, TELEPHONY_API_SECRET, TELEPHONY_ACCOUNT_SID and TELEPHONY_SUBDOMAIN are required.',
    )
  }
  return new ExotelTelephonyProvider(
    config.TELEPHONY_API_KEY,
    config.TELEPHONY_API_SECRET,
    config.TELEPHONY_ACCOUNT_SID,
    config.TELEPHONY_SUBDOMAIN,
  )
}

export { MockTelephonyProvider }
