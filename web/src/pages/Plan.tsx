import { useConfirm } from '../components/Confirm'
import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { MonthSwitch } from '../components/AppShell'
import { Ring } from '../components/Charts'
import { CountUp } from '../components/CountUp'
import { Sheet } from '../components/Sheet'
import { QueryFeedback } from '../components/QueryFeedback'
import { useViewMonth, useViewScroll } from '../lib/viewState'
import { useToast } from '../components/Toast'
import { api, del, errorMessage, patch, post } from '../lib/api'
import { monthLabel, monthOf, shiftMonth } from '../lib/dates'
import { centsToInput, money, parseAmount } from '../lib/money'
import { sendOrQueue } from '../lib/outbox'
import { accountResolver, pickable } from '../lib/accounts'
import { financeKeys, useAccounts, useBreakdown, useBudgets, useCategories, useMe, useRecurring, useSummary } from '../lib/queries'
import type { Budget, BudgetLine, Recurring } from '../lib/types'
import { useSharedLanguage } from '../lib/sharedLanguage'

export function Plan() {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const ask = useConfirm()
  const toast = useToast()
  const qc = useQueryClient()
  const { data: me } = useMe()
  const tz = me?.timezone ?? 'America/Guayaquil'
  const current = monthOf(new Date(), tz)
  const [month, setMonth] = useViewMonth('plan', current)
  const { data: s, isLoading, isFetching, error, refetch } = useSummary(month)
  useViewScroll('plan', month, !!s)
  const [edit, setEdit] = useState<{ open: boolean; line?: BudgetLine }>({ open: false })
  const isCurrent = month === current
  const categoryLines = s?.lines.filter((l) => l.kind !== 'account') ?? []
  const accountLines = s?.lines.filter((l) => l.kind === 'account') ?? []
  const prev = shiftMonth(month, -1)

  async function copyPrevious() {
    if (!(await ask({ title: t(`¿Copiar el plan de ${monthLabel(prev).toLowerCase()} a ${monthLabel(month).toLowerCase()}?`,`Copy the plan from ${monthLabel(prev)} to ${monthLabel(month)}?`),
      body: t(`Cada presupuesto tendrá en ${monthLabel(month).toLowerCase()} el mismo tope que tuvo en ${monthLabel(prev).toLowerCase()}. El tope general no cambia.`,`Each budget will have the same limit in ${monthLabel(month)} as it did in ${monthLabel(prev)}. The overall limit will not change.`), confirm: t('Copiar plan','Copy plan') }))) return
    try {
      const r = await post<{ copied: number }>('/api/budgets/copy', { from: prev, to: month })
      ;['summary', 'dashboard', 'budgets'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
      toast(r.copied ? t(`Plan copiado (${r.copied} ${r.copied === 1 ? 'presupuesto' : 'presupuestos'})`,`Plan copied (${r.copied} ${r.copied === 1 ? 'budget' : 'budgets'})`) : t('No había presupuestos activos que copiar','There were no active budgets to copy'))
    } catch (e) {
      toast(errorMessage(e))
    }
  }

  return (
    <>
      <div className="page-head">
        <div><p className="page-kicker">{t('A tu ritmo','At your pace')}</p><h1>{t('Plan de gastos','Spending plan')}</h1><p className="page-description">{t('Haz espacio para lo que importa y sigue tu presupuesto.','Make room for what matters and track your budget.')}</p></div>
        <div className="row-actions" style={{ alignItems: 'center' }}>
          <MonthSwitch month={month} onChange={setMonth} label={monthLabel(month)} />
          {s && s.lines.length > 0 && month >= current && <button className="btn btn-sm" onClick={copyPrevious}>{t('Copiar plan de','Copy plan from')} {language === 'en' ? monthLabel(prev) : monthLabel(prev).toLowerCase()}</button>}
        </div>
      </div>
      <p className="small muted">{t('Los presupuestos y sus totales incluyen movimientos en USD. Los gastos en EUR se muestran por separado en Movimientos.','Budgets and their totals include USD transactions. EUR expenses appear separately in Activity.')}</p>
      {isLoading && <p className="loading">{t('Cargando…','Loading…')}</p>}
      <QueryFeedback error={error} retry={refetch} updating={isFetching && !isLoading} />
      {s && s.lines.length === 0 && (
        <div className="panel empty">
          <h3>{t('Define cuánto quieres gastar','Decide how much you want to spend')}</h3>
          <p>{t('Pon un tope mensual por categoría o por cuenta. Pulse te avisa al llegar a los porcentajes que elijas y te dice cómo cerrarás el mes a tu ritmo actual.','Set a monthly limit by category or account. Pulse alerts you at your chosen thresholds and projects the month-end at your current pace.')}</p>
          <button className="btn btn-primary" onClick={() => setEdit({ open: true })}>{t('Crear presupuesto','Create budget')}</button>
        </div>
      )}
      {s && s.lines.length > 0 && (
        <>
          {categoryLines.length > 0 && (
            <div className="plan-overview">
              <div className="tile plan-total" aria-label={t('Total del plan','Plan total')}>
                <Ring percent={Math.min(100, s.totals.percent)} tone={s.totals.status} size={150}><strong className="num">{s.totals.percent}%</strong><span>{t('del plan','of plan')}</span></Ring>
                <div className="plan-total-figures">
                  <p className="plan-total-main"><span className="muted">{t('Total del plan','Plan total')}</span><span className="num"><strong><CountUp value={s.totals.spent_cents} format={(v) => money(Math.round(v))} /></strong> {t('de','of')} {money(s.totals.budget_cents)}</span></p>
                  <Bar p={s.totals} showProjection={isCurrent} />
                  <dl className="plan-total-stats">
                    <div><dt>{s.totals.remaining_cents >= 0 ? t('Quedan','Remaining') : t('Excedido por','Over by')}</dt><dd className={`num ${s.totals.remaining_cents >= 0 ? 'st-ok' : 'st-over'}`}>{money(Math.abs(s.totals.remaining_cents))}</dd></div>
                    {isCurrent && <div><dt>{t('Cierre estimado','Projected month-end')}</dt><dd className={`num ${s.totals.projected_cents > s.totals.budget_cents ? 'st-over' : ''}`}>{money(s.totals.projected_cents)}</dd></div>}
                    <div><dt>{t('Fuera del plan','Outside the plan')}</dt><dd className="num">{money(s.unbudgeted_cents)}</dd></div>
                  </dl>
                </div>
              </div>
            </div>
          )}
          <BudgetGrid lines={categoryLines} isCurrent={isCurrent} onEdit={(l) => setEdit({ open: true, line: l })} />
          {accountLines.length > 0 && (
            <section className="section" aria-labelledby="h-account-caps">
              <div className="section-head"><h2 id="h-account-caps">{t('Topes por cuenta','Account limits')}</h2></div>
              <BudgetGrid lines={accountLines} isCurrent={isCurrent} onEdit={(l) => setEdit({ open: true, line: l })} />
            </section>
          )}
          <button className="btn" style={{ marginTop: 16 }} onClick={() => setEdit({ open: true })}>{t('Agregar presupuesto','Add budget')}</button>
          {isCurrent && <p className="small faint" style={{ marginTop: 12 }}>{t('La marca vertical indica el cierre estimado si sigues gastando al mismo ritmo.','The vertical marker shows projected month-end spending at your current pace.')}</p>}
        </>
      )}
      <SpendingBreakdown month={month} lines={categoryLines} isCurrent={isCurrent} />
      <RecurringList tz={tz} />
      <Sheet open={edit.open} title={edit.line ? t(`Presupuesto de ${edit.line.name}`,`Budget for ${edit.line.name}`) : t('Nuevo presupuesto','New budget')} onClose={() => setEdit({ open: false })}>
        <BudgetForm key={edit.line?.budget_id ?? 'new'} line={edit.line} month={month} current={current} usedCategories={categoryLines.map((l) => l.category_id)}
          usedAccounts={accountLines.map((l) => l.account_id)} onDone={() => setEdit({ open: false })} />
      </Sheet>
    </>
  )
}

/** En qué se gastó cada categoría del mes: subcategorías, comercios que más suman, devoluciones y pendientes. */
function SpendingBreakdown({ month, lines, isCurrent }: { month: string; lines: BudgetLine[]; isCurrent: boolean }) {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const { data, isLoading, error, refetch } = useBreakdown(month)
  const { data: categories = [] } = useCategories()
  const cats = new Map(categories.map((c) => [c.id, c]))
  const rows = data?.categories ?? []
  const total = rows.reduce((t, c) => t + Math.max(0, c.spent_cents), 0)
  const idle = categories.filter((c) => !c.parent_id && !c.archived && !rows.some((r) => r.id === c.id))
  return (
    <section className="section" aria-labelledby="h-breakdown">
      <div className="section-head"><div><h2 id="h-breakdown">{t('En qué se gastó','Spending breakdown')}</h2><p className="small muted">{monthLabel(month)}{isCurrent ? t(' hasta hoy',' through today') : ''} · {t('toca una categoría para ver el detalle','select a category for details')}</p></div></div>
      {error && <QueryFeedback error={error} retry={refetch} />}
      {isLoading && <p className="loading">{t('Cargando…','Loading…')}</p>}
      {data && rows.length === 0 && <p className="hint">{t('No hay movimientos en','No transactions in')} {language === 'en' ? monthLabel(month) : monthLabel(month).toLowerCase()}.</p>}
      <div className="breakdown-list">
        {rows.map((c) => {
          const cat = cats.get(c.id)
          const line = lines.find((l) => l.category_id === c.id)
          const pct = total > 0 ? Math.round(Math.max(0, c.spent_cents) / total * 100) : 0
          return (
            <details key={c.id} className="panel breakdown-item">
              <summary>
                <span className="category-symbol" style={{ background: `color-mix(in srgb, ${cat?.color ?? '#888'} 14%, transparent)` }} aria-hidden="true">{cat?.icon || '•'}</span>
                <span className="grow"><strong>{cat?.name ?? t('Categoría','Category')}</strong><span className="small muted"> · {c.purchase_count} {c.purchase_count === 1 ? t('compra','purchase') : t('compras','purchases')}{line ? ` · ${t('tope','limit')} ${money(line.budget_cents)}` : ''}</span>
                  <span className="track" aria-hidden="true"><span className="fill" style={{ width: `${pct}%`, background: cat?.color ?? 'var(--accent)' }} /></span></span>
                <span className="num breakdown-amount"><strong>{money(c.spent_cents)}</strong><span className="small muted">{pct}% {t('del mes','of the month')}</span></span>
              </summary>
              <div className="breakdown-body">
                {c.subcategories.length > 0 && (
                  <>
                    <h3 className="small">{t('Subcategorías','Subcategories')}</h3>
                    <ul className="breakdown-rows">{c.subcategories.map((x) => <li key={x.id}><span>{cats.get(x.id)?.name ?? t('Subcategoría','Subcategory')}</span><span className="num">{money(x.spent_cents)}</span></li>)}
                      {c.spent_cents !== c.subcategories.reduce((sum, x) => sum + x.spent_cents, 0) && <li className="muted"><span>{t('Directo en','Directly in')} {cat?.name ?? t('la categoría','the category')}</span><span className="num">{money(c.spent_cents - c.subcategories.reduce((sum, x) => sum + x.spent_cents, 0))}</span></li>}
                    </ul>
                  </>
                )}
                <h3 className="small">{t('Dónde','Where')}</h3>
                <ul className="breakdown-rows">
                  {c.merchants.map((m) => <li key={m.name || '-'}><span>{m.name || t('Sin comercio','No merchant')} <span className="muted small">· {m.count} {m.count === 1 ? t('movimiento','transaction') : t('movimientos','transactions')}</span></span><span className="num">{money(m.spent_cents)}</span></li>)}
                  {c.other_count > 0 && <li className="muted"><span>{t('Otros comercios','Other merchants')} · {c.other_count} {c.other_count === 1 ? t('movimiento','transaction') : t('movimientos','transactions')}</span><span className="num">{money(c.other_cents)}</span></li>}
                </ul>
                {(c.refund_cents > 0 || c.pending_review > 0) && <p className="small muted">{c.refund_cents > 0 ? t(`Incluye ${money(c.refund_cents)} en devoluciones. `,`Includes ${money(c.refund_cents)} in refunds. `) : ''}{c.pending_review > 0 ? t(`${c.pending_review} ${c.pending_review === 1 ? 'movimiento está' : 'movimientos están'} por revisar.`,`${c.pending_review} ${c.pending_review === 1 ? 'transaction needs' : 'transactions need'} review.`) : ''}</p>}
              </div>
            </details>
          )
        })}
      </div>
      {data && rows.length > 0 && idle.length > 0 && <p className="small faint" style={{ marginTop: 10 }}>{t('Sin gastos este mes','No spending this month')}: {idle.map((c) => c.name).join(', ')}.</p>}
    </section>
  )
}

function BudgetGrid({ lines, isCurrent, onEdit }: { lines: BudgetLine[]; isCurrent: boolean; onEdit: (l: BudgetLine) => void }) {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const labels = { ok:t('Vas bien','On track'), warning:t('Cuidado','Caution'), over:t('Te pasaste','Over budget') }
  if (lines.length === 0) return null
  return (
    <ul className="list section budget-grid">
      {lines.map((l) => (
        <li key={l.budget_id}>
          <button className="tx budget" style={{ display: 'block' }} onClick={() => onEdit(l)} aria-label={t(`${l.name}: ${l.percent}% usado. Editar presupuesto`,`${l.name}: ${l.percent}% used. Edit budget`)}>
            <div className="budget-top">
              <span className="budget-name">
                <Ring percent={Math.min(100, l.percent)} tone={l.status} size={52}><span className="budget-ring-icon" aria-hidden="true">{l.icon}</span></Ring>
                {l.name}
                {l.month_cap && <span className="badge">{t('Tope de este mes','This month’s limit')}</span>}
              </span>
              <span className="num">
                <strong>{money(l.spent_cents)}</strong> <span className="muted">{t('de','of')} {money(l.budget_cents)}</span>
              </span>
            </div>
            <Bar p={l} showProjection={isCurrent} />
            <div className="budget-foot">
              <span className={`st-${l.status}`}>
                {labels[l.status]}, {l.percent}% {t('usado','used')}
              </span>
              {isCurrent && l.projected_over_cents > 0 ? (
                <span className="st-warning">{t('A este ritmo te pasarás','At this pace you will exceed the limit by')} {money(l.projected_over_cents)}</span>
              ) : (
                <span>{l.remaining_cents >= 0 ? t(`Quedan ${money(l.remaining_cents)}`,`${money(l.remaining_cents)} remaining`) : t(`Excedido ${money(-l.remaining_cents)}`,`${money(-l.remaining_cents)} over`)}</span>
              )}
            </div>
            {l.rollover && l.carry_cents !== 0 && (
              <p className="small faint" style={{ marginTop: 6 }}>
                {t('Tope','Limit')} {money(l.cap_cents)} {l.carry_cents > 0 ? t(`+ ${money(l.carry_cents)} que sobró`,`+ ${money(l.carry_cents)} left over`) : t(`− ${money(-l.carry_cents)} de exceso`,`− ${money(-l.carry_cents)} overspent`)} {t('de meses anteriores','from previous months')}
              </p>
            )}
          </button>
        </li>
      ))}
    </ul>
  )
}

function Bar({ p, showProjection }: { p: { percent: number; projected_cents: number; budget_cents: number; status: string }; showProjection: boolean }) {
  const language = useSharedLanguage()
  const proj = p.budget_cents > 0 ? Math.min(100, (p.projected_cents / p.budget_cents) * 100) : 0
  return (
    <div className="track" role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100} aria-label={language === 'en' ? 'Percentage used' : 'Porcentaje usado'}>
      <div className={`fill bg-${p.status}`} style={{ width: `${Math.min(100, p.percent)}%` }} />
      {showProjection && proj > Math.min(100, p.percent) && <div className="marker" style={{ left: `calc(${proj}% - 1px)` }} />}
    </div>
  )
}

function BudgetForm({ line, month, current, usedCategories, usedAccounts, onDone }: {
  line?: BudgetLine; month: string; current: string; usedCategories: string[]; usedAccounts: string[]; onDone: () => void
}) {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const ask = useConfirm()
  const { data: categories = [] } = useCategories()
  const { data: accounts = [] } = useAccounts()
  const { data: budgets = [] } = useBudgets()
  const qc = useQueryClient()
  const toast = useToast()
  const saved: Budget | undefined = budgets.find((b) => b.id === line?.budget_id)
  const [kind, setKind] = useState<'category' | 'account'>(line?.kind ?? 'category')
  const [category, setCategory] = useState(line?.category_id ?? '')
  const [account, setAccount] = useState(line?.account_id ?? '')
  const [amount, setAmount] = useState(line ? centsToInput(line.base_cents || line.budget_cents) : '')
  const [thresholds, setThresholds] = useState(line?.thresholds ?? '50,80,100')
  const [rollover, setRollover] = useState(line?.rollover ?? false)
  const [rollFrom, setRollFrom] = useState(line?.rollover_from || current)
  const ownCap = saved?.months?.[month]
  const [monthCap, setMonthCap] = useState(ownCap ? centsToInput(ownCap) : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const availableCats = categories.filter((c) => !c.archived && (!usedCategories.includes(c.id) || c.id === line?.category_id))
  const availableAccs = pickable(accounts, line?.account_id).filter((a) => a.currency === 'USD' && !a.archived && (!usedAccounts.includes(a.id) || a.id === line?.account_id))
  const fromOptions = Array.from({ length: 13 }, (_, i) => shiftMonth(current, -i))

  const refresh = () => ['summary', 'dashboard', 'budgets'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const cents = parseAmount(amount)
    if (cents === null || cents <= 0) return setError(t('Escribe un tope válido.','Enter a valid limit.'))
    const capCents = monthCap.trim() === '' ? null : parseAmount(monthCap)
    if (monthCap.trim() !== '' && (capCents === null || capCents <= 0)) return setError(t('El tope de este mes debe ser un monto mayor a cero, o déjalo vacío.','This month’s limit must be greater than zero, or left blank.'))
    const body: Record<string, unknown> = { amount_cents: cents, thresholds, rollover }
    if (rollover && (!line?.rollover || rollFrom !== line.rollover_from)) body.rollover_from = rollFrom
    setBusy(true)
    try {
      let id = line?.budget_id
      if (line) await patch(`/api/budgets/${line.budget_id}`, body)
      else {
        if (kind === 'category' && !category) { setError(t('Elige una categoría.','Choose a category.')); return }
        if (kind === 'account' && !account) { setError(t('Elige una cuenta.','Choose an account.')); return }
        const created = await post<Budget>('/api/budgets', { ...body, ...(kind === 'category' ? { category_id: category } : { account_id: account }) })
        id = created.id
      }
      if (id && (capCents ?? 0) !== (ownCap ?? 0)) await api('PUT', `/api/budgets/${id}/months/${month}`, { amount_cents: capCents })
      refresh()
      toast(t('Presupuesto guardado','Budget saved'))
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    if (!line || !(await ask({ title: t(`¿Quitar el presupuesto de ${line.name}?`,`Remove the budget for ${line.name}?`), confirm: t('Quitar presupuesto','Remove budget'), danger: true }))) return
    try {
      await del(`/api/budgets/${line.budget_id}`)
      refresh()
      toast(t('Presupuesto quitado','Budget removed'))
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      {!line && (
        <>
          <div className="seg" role="group" aria-label={t('Tipo de presupuesto','Budget type')}>
            <button type="button" aria-pressed={kind === 'category'} onClick={() => setKind('category')}>{t('Por categoría','By category')}</button>
            <button type="button" aria-pressed={kind === 'account'} onClick={() => setKind('account')}>{t('Por cuenta','By account')}</button>
          </div>
          {kind === 'category' ? (
            <label className="field">
              <span>{t('Categoría','Category')}</span>
              <select className="select" required value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="" disabled>{t('Elige una categoría','Choose a category')}</option>
                {availableCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.parent_id ? '— ' : ''}
                    {c.icon} {c.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="field">
              <span>{t('Cuenta o tarjeta','Account or card')}</span>
              <select className="select" required value={account} onChange={(e) => setAccount(e.target.value)}>
                <option value="" disabled>{t('Elige una cuenta','Choose an account')}</option>
                {availableAccs.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}{a.card_suffix ? ` (…${a.card_suffix})` : ''}</option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
      <label className="field">
        <span>{t('Tope mensual','Monthly limit')}</span>
        <input className="input num" inputMode="decimal" required placeholder="200,00" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('Tope solo para','Limit only for')} {language === 'en' ? monthLabel(month) : monthLabel(month).toLowerCase()} ({t('opcional','optional')})</span>
        <input className="input num" inputMode="decimal" placeholder={t('Igual al mensual','Same as monthly limit')} value={monthCap} onChange={(e) => setMonthCap(e.target.value)} aria-describedby="cap-hint" />
        <small id="cap-hint" className="hint">{t('Para un mes distinto (fiestas, viaje). Déjalo vacío para usar el tope mensual.','For an unusual month (holidays or travel). Leave blank to use the monthly limit.')}</small>
      </label>
      <div className="field">
        <label htmlFor="th-input">{t('Avisarme al llegar a (%)','Notify me at (%)')}</label>
        <input id="th-input" className="input num" value={thresholds} onChange={(e) => setThresholds(e.target.value)} aria-describedby="th-hint" />
        <small id="th-hint" className="hint">{t('Separados por comas, hasta 5. Cada aviso llega una sola vez por mes, aunque cambies el tope.','Separate with commas, up to 5. Each alert arrives once per month, even if the limit changes.')}</small>
      </div>
      <label className="check">
        <input type="checkbox" checked={rollover} onChange={(e) => setRollover(e.target.checked)} />
        <span>{t('Pasar al mes siguiente lo que sobre (o lo que me pase)','Carry the remainder or overspending into the next month')}</span>
      </label>
      {rollover && (
        <label className="field">
          <span>{t('Contar desde','Start counting from')}</span>
          <select className="select" value={rollFrom} onChange={(e) => setRollFrom(e.target.value)}>
            {fromOptions.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary btn-block" disabled={busy}>{t('Guardar presupuesto','Save budget')}</button>
      {line && <button type="button" className="btn btn-danger btn-block" onClick={remove}>{t('Quitar presupuesto','Remove budget')}</button>}
    </form>
  )
}

/** Gastos fijos: se registran solos cada mes. Se crean desde "Nuevo gasto" → "Repetir cada mes" y se editan aquí, también sin conexión. */
function RecurringList({ tz }: { tz: string }) {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const ask = useConfirm()
  const qc = useQueryClient()
  const toast = useToast()
  const { data: list = [], error, refetch } = useRecurring()
  const { data: categories = [] } = useCategories()
  const { data: accounts = [] } = useAccounts(true)
  const [editing, setEditing] = useState<Recurring | null>(null)
  if (list.length === 0) return error ? <section className="section" aria-label={t('Gastos fijos','Recurring expenses')}><h2>{t('Gastos fijos','Recurring expenses')}</h2><QueryFeedback error={error} retry={refetch} /></section> : null
  const cat = (id: string) => categories.find((c) => c.id === id)
  const name = (r: Recurring) => r.merchant || cat(r.category_id)?.name || t('Gasto fijo','Recurring expense')
  const currency = (r: Recurring) => accounts.find((a) => a.id === r.account_id)?.currency ?? 'USD'
  async function remove(r: Recurring) {
    if (!(await ask({ title: t(`¿Dejar de registrar “${name(r)}”?`,`Stop recording “${name(r)}”?`), body: t('Los gastos ya registrados se conservan.','Expenses already recorded will be kept.'), confirm: t('Quitar gasto fijo','Remove recurring expense'), danger: true }))) return
    try {
      const res = await sendOrQueue({ kind: 'rec.delete', entity: r.id, version: r.version || undefined, base: { ...r }, label: `${name(r)} ${money(r.amount_cents, currency(r))}` })
      qc.invalidateQueries({ queryKey: ['recurring'] })
      financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
      toast(res === 'queued' ? t('Gasto fijo quitado en este dispositivo: se enviará al volver la conexión','Recurring expense removed on this device: it will be sent when you reconnect') : t('Gasto fijo quitado','Recurring expense removed'))
    } catch (e) {
      toast(errorMessage(e))
      qc.invalidateQueries({ queryKey: ['recurring'] })
    }
  }
  const totals = new Map<string, number>()
  for (const r of list) totals.set(currency(r), (totals.get(currency(r)) ?? 0) + r.amount_cents)
  return (
    <section className="section" aria-labelledby="h-recurring">
      <div className="section-head"><h2 id="h-recurring">{t('Gastos fijos','Recurring expenses')}</h2><span className="num muted">{[...totals].map(([c, total]) => money(total, c)).join(' · ')} {t('al mes','per month')}</span></div>
      <ul className="list">
        {list.map((r) => (
          <li key={r.id} className="settings-row">
            <span className="grow">
              <span aria-hidden="true">{cat(r.category_id)?.icon} </span>{name(r)} · <strong className="num">{money(r.amount_cents, currency(r))}</strong>
              {r.pending && <span className="badge pending">{t('Pendiente de enviar','Pending sync')}</span>}
              <br />
              <span className="small faint">{t('Cada día','Day')} {r.day} {t('en','on')} {accountResolver(accounts)(r.account_id)?.name ?? t('tu cuenta','your account')}{r.next_date && ` · ${t('próximo','next')} ${new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-EC', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${r.next_date}T12:00:00Z`))}`}</span>
            </span>
            <button className="btn btn-sm" onClick={() => setEditing(r)} aria-label={`${t('Editar','Edit')} ${name(r)}`}>{t('Editar','Edit')}</button>
            <button className="btn btn-sm btn-danger" onClick={() => remove(r)} aria-label={`${t('Quitar','Remove')} ${name(r)}`}>{t('Quitar','Remove')}</button>
          </li>
        ))}
      </ul>
      <Sheet open={!!editing} title={t('Editar gasto fijo','Edit recurring expense')} onClose={() => setEditing(null)}>
        {editing && <RecurringForm key={editing.id} r={editing} tz={tz} onDone={() => setEditing(null)} />}
      </Sheet>
    </section>
  )
}

function RecurringForm({ r, onDone }: { r: Recurring; tz: string; onDone: () => void }) {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const qc = useQueryClient()
  const toast = useToast()
  const { data: categories = [] } = useCategories()
  const { data: accounts = [] } = useAccounts()
  const [amount, setAmount] = useState(centsToInput(r.amount_cents))
  const [merchant, setMerchant] = useState(r.merchant)
  const [day, setDay] = useState(String(r.day))
  const [category, setCategory] = useState(r.category_id)
  const [account, setAccount] = useState(r.account_id)
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const cents = parseAmount(amount)
    const d = Number(day)
    if (cents === null || cents <= 0) return setError(t('Escribe un monto válido.','Enter a valid amount.'))
    if (!Number.isInteger(d) || d < 1 || d > 31) return setError(t('El día debe estar entre 1 y 31.','The day must be between 1 and 31.'))
    const body: Record<string, unknown> = {}
    if (cents !== r.amount_cents) body.amount_cents = cents
    if (merchant !== r.merchant) body.merchant = merchant
    if (d !== r.day) body.day = d
    if (category !== r.category_id) body.category_id = category
    if (account !== r.account_id) body.account_id = account
    if (Object.keys(body).length === 0) return onDone()
    try {
      const res = await sendOrQueue({ kind: 'rec.update', entity: r.id, body, version: r.version || undefined, base: { ...r }, label: `${merchant || t('Gasto fijo','Recurring expense')} ${money(cents, accounts.find((a) => a.id === account)?.currency ?? 'USD')}` })
      qc.invalidateQueries({ queryKey: ['recurring'] })
      financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
      toast(res === 'queued' ? t('Cambio guardado en este dispositivo: se enviará al volver la conexión','Change saved on this device: it will be sent when you reconnect') : t('Gasto fijo actualizado','Recurring expense updated'))
      onDone()
    } catch (err) {
      setError(errorMessage(err))
      qc.invalidateQueries({ queryKey: ['recurring'] })
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <label className="field"><span>{t('Monto','Amount')}</span><input className="input num" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label className="field"><span>{t('Comercio','Merchant')}</span><input className="input" maxLength={120} value={merchant} onChange={(e) => setMerchant(e.target.value)} /></label>
      <label className="field"><span>{t('Día de cada mes','Day of each month')}</span><input className="input num" inputMode="numeric" required value={day} onChange={(e) => setDay(e.target.value)} aria-describedby="day-hint" /><small id="day-hint" className="hint">{t('Si el mes es más corto, se cobra el último día.','If the month is shorter, it is charged on the last day.')}</small></label>
      <div className="grid-2">
        <label className="field"><span>{t('Categoría','Category')}</span>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.filter((c) => !c.archived || c.id === r.category_id).map((c) => <option key={c.id} value={c.id}>{c.parent_id ? '— ' : ''}{c.icon} {c.name}</option>)}
          </select>
        </label>
        <label className="field"><span>{t('Cuenta','Account')}</span>
          <select className="select" value={account} onChange={(e) => setAccount(e.target.value)}>
            {pickable(accounts, r.account_id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary btn-block">{t('Guardar cambios','Save changes')}</button>
    </form>
  )
}
