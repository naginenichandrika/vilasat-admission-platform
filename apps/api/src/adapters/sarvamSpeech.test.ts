import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import { SarvamSpeechAIProvider } from './speech.js'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

test('Sarvam adapter uses the current STT model and returns the transcript', async () => {
  let capturedModel = ''
  let capturedLanguage = ''
  globalThis.fetch = (async (_url, init) => {
    const form = init?.body as FormData
    capturedModel = String(form.get('model'))
    capturedLanguage = String(form.get('language_code'))
    return new Response(JSON.stringify({ transcript: 'Hello there', language_code: 'en-IN' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  const provider = new SarvamSpeechAIProvider('test-key', 'https://api.sarvam.test')
  const result = await provider.transcribeAudio(Buffer.from('RIFF'), 'en-IN')

  assert.equal(capturedModel, 'saaras:v3')
  assert.equal(capturedLanguage, 'en-IN')
  assert.deepEqual(result, { text: 'Hello there', mock: false })
})

test('Sarvam adapter requests a supported TTS voice and decodes base64 audio', async () => {
  let capturedBody: Record<string, unknown> = {}
  const encoded = Buffer.from('RIFF-test-audio').toString('base64')
  globalThis.fetch = (async (_url, init) => {
    capturedBody = JSON.parse(String(init?.body))
    return new Response(JSON.stringify({ request_id: 'req-1', audios: [encoded] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  const provider = new SarvamSpeechAIProvider('test-key', 'https://api.sarvam.test')
  const result = await provider.generateSpeech('Hello', 'en-IN')

  assert.equal(capturedBody.model, 'bulbul:v3')
  assert.equal(capturedBody.speaker, 'priya')
  assert.equal(capturedBody.target_language_code, 'en-IN')
  assert.equal(result.mock, false)
  assert.equal(result.audio.toString(), 'RIFF-test-audio')
})
