import { useState } from 'react'
import { monthLabel } from '../lib/dates'
import { money } from '../lib/money'
import { change, insights, signedMoney, signedPct } from '../lib/reports'
import type { Category, Projection, ReportSummary } from '../lib/types'
import { ReportLineChart, type ReportSeries } from './ReportLineChart'
import { locale, useText } from '../lib/i18n'

const shortMonth = (m: string) => new Intl.DateTimeFormat(locale(), { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`)).replace('.', '')
export const shortDate = (date: string) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`)).replace('.', '')
export const fullDate = (date: string) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`)).replace('.', '')
const longDate = (date: string) => new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))

/** Diferencia contra el periodo anterior: importe siempre que haya datos y porcentaje solo si es comparable. */
export function Delta({ cur, prev, coverage, label }: { cur: number; prev: number; coverage?: string; label?: string }) {
  const t = useText()
  label ??= t('vs. periodo anterior','vs. previous period')
  if (!coverage || coverage === 'sin_datos') return <span className="report-delta is-none">{t('Sin datos para comparar','No comparison data')}</span>
  const diff = cur - prev
  const p = change(cur, prev, coverage === 'completo')
  const tone = diff > 0 ? 'is-up' : diff < 0 ? 'is-down' : 'is-flat'
  return (
    <span className={`report-delta ${tone}`}>
      <span aria-hidden="true">{diff > 0 ? '▲' : diff < 0 ? '▼' : '='}</span> <span className="num">{signedMoney(diff)}</span>{p !== null && <span className="num"> ({signedPct(p)})</span>} {label && <span className="muted">{label}</span>}
    </span>
  )
}

function Metric({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return <div className="report-metric"><dt>{label}</dt><dd className="num">{value}</dd><dd className="report-metric-detail">{children}</dd></div>
}

export function SummarySection({ report: r, categories, compareName }: { report: ReportSummary; categories: Category[]; compareName: string }) {
  const t = useText()
  const prev = r.previous
  const days = r.period?.days ?? r.elapsed_days
  const daily = days > 0 ? Math.round(r.total_cents / days) : 0
  const prevDaily = prev && prev.days > 0 ? Math.round(prev.total_cents / prev.days) : 0
  const name = (id: string) => categories.find((c) => c.id === id)?.name ?? t('Categoría','Category')
  const list = insights(r, name)
  return (
    <section aria-labelledby="h-summary" id="resumen" className="report-section">
      <h2 id="h-summary" className="report-section-title">{t('Resumen del periodo','Period summary')}</h2>
      <dl className="report-metrics">
        <Metric label={t('Gasto neto','Net spending')} value={money(r.total_cents)}><Delta cur={r.total_cents} prev={prev?.total_cents ?? 0} coverage={prev?.coverage} /></Metric>
        <Metric label={t('Compras','Purchases')} value={money(r.purchase_cents)}>
          {r.purchase_count} {r.purchase_count === 1 ? t('compra','purchase') : t('compras','purchases')}{r.purchase_count > 0 && ` · ${t('promedio','average')} ${money(Math.round(r.purchase_cents / r.purchase_count))}`}<br />
          <Delta cur={r.purchase_cents} prev={prev?.purchase_cents ?? 0} coverage={prev?.coverage} label="" />
        </Metric>
        <Metric label={t('Devoluciones','Refunds')} value={money(r.refund_cents)}>
          {r.purchase_cents > 0 ? `${Math.round((r.refund_cents / r.purchase_cents) * 100)} % ${t('de lo comprado','of purchases')}` : t('Sin compras en el periodo','No purchases in this period')}<br />
          <Delta cur={r.refund_cents} prev={prev?.refund_cents ?? 0} coverage={prev?.coverage} label="" />
        </Metric>
        <Metric label={t('Promedio diario','Daily average')} value={money(daily)}>{days} {days === 1 ? t('día','day') : t('días','days')} · <Delta cur={daily} prev={prevDaily} coverage={prev?.coverage} label="" /></Metric>
      </dl>
      {prev && <p className="small muted report-compare-line">{t('Comparado con','Compared with')} {compareName}: {fullDate(prev.from)} – {fullDate(prev.to)} ({prev.days} {t('días','days')}){prev.coverage === 'parcial' ? t('. Empezaste a registrar a mitad de ese periodo: se muestran importes, no porcentajes.','. You started recording midway through that period, so amounts rather than percentages are shown.') : prev.coverage === 'sin_datos' ? t('. No hay movimientos registrados en esas fechas.','. No transactions were recorded on those dates.') : '.'}</p>}
      <section className="panel report-card report-insights" aria-labelledby="h-insights">
        <h3 id="h-insights">{t('Conclusiones','Insights')}</h3>
        {list.length === 0 ? <p className="small muted">{t('Todavía no hay suficientes movimientos para sacar conclusiones de este periodo.','There are not enough transactions for insights about this period yet.')}</p> : (
          <ul>{list.map((x, i) => <li key={i} className={`is-${x.tone}`}><span aria-hidden="true">{x.tone === 'up' ? '▲' : x.tone === 'down' ? '▼' : '•'}</span>{x.text}</li>)}</ul>
        )}
      </section>
    </section>
  )
}

/** Evolución del periodo contra el anterior, por tramo o acumulada; con el cierre estimado del mes en curso. */
export function EvolutionSection({ report: r, projection, current, compareName }: { report: ReportSummary; projection?: Projection; current: string; compareName: string }) {
  const t = useText()
  const series = r.series ?? []
  const g = r.period?.granularity ?? 'month'
  const [mode, setMode] = useState<'tramo' | 'acumulado'>(g === 'day' ? 'acumulado' : 'tramo')
  if (series.length === 0) return null
  const labels = series.map((p) => (g === 'month' ? shortMonth(p.start.slice(0, 7)) : shortDate(p.start)))
  const details = series.map((p) => (g === 'month' ? `${monthLabel(p.start.slice(0, 7))}${p.start.slice(0, 7) === current ? t(' (en curso)',' (current)') : ''}` : g === 'week' ? t(`Semana del ${shortDate(p.start)} al ${shortDate(p.end)}`,`Week from ${shortDate(p.start)} to ${shortDate(p.end)}`) : longDate(p.start)))
  const acc = (v: number[]) => v.reduce<number[]>((out, x) => [...out, (out.at(-1) ?? 0) + x], [])
  const net = series.map((p) => p.net_cents)
  const prevVals = series.map((p) => p.previous_cents)
  const cur = mode === 'acumulado' ? acc(net) : net
  const before = mode === 'acumulado' ? acc(prevVals) : prevVals
  const hasPrev = r.previous && r.previous.coverage !== 'sin_datos'
  const s: ReportSeries[] = [{ name: t('Periodo actual','Current period'), values: cur }]
  if (hasPrev) s.push({ name: r.period?.compare === 'year' ? t('Año anterior','Previous year') : t('Periodo anterior','Previous period'), values: before, secondary: true })
  // El mes en curso por meses: un tramo punteado hasta el cierre estimado, con su rango.
  const last = series.length - 1
  const projected = projection && g === 'month' && mode === 'tramo' && series[last].start.slice(0, 7) === current && projection.month === current && last > 0
  if (projected) {
    const values: (number | null)[] = series.map(() => null)
    values[last - 1] = cur[last - 1]
    values[last] = projection!.projected_cents
    const band = projection!.low_cents !== null && projection!.high_cents !== null
      ? { name: t('rango 95 %','95% range'), low: values.map((v, i) => (i === last ? projection!.low_cents : v)), high: values.map((v, i) => (i === last ? projection!.high_cents : v)) }
      : undefined
    s.push({ name: t('Cierre estimado del mes','Projected month-end'), values, dashed: true, band })
  }
  const granularity = g === 'day' ? t('por día','by day') : g === 'week' ? t('por semana','by week') : t('por mes','by month')
  return (
    <section className="panel report-card" aria-labelledby="h-evolution" id="evolucion">
      <div className="section-head">
        <div><h2 id="h-evolution">{t('Evolución del gasto','Spending over time')}</h2><p className="small muted">{t('Gasto neto','Net spending')} {granularity}{mode === 'acumulado' ? t(', acumulado',', cumulative') : ''}{hasPrev ? t(`, junto ${compareName.replace(/^el /, 'al ')}`,`, alongside ${compareName}`) : ''}.</p></div>
        <div className="seg" role="group" aria-label={t('Forma de ver la evolución','Spending chart view')}>
          <button aria-pressed={mode === 'tramo'} onClick={() => setMode('tramo')}>{g === 'day' ? t('Por día','By day') : g === 'week' ? t('Por semana','By week') : t('Por mes','By month')}</button>
          <button aria-pressed={mode === 'acumulado'} onClick={() => setMode('acumulado')}>{t('Acumulado','Cumulative')}</button>
        </div>
      </div>
      <ReportLineChart key={mode} label={t('Detalle del tramo','Period details')} labels={labels} details={details} series={s} />
      {projected && <p className="small muted">{t('La línea punteada es una estimación del cierre de este mes, no un gasto real.','The dotted line is an estimate for this month, not actual spending.')}</p>}
      <details className="more"><summary>{t('Ver como tabla','View as table')}</summary>
        <div className="report-table-scroll" tabIndex={0}><table className="report-table report-forecast-table"><caption className="sr-only">{t('Gasto neto del periodo','Net spending in the period')} {granularity}{hasPrev ? ` ${t('y','and')} ${compareName}` : ''}</caption>
          <thead><tr><th scope="col">{t('Tramo','Interval')}</th><th scope="col">{t('Compras','Purchases')}</th><th scope="col">{t('Devoluciones','Refunds')}</th><th scope="col">{t('Neto','Net')}</th>{hasPrev && <th scope="col">{t('Anterior','Previous')}</th>}</tr></thead>
          <tbody>{series.map((p, i) => <tr key={p.start}><th scope="row">{details[i]}</th><td className="num">{money(p.purchase_cents)}</td><td className="num">{money(p.refund_cents)}</td><td className="num">{money(p.net_cents)}</td>{hasPrev && <td className="num muted">{money(p.previous_cents)}</td>}</tr>)}</tbody>
          <tfoot><tr><th scope="row">Total</th><td className="num">{money(r.purchase_cents)}</td><td className="num">{money(r.refund_cents)}</td><td className="num">{money(r.total_cents)}</td>{hasPrev && <td className="num">{money(r.previous!.total_cents)}</td>}</tr></tfoot>
        </table></div>
      </details>
    </section>
  )
}

/** Categorías del periodo: peso, cambio contra el anterior y acceso directo a filtrar por una. */
export function CategoriesSection({ report: r, categories, onFilter, filtered }: { report: ReportSummary; categories: Category[]; onFilter: (id: string) => void; filtered: boolean }) {
  const t = useText()
  const [all, setAll] = useState(false)
  const cat = (id: string) => categories.find((c) => c.id === id)
  const changes = new Map((r.category_changes ?? []).map((c) => [c.id, c]))
  const positive = r.by_category.reduce((t, x) => t + Math.max(0, x.spent_cents), 0)
  const rows = r.by_category
  const shown = all ? rows : rows.slice(0, 6)
  const coverage = r.previous?.coverage
  return (
    <section className="panel report-card" aria-labelledby="h-rcat" id="categorias">
      <div className="section-head"><div><h2 id="h-rcat">{t('Categorías','Categories')}</h2><p className="small muted">{t('En qué se fue tu gasto y cómo cambió','Where your spending went and how it changed')}{filtered ? '' : t('. Toca una para ver solo esa categoría','. Select one to filter to that category')}.</p></div></div>
      {rows.length === 0 ? <p className="muted small">{t('Sin gastos en este periodo.','No expenses in this period.')}</p> : (
        <>
          <ul className="report-category-list">
            {shown.map((x) => {
              const c = cat(x.id)
              const ch = changes.get(x.id)
              const share = positive > 0 ? Math.max(0, Math.round((x.spent_cents / positive) * 100)) : 0
              return (
                <li key={x.id}>
                  <button type="button" className="report-category-row" onClick={() => onFilter(x.id)} disabled={filtered} aria-label={`${c?.name ?? t('Categoría','Category')}: ${money(x.spent_cents)}, ${share} % ${t('del gasto','of spending')}${filtered ? '' : t('. Filtrar por esta categoría','. Filter by this category')}`}>
                    <span className="category-symbol" style={{ background: `color-mix(in srgb, ${c?.color ?? '#888'} 16%, transparent)` }} aria-hidden="true">{c?.icon || '•'}</span>
                    <span className="grow">
                      <span className="report-category-top"><strong>{c?.name ?? t('Categoría','Category')}</strong><span className="num">{money(x.spent_cents)}</span></span>
                      <span className="track" aria-hidden="true"><span className="fill" style={{ width: `${share}%`, background: c?.color ?? 'var(--accent)' }} /></span>
                      <span className="report-category-meta small"><span className="muted">{share} % {t('del gasto','of spending')}</span>{ch && <Delta cur={ch.current_cents} prev={ch.previous_cents} coverage={coverage} label="" />}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {rows.length > 6 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAll((v) => !v)} aria-expanded={all}>{all ? t('Ver menos','Show less') : t(`Ver todas (${rows.length})`,`View all (${rows.length})`)}</button>}
          <details className="more"><summary>{t('Ver como tabla','View as table')}</summary>
            <div className="report-table-scroll" tabIndex={0}><table className="report-table report-forecast-table"><caption className="sr-only">{t('Gasto por categoría en el periodo y en el anterior','Spending by category in this and the previous period')}</caption>
              <thead><tr><th scope="col">{t('Categoría','Category')}</th><th scope="col">{t('Periodo','Period')}</th><th scope="col">{t('Anterior','Previous')}</th><th scope="col">{t('Diferencia','Difference')}</th><th scope="col">{t('Cambio','Change')}</th></tr></thead>
              <tbody>{(r.category_changes ?? []).map((c) => <tr key={c.id}><th scope="row">{cat(c.id)?.name ?? t('Categoría','Category')}</th><td className="num">{money(c.current_cents)}</td><td className="num">{money(c.previous_cents)}</td><td className="num">{signedMoney(c.diff_cents)}</td><td className="num">{c.pct === null ? '—' : signedPct(c.pct)}</td></tr>)}</tbody>
            </table></div>
          </details>
        </>
      )}
    </section>
  )
}

export function MerchantsCard({ report: r }: { report: ReportSummary }) {
  const t = useText()
  const list = r.merchants ?? []
  const coverage = r.previous?.coverage
  return (
    <section className="panel report-card" aria-labelledby="h-merchants">
      <div className="section-head"><div><h2 id="h-merchants">{t('Comercios con más gasto','Top merchants')}</h2><p className="small muted">{t('Gasto neto en cada comercio durante el periodo.','Net spending at each merchant during the period.')}</p></div></div>
      {list.length === 0 ? <p className="small muted">{t('Sin compras con comercio registrado en este periodo.','No purchases with a recorded merchant in this period.')}</p> : (
        <ol className="report-merchants">
          {list.map((m) => (
            <li key={m.name}>
              <span className="grow"><strong>{m.name}</strong><span className="small muted"> · {m.purchase_count} {m.purchase_count === 1 ? t('compra','purchase') : t('compras','purchases')}</span><br /><Delta cur={m.spent_cents} prev={m.previous_cents} coverage={coverage} label="" /></span>
              <span className="num">{money(m.spent_cents)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
