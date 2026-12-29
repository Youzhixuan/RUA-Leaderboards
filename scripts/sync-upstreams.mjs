// Read the RUA homepage's Vite data chunk without importing or running it.
import ts from 'typescript'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function literal(node) {
  if (ts.isObjectLiteralExpression(node)) {
    const out = {}
    for (const entry of node.properties) {
      assert(ts.isPropertyAssignment(entry) &&
        (ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name)), 'Expected a literal property')
      const key = entry.name.text
      assert(!(key in out) && key !== 'prototype', `Invalid or duplicate key: ${key}`)
      out[key] = literal(entry.initializer)
    }
    return out
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal)
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isNumericLiteral(node) && Number.isFinite(Number(node.text))) return Number(node.text)
  if (node.kind === ts.SyntaxKind.NullKeyword) return null
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken &&
      ts.isNumericLiteral(node.operand) && /^[01]$/.test(node.operand.text)) return node.operand.text === '0'
  throw new Error(`Unsupported RUA data expression: ${ts.SyntaxKind[node.kind]}`)
}

export function parseHomepage(source) {
  assert(source.length < 32 * 1024 * 1024, 'Oversized RUA chunk')
  const file = ts.createSourceFile('leaderboard.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  assert.equal(file.parseDiagnostics.length, 0, 'Invalid RUA chunk')
  const calls = []
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'Object.assign') calls.push(node)
    else ts.forEachChild(node, visit)
  }
  visit(file)
  assert(calls.length === 1 && calls[0].arguments.length === 1, 'RUA wrapper changed')
  const data = literal(calls[0].arguments[0])
  assert(data['../summary/index.json']?.benches?.length, 'RUA summary missing')
  return data
}

// Compare data only. A new homepage deployment often just changes the date.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = 'vendor/homepage/assets/'
  const chunks = readdirSync(path).filter(f => /^leaderboard-data-.*\.js$/.test(f))
  assert.equal(chunks.length, 1)
  const previous = parseHomepage(readFileSync(path + chunks[0], 'utf8'))
  const incoming = parseHomepage(readFileSync(0, 'utf8'))
  process.stdout.write(JSON.stringify({ previous, incoming }))
}
