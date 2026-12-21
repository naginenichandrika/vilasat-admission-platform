import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyHmacSignature(
  raw: Buffer,
  signature: string,
  secret: string,
): boolean {
  if (!signature || !secret) {
    return false;
  }

  const expectedSignature = createHmac('sha256', secret)
    .update(raw)
    .digest('hex');

  const expected = Buffer.from(expectedSignature, 'hex');
  const received = Buffer.from(signature, 'hex');

  if (
    received.length !== expected.length ||
    received.length === 0
  ) {
    return false;
  }

  return timingSafeEqual(expected, received);
}