export interface CapturedSubscriptionPayment {
  id: string
  amountPaise: number
  currency: string
  capturedAtSeconds: number
}

export function parseCapturedSubscriptionPayment(value: unknown): CapturedSubscriptionPayment | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const payment = value as Record<string, unknown>
  if (typeof payment.id !== 'string' || !payment.id
    || payment.status !== 'captured'
    || typeof payment.amount !== 'number'
    || !Number.isSafeInteger(payment.amount)
    || payment.amount <= 0
    || payment.currency !== 'INR'
    || typeof payment.created_at !== 'number'
    || !Number.isSafeInteger(payment.created_at)
    || payment.created_at <= 0) {
    return null
  }
  return {
    id: payment.id,
    amountPaise: payment.amount,
    currency: payment.currency,
    capturedAtSeconds: payment.created_at,
  }
}
