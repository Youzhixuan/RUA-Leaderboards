// Join the two registries with paper annotations and independent evaluations offline.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { sync } from './sync-vla-leaderboard.mjs'

const dir = 'data/libero-pro/'
const read = (file) => JSON.parse(readFileSync(dir + file, 'utf8'))
export const inputs = () => ({
  snapshot: read('upstream/vla-leaderboard.json'),
  local: read('local/results.json'),
  overrides: read('local/overrides.json'),
  config: read('sources.json'),
  agents: read('../libero/agents.json'),
})
const safeId = /^[a-z0-9][a-z0-9._-]*$/i
const text = (s) => typeof s === 'string' && s.trim().length > 0
const url = (u) => assert(text(u) && new URL(u).protocol === 'https:', 'Unsafe source URL: ' + u)
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')
const axes = ['language', 'object', 'swap', 'task']
const suiteIds = ['spatial', 'obj', 'goal', 'l10']

function suiteTotal(counts, perSuite) {
  assert(Number.isInteger(perSuite) && perSuite > 0)
  assert.deepEqual(Object.keys(counts).sort(), [...suiteIds].sort(), 'Missing or unknown suite')
  let total = 0
  for (const n of Object.values(counts)) {
    assert(Number.isInteger(n) && n >= 0 && n <= perSuite, 'Invalid suite success count')
    total += n
  }
  return total
}

// Counts are the sole input for balanced, four-suite runs. Keep full precision until rendering.
function fromCounts(row, protocol) {
  const keys = { language: 'sem', object: 'obj', swap: 'pos', task: 'task' }
  assert(protocol?.verified && protocol.aggregation === 'macro' && protocol.splits)
  assert.equal(new Set(Object.values(protocol.splits)).size, 1, 'Unequal split sizes')
  assert.deepEqual(Object.keys(row.suiteSuccesses).sort(), Object.keys(protocol.splits).sort())
  assert(!('average' in row || 'splits' in row || 'details' in row), 'Conflicting rate inputs')
  const splits = {}
  const details = {}
  const successes = {}
  let total = 0
  for (const [axis, episodes] of Object.entries(protocol.splits)) {
    const counts = row.suiteSuccesses[axis]
    const perSuite = episodes / suiteIds.length
    successes[axis] = suiteTotal(counts, perSuite)
    total += successes[axis]
    splits[axis] = (100 * successes[axis]) / episodes
    for (const suite of suiteIds) details[suite + '_' + keys[axis]] = (100 * counts[suite]) / perSuite
  }
  return { ...row, average: (100 * total) / protocol.episodes, splits, details, successes, total }
}

function percent(value, unit) {
  assert(
    ['fraction', 'percent'].includes(unit) &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= (unit === 'fraction' ? 1 : 100),
    'Invalid success rate or unit: ' + value,
  )
  if (unit === 'percent') return value
  // Shift the decimal point, including for exponential notation, without rounding to display precision.
  const [mantissa, exp = 0] = String(value).split('e')
  return Number(mantissa + 'e' + (Number(exp) + 2))
}

const mapRates = (rates, unit) =>
  Object.fromEntries(Object.entries(rates ?? {}).map(([key, value]) => [key, percent(value, unit)]))

function materializeModel(id, meta, agents) {
  const agent = agents.find((a) => a.id === meta.ruaId)
  if (meta.ruaId) assert(agent, 'Unknown RUA identity: ' + meta.ruaId)
  // A link to the original LIBERO dataset/weights does not apply to other checkpoints.
  const { dataset, model, ...shared } = agent?.links ?? {}
  return {
    id,
    name: meta.name,
    family: meta.family,
    organization: meta.organization,
    params: meta.params ?? agent?.params,
    type: meta.type ?? 'Unknown',
    interface: meta.interface ?? agent?.interface,
    ruaId: agent?.id,
    links: { ...shared, ...meta.links },
  }
}

function upstreamModel(m, patch) {
  const paper = m.paper?.arxivId ? 'https://arxiv.org/abs/' + m.paper.arxivId : m.paper?.url
  const { family, name, organization, modelSize, githubUrl, websiteUrl, huggingfaceUrl } = m
  return {
    name,
    organization,
    family,
    params: modelSize?.toUpperCase(),
    type: patch.type,
    interface: patch.interface,
    ruaId: patch.ruaId,
    links: { paper, code: githubUrl, project_page: websiteUrl, model: huggingfaceUrl, ...patch.links },
  }
}

export function build({ snapshot, local, config, overrides, agents }) {
  assert.equal(config.benchmark, 'libero-pro')
  assert(snapshot.unit === 'fraction' && snapshot.scores.length && /^[a-f0-9]{40}$/.test(snapshot.sha))
  assert(Number.isFinite(Date.parse(snapshot.syncedAt)))
  url(snapshot.benchmarkUrl)
  url(snapshot.modelsUrl)
  const { protocols, sources } = config
  for (const [id, p] of Object.entries(protocols)) {
    assert(safeId.test(id) && text(p.title) && text(p.description) && typeof p.verified === 'boolean')
    if (p.verified) {
      url(p.url)
      assert(text(p.aggregation))
      if (p.splits)
        assert.equal(
          Object.values(p.splits).reduce((a, b) => a + b, 0),
          p.episodes,
        )
    }
  }
  for (const source of Object.values(sources)) {
    url(source.url)
    if (source.paper) url(source.paper)
    if (source.verifiedUrl) url(source.verifiedUrl)
    assert(text(source.label) && text(source.resultType))
  }
  const registry = {
    label: 'VLA Leaderboard',
    url: snapshot.benchmarkUrl,
    resultType: 'Registry Reported',
  }
  const rows = new Map()
  const byId = new Map()
  for (const [id, meta] of Object.entries(snapshot.models)) {
    byId.set(id, materializeModel(id, upstreamModel(meta, overrides.models[id] ?? {}), agents))
  }
  for (const [id, meta] of Object.entries(local.models)) {
    byId.set(id, materializeModel(id, meta, agents))
  }
  function add(row, refs, unit) {
    const model = byId.get(row.modelId)
    assert(model && safeId.test(model.id) && text(model.name), 'Missing model ' + row.modelId)
    assert(['RUA', 'VLA', 'Unknown'].includes(model.type))
    assert(!model.interface || ['code', 'json', 'mcp'].includes(model.interface))
    for (const link of [...Object.values(model.links), row.checkpointUrl, row.splitSource])
      if (link) url(link)
    assert(
      refs.every((r) => r && text(r.url)) && Object.hasOwn(protocols, row.protocol),
      'Missing source or protocol for ' + model.id,
    )
    for (const s of [
      row.mode,
      row.checkpoint,
      row.notes,
      model.params,
      model.organization,
      model.family,
    ])
      assert(s == null || text(s), 'Invalid metadata for ' + model.id)
    const key = JSON.stringify([
      config.benchmark,
      model.id,
      row.checkpoint ?? null,
      row.mode ?? null,
      row.protocol,
      row.protocol === 'unverified' ? row.reportedProtocol : null,
    ])
    const entry = {
      ...model,
      ...row,
      key,
      average: percent(row.average, unit),
      splits: mapRates(row.splits, unit),
      details: mapRates(row.details, unit),
      sources: refs,
    }
    assert(
      Object.keys(entry.splits).every((k) => axes.includes(k)),
      'Unknown perturbation',
    )
    assert(
      Object.keys(entry.details).every((k) => /^(goal|l10|spatial|obj)_(obj|pos|sem|task|env)$/.test(k)),
    )
    const old = rows.get(key)
    if (!old) return rows.set(key, entry)
    const conflicts = []
    for (const field of ['average', 'splits', 'details']) {
      if (field === 'average') {
        if (old.average !== entry.average) conflicts.push(field)
      } else {
        for (const [k, v] of Object.entries(entry[field])) {
          if (k in old[field] && old[field][k] !== v) conflicts.push(field + '.' + k)
        }
      }
    }
    if (conflicts.length) {
      throw Error(
        'Score conflict. Review sources before syncing.\n' +
          JSON.stringify({ key, conflicts, original: old, incoming: entry }, null, 2),
      )
    }
    Object.assign(old.splits, entry.splits)
    Object.assign(old.details, entry.details)
    for (const ref of refs) if (!old.sources.some((s) => s.url === ref.url)) old.sources.push(ref)
  }

  for (const row of local.results) {
    const refs = [sources[row.source]]
    if (row.alsoListed) refs.push(sources[row.alsoListed])
    if (row.suiteSuccesses) add(fromCounts(row, protocols[row.protocol]), refs, 'percent')
    else add(row, refs, local.unit)
  }

  for (const score of snapshot.scores) {
    const id = score.modelId
    const meta = snapshot.models[id]
    assert(meta?.id === id)
    const alias =
      overrides.aliases[id] ??
      Object.keys(local.models).find(
        (key) => slug(key) === slug(id) || slug(local.models[key].name) === slug(meta.name),
      )
    const modelId = alias ?? id
    // Never infer a checkpoint, reasoning mode or protocol from a similar name or score.
    const patch = overrides.models[id] ?? {}
    const known = local.models[modelId]
    if (patch.source && (score.mode || score.checkpoint || score.protocol))
      throw Error(
        'Review new mode, checkpoint or protocol before applying annotations: ' + JSON.stringify(score),
      )
    if (known && (!score.protocol || !score.checkpoint || !score.mode) && !patch.protocol) {
      throw Error(
        'Possible duplicate needs checkpoint, mode and protocol review: ' + JSON.stringify(score),
      )
    }
    if (
      known &&
      !patch.protocol &&
      !local.results.some(
        (r) =>
          r.modelId === modelId &&
          r.protocol === score.protocol &&
          r.mode === score.mode &&
          r.checkpoint === score.checkpoint,
      )
    )
      throw Error('Unverified checkpoint, mode or protocol needs review: ' + JSON.stringify(score))
    if (
      !known &&
      !patch.protocol &&
      meta.paper?.arxivId &&
      local.results.some((r) => sources[r.source].paper?.endsWith('/' + meta.paper.arxivId))
    ) {
      throw Error('Possible duplicate paper needs an identity annotation: ' + JSON.stringify(score))
    }
    const protocol = patch.protocol ?? (known ? score.protocol : 'unverified')
    if (patch.protocol && score.protocol && score.protocol !== patch.protocol)
      throw Error('Conflicting protocol for ' + id)
    const avg = percent(score.score, snapshot.unit)
    const correction = overrides.corrections.find(
      (c) =>
        c.modelId === id &&
        c.checkpoint === score.checkpoint &&
        c.mode === score.mode &&
        c.protocol === score.protocol,
    )
    if (correction) {
      assert(correction.expected === avg && text(correction.reason), 'Stale correction for ' + id)
      url(correction.url)
    }
    const average = correction?.average ?? avg
    if (patch.expected != null && patch.expected !== average)
      throw Error(
        'Paper conflict: ' +
          JSON.stringify({ id, expected: patch.expected, incoming: avg, source: snapshot.benchmarkUrl }),
      )
    const details = mapRates(score.details, snapshot.unit)
    for (const [k, v] of Object.entries(patch.details ?? {})) {
      assert(!(k in details) || details[k] === v, 'Per-suite conflict for ' + id + ' ' + k)
      details[k] = v
    }
    const refs = patch.source ? [sources[patch.source], registry] : [registry]
    if (correction)
      refs.unshift({ label: 'Manual correction', url: correction.url, resultType: 'Corrected' })
    add(
      {
        modelId,
        protocol,
        reportedProtocol: score.protocol,
        checkpoint: score.checkpoint ?? patch.checkpoint,
        mode: score.mode ?? patch.mode,
        average,
        splits: patch.splits,
        details,
        notes: score.notes,
        correction,
        originalAverage: correction ? avg : undefined,
      },
      refs,
      'percent',
    )
  }
  const results = [...rows.values()]
  assert(results.length && results.every((r) => r.sources.length))
  const liberoComparisons = {}
  for (const [id, run] of Object.entries(local.liberoComparisons ?? {})) {
    assert(agents.some((a) => a.id === id) && text(sources[run.source]?.url))
    const { episodesPerSuite } = run
    assert.equal(episodesPerSuite, 500)
    liberoComparisons[id] = {
      ...run,
      url: sources[run.source].url,
      episodes: episodesPerSuite * suiteIds.length,
      independentTotal: suiteTotal(run.independent, episodesPerSuite),
      replayTotal: suiteTotal(run.replay, episodesPerSuite),
    }
  }
  return {
    benchmark: config.benchmark,
    unit: 'percent',
    website: config.website,
    paper: config.paper,
    upstream: { sha: snapshot.sha, syncedAt: snapshot.syncedAt, url: snapshot.benchmarkUrl },
    protocols,
    liberoComparisons,
    results,
  }
}

export function generate(data) {
  const board = build(data)
  const file = dir + 'generated/leaderboard.json'
  mkdirSync(dir + 'generated', { recursive: true })
  const temp = file + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(board, null, 2) + '\n')
  renameSync(temp, file)
  console.log(
    'LIBERO-PRO: %d upstream results, %d unique models, %d results',
    data.snapshot.scores.length,
    new Set(board.results.map((r) => r.modelId)).size,
    board.results.length,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = inputs()
  if (process.argv[2] === '--sync') {
    data.snapshot = await sync({
      sha: process.argv[3],
      validate: (snapshot) => build({ ...data, snapshot }),
    })
  }
  generate(data)
}
