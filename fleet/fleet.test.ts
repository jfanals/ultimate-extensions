import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ordered, rowState, STARTING_MS, STOPPING_MS, startEnv } from './model.ts'
import type { Row } from './model.ts'

const row = (name: string, current = false): Row => ({
  name,
  root: `/src/${name}`,
  current,
  state: 'running',
})

test("a row's state: running or stopped, starting after Start and stopping after Stop, for a while", () => {
  assert.equal(rowState(true, undefined, 0), 'running')
  assert.equal(rowState(false, undefined, 0), 'stopped')
  assert.equal(rowState(false, 1000, 1000 + STARTING_MS - 1), 'starting')
  assert.equal(rowState(false, 1000, 1000 + STARTING_MS), 'stopped')
  assert.equal(rowState(true, undefined, 1000 + STOPPING_MS - 1, 1000), 'stopping')
  assert.equal(rowState(true, undefined, 1000 + STOPPING_MS, 1000), 'running')
})

test('the current project comes first, then by name', () => {
  assert.deepEqual(
    ordered([row('car'), row('ultimate', true), row('my-app')]).map((item) => item.name),
    ['ultimate', 'car', 'my-app'],
  )
})

test("a started project does not inherit this instance's home or port", () => {
  assert.deepEqual(
    startEnv({ PATH: '/bin', ULTIMATE_HOME: '/h', ULTIMATE_PORT: '1', ULTIMATE_PROJECT: '/p' }),
    { PATH: '/bin' },
  )
})
