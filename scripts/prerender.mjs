// Rebuild the published HTML from the same local React routes as a visitor would see.
// Never request a trace, external page or live score while rendering.
import { chromium } from 'playwright'
import { join } from 'node:path'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { server, base } from './preview.mjs'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const url = 'http://127.0.0.1:' + server.address().port + base
const serverOrigin = new URL(url).origin
const pages = readdirSync('dist', { recursive: true })
  .map((p) => p.replaceAll('\\', '/'))
  .filter((p) => p.endsWith('index.html') && !p.includes('sample/'))
const errors = []
async function render() {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (!r.ok()) errors.push(r.url())
  })
  await page.route('**/*', (r) => (r.request().url().startsWith(url) ? r.continue() : r.abort()))
  while (pages.length) {
    const path = pages.pop(),
      file = join('dist', path)
    const route = path.slice(0, -'index.html'.length)
    await page.goto(url + route, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('main h1, main #board', { timeout: 15000 })
    const links = await page
      .locator('a[href], img[src], link[href], script[src]')
      .evaluateAll((nodes) =>
        nodes.map((n) => new URL(n.getAttribute('href') || n.getAttribute('src'), location.href).href),
      )
    for (const link of links) {
      const local = new URL(link)
      if (local.origin !== serverOrigin) continue
      assert(
        link.startsWith(url) && existsSync(join('dist', local.pathname.slice(base.length))),
        'Missing local link on ' + path + ': ' + link,
      )
    }
    const root = await page.locator('#root').innerHTML()
    assert(
      !root.includes('Page not found.') &&
        !root.includes('Model not found.') &&
        !root.includes('127.0.0.1:'),
      path,
    )
    if (route === 'libero-pro/')
      assert.equal(
        await page.locator('.pro-table tbody tr').count(),
        JSON.parse(readFileSync('data/libero-pro/generated/leaderboard.json')).results.length,
      )
    const html = readFileSync(file, 'utf8')
    const start = html.indexOf('<div id="root">'),
      end = html.lastIndexOf('</body>')
    assert(start >= 0 && end > start, path)
    writeFileSync(file, html.slice(0, start) + '<div id="root">' + root + '</div>\n  ' + html.slice(end))
  }
}
try {
  console.log('Rendering and checking ' + pages.length + ' static routes')
  await Promise.all([render(), render(), render()])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
