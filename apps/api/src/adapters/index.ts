import { integrationStatus } from '../config.js'
import { getCrmProvider } from './crm.js'
import { getObjectStorageProvider } from './storage.js'
import { getSpeechAIProvider } from './speech.js'
import { getTelephonyProvider } from './telephony.js'
import { getWhatsAppProvider } from './whatsapp.js'

export function adapterStatuses() {
  return integrationStatus()
}

export function tryGetWhatsAppProvider() {
  try {
    return { provider: getWhatsAppProvider(), error: null as string | null }
  } catch (error) {
    return { provider: null, error: error instanceof Error ? error.message : 'WhatsApp provider is unavailable.' }
  }
}

export function tryGetTelephonyProvider() {
  try {
    return { provider: getTelephonyProvider(), error: null as string | null }
  } catch (error) {
    return { provider: null, error: error instanceof Error ? error.message : 'Telephony provider is unavailable.' }
  }
}

export function tryGetSpeechProvider() {
  try {
    return { provider: getSpeechAIProvider(), error: null as string | null }
  } catch (error) {
    return { provider: null, error: error instanceof Error ? error.message : 'Speech AI provider is unavailable.' }
  }
}

export function tryGetStorageProvider() {
  try {
    return { provider: getObjectStorageProvider(), error: null as string | null }
  } catch (error) {
    return { provider: null, error: error instanceof Error ? error.message : 'Object storage provider is unavailable.' }
  }
}

export function tryGetCrmProvider() {
  try {
    return { provider: getCrmProvider(), error: null as string | null }
  } catch (error) {
    return { provider: null, error: error instanceof Error ? error.message : 'CRM provider is unavailable.' }
  }
}

export * from './types.js'
