import { useConfirm } from '../components/Confirm'
import { useState, type CSSProperties, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Sheet } from '../components/Sheet'
import { QueryFeedback } from '../components/QueryFeedback'
import { useToast } from '../components/Toast'
import { del, errorMessage, patch, post } from '../lib/api'
import { accountResolver, groupedOrder, linkedTo } from '../lib/accounts'
import { financeKeys, useAccounts } from '../lib/queries'
import type { Account, AccountType } from '../lib/types'
import { useSharedLanguage } from '../lib/sharedLanguage'

const typeText: Record<AccountType, string> = {
  credit_card: 'Tarjeta de crédito',
  debit_card: 'Tarjeta de débito',
  bank: 'Cuenta bancaria',
  cash: 'Efectivo',
  wallet: 'Billetera digital',
}
const typeEnglish: Record<AccountType, string> = { credit_card:'Credit card', debit_card:'Debit card', bank:'Bank account', cash:'Cash', wallet:'Digital wallet' }

export function Accounts() {
  const language = useSharedLanguage()
  const t = (es:string,en:string) => language === 'en' ? en : es
  const { data: accounts = [], error, refetch, isFetching } = useAccounts(true)
  const [edit, setEdit] = useState<{ open: boolean; acc?: Account }>({ open: false })
  const main = accountResolver(accounts)
  const ordered = groupedOrder(accounts)
  const active = ordered.filter((a) => !a.archived)
  const archived = ordered.filter((a) => a.archived)
  const renderAccount = (a: Account) => (
    <li key={a.id} className={a.archived ? 'is-archived' : ''} style={{ '--acc': a.color } as CSSProperties}>
      <button className="tx" onClick={() => setEdit({ open: true, acc: a })}>
        <span className="tx-icon" style={{ background: `color-mix(in srgb, ${a.color} 20%, transparent)` }} aria-hidden="true">{a.icon || '💳'}</span>
        <span className="tx-main">
          <span className="tx-title">
            {a.name} {a.archived && <span className="badge warn">{t('Archivada','Archived')}</span>}
            {a.merged_into && <span className="badge">{t('Fusionada','Merged')}</span>}
          </span>
          <span className="tx-meta">
            {language === 'en' ? typeEnglish[a.type] : typeText[a.type]}
            {a.institution ? ` ${t('de','from')} ${a.institution}` : ''}
            {` · ${a.currency}`}
            {a.card_suffix ? `, ${t('termina en','ending in')} ${a.card_suffix}` : ''}
            {a.merged_into ? `. ${t('Sus gastos se ven en','Its expenses appear in')} ${main(a.id)?.name ?? t('otra cuenta','another account')}` : ''}
            {linkedTo(accounts, a.id).length > 0 ? `. ${t('Incluye','Includes')} ${linkedTo(accounts, a.id).map((x) => x.name).join(', ')}` : ''}
          </span>
        </span>
        <span className="faint">›</span>
        {a.card_suffix && <span className="acc-number num" aria-hidden="true">•••• {a.card_suffix}</span>}
      </button>
    </li>
  )
  return (
    <>
      <p className="small"><Link to="/ajustes">{t('Ajustes','Settings')}</Link></p>
      <div className="page-head">
        <div><p className="page-kicker">{t('Tu organización','Your organization')}</p><h1>{t('Cuentas y tarjetas','Accounts and cards')}</h1><p className="page-description">{t('Un lugar para cada forma de pagar.','A place for every way you pay.')}</p></div>
        <button className="btn btn-primary" onClick={() => setEdit({ open: true })}>{t('Agregar cuenta','Add account')}</button>
      </div>
      <p className="muted" style={{ marginBottom: 16 }}>
        {t('Los últimos dígitos de cada tarjeta permitirán asignar automáticamente los gastos que lleguen por correo.','The last digits of each card let Pulse automatically assign expenses that arrive by email.')}
      </p>
      <QueryFeedback error={error} retry={refetch} updating={isFetching} />
      {active.length > 0 && <ul className="list account-collection">{active.map(renderAccount)}</ul>}
      {archived.length > 0 && (
        <details className="more">
          <summary>{t('Cuentas archivadas','Archived accounts')} ({archived.length})</summary>
          <ul className="list account-collection">{archived.map(renderAccount)}</ul>
        </details>
      )}
      <Sheet open={edit.open} title={edit.acc ? t('Editar cuenta','Edit account') : t('Nueva cuenta','New account')} onClose={() => setEdit({ open: false })}>
        <AccountForm key={edit.acc?.id ?? 'new'} acc={edit.acc} accounts={accounts} onDone={() => setEdit({ open: false })} />
      </Sheet>
    </>
  )
}

function AccountForm({ acc, accounts, onDone }: { acc?: Account; accounts: Account[]; onDone: () => void }) {
  const language = useSharedLanguage()
  const t = (es:string,en:string) => language === 'en' ? en : es
  const ask = useConfirm()
  const qc = useQueryClient()
  const toast = useToast()
  const [f, setF] = useState({
    name: acc?.name ?? '',
    type: acc?.type ?? ('credit_card' as AccountType),
    institution: acc?.institution ?? '',
    card_suffix: acc?.card_suffix ?? '',
    currency: acc?.currency ?? 'USD',
    color: acc?.color ?? '#0b7a53',
    icon: acc?.icon ?? '💳',
  })
  const [error, setError] = useState('')
  const [archiving, setArchiving] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const done = (msg: string) => {
    qc.invalidateQueries({ queryKey: ['accounts'] })
    toast(msg)
    onDone()
  }
  // Fusión lógica: ninguna cuenta se borra; los correos siguen asignando gastos a cualquiera de las dos.
  const targets = acc ? accounts.filter((a) => a.id !== acc.id && !a.merged_into && !a.archived && a.currency === acc.currency) : []
  const [into, setInto] = useState('')
  const mainName = accounts.find((a) => a.id === acc?.merged_into)?.name ?? t('otra cuenta','another account')
  const linked = acc ? linkedTo(accounts, acc.id) : []
  const group = linked.length > 0
  const reactivating = !!acc?.archived && linked.every((a) => a.archived)
  const archiveLabel = `${reactivating ? t('Reactivar','Reactivate') : t('Archivar','Archive')}${group ? t(' grupo',' group') : ''}`
  const refreshAll = (msg: string) => {
    financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
    ;['reports', 'reconciliation', 'budgets'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
    done(msg)
  }
  async function merge() {
    const target = targets.find((a) => a.id === into)
    if (!acc || !target) return setError(t('Elige la cuenta con la que se fusiona.','Choose the account to merge with.'))
    const ok = await ask({
      title: t(`¿Fusionar ${acc.name} con ${target.name}?`,`Merge ${acc.name} with ${target.name}?`),
      body: t(`Sus gastos, reportes y presupuestos se verán como una sola cuenta: ${target.name}. Ninguna se borra, los correos siguen llegando a las dos y puedes separarlas cuando quieras.`,`Their expenses, reports and budgets will appear as one account: ${target.name}. Neither account is deleted; emails still reach both and you can separate them at any time.`),
      confirm: t('Fusionar','Merge'),
    })
    if (!ok) return
    try {
      await post(`/api/accounts/${acc.id}/merge`, { into: target.id })
      refreshAll(t(`${acc.name} ahora se ve junto con ${target.name}`,`${acc.name} now appears together with ${target.name}`))
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  async function unmerge() {
    if (!acc) return
    try {
      await del(`/api/accounts/${acc.id}/merge`)
      refreshAll(t('Cuentas separadas','Accounts separated'))
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    try {
      if (acc) await patch(`/api/accounts/${acc.id}`, f)
      else await post('/api/accounts', f)
      refreshAll(t('Cuenta guardada','Account saved'))
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  async function toggleArchive() {
    if (!acc || archiving) return
    if (!reactivating && !(await ask({
      title: t(`¿Archivar ${acc.name}${group ? ' y sus cuentas vinculadas' : ''}?`,`Archive ${acc.name}${group ? ' and its linked accounts' : ''}?`),
      body: t('Conservarás el historial en Movimientos y Reportes. Podrás reactivar estas cuentas desde Cuentas archivadas.','History will remain in Activity and Reports. You can reactivate these accounts under Archived accounts.'),
      confirm: archiveLabel,
    }))) return
    setError('')
    setArchiving(true)
    try {
      await patch(`/api/accounts/${acc.id}`, { archived: !reactivating, archive_linked: group })
      refreshAll(group ? (reactivating ? t('Grupo reactivado','Group reactivated') : t('Grupo archivado','Group archived')) : (reactivating ? t('Cuenta reactivada','Account reactivated') : t('Cuenta archivada','Account archived')))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setArchiving(false)
    }
  }
  async function remove() {
    if (!acc || !(await ask({ title: t(`¿Borrar ${acc.name}?`,`Delete ${acc.name}?`), confirm: t('Borrar cuenta','Delete account'), danger: true }))) return
    try {
      await del(`/api/accounts/${acc.id}`)
      done(t('Cuenta borrada','Account deleted'))
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  const isCard = f.type === 'credit_card' || f.type === 'debit_card'
  return (
    <form onSubmit={submit} className="stack">
      <label className="field">
        <span>{t('Nombre','Name')}</span>
        <input className="input" required maxLength={60} autoComplete="off" placeholder={t('Ej. Visa Pichincha…', 'E.g. Visa Pichincha…')} value={f.name} onChange={set('name')} />
      </label>
      <label className="field">
        <span>{t('Tipo','Type')}</span>
        <select className="select" value={f.type} onChange={set('type')}>
          {Object.entries(typeText).map(([k, v]) => (
            <option key={k} value={k}>{language === 'en' ? typeEnglish[k as AccountType] : v}</option>
          ))}
        </select>
      </label>
      <label className="field"><span>{t('Moneda de la cuenta','Account currency')}</span>
        <select className="select" value={f.currency} onChange={set('currency')}>
          <option value="USD">{t('Dólares estadounidenses (USD)','US dollars (USD)')}</option>
          <option value="EUR">Euros (EUR)</option>
        </select>
        <small className="hint">{t('Los nuevos consumos se registran en esta moneda. Los movimientos anteriores conservan su moneda.','New purchases use this currency. Earlier transactions keep their original currency.')}</small>
      </label>
      <div className="grid-2">
        <label className="field">
          <span>{t('Banco o emisor','Bank or issuer')}</span>
          <input className="input" maxLength={60} autoComplete="off" placeholder={t('Ej. Produbanco…', 'E.g. Produbanco…')} value={f.institution} onChange={set('institution')} />
        </label>
        {isCard && (
          <label className="field">
            <span>{t('Últimos dígitos','Last digits')}</span>
            <input className="input num" inputMode="numeric" pattern="[0-9]{3,4}" maxLength={4} placeholder="7828" value={f.card_suffix} onChange={set('card_suffix')} />
          </label>
        )}
      </div>
      <div className="grid-2">
        <label className="field">
          <span>Color</span>
          <input className="input" type="color" value={f.color} onChange={set('color')} style={{ padding: 4 }} />
        </label>
        <label className="field">
          <span>{t('Ícono','Icon')}</span>
          <input className="input" maxLength={4} value={f.icon} onChange={set('icon')} />
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary btn-block" disabled={archiving}>{t('Guardar cuenta','Save account')}</button>
      {acc?.merged_into && (
        <div className="stack" role="group" aria-label={t('Cuenta fusionada','Merged account')}>
          <p className="small muted">{t('Fusionada con','Merged with')} <strong>{mainName}</strong>: {t('sus gastos se ven allí. Separarla no mueve ni borra ningún gasto.','its expenses appear there. Separating it does not move or delete expenses.')}</p>
          <button type="button" className="btn btn-sm" disabled={archiving} onClick={unmerge}>{t('Separar de','Separate from')} {mainName}</button>
        </div>
      )}
      {acc && !acc.merged_into && targets.length > 0 && (
        <div className="stack" role="group" aria-label={t('Fusionar cuentas','Merge accounts')}>
          <label className="field">
            <span>{t('Fusionar con…','Merge with…')}</span>
            <select className="select" value={into} onChange={(e) => setInto(e.target.value)}>
              <option value="">{t('Elige la cuenta principal','Choose the primary account')}</option>
              {targets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <small className="hint">{t('Úsalo cuando dos cuentas son la misma tarjeta. Ninguna se borra.','Use this when two accounts are the same card. Neither is deleted.')}</small>
          </label>
          <button type="button" className="btn btn-sm" disabled={!into || archiving} onClick={merge}>{t('Fusionar','Merge')}</button>
        </div>
      )}
      {acc && (
        <div className="row-actions">
          <button type="button" className="btn btn-sm" disabled={archiving} onClick={toggleArchive}>{archiveLabel}</button>
          <button type="button" className="btn btn-sm btn-danger" disabled={archiving} onClick={remove}>{t('Borrar','Delete')}</button>
        </div>
      )}
    </form>
  )
}
