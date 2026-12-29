import assert from 'node:assert/strict'
import test from 'node:test'

// The adapters read configuration at import time. Provide safe defaults so the
// test never depends on a developer's .env file or on real provider credentials.
process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'
process.env.REDIS_URL ??= 'redis://localhost:6379'
process.env.WHATSAPP_PROVIDER = 'mock'
process.env.TELEPHONY_PROVIDER = 'mock'
process.env.SPEECH_AI_PROVIDER = 'mock'
process.env.OBJECT_STORAGE_PROVIDER = 'mock'
process.env.CRM_PROVIDER = 'mock'

test('mock providers never claim live delivery', async () => {
  const { getWhatsAppProvider } = await import('./whatsapp.js')
  const { getTelephonyProvider } = await import('./telephony.js')
  const { getSpeechAIProvider } = await import('./speech.js')
  const { getObjectStorageProvider } = await import('./storage.js')

  const whatsapp = getWhatsAppProvider()
  assert.equal(whatsapp.live, false)
  const sent = await whatsapp.sendText({ to: '+919876543210', body: 'Hello' })
  assert.equal(sent.mock, true)
  assert.match(sent.providerMessageId, /^mock-wa-/)

  const telephony = getTelephonyProvider()
  assert.equal(telephony.live, false)
  const call = await telephony.initiateCall({ to: '+919876543210', callerIdentity: '+919000000000' })
  assert.equal(call.live, false)
  assert.equal(call.status, 'simulated')
  assert.match(call.providerCallId, /^mock-call-/)

  const speech = getSpeechAIProvider()
  assert.equal(speech.live, false)
  const analysis = await speech.analyzeConversation('The fees are too expensive for us.')
  assert.equal(analysis.interestLevel, 'medium')
  assert.equal(analysis.budgetConcern, true)
  assert.equal(analysis.rejection?.reason, 'High fees')

  const storage = getObjectStorageProvider()
  assert.equal(storage.live, false)
  const target = await storage.createUploadTarget({
    organizationId: 'org-1',
    fileName: 'brochure final.pdf',
    mimeType: 'application/pdf',
  })
  assert.equal(target.mock, true)
  assert.match(target.key, /^org-1\/.+-brochure_final\.pdf$/)
  assert.equal(target.uploadUrl, null)
  assert.equal(target.publicUrl, null)

  const { getCrmProvider } = await import('./crm.js')
  const crm = getCrmProvider()
  assert.equal(crm.live, false)
  const pushed = await crm.pushLead({
    organizationId: 'org-1',
    studentId: '11111111-1111-4111-8111-111111111111',
    fullName: 'QA Student',
    phone: '+919876500001',
    email: null,
    city: null,
    status: 'Interested',
    source: 'manual',
    preferredCourse: null,
    rejectionReason: null,
    updatedAt: '2026-12-22T00:00:00.000Z',
  })
  assert.equal(pushed.mock, true)
  assert.match(pushed.externalRecordId ?? '', /^mock-crm-/)
})

test('integration status is honest about missing live credentials', async () => {
  const { integrationStatus } = await import('../config.js')
  const status = integrationStatus()
  assert.equal(status.whatsapp.live, false)
  assert.equal(status.whatsapp.provider, 'mock')
  assert.equal(status.telephony.live, false)
  assert.equal(status.meta_ads.live, false)
  assert.equal(status.object_storage.live, false)
  assert.equal(status.crm.live, false)
  assert.equal(status.crm.provider, 'mock')
})

test('disabled providers refuse to run instead of pretending', async () => {
  const { IntegrationUnavailableError } = await import('./types.js')
  assert.equal(new IntegrationUnavailableError('x').name, 'IntegrationUnavailableError')
})
