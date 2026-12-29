import assert from 'node:assert/strict'
import test from 'node:test'
import { csvEscape, toCsv } from './csv.js'

test('csvEscape quotes values, escapes quotes and preserves phone numbers', () => {
  assert.equal(csvEscape('Ananya "Anu" Rao'), '"Ananya ""Anu"" Rao"')
  assert.equal(csvEscape(null), '""')
  assert.equal(csvEscape(undefined), '""')
  assert.equal(csvEscape('+91 98765 00000'), '"+91 98765 00000"')
  assert.equal(csvEscape('=SUM(A1:A2)'), '"\'=SUM(A1:A2)"')
  assert.equal(csvEscape('@cmd'), '"\'@cmd"')
})

test('toCsv writes a header row, CRLF line endings and rows', () => {
  const csv = toCsv(['name', 'phone'], [['Ananya Rao', '+91 98765 00000'], ['Ravi, Kumar', '']])
  assert.equal(csv, '"name","phone"\r\n"Ananya Rao","+91 98765 00000"\r\n"Ravi, Kumar",""\r\n')
})
