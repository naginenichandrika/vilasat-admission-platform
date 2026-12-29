export interface OutgoingEmail {
  to: string
  subject: string
  text: string
}

export type EmailSender = (message: OutgoingEmail) => Promise<void>

export interface EmailQueueOptions {
  maxAttempts?: number
  retryDelayMs?: number
  sleep?: (milliseconds: number) => Promise<void>
  onFailure?: (message: OutgoingEmail, error: unknown) => void
}

/**
 * Small in-process delivery queue for operational emails. Delivery failures are
 * retried with exponential backoff and never thrown back to the caller so a
 * provider outage cannot break an API request or database transaction.
 */
export class EmailQueue {
  private readonly maxAttempts: number
  private readonly retryDelayMs: number
  private readonly sleep: (milliseconds: number) => Promise<void>
  private readonly onFailure?: (message: OutgoingEmail, error: unknown) => void
  private inFlight = 0
  private failed = 0
  private delivered = 0

  constructor(private readonly sender: EmailSender, options: EmailQueueOptions = {}) {
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 3)
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? 2_000)
    this.sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)))
    this.onFailure = options.onFailure
  }

  get pending(): number {
    return this.inFlight
  }

  get stats(): { delivered: number; failed: number; pending: number } {
    return { delivered: this.delivered, failed: this.failed, pending: this.inFlight }
  }

  async enqueue(message: OutgoingEmail): Promise<boolean> {
    this.inFlight += 1
    try {
      for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
        try {
          await this.sender(message)
          this.delivered += 1
          return true
        } catch (error) {
          if (attempt === this.maxAttempts) {
            this.failed += 1
            this.onFailure?.(message, error)
            return false
          }
          await this.sleep(this.retryDelayMs * 2 ** (attempt - 1))
        }
      }
      return false
    } finally {
      this.inFlight -= 1
    }
  }
}
