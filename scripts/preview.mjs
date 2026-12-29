import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
export const base = new URL(
  readFileSync('dist/robots.txt', 'utf8').split('Sitemap: ')[1],
).pathname.replace(/sitemap.xml$/, '')
const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  wasm: 'application/wasm',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
}
export const server = createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname
  if (p === '/' && base !== '/') return res.writeHead(302, { Location: base }).end()
  const file = resolve('dist', p.slice(base.length), p.endsWith('/') ? 'index.html' : '')
  if (
    !p.startsWith(base) ||
    !file.startsWith(resolve('dist') + sep) ||
    !existsSync(file) ||
    !statSync(file).isFile()
  )
    return res.writeHead(404).end()
  res.setHeader('Content-Type', types[extname(file).slice(1)] ?? 'application/octet-stream')
  createReadStream(file).pipe(res)
})

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  server.listen(Number(process.env.PORT || 8000), '127.0.0.1', () =>
    console.log('http://127.0.0.1:' + server.address().port + base),
  )
