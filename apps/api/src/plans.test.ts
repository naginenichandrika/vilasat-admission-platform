import assert from 'node:assert/strict'
import test from 'node:test'
import { plans } from './plans.js'

test('calling plan prices and included minutes match the published packages', () => {
  assert.deepEqual(plans.map(({ id, monthlyPricePaise, includedMinutes, overagePaisePerMinute }) => [
    id,
    monthlyPricePaise,
    includedMinutes,
    overagePaisePerMinute,
  ]), [
    ['pilot', 499_900, 500, 400],
    ['standard', 999_900, 1_500, 350],
    ['professional', 1_999_900, 4_000, 300],
    ['enterprise', null, null, null],
  ])
})
