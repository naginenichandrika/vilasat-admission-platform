import { getZonedParts, parseTimeToMinutes } from './workingHours.js'

export interface RetryPolicy {
  maxAttempts: number
  /** Minutes between attempts: [attempt1→2, attempt2→3, ...]. */
  intervalsMinutes: number[]
  callingWindowStart: string
  callingWindowEnd: string
  timezone: string
}

export interface RetryDecision {
  done: boolean
  /** Populated when another attempt is allowed. */
  nextAttemptAt?: Date
  status: 'retry_scheduled' | 'unresolved'
  reason: string
}

export function decideRetry(
  attemptsSoFar: number,
  now: Date,
  policy: RetryPolicy,
): RetryDecision {
  if (!Number.isInteger(attemptsSoFar) || attemptsSoFar < 0) {
    throw new Error('Attempt count must be a non-negative integer.')
  }
  if (policy.maxAttempts < 1) throw new Error('maxAttempts must be at least 1.')

  if (attemptsSoFar >= policy.maxAttempts) {
    return {
      done: true,
      status: 'unresolved',
      reason: `Maximum of ${policy.maxAttempts} attempts reached. Lead preserved as unresolved.`,
    }
  }

  const interval = policy.intervalsMinutes[attemptsSoFar - 1]
    ?? policy.intervalsMinutes[policy.intervalsMinutes.length - 1]
    ?? 60
  const candidate = new Date(now.getTime() + interval * 60_000)
  const nextAttemptAt = moveIntoCallingWindow(candidate, policy)
  return {
    done: false,
    status: 'retry_scheduled',
    nextAttemptAt,
    reason: `Retry ${attemptsSoFar + 1} of ${policy.maxAttempts} scheduled after ${interval} minutes.`,
  }
}

/**
 * Moves a timestamp forward until it falls inside the calling window. Uses the
 * real timezone, so it stays correct across DST changes. Bounded to 3 days;
 * a window that can never be reached is rejected rather than looping forever.
 */
export function moveIntoCallingWindow(candidate: Date, policy: Pick<RetryPolicy, 'callingWindowStart' | 'callingWindowEnd' | 'timezone'>): Date {
  const start = parseTimeToMinutes(policy.callingWindowStart)
  const end = parseTimeToMinutes(policy.callingWindowEnd)
  let cursor = new Date(candidate)
  for (let guard = 0; guard < 288; guard += 1) {
    const local = getZonedParts(cursor, policy.timezone)
    const inWindow = start <= end
      ? local.minutes >= start && local.minutes < end
      : local.minutes >= start || local.minutes < end
    if (inWindow) return cursor
    cursor = new Date(cursor.getTime() + 10 * 60_000)
  }
  throw new Error('The configured calling window can never be reached.')
}

export function isAttemptAnswered(outcome: string): boolean {
  return !['no_answer', 'missed', 'no conversation', 'busy', 'failed'].includes(outcome.trim().toLowerCase())
}
