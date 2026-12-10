export interface WorkSchedule {
  timezone: string
  /** ISO weekdays, 1 = Monday ... 7 = Sunday. */
  workingDays: number[]
  /** "HH:MM" in 24h format. */
  startTime: string
  endTime: string
  breakStart?: string | null
  breakEnd?: string | null
}

export type ScheduleExceptionKind = 'holiday' | 'custom_hours' | 'leave'

export interface ScheduleException {
  date: string // YYYY-MM-DD in the schedule timezone
  kind: ScheduleExceptionKind
  startTime?: string | null
  endTime?: string | null
}

export interface ZonedParts {
  date: string
  weekday: number
  minutes: number
  hour: number
  minute: number
}

export interface WorkingHoursResult {
  allowed: boolean
  reason: 'within_hours' | 'outside_hours' | 'holiday' | 'leave' | 'break'
  localDate: string
  localTime: string
}

const WEEKDAY_INDEX: Record<string, number> = {
  Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7,
}

export function parseTimeToMinutes(value: string): number {
  const match = /^(\d{1,2}):(\d{2})/.exec(value)
  if (!match) throw new Error(`Invalid time "${value}". Expected HH:MM.`)
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) throw new Error(`Invalid time "${value}".`)
  return hours * 60 + minutes
}

export function getZonedParts(instant: Date, timezone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  })
  const parts = formatter.formatToParts(instant)
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  const hour = Number(value('hour'))
  const minute = Number(value('minute'))
  const weekday = WEEKDAY_INDEX[value('weekday')] ?? 1
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    weekday,
    hour,
    minute,
    minutes: hour * 60 + minute,
  }
}

function withinWindow(minutes: number, start: number, end: number): boolean {
  // Overnight windows (e.g. 22:00–02:00) wrap past midnight.
  return start <= end
    ? minutes >= start && minutes < end
    : minutes >= start || minutes < end
}

export function evaluateWorkingHours(
  instant: Date,
  schedule: WorkSchedule,
  exceptions: ScheduleException[] = [],
): WorkingHoursResult {
  const local = getZonedParts(instant, schedule.timezone)
  const localTime = `${String(local.hour).padStart(2, '0')}:${String(local.minute).padStart(2, '0')}`
  const exception = exceptions.find((item) => item.date === local.date)

  if (exception?.kind === 'holiday') return { allowed: false, reason: 'holiday', localDate: local.date, localTime }
  if (exception?.kind === 'leave') return { allowed: false, reason: 'leave', localDate: local.date, localTime }

  let start = parseTimeToMinutes(schedule.startTime)
  let end = parseTimeToMinutes(schedule.endTime)
  if (exception?.kind === 'custom_hours' && exception.startTime && exception.endTime) {
    start = parseTimeToMinutes(exception.startTime)
    end = parseTimeToMinutes(exception.endTime)
  } else {
    // An overnight window that is still open after midnight belongs to the
    // previous day's schedule (e.g. Sunday 01:00 inside Saturday 22:00-02:00).
    const effectiveWeekday = end < start && local.minutes < end
      ? (local.weekday === 1 ? 7 : local.weekday - 1)
      : local.weekday
    if (!schedule.workingDays.includes(effectiveWeekday)) {
      return { allowed: false, reason: 'outside_hours', localDate: local.date, localTime }
    }
  }

  if (!withinWindow(local.minutes, start, end)) {
    return { allowed: false, reason: 'outside_hours', localDate: local.date, localTime }
  }

  if (schedule.breakStart && schedule.breakEnd) {
    const breakStart = parseTimeToMinutes(schedule.breakStart)
    const breakEnd = parseTimeToMinutes(schedule.breakEnd)
    if (withinWindow(local.minutes, breakStart, breakEnd)) {
      return { allowed: false, reason: 'break', localDate: local.date, localTime }
    }
  }
  return { allowed: true, reason: 'within_hours', localDate: local.date, localTime }
}

export interface OutsideHoursPolicy {
  policy: 'full_access' | 'read_only' | 'restricted'
}

/**
 * Combines schedule evaluation with the organization policy. Read-only access
 * is blocked for mutating HTTP methods, not for reading.
 */
export function isAccessAllowed(
  result: WorkingHoursResult,
  policy: OutsideHoursPolicy['policy'],
  method: string,
): { allowed: boolean; message?: string } {
  if (result.allowed || policy === 'full_access') return { allowed: true }
  if (policy === 'read_only' && ['GET', 'HEAD', 'OPTIONS'].includes(method)) return { allowed: true }
  return {
    allowed: false,
    message: policy === 'read_only'
      ? 'Your working hours have ended. Read-only access is available until the next working day.'
      : 'Access is restricted outside your working hours. Contact your administrator for an exception.',
  }
}
