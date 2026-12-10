import assert from 'node:assert/strict'
import test from 'node:test'
import {
  evaluateWorkingHours,
  getZonedParts,
  isAccessAllowed,
  parseTimeToMinutes,
  type WorkSchedule,
} from './workingHours.js'

const schedule: WorkSchedule = {
  timezone: 'Asia/Kolkata',
  workingDays: [1, 2, 3, 4, 5],
  startTime: '09:00',
  endTime: '18:00',
}

// 2026-01-05 is a Monday. 04:30 UTC is 10:00 IST.
const mondayMorning = new Date('2026-01-05T04:30:00Z')

test('parses 24-hour times and rejects invalid values', () => {
  assert.equal(parseTimeToMinutes('09:15'), 555)
  assert.equal(parseTimeToMinutes('9:15'), 555)
  assert.throws(() => parseTimeToMinutes('24:00'))
  assert.throws(() => parseTimeToMinutes('noon'))
})

test('converts instants into the schedule timezone', () => {
  const parts = getZonedParts(mondayMorning, 'Asia/Kolkata')
  assert.equal(parts.date, '2026-01-05')
  assert.equal(parts.weekday, 1)
  assert.equal(parts.hour, 10)
  assert.equal(parts.minute, 0)
})

test('allows a weekday inside working hours', () => {
  const result = evaluateWorkingHours(mondayMorning, schedule)
  assert.deepEqual(
    { allowed: result.allowed, reason: result.reason, localTime: result.localTime },
    { allowed: true, reason: 'within_hours', localTime: '10:00' },
  )
})

test('blocks weekends and times outside the window', () => {
  // 2026-01-04 is a Sunday.
  assert.equal(evaluateWorkingHours(new Date('2026-01-04T04:30:00Z'), schedule).reason, 'outside_hours')
  // 2026-01-05 08:30 IST.
  assert.equal(evaluateWorkingHours(new Date('2026-01-05T03:00:00Z'), schedule).reason, 'outside_hours')
})

test('blocks the configured break but not the edges of the day', () => {
  const withBreak: WorkSchedule = { ...schedule, breakStart: '13:00', breakEnd: '14:00' }
  assert.equal(evaluateWorkingHours(new Date('2026-01-05T07:30:00Z'), withBreak).reason, 'break')
  assert.equal(evaluateWorkingHours(new Date('2026-01-05T06:30:00Z'), withBreak).allowed, true)
  assert.equal(evaluateWorkingHours(new Date('2026-01-05T12:30:00Z'), withBreak).allowed, false)
})

test('honours holidays, leave and custom hours for the local date', () => {
  const holiday = evaluateWorkingHours(mondayMorning, schedule, [
    { date: '2026-01-05', kind: 'holiday' },
  ])
  assert.equal(holiday.reason, 'holiday')
  const leave = evaluateWorkingHours(mondayMorning, schedule, [
    { date: '2026-01-05', kind: 'leave' },
  ])
  assert.equal(leave.reason, 'leave')
  const custom = evaluateWorkingHours(mondayMorning, schedule, [
    { date: '2026-01-05', kind: 'custom_hours', startTime: '11:00', endTime: '13:00' },
  ])
  assert.equal(custom.reason, 'outside_hours')
  const insideCustom = evaluateWorkingHours(new Date('2026-01-05T05:30:00Z'), schedule, [
    { date: '2026-01-05', kind: 'custom_hours', startTime: '11:00', endTime: '13:00' },
  ])
  assert.equal(insideCustom.allowed, true)
})

test('supports overnight windows', () => {
  const overnight: WorkSchedule = {
    timezone: 'Asia/Kolkata',
    workingDays: [1],
    startTime: '22:00',
    endTime: '02:00',
  }
  // 23:30 IST.
  assert.equal(evaluateWorkingHours(new Date('2026-01-05T18:00:00Z'), overnight).allowed, true)
  // 01:30 IST on Tuesday, still inside the Monday window.
  assert.equal(evaluateWorkingHours(new Date('2026-01-05T20:00:00Z'), overnight).allowed, true)
  // 03:00 IST on Tuesday, after the window.
  assert.equal(evaluateWorkingHours(new Date('2026-01-05T21:30:00Z'), overnight).allowed, false)
})

test('applies the outside-hours policy by HTTP method', () => {
  const outside = evaluateWorkingHours(new Date('2026-01-05T14:30:00Z'), schedule)
  assert.equal(outside.allowed, false)
  assert.equal(isAccessAllowed(outside, 'full_access', 'POST').allowed, true)
  assert.equal(isAccessAllowed(outside, 'read_only', 'GET').allowed, true)
  assert.equal(isAccessAllowed(outside, 'read_only', 'POST').allowed, false)
  assert.equal(isAccessAllowed(outside, 'restricted', 'GET').allowed, false)
  assert.equal(isAccessAllowed(outside, 'restricted', 'GET').message?.includes('restricted'), true)
})
