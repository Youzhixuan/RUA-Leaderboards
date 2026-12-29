// Components are supplied by the reviewed RUA release. Keep its React instance and router.
export function createBoard({
  React,
  Link,
  useParams,
  useSearchParams,
  Arrow,
  Frame,
  Tabs,
  Pill,
  Chip,
  Action,
  Button,
  data,
  base,
  repo,
}) {
  const { results, protocols, liberoComparisons } = data
  const root = '/libero-pro/'
  const path = (r) => root + 'model/' + r.modelId + '/'
  const count = new Set(results.map((r) => r.modelId)).size
  const axes = ['language', 'object', 'swap', 'task']
  const metrics = { sem: 'Language', obj: 'Object', pos: 'Swap', task: 'Task', env: 'Environment' }
  const rate = (n, measured = false) => (n == null ? '—' : (measured ? n.toFixed(2) : n) + '%')
  const counts = (n, total) => n.toLocaleString('en-US') + ' / ' + total.toLocaleString('en-US')
  const label = (r) => [r.checkpoint, r.mode].filter(Boolean).join(' · ')
  const tab = { root: '/libero-pro', bench: { id: 'libero-pro', name: 'LIBERO-PRO', suites: [] } }
  const withTab = (sites) => {
    const all = [...sites]
    all.splice(sites.findIndex((s) => s.bench.id === 'libero') + 1, 0, tab)
    return all
  }
  function Theme() {
    const [dark, set] = React.useState(() => document.documentElement.dataset.theme === 'dark')
    return (
      <button
        className="theme-switch"
        aria-pressed={dark}
        aria-label="Dark mode"
        title="Toggle dark mode"
        onClick={() => {
          const theme = dark ? 'light' : 'dark'
          document.documentElement.dataset.theme = theme
          set(!dark)
          try {
            localStorage.setItem('rua-theme', theme)
          } catch {}
        }}
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {dark ? (
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5" />
            </>
          ) : (
            <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />
          )}
        </svg>
      </button>
    )
  }
  function FromLibero({ id }) {
    const rows = results.filter((r) => r.ruaId === id)
    if (!rows.length) return null
    const kind = rows.every((r) => r.successes)
      ? 'independent '
      : rows.every((r) => r.sources[0].resultType === 'Paper Reported')
        ? 'paper '
        : ''
    return (
      <div className="mt-3 text-[13px] text-ink-2">
        <Link to={path(rows[0])} className="pro-link">
          LIBERO-PRO · {rows.length} {kind}
          {rows.length === 1 ? 'result' : 'results'}
        </Link>
      </div>
    )
  }
  function useResultAnchor(active) {
    React.useEffect(() => {
      if (!active || !location.hash) return
      const frame = requestAnimationFrame(() =>
        document.getElementById(location.hash.slice(1))?.scrollIntoView(),
      )
      return () => cancelAnimationFrame(frame)
    }, [active])
  }
  function Comparison({ id, compact }) {
    const run = liberoComparisons[id]
    useResultAnchor(!!run && !compact)
    if (!run) return null
    const { independentTotal, replayTotal, episodes, episodesPerSuite } = run
    if (compact)
      return (
        <Link to={'/model/' + id + '/#independent'} className="pro-link text-[12px] text-ink-2">
          Independent · {rate((100 * independentTotal) / episodes)}
        </Link>
      )
    return (
      <section
        id="independent"
        className="mt-6 rounded-xl border border-line bg-card px-4 py-3 pro-detail"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">LIBERO reproduction</h2>
          <External href={run.url}>GPU evaluation report</External>
        </div>
        <p className="mt-2">
          The independent run generated new actions. Replaying the authors’ actions reproduced all{' '}
          {episodes.toLocaleString('en-US')} outcomes. The rank and rollout viewer use the authors’ run.
        </p>
        <div className="overflow-x-auto">
          <table className="mt-4 w-full text-[13px] tnum comparison-table">
            <thead>
              <tr>
                <th>Suite</th>
                <th>Author replay</th>
                <th>Independent</th>
                <th>Δ (pp)</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries({
                spatial: 'Spatial',
                obj: 'Object',
                goal: 'Goal',
                l10: 'Long',
                all: 'Average',
              }).map(([k, name]) => {
                const all = k === 'all'
                const n = all ? episodes : episodesPerSuite
                const a = all ? replayTotal : run.replay[k]
                const b = all ? independentTotal : run.independent[k]
                const delta = (100 * (b - a)) / n
                return (
                  <tr key={k} className={all ? 'font-semibold text-ink' : ''}>
                    <td>{name}</td>
                    {[a, b].map((v, i) => (
                      <td key={i}>
                        <span className="max-sm:hidden text-ink-3 font-normal">{counts(v, n)} · </span>
                        {rate((100 * v) / n)}
                      </td>
                    ))}
                    <td>
                      {delta > 0 ? '+' : ''}
                      {delta}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3">{run.notes}</p>
      </section>
    )
  }
  function External({ href, children }) {
    return (
      <a className="pro-link" target="_blank" rel="noreferrer" href={href}>
        {children}
      </a>
    )
  }
  function Header() {
    return (
      <div className="mx-auto grid max-w-site gap-x-2 gap-y-6 px-6 pt-6 pb-8 lg:grid-cols-2 pro-hero">
        <div>
          <h1 className="display text-[40px] sm:text-[52px] lg:text-[40px] xl:text-[52px]">
            <span className="text-ink-3">LIBERO-PRO,</span>
            <br />
            beyond memorization.
          </h1>
          <p className="mt-4 max-w-[560px] text-[16px] leading-relaxed text-ink-2">
            How well do policies adapt when instructions, objects or goals change? Compare reported
            success rates within each evaluation protocol.
          </p>
          <dl className="mt-5 flex flex-wrap gap-x-7 gap-y-2">
            {[
              [count, 'models'],
              [results.length, 'results'],
              [
                new Set(results.filter((r) => protocols[r.protocol].verified).map((r) => r.protocol))
                  .size,
                'verified protocols',
              ],
            ].map(([n, k]) => (
              <div className="flex flex-row-reverse items-baseline gap-1.5" key={k}>
                <dt className="text-[13.5px] text-ink-3">{k}</dt>
                <dd className="display text-[24px]">{n}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="outline" href={data.paper}>
              Benchmark paper
            </Button>
            <Button variant="outline" href={data.website}>
              GitHub
            </Button>
            <Button variant="outline" href={repo + '/blob/main/docs/SUBMIT_PRO.md'}>
              Submit a result
            </Button>
          </div>
        </div>
        <img
          className="pro-scene"
          src={base + 'posters/libero-stage.webp'}
          alt="Illustrative scene from LIBERO"
        />
      </div>
    )
  }
  const filters = {
    type: [
      'Type',
      ['All', 'VLA', 'RUA', 'Unknown'].filter((x) => x === 'All' || results.some((r) => r.type === x)),
    ],
    interface: [
      'Interface',
      ['code', 'json', 'mcp'].filter((x) => results.some((r) => r.interface === x)),
    ],
  }
  const names = { code: 'Code as Policy', json: 'JSON Actions', mcp: 'MCP tools' }
  function Board({ sites }) {
    const [query, update] = useSearchParams()
    const sort = query.get('sort') || 'average'
    const asc = query.get('order') === 'asc'
    const group = query.get('protocol')
    const matches = (r, skip) =>
      ['type', 'interface', 'protocol'].every(
        (k) => k === skip || !query.get(k) || query.get(k) === r[k],
      )
    function change(values) {
      const next = new URLSearchParams(query)
      for (let [key, value] of Object.entries(values)) value ? next.set(key, value) : next.delete(key)
      update(next, { replace: true, state: { stay: true } })
    }
    const groups = Object.entries(protocols).filter(([k]) => results.some((r) => r.protocol === k))
    const rows = results.filter((r) => matches(r))
    const go = (r) => path(r) + (query.size ? '?' + query : '') + (r.successes ? '#' + r.protocol : '')
    React.useEffect(() => {
      if (location.hash === '#board') document.getElementById('board')?.scrollIntoView()
    }, [])
    return (
      <>
        <Header />
        <div id="board" className="mx-auto max-w-site scroll-mt-20 px-6 pb-16">
          <Frame>
            <Tabs sites={sites} current="libero-pro" />
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-line px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {Object.entries(filters).map(([k, [name, options]]) => (
                  <div
                    key={k}
                    role="group"
                    aria-label={name}
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    <span className="mr-0.5 text-[12.5px] text-ink-3">{name}</span>
                    {options.map((x) => {
                      const active = (query.get(k) || 'All') === x
                      const total = results.filter(
                        (r) => matches(r, k) && (x === 'All' || r[k] === x),
                      ).length
                      return (
                        <Pill
                          key={x}
                          on={active}
                          n={total}
                          onClick={() => change({ [k]: x === 'All' || active ? null : x })}
                        >
                          {names[x] && (
                            <span
                              className="size-2 rounded-full"
                              style={{ background: 'var(--color-if-' + x + ')' }}
                            />
                          )}
                          {names[x] || x}
                        </Pill>
                      )
                    })}
                  </div>
                ))}
                {query.size > 0 && (
                  <button
                    onClick={() => update({}, { replace: true })}
                    className="text-[12.5px] text-ink-2 hover:text-ink"
                  >
                    × Clear
                  </button>
                )}
              </div>
              <select
                aria-label="Evaluation protocol"
                className="pro-select"
                value={group || ''}
                onChange={(e) => change({ protocol: e.target.value })}
              >
                <option value="">All protocols</option>
                {groups.map(([id, p]) => (
                  <option key={id} value={id}>
                    {p.title}
                    {!p.verified ? ' · Unverified' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="pro-help border-b border-line px-4 py-3 text-[12.5px] text-ink-2">
              Ranks restart for each protocol. A dash means the value was not reported or the result is
              unranked.
              <span className="block sm:hidden">Swipe the table for perturbations and sources.</span>
            </div>
            {!rows.length && (
              <div className="px-6 py-10 text-ink-2">
                No results match these filters.{' '}
                <button className="pro-link" onClick={() => update({})}>
                  Clear filters
                </button>
              </div>
            )}
            {groups.map(([id, p]) => {
              const entries = rows.filter((r) => r.protocol === id)
              if (!entries.length) return null
              const value = (r) => r.splits[sort] ?? r[sort]
              entries.sort((a, b) => {
                const x = value(a),
                  y = value(b)
                if (x == null || y == null) return Number(x == null) - Number(y == null)
                return (
                  (asc ? 1 : -1) *
                  (typeof x === 'number' ? x - y : String(x).localeCompare(y, 'en', { numeric: true }))
                )
              })
              const max = Math.max(...entries.map((r) => r.average))
              return (
                <section key={id} aria-label={p.title} className="pro-group">
                  <div className="px-4 py-3 border-b border-line">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15px] font-medium">{p.title}</h2>
                      {!p.verified && <Chip tone="warn">Protocol Unverified</Chip>}
                    </div>
                    <p className="mt-1 text-[12.5px] text-ink-2">
                      {p.description} {p.url && <External href={p.url}>Protocol</External>}
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[14px] pro-table" aria-label={p.title}>
                      <thead className="border-b border-line text-[12.5px]">
                        <tr>
                          <th>#</th>
                          {['name', 'type', 'params', 'average', ...axes].map((k) => (
                            <th
                              key={k}
                              aria-sort={sort === k ? (asc ? 'ascending' : 'descending') : 'none'}
                            >
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 whitespace-nowrap hover:text-ink"
                                onClick={() =>
                                  change({
                                    sort: k,
                                    order: (sort === k ? !asc : k === 'name' || k === 'type')
                                      ? 'asc'
                                      : null,
                                  })
                                }
                              >
                                {k === 'name' ? 'Model' : k[0].toUpperCase() + k.slice(1)}
                                {sort === k && <Arrow className={'size-3 ' + (asc ? 'pro-up' : '')} />}
                              </button>
                            </th>
                          ))}
                          <th>Source</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map((r) => (
                          <tr
                            key={r.key}
                            className="border-b border-line last:border-0 hover:bg-[#fbfbfc]"
                          >
                            <td>
                              {p.verified
                                ? 1 + entries.filter((s) => s.average > r.average).length
                                : '—'}
                            </td>
                            <td>
                              <div className="flex flex-wrap items-center gap-2">
                                <Link to={go(r)} className="font-medium text-ink hover:underline">
                                  {r.name}
                                </Link>
                                {label(r) && <span className="text-[12px] text-ink-2">{label(r)}</span>}
                                <span className="sm:hidden text-[12px] text-ink-3">
                                  {[r.type, r.params].filter(Boolean).join(' · ')}
                                </span>
                              </div>
                            </td>
                            <td>
                              <Chip>{r.type}</Chip>
                            </td>
                            <td>{r.params ?? '—'}</td>
                            <td>
                              <Link
                                to={go(r)}
                                className={
                                  'text-[15px] hover:underline ' +
                                  (r.average === max && p.verified ? 'font-semibold' : '')
                                }
                              >
                                {rate(r.average, !!r.successes)}
                              </Link>
                            </td>
                            {axes.map((axis) => (
                              <td key={axis}>{rate(r.splits[axis], !!r.successes)}</td>
                            ))}
                            <td>
                              <External href={r.sources[0].url}>
                                <Chip>{r.sources[0].resultType}</Chip>
                              </External>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )
            })}
          </Frame>
          <p className="mt-4 text-[13px] text-ink-2">
            Results from <External href={data.upstream.url}>VLA Leaderboard</External>, original papers
            and independent runs. Select a model for sources, protocols and suite scores.
          </p>
        </div>
      </>
    )
  }
  function Details() {
    const { id } = useParams()
    const [query] = useSearchParams()
    const entries = results.filter((r) => r.modelId === id)
    useResultAnchor(id)
    const model = entries[0]
    if (!model) return <div className="mx-auto max-w-site px-6 py-20">Model not found.</div>
    const labels = { paper: 'Paper', code: 'GitHub', project_page: 'Project', model: 'Hugging Face' }
    return (
      <div className="mx-auto max-w-site px-6 pt-10 pb-16">
        <Link className="text-[13px] text-ink-2 hover:text-ink" to={root + '?' + query + '#board'}>
          ← LIBERO-PRO
        </Link>
        <h1 className="display mt-6 text-[40px] sm:text-[48px]">{model.name}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
          <Chip>{model.type}</Chip>
          {model.family && <Chip>{model.family}</Chip>}
          {model.interface && <Action kind={model.interface} />}
          {model.params && <Chip>{model.params} parameters</Chip>} {model.organization}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {Object.entries(model.links).map(
            ([k, v]) =>
              v && (
                <Button key={k} href={v} variant="outline">
                  {labels[k] || k}
                </Button>
              ),
          )}
          {model.ruaId && (
            <Link className="pro-link text-[13px]" to={'/model/' + model.ruaId + '/'}>
              View LIBERO results
            </Link>
          )}
        </div>
        {entries.map((r) => {
          const p = protocols[r.protocol]
          const cols = Object.keys(metrics).filter(
            (key) => !r.successes || Object.hasOwn(r.details, 'goal_' + key),
          )
          return (
            <section
              key={r.key}
              id={r.successes ? r.protocol : undefined}
              className="mt-6 rounded-xl border border-line bg-card px-6 py-6 pro-detail"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-medium">
                  {r.successes ? p.title : label(r) || r.actionHead || model.name}
                </h2>
                <Chip>{r.sources[0].resultType}</Chip>
                {!p.verified && <Chip tone="warn">Protocol Unverified</Chip>}
              </div>
              {r.successes && <p className="mt-1 text-[13px]">{label(r)}</p>}
              <dl className="mt-4 flex flex-wrap gap-x-7 gap-y-2">
                {['average', ...axes].map((k) => (
                  <div key={k}>
                    <dt className="text-[13px] text-ink-2">{k[0].toUpperCase() + k.slice(1)}</dt>
                    <dd className="display text-[24px] tnum">
                      {rate(k === 'average' ? r.average : r.splits[k], !!r.successes)}
                    </dd>
                    {r.successes && (k === 'average' || k in r.successes) && (
                      <dd className="text-[12px] tnum text-ink-3">
                        {k === 'average'
                          ? counts(r.total, p.episodes)
                          : counts(r.successes[k], p.splits[k])}
                      </dd>
                    )}
                  </div>
                ))}
              </dl>
              <p className="mt-4">
                {!r.successes && p.title + ' · '}
                {p.description} {p.url && <External href={p.url}>Protocol</External>}
              </p>
              {p.splits && !r.successes && (
                <p>
                  {Object.entries(p.splits)
                    .map(([k, n]) => k + ' ' + n)
                    .join(' · ')}{' '}
                  episodes
                </p>
              )}
              {r.reportedProtocol && <p>Reported protocol · {r.reportedProtocol}</p>}
              {Object.keys(r.details).length > 0 && (
                <div className="overflow-x-auto">
                  <table className="mt-4 text-[13px] tnum">
                    <thead>
                      <tr>
                        <th>Suite</th>
                        {cols.map((k) => (
                          <th key={k}>{metrics[k]}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries({
                        goal: 'Goal',
                        spatial: 'Spatial',
                        obj: 'Object',
                        l10: r.successes ? 'Long' : 'LIBERO-10',
                      }).map(([k, name]) => (
                        <tr key={k}>
                          <td>{name}</td>
                          {cols.map((a) => (
                            <td key={a}>{rate(r.details[k + '_' + a])}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {r.notes && <p className="mt-3">{r.notes}</p>}
              {r.correction && (
                <p>
                  Originally {rate(r.originalAverage)}. {r.correction.reason}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-4">
                {r.sources.map((s, i) => (
                  <React.Fragment key={s.url}>
                    <External href={s.url}>
                      {i && r.alsoListed ? 'Also listed in SPAR' : s.label}{' '}
                      {[s.version, s.table].filter(Boolean).join(' · ')}
                    </External>
                    {s.verifiedUrl && (
                      <External href={s.verifiedUrl}>Checked against {s.verifiedVersion}</External>
                    )}
                  </React.Fragment>
                ))}
                {r.splitSource && <External href={r.splitSource}>Perturbation scores</External>}
                {r.checkpointUrl && <External href={r.checkpointUrl}>Checkpoint</External>}
              </div>
            </section>
          )
        })}
      </div>
    )
  }
  function meta(pathname) {
    const id = pathname.split('/')[3]
    return {
      title: [results.find((r) => r.modelId === id)?.name, 'LIBERO-PRO', 'RUA Leaderboard']
        .filter(Boolean)
        .join(' | '),
      canonical: base + pathname.slice(1),
    }
  }
  const original = 'https://leaderboard.ieai.cc/'
  function play(bench, model, sample) {
    const prefix = bench === 'libero' ? '' : encodeURIComponent(bench) + '/'
    location.assign(
      original +
        prefix +
        'sample/' +
        encodeURIComponent(model) +
        '/?sample=' +
        encodeURIComponent(sample),
    )
  }
  function Replay() {
    const target = original + location.pathname.slice(base.length) + location.search + location.hash
    React.useEffect(() => location.replace(target), [target])
    return (
      <a className="pro-link" href={target}>
        Open this trace and 3D replay on the original RUA site
      </a>
    )
  }
  return {
    Board,
    Details,
    FromLibero,
    Comparison,
    withTab,
    Theme,
    meta,
    Replay,
    play,
    subtitle: count + ' models · ' + results.length + ' results',
  }
}
