import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { parse, sync } from '../scripts/sync-vla-leaderboard.mjs'

// Minimal isolated fixtures. Nothing here is ever written to data/.
const metrics = ['total', ...['goal', 'spatial', 'l10', 'obj'].flatMap(
  suite => ['obj', 'pos', 'sem', 'task', 'env'].map(axis => suite + '_' + axis)
)].map(id => ({ id, format: 'decimal', higherIsBetter: true }))
const initial = { modelId: 'first', score: 0.32123, details: { goal_obj: 0 } }
const addition = { modelId: 'second', score: 0.804 }

function source(scores = [initial], hash = 'a') {
  const board = { id: 'libero-pro', scores, metrics }
  return {
    sha: hash.repeat(40),
    benchmarks: 'export const OTHER = unrelated(); export const LIBERO_PRO: Benchmark = '
      + JSON.stringify(board) + ';',
    models: `export const MODELS: Record<string, ModelEntry> = {
      first: {id: 'first', name: 'One'},
      second: {id: 'second', name: 'Two'},
      other: unrelated(),
    };`,
  }
}

async function createFixture(t) {
  const tmp = await mkdtemp(join(tmpdir(), 'test-vla-'))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const output = join(tmp, 'vla.json')
  const run = (input, options) => sync({ output, load: async () => input, ...options })
  const raw = () => readFile(output, 'utf8')
  const first = await run(source())
  return { run, raw, first }
}

test('VLA extracts only referenced metadata, then adds models and imports corrected scores', async t => {
  const { run, first } = await createFixture(t)
  assert.deepEqual(Object.keys(first.models), ['first'])
  assert.equal(first.scores[0].score, 0.32123)
  assert.equal(first.scores[0].details.goal_obj, 0)
  assert.equal(first.scores[0].details.obj_env, undefined)
  const updated = await run(source([initial, addition], 'b'))
  assert.equal(updated.scores.length, 2)
  assert.equal(updated.models.second.name, 'Two')
  const corrected = await run(source([{ ...initial, score: 0.312 }, addition], 'c'))
  assert.equal(corrected.scores[0].score, 0.312)
  assert.equal(corrected.scores.length, 2)
  assert.ok(corrected.benchmarkUrl.includes(corrected.sha))
  assert.ok(corrected.modelsUrl.includes(corrected.sha))
})

test('VLA repeat and unrelated commits leave the snapshot byte-identical', async t => {
  const { raw, run, first } = await createFixture(t)
  const before = await raw()
  assert.deepEqual(await run(source()), first)
  const unrelated = source([initial], 'b')
  unrelated.models = unrelated.models.replace('Two', 'Three')
  assert.deepEqual(await run(unrelated), first)
  assert.equal(await raw(), before)
})

test('VLA rejects changed syntax, executable fields, unexpected metrics and out-of-range units', () => {
  const { models, benchmarks } = source()
  for (const [from, to] of [
    ['LIBERO_PRO', 'NEW_SCHEMA'],
    ['"scores"', '"records"'],
    ['0.32123', 'globalThis.__vlaCanary()'],
    ['0.32123', '2.5'],
    ['0.32123', '0.3, score: 0.4'],
    ['"goal_obj":0', '"unknown":0'],
    ['"goal_obj":0', '"goal_obj":50'],
    ['"decimal"', '"percentage"'],
    ['"first"', '"no-metadata"'],
    ['"first"', '"constructor"'],
  ]) assert.throws(() => parse(benchmarks.replace(from, to), models), /needs review/)
  for (const code of [
    '...other',
    '__proto__: {}',
    'name: "redefined"',
    'description: source()',
    'githubUrl: "javascript:void(0)"',
  ]) assert.throws(() => parse(benchmarks, models.replace("name: 'One'", "name: 'One', " + code)),
    /needs review/)
})

test('VLA rejects deletion, network failure, changed protocol and failed merge without partial writes', async t => {
  const { raw, run } = await createFixture(t)
  await run(source([initial, addition], 'b'))
  const before = await raw()
  await assert.rejects(run(source([], 'c')), /empty/)
  await assert.rejects(run(source()), /result removed/)
  await assert.rejects(run(source([{ ...initial, notes: 'Different trials' }, addition])), /protocol/)
  await assert.rejects(run(source([{ ...initial, details: {} }, addition])), /protocol/)
  await assert.rejects(run(source(), { load: async () => { throw new Error('network unavailable') } }),
    /network unavailable/)
  await assert.rejects(run(source(), { sha: 'f'.repeat(40) }), /revision/)
  await assert.rejects(run(source(), { sha: 'main' }), /full commit/)
  await assert.rejects(run(source([{ ...initial, score: 0.88 }, addition], 'd'), {
    validate(next, previous) {
      assert.equal(previous.scores[0].score, initial.score)
      assert.equal(next.scores[0].score, 0.88)
      throw new Error('conflicting local result')
    },
  }), /conflicting local/)
  assert.equal(await raw(), before)
})
