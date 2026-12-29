import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';

const secret = 'local-only-dummy-webhook-secret';
const payload = Buffer.from(JSON.stringify({
  providerCallId: 'synthetic-call-001',
  status: 'completed',
  durationSeconds: 30,
}));

function sign(raw, key) {
  return `sha256=${createHmac('sha256', key).update(raw).digest('hex')}`;
}

function verify(raw, signature, key) {
  if (!signature || !key) return false;

  const expected = createHmac('sha256', key).update(raw).digest('hex');
  const received = signature.replace(/^sha256=/, '');

  if (!/^[a-f0-9]{64}$/i.test(received)) return false;

  const expectedBuffer = Buffer.from(expected, 'hex');
  const receivedBuffer = Buffer.from(received, 'hex');

  return expectedBuffer.length === receivedBuffer.length &&
    timingSafeEqual(expectedBuffer, receivedBuffer);
}

const signature = sign(payload, secret);

assert.equal(verify(payload, signature, secret), true);
console.log('PASS: valid signed payload');

assert.equal(verify(payload, 'sha256=0000', secret), false);
console.log('PASS: invalid signature rejected');

assert.equal(verify(Buffer.from(payload.toString() + ' '), signature, secret), false);
console.log('PASS: modified payload rejected');

assert.equal(verify(payload, signature, 'wrong-dummy-secret'), false);
console.log('PASS: incorrect secret rejected');

assert.equal(verify(payload, signature, ''), false);
console.log('PASS: missing secret rejected');

console.log('HMAC synthetic test passed. No HTTP request or real call was made.');
