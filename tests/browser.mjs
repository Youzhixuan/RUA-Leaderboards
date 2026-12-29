// Run after npm run build. CHROME_CHANNEL=chrome uses an installed Google Chrome.
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { server, base } from '../scripts/preview.mjs'
const data = JSON.parse(readFileSync('data/libero-pro/generated/leaderboard.json'))
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const url = process.env.SITE_TEST_URL || 'http://127.0.0.1:' + server.address().port + base
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (process.platform === 'win32' ? 'chrome' : undefined),
  args: ['--enable-unsafe-swiftshader'],
})
const errors = []
const screenshots = process.env.SHOTS || 'test-results'
mkdirSync(screenshots, { recursive: true })
const p = await browser.newPage({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' })
p.setDefaultTimeout(12000)
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
p.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
})
p.on('requestfailed', (r) => {
  if (r.failure().errorText !== 'net::ERR_ABORTED') errors.push(r.failure().errorText + ' ' + r.url())
})
const shot = async (name) => {
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled' })
}
const board = p.locator('nav[aria-label="Benchmarks"]')
const open = async (path) => {
  await p.goto(url + path, { waitUntil: 'domcontentloaded' })
  await p.waitForFunction(() => document.querySelector('header .theme-switch'))
}
const press = async (group, name) =>
  p
    .getByRole('group', { name: group, exact: true })
    .getByRole('button', { name: new RegExp('^' + name + '\\b') })
    .click()
const first = p.locator('.pro-group').first()
const table = p.locator('table.pro-table tbody tr')
try {
  await open('')
  assert.deepEqual(
    (await board.locator('a').allTextContents())
      .slice(0, 5)
      .map((x) => x.match(/^(LIBERO-PRO|LIBERO|RoboDojo Real-time|RoboDojo|RoboLab-120)/)?.[1]),
    ['LIBERO', 'LIBERO-PRO', 'RoboDojo', 'RoboLab-120', 'RoboDojo Real-time'],
  )
  const top = p.locator('#board tbody tr').first()
  assert.match(await top.innerText(), /SPAR-9B-RL-LIBERO-Fast/)
  assert.match(await top.innerText(), /98\.9/)
  await shot('libero')
  const original = p.locator('#board tbody tr').filter({ hasText: 'Rehearse-4B' })
  assert.equal(await original.count(), 1)
  assert.equal(await original.locator('td').nth(3).innerText(), '87.2')
  if (!(await original.isVisible())) await p.getByRole('button', { name: /Show all .* agents/ }).click()
  await original.getByText('Independent · 86.5%').click()
  const comparison = p.locator('#independent')
  await comparison.waitFor()
  await p.waitForFunction(() => document.querySelector('#independent').getBoundingClientRect().top < 150)
  assert.match(await comparison.innerText(), /1,743 \/ 2,000 · 87.15%/)
  assert.match(await comparison.innerText(), /1,730 \/ 2,000 · 86.5%/)
  assert.match(await comparison.innerText(), /-0\.65/)
  assert.ok(await p.locator('a[href*="/sample/rehearse-4b/"]').count())
  await shot('rehearse-libero')
  await p.getByText('LIBERO-PRO · 2 independent results').click()
  await p.locator('#pear-8000').waitFor()
  assert.equal(await p.locator('.pro-detail').count(), 2)
  assert.equal(await p.locator('a[href*="/sample/"]').count(), 0)
  assert.equal(await p.locator('a[href$="/docs/REHEARSE_EVAL.md"]').count(), 2)
  assert.match(await p.locator('#pear-8000').innerText(), /4,003 \/ 8,000/)
  assert.match(await p.locator('#task-swap-800').innerText(), /150 \/ 800/)
  await p.locator('#pear-8000').evaluate((el) => el.scrollIntoView())
  await shot('rehearse-pro')
  await open('?subset=first%3A10')
  await p
    .getByText(/400 samples/)
    .first()
    .waitFor()
  assert.equal(await original.getByText(/Independent/).count(), 0)
  await open('model/rehearse-4b/?subset=first%3A10')
  await p
    .getByText(/400 samples/)
    .first()
    .waitFor()
  assert.equal(await comparison.count(), 0)
  await open('')
  await p.locator('#board th button').filter({ hasText: 'Object' }).first().click()
  await p.locator('#board th button').filter({ hasText: 'Average' }).first().click()
  await press('Type', 'Code as policy')
  assert.doesNotMatch(await top.innerText(), /SPAR/)
  await p.getByRole('button', { name: 'Clear' }).first().click()
  for (const [route, model] of [
    ['robodojo', 'PyRUA'],
    ['robolab', 'PyRUA'],
    ['robodojo-realtime', 'Native-RUA'],
    ['libero-pro', 'SPAR-9B'],
  ]) {
    await board.locator('a[href$="/' + route + '/"]').click()
    await p.waitForURL(url + route + '/')
    await p.locator('#board tbody').first().getByText(model, { exact: false }).first().waitFor()
  }
  await p.evaluate(() => scrollTo(0, 0))
  assert.equal(await table.count(), data.results.length)
  assert.match(await table.first().innerText(), /80\.25%/)
  assert.equal(await table.first().locator('td').nth(5).innerText(), '—')
  assert.equal(await table.nth(1).locator('td').nth(4).innerText(), '78.11%')
  assert.match(await table.nth(2).innerText(), /73\.95%/)
  assert.match(await table.nth(3).innerText(), /68\.86%/)
  assert.equal(
    await table.first().locator('a').last().getAttribute('href'),
    'https://arxiv.org/html/2612.22941v1#S5.T3',
  )
  for (const row of await p
    .locator('.pro-group')
    .filter({ hasText: 'Protocol Unverified' })
    .locator('tbody tr')
    .all())
    assert.equal(await row.locator('td').first().innerText(), '—')
  await shot('libero-pro')
  await first.getByRole('button', { name: 'Average' }).click()
  assert.match(await table.first().innerText(), /Qwen3.5-9B/)
  await first.getByRole('button', { name: 'Average' }).click()
  await press('Type', 'RUA')
  await press('Interface', 'JSON Actions')
  assert.equal(
    await table.count(),
    data.results.filter((r) => r.type === 'RUA' && r.interface === 'json').length,
  )
  await shot('libero-pro-filtered')
  await p.locator('.pro-select').selectOption('pear-8000')
  assert.equal(
    await table.count(),
    data.results.filter((r) => r.protocol === 'pear-8000' && r.type === 'RUA' && r.interface === 'json')
      .length,
  )
  const measured = table.filter({ hasText: 'Rehearse-4B' })
  assert.equal(await measured.count(), 1)
  assert.deepEqual((await measured.locator('td').allTextContents()).slice(4), [
    '50.04%',
    '86.55%',
    '75.10%',
    '19.55%',
    '18.95%',
    'Independent Run',
  ])
  const better = data.results.filter(
    (r) =>
      r.protocol === 'pear-8000' && r.type === 'RUA' && r.interface === 'json' && r.average > 50.0375,
  )
  assert.equal(await measured.locator('td').first().innerText(), String(1 + better.length))
  await shot('rehearse-board')
  await p.locator('.pro-select').selectOption('task-swap-800')
  assert.deepEqual((await measured.locator('td').allTextContents()).slice(4), [
    '18.75%',
    '—',
    '—',
    '19.50%',
    '18.00%',
    'Independent Run',
  ])
  await measured.getByText('18.75%').click()
  await p.waitForURL(/#task-swap-800$/)
  await p.locator('#task-swap-800').waitFor()
  await p.getByRole('link', { name: '← LIBERO-PRO' }).click()
  await p.locator('.pro-select').waitFor()
  assert.equal(await p.locator('.pro-select').inputValue(), 'task-swap-800')
  await p.getByRole('button', { name: /Clear/ }).click()
  await press('Type', 'VLA')
  assert.equal(await table.count(), data.results.filter((r) => r.type === 'VLA').length)
  await press('Type', 'All')
  await table.first().getByText('SPAR-9B', { exact: true }).click()
  await p.locator('.pro-detail').first().waitFor()
  assert.equal(await p.locator('.pro-detail').count(), 4)
  assert.equal(await p.locator('a[href*="/sample/"]').count(), 0)
  assert.doesNotMatch(await p.locator('main').innerText(), /Agent Trace|3D replay/i)
  assert.ok(await p.locator('a[href="https://arxiv.org/abs/2612.22941"]').count())
  await p.getByText('View LIBERO results').click()
  await p.getByText('Every rollout, one square each.').waitFor()
  await p.getByText(/LIBERO-PRO · 4 paper results/).click()
  await open('libero-pro/model/pi0.5/')
  await p.locator('.pro-detail table').first().waitFor()
  assert.equal(await p.locator('.pro-detail table td').count(), 24)
  await open('libero-pro/')
  await p.getByRole('button', { name: 'Dark mode' }).click()
  await p.reload()
  await p.waitForSelector('html[data-theme=dark] .pro-table')
  await shot('libero-pro-dark')
  await p.getByRole('button', { name: 'Dark mode' }).click()
  await p.setViewportSize({ width: 390, height: 844 })
  await p.evaluate(() => scrollTo(0, 0))
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot('mobile')
  await p
    .locator('.pro-group')
    .first()
    .evaluate((s) => window.scrollTo(0, s.getBoundingClientRect().top + window.scrollY - 76))
  await shot('mobile-table')
  await open('libero-pro/model/rehearse-4b/#pear-8000')
  await p.locator('#pear-8000').evaluate((el) => el.scrollIntoView())
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot('rehearse-mobile')
  for (const route of ['news/', 'submit/', 'robodojo/', 'robodojo-realtime/', 'robolab/'])
    await open(route)
  await p.setViewportSize({ width: 1440, height: 1000 })
  console.log('Original boards, navigation, table, filters, details, mobile and theme passed.')
  if (process.env.REPLAY === '1') {
    await open('')
    const watch = p.locator('a[href*="/sample/turborua-4b-rl/"]').filter({ hasText: 'See what' })
    await watch.first().click()
    await p.waitForURL('https://leaderboard.ieai.cc/sample/turborua-4b-rl/?sample=long-02-01', {
      timeout: 30000,
    })
    await p.getByText('Follow the replay').first().waitFor({ timeout: 30000 })
    await p.waitForTimeout(6500)

    await shot('trace')
    await p.locator('canvas').first().waitFor({ timeout: 45000 })
    await p.getByText('Turn 1', { exact: true }).first().waitFor({ timeout: 30000 })
    await p
      .getByText('Loading scene', { exact: false })
      .first()
      .waitFor({ state: 'hidden', timeout: 120000 })
    await p.waitForTimeout(2800)
    await shot('replay')
    assert.doesNotMatch(await p.locator('main').innerText(), /Failed to fetch|could not be loaded/i)
    console.log('Replay canvas and sample loaded.')
  }
  assert.deepEqual(errors, [])
  console.log('No console errors or failed requests.')
} finally {
  if (errors.length) console.log(errors)
  await browser.close()
  server.close()
}
