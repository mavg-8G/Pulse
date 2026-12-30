import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useViewScroll } from '../lib/viewState'
import { QueryFeedback } from '../components/QueryFeedback'
import { useSearchParams } from 'react-router-dom'
import { MonthSwitch } from '../components/AppShell'
import { useToast } from '../components/Toast'
import { CategoriesSection, Delta, EvolutionSection, fullDate, MerchantsCard, SummarySection } from '../components/ReportAnalytics'
import { ForecastSection } from '../components/ReportForecast'
import { AccountEvolution, SpendingHeatmap, WeekdayChart } from '../components/ReportCharts'
import { api, ApiError, errorMessage, get } from '../lib/api'
import { monthLabel, monthOf, shiftMonth } from '../lib/dates'
import { centsToInput, money, moneyShort, parseAmount } from '../lib/money'
import { useAccounts, useCategories, useMe } from '../lib/queries'
import { apiQuery, defaultState, readState, saveState, stateParams, stateRange, type Preset, type ReportState } from '../lib/reports'
import type { Account, Category, Projection, Reconciliation, ReportSummary } from '../lib/types'
import { useText } from '../lib/i18n'

// short: lo que se ve en pantallas angostas; el nombre accesible siempre es el completo.
const presets: { id: Preset; label: string; short: string; en: string; enShort: string }[] = [
  { id: '1', label: 'Este mes', short: 'Mes', en:'This month', enShort:'Month' },
  { id: '3', label: '3 meses', short: '3 m', en:'3 months', enShort:'3 m' },
  { id: '6', label: '6 meses', short: '6 m', en:'6 months', enShort:'6 m' },
  { id: '12', label: '12 meses', short: '12 m', en:'12 months', enShort:'12 m' },
  { id: 'custom', label: 'Elegir', short: 'Elegir', en:'Custom', enShort:'Custom' },
]

// Las consultas de reportes comparten el límite de concurrencia del servidor.
const reportRetry = {
  retry: (attempt: number, error: Error) =>
    attempt < 2 && (!(error instanceof ApiError) || error.status === 429 || error.status < 400 || error.status >= 500),
  retryDelay: (attempt: number, error: Error) =>
    error instanceof ApiError && error.status === 429 ? (error.retryAfterMs ?? 5000) : 1000 * 2 ** attempt,
}

export function Reports() {
  const t = useText()
  const { data: me } = useMe()
  const tz = me?.timezone ?? 'America/Guayaquil'
  const current = monthOf(new Date(), tz)
  const [search, setSearch] = useSearchParams()
  const state = useMemo(() => readState(search, current), [search, current])
  // Los filtros viven en la URL (se pueden compartir y sobreviven al recargar) y en la sesión (vuelven al regresar).
  useEffect(() => {
    saveState(state)
    const want = stateParams(state).toString()
    if (search.toString() !== want) setSearch(stateParams(state), { replace: true })
  }, [state, search, setSearch])
  const update = (patch: Partial<ReportState>) => setSearch(stateParams({ ...state, ...patch }))
  const range = stateRange(state, current)
  const query = apiQuery(state, current)
  const filterQuery = apiQuery(state, current, false)
  const { data: r, isLoading, isFetching, error, refetch } = useQuery({ ...reportRetry, queryKey: ['reports', query], queryFn: ({ signal }) => get<ReportSummary>(`/api/reports/summary?${query}`, signal) })
  const projection = useQuery({ ...reportRetry, queryKey: ['projection', filterQuery], queryFn: ({ signal }) => get<Projection>(`/api/reports/projection${filterQuery ? `?${filterQuery}` : ''}`, signal) })
  useViewScroll('reports', query, !!r)
  const { data: categories = [] } = useCategories()
  const { data: accounts = [] } = useAccounts(true)
  useEffect(() => {
    if (state.category && categories.length && !categories.some((c) => c.id === state.category && !c.parent_id)) update({ category: '' })
    else if (state.account && accounts.length && !accounts.some((a) => a.id === state.account && !a.merged_into)) update({ account: accounts.find((a) => a.id === state.account)?.merged_into ?? '' })
  }, [state.category, state.account, categories, accounts])
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const cats = new Map(categories.map((c) => [c.id, c]))
  const accs = new Map(accounts.map((a) => [a.id, a]))
  const roots = categories.filter((c) => !c.parent_id)
  const mains = accounts.filter((a) => !a.merged_into)
  const active = (state.category ? 1 : 0) + (state.account ? 1 : 0)
  const compareName = state.compare === 'year' ? t('el mismo periodo del año pasado','the same period last year') : t('el periodo anterior','the previous period')
  const scope = [state.category && cats.get(state.category)?.name, state.account && accs.get(state.account)?.name].filter(Boolean).join(' · ')

  async function exportCsv() {
    setBusy(true)
    try {
      const csv = await api<string>('GET', `/api/reports/export.csv?${apiQuery({ ...state, compare: 'previous' }, current)}`) // pide step-up si hace falta
      const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })) // BOM: Excel lee bien las tildes
      const a = Object.assign(document.createElement('a'), { href: url, download: `pulse-${range.from}-a-${range.to}${active ? '-filtrado' : ''}.csv` })
      a.click()
      URL.revokeObjectURL(url)
      toast(active ? t('CSV descargado con los filtros aplicados','CSV downloaded with filters applied') : t('CSV descargado','CSV downloaded'))
    } catch (e) {
      toast(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="page-head">
        <div><p className="page-kicker">{t('Una mirada más amplia','A wider view')}</p><h1>{t('Reportes','Reports')}</h1><p className="page-description">{t('En qué gastas, cómo cambia tu consumo y cuánto podrías gastar después.','Where you spend, how it changes and what you might spend next.')}</p></div>
      </div>
      <p className="small muted">{t('Los reportes y la conciliación incluyen movimientos en USD. Los gastos en EUR se muestran por separado en Movimientos y se incluyen en la exportación CSV.','Reports and reconciliation include USD transactions. EUR expenses appear separately in Activity and are included in CSV exports.')}</p>
      {r && Object.entries(r.other_currencies ?? {}).length > 0 && <p className="small">{t('Otras monedas en este período','Other currencies in this period')}: {Object.entries(r.other_currencies ?? {}).map(([currency, total]) => money(total, currency)).join(' · ')}</p>}
      <section className="panel report-toolbar" aria-label={t('Periodo y filtros','Period and filters')}>
        <div className="report-toolbar-main">
          <div className="seg report-presets" role="group" aria-label={t('Periodo','Period')}>
            {presets.map((p) => <button key={p.id} aria-pressed={state.preset === p.id} aria-label={t(p.label,p.en)} onClick={() => update(p.id === 'custom' ? { preset: 'custom', from: range.from, to: range.to } : { preset: p.id })}><span className="preset-long" aria-hidden="true">{t(p.label,p.en)}</span><span className="preset-short" aria-hidden="true">{t(p.short,p.enShort)}</span></button>)}
          </div>
          <div className="report-toolbar-actions">
            <button type="button" className="btn btn-sm report-filters-toggle" aria-expanded={filtersOpen} aria-controls="report-filters" onClick={() => setFiltersOpen((v) => !v)}>{t('Filtros','Filters')}{active ? ` (${active})` : ''}</button>
            <button type="button" className="btn btn-sm" onClick={exportCsv} disabled={busy}>{busy ? t('Exportando…','Exporting…') : t('Exportar CSV','Export CSV')}</button>
          </div>
        </div>
        <div id="report-filters" className={`report-filter-row ${filtersOpen ? 'is-open' : ''}`}>
          {state.preset === 'custom' && (
            <>
              <label className="field-inline">{t('Desde','From')}<input className="input" type="month" value={range.from} min={shiftMonth(range.to, -35)} max={range.to} onChange={(e) => e.target.value && update({ from: e.target.value })} /></label>
              <label className="field-inline">{t('Hasta','To')}<input className="input" type="month" value={range.to} min={range.from} max={current} onChange={(e) => e.target.value && update({ to: e.target.value })} /></label>
            </>
          )}
          <label className="field-inline">{t('Comparar con','Compare with')}<select className="input" value={state.compare} onChange={(e) => update({ compare: e.target.value as ReportState['compare'] })}><option value="previous">{t('Periodo anterior','Previous period')}</option><option value="year">{t('Mismo periodo del año pasado','Same period last year')}</option></select></label>
          <label className="field-inline">{t('Categoría','Category')}<select className="input" value={state.category} onChange={(e) => update({ category: e.target.value })}><option value="">{t('Todas','All')}</option>{roots.map((c) => <option key={c.id} value={c.id}>{c.name}{c.archived ? t(' (archivada)',' (archived)') : ''}</option>)}</select></label>
          <label className="field-inline">{t('Cuenta','Account')}<select className="input" value={state.account} onChange={(e) => update({ account: e.target.value })}><option value="">{t('Todas','All')}</option>{mains.map((a) => <option key={a.id} value={a.id}>{a.name}{a.archived ? t(' (archivada)',' (archived)') : ''}</option>)}</select></label>
          {(active > 0 || state.preset !== defaultState.preset || state.compare !== 'previous') && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSearch(stateParams(defaultState))}>{t('Restablecer','Reset')}</button>}
        </div>
        <p className="small muted report-period-line" aria-live="polite">
          {r?.period ? <>{fullDate(r.period.from)} – {fullDate(r.period.to)} · {r.period.days} {r.period.days === 1 ? t('día','day') : t('días','days')}</> : <>{monthLabel(range.from)} – {monthLabel(range.to)}</>}
          {scope && <> · {t('solo','only')} <strong>{scope}</strong></>}
          {isFetching && !isLoading && <span role="status"> · {t('Actualizando…','Updating…')}</span>}
        </p>
      </section>
      <nav className="report-jump" aria-label={t('Secciones de Reportes','Report sections')}>
        {[['resumen', t('Resumen','Summary')], ['evolucion', t('Evolución','Trends')], ['categorias', t('Categorías','Categories')], ['cuentas', t('Cuentas','Accounts')], ['proyecciones', t('Proyecciones','Forecasts')], ['habitos', t('Hábitos','Habits')]].map(([id, label]) => <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'paused' ? 'instant' : 'smooth', block: 'start' }) }}>{label}</a>)}
      </nav>
      {isLoading && <ReportSkeleton />}
      {error && !r && (
        <div className="panel report-card report-error" role="alert"><h2>{t('No se pudo cargar el reporte','Could not load the report')}</h2><p className="muted">{errorMessage(error)}</p><button className="btn btn-sm" onClick={() => refetch()}>{t('Reintentar','Retry')}</button></div>
      )}
      {error && r && <QueryFeedback error={error} retry={refetch} />}
      {r && (
        <div className={`report-body ${isFetching ? 'is-refreshing' : ''}`}>
          {r.purchase_count === 0 && r.refund_cents === 0 && (
            <div className="panel report-card report-empty"><h2>{t('Sin movimientos en este periodo','No transactions in this period')}</h2><p className="muted">{active ? t('Prueba con otros filtros o un periodo más largo.','Try other filters or a longer period.') : t('Registra gastos o elige un periodo más largo para ver tus tendencias.','Record expenses or choose a longer period to see your trends.')}</p></div>
          )}
          <SummarySection report={r} categories={categories} compareName={compareName} />
          <EvolutionSection report={r} projection={projection.data} current={current} compareName={compareName} />
          <div className="report-grid">
            <CategoriesSection report={r} categories={categories} filtered={!!state.category} onFilter={(id) => update({ category: id })} />
            <MerchantsCard report={r} />
          </div>
          <div className="report-grid" id="cuentas">
            <AccountSpending report={r} accountName={(id) => accs.get(id)?.name ?? t('Cuenta','Account')} account={(id) => accs.get(id)} category={(id) => cats.get(id)} />
            {r.months.length > 1 && <AccountEvolution report={r} accounts={accounts} />}
          </div>
          <ForecastSection projection={projection.data} projectionError={projection.error ? errorMessage(projection.error) : undefined} projectionLoading={projection.isLoading} forecast={r.forecast} categories={categories} scope={scope} />
          {projection.error && <button className="btn btn-sm" onClick={() => projection.refetch()}>{t('Reintentar proyección','Retry forecast')}</button>}
          <div className="report-grid" id="habitos">
            <WeekdayChart report={r} />
            <SpendingHeatmap report={r} />
          </div>
        </div>
      )}
      <ReconciliationCard current={current} accountName={(id) => accs.get(id)?.name ?? t('Cuenta','Account')} />
    </>
  )
}

function ReportSkeleton() {
  const t = useText()
  return (
    <div className="report-skeleton" role="status" aria-label={t('Cargando reporte','Loading report')}>
      <div className="report-metrics">{[0, 1, 2, 3].map((i) => <div key={i} className="report-metric skeleton-block" />)}</div>
      <div className="panel skeleton-block report-skeleton-chart" />
    </div>
  )
}

/** Gasto del periodo por cuenta o tarjeta, con su reparto por categoría. */
function AccountSpending({ report: r, accountName, account, category }: { report: ReportSummary; accountName: (id: string) => string; account: (id: string) => Account | undefined; category: (id: string) => Category | undefined }) {
  const t = useText()
  const positive = r.by_account.reduce((t, x) => t + Math.max(0, x.spent_cents), 0)
  return (
    <section className="panel report-card" aria-labelledby="h-racc">
      <div className="section-head"><div><h2 id="h-racc">{t('Por cuenta','By account')}</h2><p className="small muted">{t('Toca una cuenta para ver en qué categorías se gastó.','Select an account to see its spending by category.')}</p></div></div>
      {r.by_account.length === 0 ? <p className="muted small">{t('Sin gastos en este periodo.','No expenses in this period.')}</p> : (
        <div className="account-spend-list">
          {r.by_account.map((x) => {
            const acc = account(x.id)
            const rows = r.account_categories.filter((c) => c.account_id === x.id)
            const plus = rows.reduce((t, c) => t + Math.max(0, c.spent_cents), 0)
            const pct = positive > 0 ? Math.round(Math.max(0, x.spent_cents) / positive * 100) : 0
            const count = r.account_purchases?.[x.id] ?? 0
            return (
              <details key={x.id} className="breakdown-item account-spend">
                <summary>
                  <span className="category-symbol" style={{ background: `color-mix(in srgb, ${acc?.color ?? '#888'} 14%, transparent)` }} aria-hidden="true">{acc?.icon || '•'}</span>
                  <span className="grow"><strong>{accountName(x.id)}</strong><span className="small muted"> · {count} {count === 1 ? t('compra','purchase') : t('compras','purchases')}</span>
                    <span className="account-spend-split" aria-hidden="true">{rows.filter((c) => c.spent_cents > 0).map((c) => <span key={c.category_id} style={{ width: `${plus > 0 ? c.spent_cents / plus * 100 : 0}%`, background: category(c.category_id)?.color ?? 'var(--accent)' }} />)}</span></span>
                  <span className="num breakdown-amount"><strong>{money(x.spent_cents)}</strong><span className="small muted">{pct}% {t('del periodo','of the period')}</span><Delta cur={x.spent_cents} prev={r.previous?.by_account.find((p) => p.id === x.id)?.spent_cents ?? 0} coverage={r.previous?.coverage} label="" /></span>
                </summary>
                <div className="breakdown-body">
                  <div className="report-table-scroll" tabIndex={0}><table className="report-table report-forecast-table"><caption className="sr-only">{t('Gasto de','Spending for')} {accountName(x.id)} {t('por categoría en el periodo','by category in the period')}</caption>
                    <thead><tr><th scope="col">{t('Categoría','Category')}</th><th scope="col">{t('Compras','Purchases')}</th><th scope="col">{t('Gasto','Spending')}</th><th scope="col">{t('De la cuenta','Of account')}</th></tr></thead>
                    <tbody>{rows.map((c) => <tr key={c.category_id}><th scope="row">{category(c.category_id)?.name ?? t('Categoría','Category')}</th><td className="num">{c.purchase_count}</td><td className="num">{money(c.spent_cents)}</td><td className="num muted">{x.spent_cents > 0 ? Math.round(c.spent_cents / x.spent_cents * 100) : 0}%</td></tr>)}</tbody>
                  </table></div>
                </div>
              </details>
            )
          })}
        </div>
      )}
    </section>
  )
}

/** Conciliación: lo registrado en Pulse por cuenta contra el total del estado de cuenta. */
function ReconciliationCard({ current, accountName }: { current: string; accountName: (id: string) => string }) {
  const t = useText()
  const [month, setMonth] = useState(shiftMonth(current, -1))
  const qc = useQueryClient()
  const { data, error, refetch } = useQuery({ ...reportRetry, queryKey: ['reconciliation', month], queryFn: ({ signal }) => get<Reconciliation>(`/api/reports/reconciliation?month=${month}`, signal) })
  return (
    <section className="panel report-card section" aria-labelledby="h-recon">
      <div className="section-head">
        <div><h2 id="h-recon">{t('Conciliación','Reconciliation')}</h2><p className="small muted">{t('Escribe el total de tu estado de cuenta: la diferencia delata correos que no llegaron.','Enter your statement total: a difference can reveal missing emails.')}</p></div>
        <MonthSwitch month={month} onChange={setMonth} label={monthLabel(month)} />
      </div>
      <ul className="list">
        {data?.accounts.map((a) => <ReconRow key={`${month}-${a.account_id}`} month={month} name={accountName(a.account_id)} row={a} onSaved={() => qc.invalidateQueries({ queryKey: ['reconciliation', month] })} />)}
      </ul>
      {error && <QueryFeedback error={error} retry={refetch} />}
    </section>
  )
}

function ReconRow({ month, name, row, onSaved }: { month: string; name: string; row: Reconciliation['accounts'][number]; onSaved: () => void }) {
  const t = useText()
  const [value, setValue] = useState(row.statement_cents === null ? '' : centsToInput(row.statement_cents))
  const [error, setError] = useState('')
  async function save() {
    const cents = value.trim() === '' ? null : parseAmount(value)
    if (value.trim() !== '' && cents === null) return setError(t('Monto inválido','Invalid amount'))
    if (cents === row.statement_cents) return
    setError('')
    try {
      await api('PUT', '/api/statements', { account_id: row.account_id, month, total_cents: cents })
      onSaved()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  const d = row.difference_cents
  const verdict = d === null ? null : d === 0 ? { cls: 'st-ok', text: t('Cuadra','Matches') } : d > 0 ? { cls: 'st-warning', text: t(`Faltan ${money(d)} en Pulse`,`${money(d)} missing in Pulse`) } : { cls: 'st-over', text: t(`Pulse tiene ${money(-d)} de más`,`Pulse has ${money(-d)} extra`) }
  const inputId = `stmt-${row.account_id}`
  return (
    <li className="settings-row recon-row">
      <span className="grow"><strong>{name}</strong><br /><span className="small faint">{t('Registrado','Recorded')} {money(row.recorded_cents)}{verdict && <> · <span className={verdict.cls}>{verdict.text}</span></>}</span></span>
      <span className="recon-input">
        <label htmlFor={inputId} className="small muted">{t('Estado de cuenta','Statement')}</label>
        <input id={inputId} className="input" inputMode="decimal" placeholder={moneyShort(row.recorded_cents)} value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} aria-invalid={!!error} />
        {error && <span className="error small" role="alert">{error}</span>}
      </span>
    </li>
  )
}
