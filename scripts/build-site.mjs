// Adapt the reviewed release at build time. Refuse drift instead of publishing a half-patched site.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve, delimiter } from 'node:path'
import ts from 'typescript'
import { parseHomepage } from './sync-upstreams.mjs'

const source = 'vendor/homepage'
const read = (f) => readFileSync(f, 'utf8')
const readJson = (f) => JSON.parse(read(f))
const board = readJson('data/libero-pro/generated/leaderboard.json')
const remote = () =>
  execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' })
    .trim()
    .replace(/^.*github\.com[:/]/, '')
    .replace(/\.git$/, '')
const repo = process.env.GITHUB_REPOSITORY || remote()
assert(/^[\w-]+\/[\w.-]+$/.test(repo), 'Set GITHUB_REPOSITORY=owner/repository')
const [owner, project] = repo.split('/')
const host = owner.toLowerCase() + '.github.io'
const base = process.env.BASE_PATH ?? (project.toLowerCase() === host ? '/' : '/' + project + '/')
assert(/^\/(?:[\w.-]+\/)*$/.test(base) && !base.includes('..'))
const site = 'https://' + host + base
const dest = 'dist.next'
const asset = (re) => {
  const matches = readdirSync(source + '/assets').filter((x) => re.test(x))
  assert.equal(matches.length, 1, 'Review homepage assets: ' + re)
  return matches[0]
}
const app = asset(/^index-.*\.js$/)
const chunk = asset(/^leaderboard-data-.*\.js$/)
const release = parseHomepage(read(source + '/assets/' + chunk))
const data = existsSync('vendor/rua-data.json') ? readJson('vendor/rua-data.json').data : release
const index = data['../summary/index.json']
assert(
  ![...index.benches, ...release['../summary/index.json'].benches].some((b) =>
    /libero[-_ ]?pro/i.test(b.id + ' ' + b.name),
  ) && !existsSync(source + '/libero-pro'),
  'Native LIBERO-PRO found in RUA. Reconcile before rebuilding.',
)
const pages = new Map()
for (const [i, b] of index.benches.entries()) {
  assert(/^[\w-]+$/.test(b.id))
  const root = i ? b.id + '/' : ''
  pages.set(root, b.name)
  for (const id of b.models) {
    const m = index.models.find((m) => m.id === id && m.bench === b.id)
    assert(m && /^[\w-]+$/.test(id))
    pages.set(root + 'model/' + id + '/', m.name)
    if (!m.reported) {
      const result = data['../summary/' + b.path + '/' + id + '/results.json']
      assert.equal(result.success.length, b.samples)
      pages.set(root + 'sample/' + id + '/', m.name + ' rollouts')
    }
  }
}
pages.set('libero-pro/', 'LIBERO-PRO')
for (const r of board.results) pages.set('libero-pro/model/' + r.modelId + '/', r.name + ' · LIBERO-PRO')

function adapt(js) {
  const change = (from, to) => {
    assert.equal(js.split(from).length, 2, 'Review RUA integration point: ' + from)
    js = js.replace(from, () => to)
  }
  change('var xg=`/`,', 'var xg=' + JSON.stringify(base) + ',')
  change('_p=function(e){return`/`+e}', '_p=function(e){return ' + JSON.stringify(base) + '+e}')
  change('of=e=>`/posters/', 'of=e=>`' + base + 'posters/')
  change(
    'var fm=`https://raw.githubusercontent.com/Littleor/RUA-Leaderboards/badges`',
    'var fm=`' + site + 'badges`',
  )
  change(
    'function ef(e,t,n){let{models:',
    'function ef(e,t,n){if(t.startsWith("/libero-pro"))return pro.meta(t);let{models:',
  )
  change(
    'I.jsx(rr,{path:`/news`,',
    'I.jsx(rr,{path:"/libero-pro",element:I.jsx(pro.Board,{sites:e})}),' +
      'I.jsx(rr,{path:"/libero-pro/model/:id",element:I.jsx(pro.Details,{})}),I.jsx(rr,{path:`/news`,',
  )
  // Reuse the benchmark switcher on every home page. The sample submission form has its own list.
  change(
    'function sf({sites:e,current:t,to:n}){',
    'function sf({sites:e,current:t,to:n}){if(!n)e=pro.withTab(e);',
  )
  change(
    'af[e.bench.id]&&I.jsx(`img`,{src:of(e.bench.id)',
    '(af[e.bench.id]||e.bench.id==="libero-pro")&&I.jsx(`img`,{src:of(e.bench.id==="libero-pro"?"libero-stage":e.bench.id)',
  )
  change(
    'c(e.bench.name,`${a} tasks · ',
    'c(e.bench.name,e.bench.id==="libero-pro"?pro.subtitle:`${a} tasks · ',
  )
  change('n:e.length,label:`benchmarks`', 'n:e.length+1,label:`benchmarks`')
  change('f.note&&I.jsx(`p`,', 't.id==="libero"&&I.jsx(pro.FromLibero,{id:f.id}),f.note&&I.jsx(`p`,')
  // The comparison covers the full panel only. Keep subset ranks and the original replay data intact.
  change(
    'e.submission&&I.jsx(`span`,{className:`flex max-sm:hidden`',
    'n.id==="libero"&&r.all.n===a.length&&I.jsx(pro.Comparison,{id:e.id,compact:true}),e.submission&&I.jsx(`span`,{className:`flex max-sm:hidden`',
  )
  change(
    'rollouts`})]}),!_&&I.jsxs(I.Fragment,',
    'rollouts`})]}),t.id==="libero"&&y.all.n===i.length&&I.jsx(pro.Comparison,{id:f.id}),!_&&I.jsxs(I.Fragment,',
  )
  change(
    'I.jsxs(`div`,{className:`flex items-center gap-2 sm:grid sm:grid-cols-2`',
    'I.jsx(pro.Theme,{}),I.jsxs(`div`,{className:`flex items-center gap-2 sm:grid sm:grid-cols-2`',
  )
  const bind =
    'const pro=createBoard({React:v,Link:N,useParams:gn,useSearchParams:mi,Arrow:la,Frame:td,Tabs:sf,Pill:nf,Chip:yu,Action:fu,Button:xu,data:proData,base:xg,repo:ss});'
  change('Sg&&window.history.replaceState', bind + 'Sg&&window.history.replaceState')
  // The public replay service permits the original origin only. Keep every sample URL
  // addressable and forward the benchmark, agent, sample, subset and view parameters.
  if (process.env.RUA_REPLAY_CDN) {
    const cdn = new URL(process.env.RUA_REPLAY_CDN)
    assert.equal(cdn.protocol, 'https:')
    change('sl=`https://rua-leaderboard-cdn.ieai.cc`', 'sl=' + JSON.stringify(cdn.href))
  } else {
    change('children:I.jsx(mg,{},n.id)', 'children:I.jsx(pro.Replay,{})')
    change('if(!r||!function(){let e=navigator.connection?.saveData;', 'if(!r||!function(){let e=true;')
    change(
      'onClick:()=>u(!0),"aria-label":`Play the 3D replay:',
      'onClick:()=>pro.play(n,r,i),"aria-label":`Play the 3D replay:',
    )
    change(':()=>u(!0),"aria-label":l&&b?', ':()=>pro.play(n,r,i),"aria-label":l&&b?')
    change('`Interactive 3D replay`', '`Interactive 3D replay on the original RUA site ↗`')
  }
  return 'import {createBoard} from "./libero-pro.js";import proData from "./pro-data.js";\n' + js
}

const links = (text) =>
  text
    .replaceAll('https://leaderboard.ieai.cc/', site)
    .replace(/Littleor\/RUA-Leaderboards(?!\/pull\/)/g, () => repo)
const escape = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function html(content) {
  return links(content)
    .replace(/<script async src="https:\/\/statistics\.littleor\.cn\/[^"]*"><\/script>/g, '')
    .replace(/(src|href)="\/(?!\/)/g, '$1="' + base)
    .replace(
      '</head>',
      '<link rel="stylesheet" href="' +
        base +
        'assets/libero-pro.css">\n' +
        '<script>try{document.documentElement.dataset.theme=localStorage.getItem("rua-theme")||"light"}catch{}</script></head>',
    )
}
const write = (path, content) => writeFileSync(join(dest, path), content)
rmSync(dest, { recursive: true, force: true })
cpSync(source, dest, {
  recursive: true,
  filter: (file) => !/(?:[\\/]CNAME|[\\/][a-f0-9]{32}\.txt)$/.test(file),
})
for (const path of readdirSync(dest, { recursive: true })) {
  const file = join(dest, path)
  if (path.endsWith('.html')) {
    let page = html(read(file))
    // A new data chunk can precede review of a new frontend. Never flash old ranks.
    if (data !== release && path !== '404.html') {
      page = page
        .replace(/<div id="root">[\s\S]*<\/div>\s*<\/body>/, '<div id="root"></div></body>')
        .replace(
          /\d+ agents ranked on LIBERO/g,
          index.benches[0].models.length + ' agents ranked on LIBERO',
        )
        .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    }
    write(path, page)
  }
  if (path.endsWith('.css') || path.endsWith('.js')) {
    if (path.endsWith(chunk)) continue
    let code = read(file).replaceAll('/assets/', base + 'assets/')
    if (path.endsWith(app)) code = links(adapt(code))
    write(path, code)
  }
}
const compiled = ts.transpileModule(read('web/libero-pro.jsx'), {
  fileName: 'libero-pro.jsx',
  reportDiagnostics: true,
  compilerOptions: {
    jsx: ts.JsxEmit.React,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  },
})
assert.equal(compiled.diagnostics.length, 0, 'JSX syntax error')
write('assets/libero-pro.js', compiled.outputText)
write('assets/libero-pro.css', read('web/libero-pro.css'))
write('assets/pro-data.js', 'export default ' + JSON.stringify(board) + ';\n')
write(
  'assets/' + chunk,
  'const data = ' +
    JSON.stringify(Object.fromEntries(Object.entries(data).map(([k, v]) => [k.slice(11), v]))) +
    ';export {data as t};\n',
)
write('robots.txt', links(read(source + '/robots.txt')))
let sitemap = links(read(source + '/sitemap.xml'))
for (const [route, name] of pages) {
  const target = join(dest, route)
  const canonical = site + route
  if (!existsSync(join(target, 'index.html'))) {
    mkdirSync(target, { recursive: true })
    const title = escape(name) + ' | RUA Leaderboard'
    const description = route.startsWith('libero-pro/')
      ? 'Published LIBERO-PRO success rates for VLA and RUA models by evaluation protocol.'
      : 'Robot-use agent results on the RUA Leaderboard.'
    write(
      route + 'index.html',
      read(dest + '/404.html')
        .replaceAll('Page not found | RUA Leaderboard', () => title)
        .replaceAll('This page is not on the RUA Leaderboard.', description)
        .replace(
          '<meta name="robots" content="noindex" />',
          '<link rel="canonical" href="' + canonical + '">',
        ),
    )
  }
  if (!route.includes('sample/') && !sitemap.includes('<loc>' + canonical + '</loc>'))
    sitemap = sitemap.replace('</urlset>', '  <url><loc>' + canonical + '</loc></url>\n</urlset>')
}
write('sitemap.xml', sitemap)
for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) cpSync(f, dest + '/' + f)
execFileSync('python', ['.github/badges/draw.py', dest + '/badges'], {
  env: {
    ...process.env,
    GITHUB_REPOSITORY: repo,
    SITE_URL: site.slice(0, -1),
    PYTHONUTF8: '1',
    PYTHONPATH: [resolve('.research/badge-deps'), process.env.PYTHONPATH].filter(Boolean).join(delimiter),
  },
})
rmSync('dist', { recursive: true, force: true })
renameSync(dest, 'dist')
console.log('Built ' + pages.size + ' routes plus news and submission pages at ' + site)
