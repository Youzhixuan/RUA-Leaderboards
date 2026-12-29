// Read only two pinned source files. Never import, transpile or run the upstream project.
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, promisify } from 'node:util'
import ts from 'typescript'

const repo = 'https://github.com/k1000dai/vlaleaderboard'
const snapshot = fileURLToPath(new URL('../data/libero-pro/upstream/vla-leaderboard.json', import.meta.url))
const git = promisify(execFile)
const revision = /^[a-f0-9]{40}$/
const metrics = new Set(['total', ...['goal', 'spatial', 'l10', 'obj'].flatMap(
  suite => ['obj', 'pos', 'sem', 'task', 'env'].map(axis => suite + '_' + axis)
)])

function requireData(condition, message) {
  if (!condition) throw new Error('VLA import needs review: ' + message)
}

async function loadSources(sha) {
  // Partial fetch keeps unneeded blobs out of the checkout and avoids REST API rate limits.
  const cwd = await mkdtemp(join(tmpdir(), 'rua-vla-'))
  const run = async (...args) => (await git('git', args, {
    cwd, timeout: 90000, maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })).stdout
  try {
    await run('init', '--bare', '-q')
    await run('remote', 'add', 'origin', repo + '.git')
    await run('fetch', '--depth=1', '--filter=blob:none', '--no-tags', 'origin', sha ?? 'refs/heads/main')
    const commit = (await run('rev-parse', 'FETCH_HEAD')).trim()
    const benchmarks = await run('show', commit + ':src/data/benchmarks.ts')
    const models = await run('show', commit + ':src/data/models.ts')
    return { sha: commit, benchmarks, models }
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
}

function declaration(file, source, name) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
  requireData(!tree.parseDiagnostics.length, file + ' syntax changed')
  const declarations = tree.statements.filter(ts.isVariableStatement)
    .filter(stmt => stmt.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)
      && (stmt.declarationList.flags & ts.NodeFlags.Const))
    .flatMap(stmt => stmt.declarationList.declarations)
    .filter(decl => ts.isIdentifier(decl.name) && decl.name.text === name)
  requireData(declarations.length === 1 && declarations[0].initializer
    && ts.isObjectLiteralExpression(declarations[0].initializer), 'expected exported literal ' + name)
  return declarations[0].initializer
}

function properties(node) {
  const values = new Map()
  for (const field of node.properties) {
    requireData(ts.isPropertyAssignment(field)
      && (ts.isIdentifier(field.name) || ts.isStringLiteral(field.name)), 'dynamic property')
    const key = field.name.text
    requireData(!values.has(key) && !['__proto__', 'prototype', 'constructor'].includes(key),
      'unsafe or duplicate key ' + key)
    values.set(key, field.initializer)
  }
  return values
}

function literal(node) {
  if (ts.isStringLiteral(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal)
  if (ts.isObjectLiteralExpression(node)) {
    return Object.fromEntries([...properties(node)].map(([k, v]) => [k, literal(v)]))
  }
  throw new Error('VLA import needs review: unsupported non-literal ' + ts.SyntaxKind[node.kind])
}

function fraction(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1
}

function validText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function validateModel(model, id) {
  requireData(model.id === id && validText(model.name), 'invalid metadata for ' + id)
  for (const key of ['organization', 'description', 'modelSize', 'family', 'dateAdded']) {
    requireData(model[key] === undefined || validText(model[key]), 'invalid ' + key + ' for ' + id)
  }
  const paper = model.paper
  requireData(!paper || (validText(paper.title) && (!paper.arxivId
    || /^\d{4}\.\d{4,5}(v\d+)?$/.test(paper.arxivId))), 'invalid paper for ' + id)
  for (const url of [model.githubUrl, model.websiteUrl, model.huggingfaceUrl, paper?.url]) {
    if (url === undefined) continue
    requireData(validText(url) && URL.canParse(url) && new URL(url).protocol === 'https:',
      'invalid URL for ' + id)
  }
}

export function parse(benchmarks, models) {
  const board = literal(declaration('benchmarks.ts', benchmarks, 'LIBERO_PRO'))
  requireData(board.id === 'libero-pro' && Array.isArray(board.scores) && board.scores.length,
    'missing or empty LIBERO-PRO')
  const ids = new Set(board.metrics?.map(m => m.id))
  requireData(board.metrics?.length === metrics.size && ids.size === metrics.size
    && board.metrics.every(m => metrics.has(m.id) && m.higherIsBetter === true && m.format === 'decimal'),
  'LIBERO-PRO metric definitions or units changed')

  const registry = properties(declaration('models.ts', models, 'MODELS'))
  const selected = new Map()
  for (const row of board.scores) {
    const id = row.modelId
    requireData(validText(id) && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) && registry.has(id),
      'missing or invalid model ' + id)
    const fields = ['modelId', 'score', 'details', 'notes', 'submittedAt', 'checkpoint', 'mode', 'protocol']
    requireData(Object.keys(row).every(k => fields.includes(k)) && fraction(row.score),
      'unexpected fields or invalid score for ' + id)
    for (const key of fields.slice(3)) {
      requireData(row[key] === undefined || validText(row[key]), 'invalid ' + key + ' for ' + id)
    }
    if (row.details !== undefined) {
      requireData(typeof row.details === 'object' && !Array.isArray(row.details)
        && Object.entries(row.details).every(([k, value]) => k !== 'total' && metrics.has(k) && fraction(value)),
      'invalid detail score for ' + id)
    }
    const model = literal(registry.get(id))
    validateModel(model, id)
    selected.set(id, model)
  }
  return { unit: 'fraction', models: Object.fromEntries(selected), scores: board.scores }
}

function reviewChanges(previous, next) {
  // Protect existing rows and protocol evidence even if the new source is syntactically valid.
  const remaining = [...next.scores]
  for (const old of previous.scores) {
    const index = remaining.findIndex(row => ['modelId', 'checkpoint', 'mode', 'protocol', 'notes']
      .every(k => row[k] === old[k]) && isDeepStrictEqual(
        Object.keys(row.details ?? {}).sort(), Object.keys(old.details ?? {}).sort()))
    requireData(index !== -1, 'result removed or protocol changed for ' + old.modelId)
    remaining.splice(index, 1)
    const paper = previous.models[old.modelId].paper
    requireData(!paper?.arxivId || paper.arxivId === next.models[old.modelId].paper?.arxivId,
      'model paper changed for ' + old.modelId)
  }
}

export async function sync({ sha, output = snapshot, load = loadSources, validate } = {}) {
  requireData(sha === undefined || revision.test(sha), 'specify a full commit SHA')
  const previous = JSON.parse(await readFile(output, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return 'null'
    throw error
  }))
  const source = await load(sha)
  requireData(revision.test(source.sha) && (!sha || source.sha === sha), 'unexpected revision')
  const data = parse(source.benchmarks, source.models)
  const base = repo + '/blob/' + source.sha + '/src/data/'
  const next = {
    sha: source.sha, syncedAt: new Date().toISOString(),
    benchmarkUrl: base + 'benchmarks.ts', modelsUrl: base + 'models.ts', ...data,
  }
  if (previous) reviewChanges(previous, next)
  const changed = !previous || !Object.keys(data).every(k => isDeepStrictEqual(previous[k], data[k]))
  const result = changed ? next : previous
  await validate?.(result, previous)
  if (changed) {
    await mkdir(dirname(output), { recursive: true })
    const temporary = output + '.' + process.pid + '.tmp'
    try {
      await writeFile(temporary, JSON.stringify(next, null, 2) + '\n')
      await rename(temporary, output)
    } finally {
      await rm(temporary, { force: true })
    }
  }
  return result
}
