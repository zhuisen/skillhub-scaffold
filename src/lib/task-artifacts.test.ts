import assert from 'node:assert/strict'

import { taskArtifactsCacheKey } from './task-artifacts'

const processingKey = taskArtifactsCacheKey({
  id: '202607050001',
  status: 'processing',
})
const awaitingKey = taskArtifactsCacheKey({
  id: '202607050001',
  status: 'awaiting_input',
})

assert.notEqual(
  processingKey,
  awaitingKey,
  'artifact cache key must change when a task reaches the human gate',
)
assert.equal(
  awaitingKey,
  '/api/tasks/202607050001/artifacts?taskStatus=awaiting_input',
)
assert.equal(taskArtifactsCacheKey(undefined), null)

process.stdout.write('task-artifacts.test: 3 passed, 0 failed\n')
