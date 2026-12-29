import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { build, inputs } from '../scripts/build-libero-pro.mjs'
import { sync } from '../scripts/sync-vla-leaderboard.mjs'

const fast = 'RL-LIBERO-Fast'
const originalIds = ['pi0.5', 'openvla', 'x-vla', 'pi0', 'molmoact', 'aspire', 'rats']
const registry = row => row.sources.some(s => s.label === 'VLA Leaderboard')
const sparFast = row => row.modelId === 'spar-9b' && row.checkpoint === fast

test('all seven audited imports retain published rates, provenance and metadata', () => {
  const data = inputs()
  const before = structuredClone(data)
  const board = build(data)
  assert.deepEqual(data, before)
  assert.deepEqual(build(data), board)
  assert.equal(board.benchmark, 'libero-pro')
  assert.equal(board.unit, 'percent')
  assert.equal(board.upstream.sha, data.snapshot.sha)
  assert.equal(new Set(board.results.map(row => row.key)).size, board.results.length)
  for (const row of board.results) {
    assert.ok(row.sources.length > 0 && row.sources.every(s => s.url.startsWith('https://')))
    assert.ok(Object.hasOwn(board.protocols, row.protocol))
  }
  for (const modelId of originalIds) {
    const raw = data.snapshot.scores.find(s => s.modelId === modelId)
    const meta = data.snapshot.models[modelId]
    const row = board.results.find(r => r.modelId === modelId && registry(r))
    assert.ok(raw && row, modelId)
    assert.equal(row.name, meta.name)
    assert.equal(row.organization, meta.organization)
    assert.equal(row.links.paper, 'https://arxiv.org/abs/' + meta.paper.arxivId)
    assert.equal(row.params, meta.modelSize?.toUpperCase())
    assert.ok(row.sources.some(s => s.url === data.snapshot.benchmarkUrl))
    assert.ok(Math.abs((row.originalAverage ?? row.average) - raw.score * 100) < 1e-12)
    for (const [key, rate] of Object.entries(raw.details ?? {})) {
      assert.ok(Math.abs(row.details[key] - rate * 100) < 1e-12, modelId + '/' + key)
    }
  }
})

test('the four SPAR results carry Table 3 evidence and never borrow LIBERO samples', async () => {
  const { results, protocols } = build(inputs())
  const rows = results.filter(r => r.modelId === 'spar-9b' && r.protocol === 'macro-1510')
  for (const [checkpoint, mode, average] of [
    [fast, 'Fast (0-CoT)', 80.25],
    ['RL-LIBERO-Think', 'Think', 78.11],
    ['Co-SFT', 'Think', 73.95],
    ['Co-SFT', 'Fast (0-CoT)', 68.86],
  ]) {
    const matching = rows.filter(row => row.checkpoint === checkpoint && row.mode === mode)
    assert.equal(matching.length, 1)
    const [row] = matching
    assert.equal(row.average, average)
    assert.equal(row.type, 'RUA')
    assert.equal(row.params, '9B')
    assert.equal(row.interface, 'json')
    assert.equal(row.ruaId, 'spar-9b-rl-libero-fast')
    for (const field of ['samples', 'trace', 'replay', 'states']) assert.ok(!(field in row))
    const paper = row.sources.find(s => s.label === 'Original Paper')
    assert.equal(paper.paper, 'https://arxiv.org/abs/2612.22941')
    assert.equal(paper.version, 'v1')
    assert.equal(paper.verifiedVersion, 'v2')
    assert.equal(paper.table, 'Table 3')
    assert.equal(paper.resultType, 'Paper Reported')
    if (checkpoint === 'Co-SFT') assert.deepEqual(row.splits, {})
  }
  const p = protocols['macro-1510']
  assert.ok(p.verified && p.excluded.includes('none') && p.excluded.includes('env'))
  assert.equal(p.aggregation, 'macro')
  assert.equal(p.episodes, 1510)
  assert.deepEqual(p.splits, { language: 400, object: 370, swap: 380, task: 360 })
  const csv = await readFile('data/libero/results/spar-9b-rl-libero-fast.csv', 'utf8')
  const samples = csv.trim().split(/\r?\n/).slice(1)
  assert.equal(samples.length, 2000)
  assert.equal(samples.filter(s => s.endsWith(',1')).length, 1978)
})

test('Rehearse uses one identity, precise counts and two distinct evaluation protocols', async () => {
  const board = build(inputs())
  const rows = board.results.filter(r => r.modelId === 'rehearse-4b')
  assert.equal(rows.length, 2)
  for (const r of rows) {
    assert.equal(r.type, 'RUA')
    assert.equal(r.interface, 'json')
    assert.equal(r.params, '4B')
    assert.equal(r.ruaId, 'rehearse-4b')
    assert.equal(r.sources[0].resultType, 'Independent Run')
    assert.ok(r.sources[0].url.endsWith('/docs/REHEARSE_EVAL.md'))
    assert.ok(board.protocols[r.protocol].verified)
    assert.ok(board.protocols[r.protocol].excluded.includes('env'))
  }
  const full = rows.find(r => r.protocol === 'pear-8000')
  const subset = rows.find(r => r.protocol === 'task-swap-800')
  assert.equal(full.average, 50.0375)
  assert.equal(full.total, 4003)
  assert.deepEqual(full.successes, { language: 1731, object: 1502, swap: 391, task: 379 })
  assert.deepEqual(full.splits, { language: 86.55, object: 75.1, swap: 19.55, task: 18.95 })
  assert.equal(full.details.spatial_sem, 89.4)
  assert.equal(full.details.l10_task, 5.4)
  assert.equal(subset.total, 150)
  assert.equal(subset.average, 18.75)
  assert.deepEqual(subset.successes, { swap: 78, task: 72 })
  assert.deepEqual(subset.splits, { swap: 19.5, task: 18 })
  for (const [axis, counts] of Object.entries(subset.suiteSuccesses)) {
    for (const [suite, n] of Object.entries(counts)) {
      const extra = full.suiteSuccesses[axis][suite] - n
      assert.ok(extra >= 0 && extra <= 400)
    }
  }
  const run = board.liberoComparisons['rehearse-4b']
  assert.equal(run.episodes + board.protocols[full.protocol].episodes, 10000)
  assert.equal(run.independentTotal, 1730)
  assert.equal(run.replayTotal, 1743)
  assert.equal(100 * (run.independentTotal - run.replayTotal) / run.episodes, -0.65)
  const csv = await readFile('data/libero/results/rehearse-4b.csv', 'utf8')
  const samples = csv.trim().split(/\r?\n/).slice(1)
  for (const [suite, key] of Object.entries({ spatial: 'spatial', object: 'obj', goal: 'goal', long: 'l10' })) {
    const rows = samples.filter(s => s.startsWith(suite + '-'))
    assert.equal(rows.length, run.episodesPerSuite)
    assert.equal(rows.filter(s => s.endsWith(',1')).length, run.replay[key])
  }
})

test('partial or inconsistent independent runs cannot generate scores', () => {
  for (const mutate of [
    r => { delete r.suiteSuccesses.swap },
    r => { delete r.suiteSuccesses.swap.goal },
    r => { r.suiteSuccesses.task.obj = 501 },
    r => { r.suiteSuccesses.task.l10 = 1.5 },
    r => { r.protocol = 'macro-1510' },
    r => { r.average = 50.04 },
  ]) {
    const data = inputs()
    mutate(data.local.results.find(r => r.modelId === 'rehearse-4b' && r.protocol === 'pear-8000'))
    assert.throws(() => build(data), undefined, String(mutate))
  }
})

test('different coverage, trial counts and evidence levels remain distinct', () => {
  const { results, protocols } = build(inputs())
  const imported = id => results.find(r => registry(r) && r.modelId === id)
  for (const id of ['pi0.5', 'openvla', 'pi0', 'x-vla', 'molmoact']) {
    const row = imported(id)
    const includesEnv = ['pi0.5', 'openvla', 'pi0'].includes(id)
    assert.equal(row.type, 'VLA')
    assert.equal(row.protocol, includesEnv ? 'legacy-env' : 'legacy')
    assert.equal(protocols[row.protocol].verified, false)
    assert.equal(Object.keys(row.details).length, includesEnv ? 20 : 16)
    assert.equal(Object.hasOwn(row.details, 'goal_env'), includesEnv)
    assert.deepEqual(row.splits, {})
  }
  for (const [id, episodes] of [['aspire', 3000], ['rats', 600]]) {
    const row = imported(id)
    assert.equal(row.type, 'RUA')
    assert.equal(row.interface, 'code')
    assert.equal(protocols[row.protocol].episodes, episodes)
    assert.ok(protocols[row.protocol].verified)
    assert.equal(Object.keys(row.details).length, 6)
    assert.ok(row.sources.some(s => s.resultType === 'Paper Reported'))
  }
  assert.deepEqual(imported('aspire').splits, { swap: 77, task: 67 })
  assert.equal(imported('rats').average, 43.8)
  assert.ok(results.some(r => r.modelId === 'pi0.5' && r.protocol === 'pear-suites'))
})

test('the same model can have separate checkpoints, modes and protocols', () => {
  const data = inputs()
  const row = data.local.results.find(sparFast)
  row.splits = { task: 82 }
  const size = build(data).results.length
  for (const change of [{ checkpoint: 'alternate' }, { mode: 'alternate' }, { protocol: 'unverified' }]) {
    data.local.results.push({ ...row, ...change })
  }
  assert.equal(build(data).results.length, size + 3)
  data.local.results.push({ ...row, splits: { task: row.splits.task + 1 } })
  assert.throws(() => build(data), /splits.task/)
})

test('a future VLA SPAR duplicate merges sources and a disagreement keeps the last good snapshot', async t => {
  const data = inputs()
  // Still simulate the first SPAR submission if the live registry has added one since this test was written.
  data.snapshot.scores = data.snapshot.scores.filter(s => originalIds.includes(s.modelId))
  data.snapshot.models = Object.fromEntries(originalIds.map(id => [id, data.snapshot.models[id]]))
  const before = structuredClone(data.local)
  const previous = build(data)
  const dir = await mkdtemp(join(tmpdir(), 'spar-merge-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const output = join(dir, 'snapshot.json')
  await writeFile(output, JSON.stringify(data.snapshot))
  const id = 'spar-9b-rl-libero-fast'
  const models = { ...data.snapshot.models, [id]: { id, name: 'SPAR-9B' } }
  const metrics = ['total', ...['goal', 'spatial', 'l10', 'obj'].flatMap(
    suite => ['obj', 'pos', 'sem', 'task', 'env'].map(axis => suite + '_' + axis)
  )].map(id => ({ id, format: 'decimal', higherIsBetter: true }))
  const validate = snapshot => build({ ...data, snapshot })
  function run(score) {
    const duplicate = { modelId: id, score, checkpoint: fast, mode: 'Fast (0-CoT)', protocol: 'macro-1510' }
    const board = { id: 'libero-pro', scores: [...data.snapshot.scores, duplicate], metrics }
    return sync({ output, validate, load: async () => ({
      sha: (score === 0.8025 ? 'e' : 'f').repeat(40),
      models: 'export const MODELS = ' + JSON.stringify(models),
      benchmarks: 'export const LIBERO_PRO = ' + JSON.stringify(board),
    }) })
  }
  const merged = validate(await run(0.8025))
  assert.equal(merged.results.length, previous.results.length)
  const match = merged.results.filter(sparFast)
  assert.equal(match.length, 1)
  assert.ok(registry(match[0]))
  assert.equal(match[0].average, 80.25)
  assert.equal(match[0].sources[0].label, 'Original Paper')
  const good = await readFile(output, 'utf8')
  for (const score of [0.81, 0.78]) {
    await assert.rejects(run(score), error => {
      assert.match(error.message, /Score conflict/)
      assert.match(error.message, /80\.25/)
      assert.match(error.message, /Original Paper/)
      assert.match(error.message, /VLA Leaderboard/)
      return true
    })
  }
  assert.equal(await readFile(output, 'utf8'), good)
  assert.deepEqual(data.local, before)
})

test('unreviewed additions preserve small differences, actual zeros and missing fields', () => {
  const data = inputs()
  const id = 'test-only-model'
  data.snapshot.models[id] = { id, name: 'VLA in name only' }
  for (const [mode, score] of [['a', 0.500001], ['b', 0.500002], ['c', 1e-9]]) {
    data.snapshot.scores.push({ modelId: id, mode, score, details: { goal_obj: 0 } })
  }
  const { results, protocols } = build(data)
  const rows = results.filter(r => r.modelId === id)
  assert.deepEqual(rows.map(r => r.average).sort((a, b) => b - a), [50.0002, 50.0001, 1e-7])
  for (const row of rows) {
    assert.equal(row.type, 'Unknown')
    assert.equal(row.interface, undefined)
    assert.equal(protocols[row.protocol].verified, false)
    assert.equal(row.details.goal_obj, 0)
    assert.equal(row.details.goal_pos, undefined)
    assert.equal(row.splits.swap, undefined)
  }
})

test('invalid units, rates, identities, sources and protocol evidence stop the build', () => {
  for (const mutate of [
    d => { d.snapshot.scores.length = 0 },
    d => { d.snapshot.unit = 'percent' },
    d => { d.snapshot.scores[0].score = 53 },
    d => { d.local.results[0].average = NaN },
    d => { d.local.results[0].splits = { swap: -1 } },
    d => { d.local.results[0].splits = { none: 99 } },
    d => { d.local.results[0].source = 'missing' },
    d => { d.local.results[0].protocol = 'missing' },
    d => { d.config.protocols['macro-1510'].episodes = 1511 },
    d => { d.config.sources.spar.url = 'javascript:void(0)' },
    d => { d.local.models['spar-9b'].ruaId = 'unregistered' },
    d => { d.snapshot.scores.find(s => s.modelId === 'rats').score = 0.5 },
    d => { d.snapshot.scores.find(s => s.modelId === 'aspire').details = { obj_pos: 0.12 } },
  ]) {
    const data = inputs()
    mutate(data)
    assert.throws(() => build(data), undefined, String(mutate))
  }
})

test('two unverified protocols for one model retain both identities without a rank', () => {
  const data = inputs()
  const id = 'test-only-id'
  data.snapshot.models[id] = { id, name: 'Test' }
  for (const protocol of ['one', 'two']) {
    data.snapshot.scores.push({ modelId: id, protocol, score: 0.74 })
  }
  const board = build(data)
  const rows = board.results.filter(r => r.modelId === id)
  assert.deepEqual(rows.map(r => r.reportedProtocol).sort(), ['one', 'two'])
  assert.ok(rows.every(r => !board.protocols[r.protocol].verified))
  assert.notEqual(rows[0].key, rows[1].key)
})

test('a new checkpoint cannot self-assign a verified local protocol', () => {
  const data = inputs()
  const id = 'spar-9b'
  data.snapshot.models[id] = { id, name: 'SPAR-9B' }
  data.snapshot.scores.push({ modelId: id, score: 0.9, checkpoint: 'unverified', mode: 'Think',
    protocol: 'macro-1510' })
  assert.throws(() => build(data))
})

test('source names must reference real citations', () => {
  const data = inputs()
  data.local.results[0].source = 'toString'
  assert.throws(() => build(data))
})

test('an extra mode cannot inherit an unrelated paper result or perturbation rates', () => {
  const data = inputs()
  data.snapshot.scores.push({ modelId: 'aspire', score: 0.72, mode: 'new inference method' })
  assert.throws(() => build(data))
})

test('ambiguous identities require review and stale manual corrections cannot override a changed score', () => {
  const data = inputs()
  const id = 'test-only-id'
  const meta = { id, name: 'SPAR-9B' }
  const score = { modelId: id, score: 0.8025 }
  data.snapshot.models[id] = meta
  data.snapshot.scores.push(score)
  assert.throws(() => build(data), /duplicate/i)
  meta.name = 'unrelated name'
  meta.paper = { arxivId: '2612.22941' }
  assert.throws(() => build(data), /duplicate/i)
  delete meta.paper
  data.overrides.corrections.push({ modelId: id, expected: 80.25, average: 75,
    reason: 'test correction', url: 'https://example.org/test' })
  const adjusted = build(data).results.find(row => row.modelId === id)
  assert.equal(adjusted.originalAverage, 80.25)
  assert.equal(adjusted.average, 75)
  assert.ok(registry(adjusted))
  score.score = 0.70
  assert.throws(() => build(data), /Stale correction/)
})
