import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { QueryFeedback } from '../components/QueryFeedback'
import { ApiError, errorMessage } from '../lib/api'
import { useDebounced, useMovementView, useViewScroll } from '../lib/viewState'
import { financeKeys } from '../lib/queries'
import { MonthSwitch, useTxSheet } from '../components/AppShell'
import { TxGroups } from '../components/TxList'
import { deviceTimezone, monthLabel, monthOf } from '../lib/dates'
import { money } from '../lib/money'
import { mailTimezoneHeaders } from '../lib/mailTimezone'
import { pickable } from '../lib/accounts'
import { useAccounts, useCategories, useDashboard, useMe, useTransactions } from '../lib/queries'
import { useSharedLanguage } from '../lib/sharedLanguage'

const PAGE = 50

export function Movements() {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const { data: me } = useMe()
  const tz = me?.timezone ?? 'America/Guayaquil'
  const current = monthOf(new Date(), deviceTimezone(tz))
  const { month, category, account, limit, q, setQ, update } = useMovementView(current)
  const search = useDebounced(q.trim())
  const cats = useCategories()
  const accs = useAccounts(true)
  const categories = cats.data ?? []
  const accounts = accs.data ?? []
  const { data, isLoading, isFetching, error, refetch } = useTransactions({ month, q: search, category_id: category, account_id: account, limit })
  useViewScroll('movements', `${month}|${category}|${account}|${search}`, !!data)
  useEffect(() => {
    if (category && cats.data && !cats.data.some((c) => c.id === category && !c.parent_id)) update({ category: '' })
    else if (account && accs.data && !pickable(accs.data).some((a) => a.id === account)) {
      const main = accs.data.find((a) => a.id === account)?.merged_into
      update({ account: main ?? '' })
    }
  }, [category, account, cats.data, accs.data])
  const openTx = useTxSheet()
  const { data: month_ } = useDashboard(month)
  const fileRef = useRef<HTMLInputElement>(null)
  const qc = useQueryClient()
  const [importResults, setImportResults] = useState<string[]>([])
  const [importing, setImporting] = useState(false)
  useEffect(() => { if (importResults.length) document.getElementById('import-results')?.focus() }, [importResults])
  const importLock = useRef(false)
  async function importFiles(files: FileList | null) {
    if (!files?.length || importLock.current) return
    importLock.current = true
    setImporting(true)
    setImportResults([])
    const results: string[] = []
    for (const f of Array.from(files)) {
      try {
        const res = await fetch('/api/import/eml', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'message/rfc822', ...mailTimezoneHeaders() }, body: f })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'No se pudo importar.')
        results.push(`${f.name}: ${importMessage(data, language)}`)
      } catch (e) {
        results.push(`${f.name}: ${errorMessage(e)}`)
      }
    }
    financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
    qc.invalidateQueries({ queryKey: ['accounts'] })
    setImportResults(results)
    setImporting(false)
    importLock.current = false
    if (fileRef.current) fileRef.current.value = ''
  }
  const tops = categories.filter((c) => !c.parent_id)
  const filtered = q.trim() !== '' || category !== '' || account !== ''

  return (
    <>
      <div className="page-head">
        <div><p className="page-kicker">{t('Tu actividad','Your activity')}</p><h1>{t('Movimientos','Activity')}</h1><p className="page-description">{t('Cada compra, devolución y detalle, en un solo lugar.','Every purchase, refund and detail in one place.')}</p></div>
        <div className="row-actions" style={{ alignItems: 'center' }}>
          <MonthSwitch month={month} onChange={(m) => update({ month: m, limit: PAGE }, true)} label={monthLabel(month)} />
          {month !== current && <button className="btn btn-sm" onClick={() => update({ month: current, limit: PAGE }, true)}>{t('Volver al mes actual','Return to current month')}</button>}
          <button className="btn btn-sm" disabled={importing} onClick={() => fileRef.current?.click()}>{importing ? t('Importando…','Importing…') : t('Importar correo','Import email')}</button>
          <input ref={fileRef} type="file" accept=".eml,message/rfc822" multiple hidden aria-label={t('Archivo .eml del banco','Bank .eml file')} onChange={(e) => importFiles(e.target.files)} />
        </div>
      </div>
      <div className="filters panel" role="search" aria-label={t('Filtrar movimientos','Filter activity')}>
        <input className="input search" type="search" name="q" autoComplete="off" placeholder={t('Buscar comercio o nota…','Search merchant or note…')} aria-label={t('Buscar','Search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" aria-label={t('Categoría','Category')} value={category} onChange={(e) => update({ category: e.target.value, limit: PAGE })}>
          <option value="">{t('Todas las categorías','All categories')}</option>
          {tops.map((c) => (
            <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
          ))}
        </select>
        <select className="select" aria-label={t('Cuenta','Account')} value={account} onChange={(e) => update({ account: e.target.value, limit: PAGE })}>
          <option value="">{t('Todas las cuentas','All accounts')}</option>
          {pickable(accounts).map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </div>
      {filtered && <button className="btn btn-sm" onClick={() => { setQ(''); update({ category: '', account: '', limit: PAGE }) }}>{t('Limpiar filtros','Clear filters')}</button>}
      {importResults.length > 0 && <section className="panel import-results" aria-labelledby="import-results"><h2 id="import-results" tabIndex={-1}>{t('Resultado de la importación','Import results')}</h2><p className="small">{importResults.length} {importResults.length === 1 ? t('archivo procesado','file processed') : t('archivos procesados','files processed')}. {t('Revisa el resultado de cada uno.','Review the result for each file.')}</p><ul>{importResults.map((r, i) => <li key={i}>{r}</li>)}</ul><button className="btn btn-sm" onClick={() => setImportResults([])}>{t('Cerrar resultados','Close results')}</button></section>}
      <div className="mv-layout">
        <aside className="mv-side" aria-label={t('Resumen de la lista','List summary')}>
          <div className="mv-kpis">
            <div className="mv-kpi"><span>{t('Movimientos','Transactions')}</span><strong className="num">{data ? data.total : '—'}</strong></div>
            <div className="mv-kpi"><span>{filtered ? t('Total filtrado','Filtered total') : t('Total del mes','Monthly total')}</span><strong className="num" data-testid="list-sum">{data ? Object.entries(data.sums_by_currency ?? { USD: data.sum_cents }).map(([currency, total]) => money(total, currency)).join(' · ') || money(0) : '—'}</strong></div>
            <div className="mv-kpi"><span>{t('Promedio por gasto','Average per expense')}</span><strong className="num">{data && data.total > 0 ? Object.entries(data.sums_by_currency ?? { USD: data.sum_cents }).map(([currency, total]) => money(Math.round(total / (data.counts_by_currency?.[currency] ?? data.total)), currency)).join(' · ') : '—'}</strong></div>
          </div>
          {month_ && month_.by_category.some((c) => c.spent_cents > 0) && (
            <section className="mv-cats" aria-labelledby="mv-cats-h">
              <h2 id="mv-cats-h">{t('Por categoría en','By category in')} {language === 'en' ? monthLabel(month) : monthLabel(month).toLowerCase()}</h2>
              <ul>{month_.by_category.filter((c) => c.spent_cents > 0).slice(0, 6).map((c) => (
                <li key={c.category_id}>
                  <button type="button" className={category === c.category_id ? 'is-active' : ''} aria-pressed={category === c.category_id} onClick={() => update({ category: category === c.category_id ? '' : c.category_id, limit: PAGE })}>
                    <span className="mv-cat-top"><span>{c.icon} {c.name}</span><strong className="num">{money(c.spent_cents)}</strong></span>
                    <span className="mv-cat-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, Math.round((c.spent_cents / Math.max(1, month_.spent_cents)) * 100))}%`, background: c.color }} /></span>
                  </button>
                </li>
              ))}</ul>
            </section>
          )}
        </aside>
        <div className="mv-main">
          {isLoading && <div className="list-skeleton" role="status" aria-label={t('Cargando movimientos','Loading activity')}><div /><div /><div /></div>}
          <QueryFeedback error={error} retry={refetch} updating={isFetching || search !== q.trim()} />
          {data && data.total > 0 && (
            <div className="mv-table-head" aria-hidden="true"><span /><span>{t('Comercio','Merchant')}</span><span>{t('Categoría','Category')}</span><span>{t('Cuenta','Account')}</span><span>{t('Hora','Time')}</span><span>{t('Importe','Amount')}</span></div>
          )}
          {data && data.total === 0 && search === q.trim() && !isFetching && (
            <div className="panel empty" style={{ marginTop: 16 }}>
              {filtered ? (
                <>
                  <h3>{t('Nada coincide con esos filtros','No results match those filters')}</h3>
                  <p>{t('Prueba con otra palabra u otro mes.','Try another search or month.')}</p>
                </>
              ) : (
                <>
                  <h3>{t('Sin movimientos en','No transactions in')} {language === 'en' ? monthLabel(month) : monthLabel(month).toLowerCase()}</h3>
                  <button className="btn btn-primary" onClick={() => openTx()}>{t('Registrar gasto','Record expense')}</button>
                </>
              )}
            </div>
          )}
          {data && <TxGroups items={data.items} categories={categories} accounts={accounts} tz={tz} />}
          {data && data.items.length < data.total && limit < 5000 && (
            <button className="btn btn-block" style={{ marginTop: 16 }} disabled={isFetching || search !== q.trim()} onClick={() => update({ limit: Math.min(5000, limit + PAGE) })}>
              {t('Mostrar más','Show more')}
            </button>
          )}
          {data && limit >= 5000 && data.items.length < data.total && <p className="hint">{t('Hay más movimientos. Acota los filtros para encontrarlos.','There are more transactions. Narrow the filters to find them.')}</p>}
        </div>
      </div>
    </>
  )
}

function importMessage(d: any, language: 'es' | 'en'): string {
  switch (d.status) {
    case 'created':
      return language === 'en' ? `Added for review: ${d.transaction.merchant} in ${d.category}${d.new_account ? ` (new account: ${d.account})` : ''}` : `Agregado para revisar: ${d.transaction.merchant} en ${d.category}${d.new_account ? ` (cuenta nueva: ${d.account})` : ''}`
    case 'duplicate':
      return language === 'en' ? 'That email was already imported' : 'Ese correo ya estaba importado'
    case 'ignored':
      return language === 'en' ? `Not an expense: ${d.reason}` : `No es un gasto: ${d.reason}`
    case 'unrecognized':
      return language === 'en' ? `Could not read: ${d.reason}` : `No se pudo leer: ${d.reason}`
    default:
      return language === 'en' ? 'This sender is not a supported bank' : 'Ese remitente no es un banco soportado'
  }
}
