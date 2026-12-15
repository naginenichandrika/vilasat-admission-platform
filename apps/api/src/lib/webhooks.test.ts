import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyHmacSignature } from './webhooks.js';

const raw = Buffer.from('{"event":"payment.success"}');
const secret = 'test-secret';

function createSignature(payload: Buffer, key: string): string {
  return createHmac('sha256', key)
    .update(payload)
    .digest('hex');
}

test('accepts a valid signature', () => {
  const signature = createSignature(raw, secret);
  assert.equal(verifyHmacSignature(raw, signature, secret), true);
});

test('rejects a wrong signature', () => {
  assert.equal(verifyHmacSignature(raw, 'wrong-signature', secret), false);
});

test('rejects a missing or short signature', () => {
  assert.equal(verifyHmacSignature(raw, '', secret), false);
  assert.equal(verifyHmacSignature(raw, 'abcd', secret), false);
});

test('rejects a different secret', () => {
  const signature = createSignature(raw, secret);
  assert.equal(verifyHmacSignature(raw, signature, 'another-secret'), false);
});