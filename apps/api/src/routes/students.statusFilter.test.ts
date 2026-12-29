import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeStudentStatusFilter } from './students.js'

test('student status filter maps UI labels onto stored statuses and special filters', () => {
  assert.equal(normalizeStudentStatusFilter('all'), 'all')
  assert.equal(normalizeStudentStatusFilter(''), 'all')
  assert.equal(normalizeStudentStatusFilter('Follow-up'), 'Callback requested')
  assert.equal(normalizeStudentStatusFilter('Not Answered'), '__not_answered__')
  assert.equal(normalizeStudentStatusFilter('Not Interested'), 'Not interested')
  assert.equal(normalizeStudentStatusFilter('Interested'), 'Interested')
  assert.equal(normalizeStudentStatusFilter('New'), 'New')
})
