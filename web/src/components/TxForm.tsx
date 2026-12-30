import { useConfirm } from './Confirm'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, errorMessage } from '../lib/api'
import { getPreference, putPreference } from '../lib/vault'
import { sendOrQueue } from '../lib/outbox'
import { deviceTimezone, localDateTimeISO, timezoneOptions, toLocalInput } from '../lib/dates'
import { detectLocationTimezone } from '../lib/locationTimezone'
import { centsToInput, money, parseAmount } from '../lib/money'
import { foreignFeeCents } from '../lib/foreignFee'
import { pickable } from '../lib/accounts'
import { financeKeys, useAccounts, useCategories, useMe } from '../lib/queries'
import type { Transaction } from '../lib/types'
import { useToast } from './Toast'
import { finePointer } from '../lib/device'
import { useSharedLanguage } from '../lib/sharedLanguage'

export function TxForm({ tx, onDone, defaultAccountId, onStateChange, onReplace }: { tx?: Transaction; onDone: () => void; defaultAccountId?: string; onStateChange?: (s: { dirty: boolean; busy: boolean }) => void; onReplace?: (tx: Transaction) => void }) {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const ask = useConfirm()
  const { data: me } = useMe()
  const profileZone = me?.timezone ?? 'America/Guayaquil'
  const deviceZone = deviceTimezone(profileZone)
  const { data: accounts = [] } = useAccounts(!!tx)
  const { data: categories = [] } = useCategories()
  const qc = useQueryClient()
  const toast = useToast()

  const [amount, setAmount] = useState(tx ? centsToInput(tx.amount_cents) : '')
  const [kind, setKind] = useState<'purchase' | 'refund'>(tx?.kind ?? 'purchase')
  const [categoryId, setCategoryId] = useState(tx?.category_id ?? '')
  const [accountId, setAccountId] = useState(tx?.account_id ?? '')
  const [timezone, setTimezone] = useState(tx?.occurred_timezone || (tx ? profileZone : deviceZone))
  const [originalTime] = useState(() => ({
    iso: tx?.occurred_at ?? new Date().toISOString(),
    timezone,
  }))
  const [when, setWhen] = useState(() => toLocalInput(originalTime.iso, originalTime.timezone))
  const [locating, setLocating] = useState(false)
  const [locationMessage, setLocationMessage] = useState('')
  const locationRequest = useRef(0)
  const dateTouched = useRef(false)
  const timezones = useMemo(() => timezoneOptions(timezone, profileZone, deviceZone), [timezone, profileZone, deviceZone])
  const [merchant, setMerchant] = useState(tx?.merchant ?? '')
  const [notes, setNotes] = useState(tx?.notes ?? '')
  const [learn, setLearn] = useState(false)
  const [repeat, setRepeat] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const [fieldError, setFieldError] = useState('')
  const [remembered, setRemembered] = useState('')
  const [conflict, setConflict] = useState<Transaction | null>(null)
  // La misma identidad para un reintento del mismo contenido, incluso si no hay almacén disponible.
  const operation = useRef({ content: '', id: crypto.randomUUID(), entity: crypto.randomUUID() })
  const deletion = useRef(crypto.randomUUID())
  const initial = useRef(JSON.stringify({ amount, kind, categoryId, accountId, when, timezone, merchant, notes, learn, repeat }))
  const dirty = initial.current !== JSON.stringify({ amount, kind, categoryId, accountId, when, timezone, merchant, notes, learn, repeat })
  useEffect(() => () => { locationRequest.current++ }, [])
  useLayoutEffect(() => {
    onStateChange?.({ dirty, busy })
    if (!dirty && !busy) return
    const beforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty, busy, onStateChange])
  useEffect(() => {
    let active = true
    getPreference<string>('last-account').then((id) => { if (active && id) setRemembered(id) }).catch(() => {})
    return () => { active = false }
  }, [])

  const choices = pickable(accounts, tx?.account_id).filter((a) => !a.archived || a.id === tx?.account_id)
  const eligible = (id?: string) => choices.some((a) => a.id === id) ? id! : ''
  const effectiveAccount = tx ? accountId : eligible(accountId) || eligible(defaultAccountId) || eligible(remembered) || choices[0]?.id || ''
  const currency = tx && effectiveAccount === tx.account_id ? tx.currency : (accounts.find((a) => a.id === effectiveAccount)?.currency ?? 'USD')
  const tops = useMemo(() => categories.filter((c) => !c.parent_id && !c.archived), [categories])
  const children = (id: string) => categories.filter((c) => c.parent_id === id && !c.archived)
  const selectedParent = categories.find((c) => c.id === categoryId)?.parent_id || categoryId
  const cents = parseAmount(amount)
  const fee = tx ? foreignFeeCents(tx) : 0

  const categoryChanged = !!tx && categoryId !== tx.category_id && merchant.trim() !== ''
  const categoryName = categories.find((c) => c.id === categoryId)?.name ?? ''
  const pending = tx?.status === 'pending_review'
  const confirmRef = useRef(false)

  function chooseTimezone(zone: string) {
    locationRequest.current++
    setLocating(false)
    setLocationMessage('')
    setTimezone(zone)
  }

  async function useLocation() {
    const request = ++locationRequest.current
    setLocating(true)
    setLocationMessage('')
    try {
      const zone = await detectLocationTimezone()
      if (request !== locationRequest.current || lock.current) return
      setTimezone(zone)
      if (!dateTouched.current) setWhen(toLocalInput(new Date().toISOString(), zone))
      setLocationMessage(`${t('Zona detectada','Time zone detected')}: ${zone.replaceAll('_', ' ')}.`)
    } catch (error) {
      if (request === locationRequest.current && !lock.current) {
        const message = error instanceof Error ? error.message : 'No se pudo detectar la zona horaria.'
        setLocationMessage(language === 'en' ? 'The time zone could not be detected. You can choose it manually.' : `${message} Puedes elegir la zona manualmente.`)
      }
    } finally {
      if (request === locationRequest.current) setLocating(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current) return
    setError('')
    setFieldError('')
    const invalid = (field: string, message: string) => {
      setFieldError(field); setError(message); confirmRef.current = false
      form.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()
    }
    if (cents === null) return invalid('amount', t('Escribe un monto válido, por ejemplo 17,68.','Enter a valid amount, for example 17.68.'))
    if (!categoryId) return invalid('category', t('Elige una categoría.','Choose a category.'))
    if (!effectiveAccount) return invalid('account', t('Primero crea una cuenta en Ajustes → Cuentas.','First create an account in Settings → Accounts.'))
    if (!when || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when)) return invalid('when', t('Elige una fecha y hora válidas.','Choose a valid date and time.'))
    const sameTime = timezone === originalTime.timezone && when === toLocalInput(originalTime.iso, timezone)
    const occurredAt = sameTime ? originalTime.iso : localDateTimeISO(when, timezone)
    if (!repeat && !occurredAt) return invalid('when', t('Esa hora no existe en la zona elegida. Elige otra hora.','That time does not exist in the selected time zone. Choose another time.'))
    lock.current = true
    setBusy(true)
    const body = { amount_cents: cents, kind, category_id: categoryId, account_id: effectiveAccount, occurred_at: occurredAt, occurred_timezone: timezone, merchant, notes }
    const label = `${merchant.trim() || categoryName || t('Gasto','Expense')} ${money(cents, currency)}`
    const content = JSON.stringify({ body, repeat, learn, confirm: confirmRef.current })
    if (content !== operation.current.content) operation.current = { content, id: crypto.randomUUID(), entity: crypto.randomUUID() }
    try {
      let result: 'sent' | 'queued'
      if (tx) {
        const changes = { ...body, ...(learn && categoryChanged ? { learn_rule: true } : {}), ...(confirmRef.current ? { status: 'confirmed' } : {}) }
        result = await sendOrQueue({ kind: 'tx.update', entity: tx.id, body: changes, version: tx.version || undefined, base: { ...tx }, label }, operation.current.id)
      } else if (repeat) {
        result = await sendOrQueue({ kind: 'rec.create', entity: operation.current.entity, body: { account_id: effectiveAccount, category_id: categoryId, amount_cents: cents, merchant, start_date: when.slice(0, 10) }, label }, operation.current.id)
      } else {
        result = await sendOrQueue({ kind: 'tx.create', entity: operation.current.entity, body, label }, operation.current.id)
      }
      financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
      if (repeat) qc.invalidateQueries({ queryKey: ['recurring'] })
      const what = confirmRef.current ? t('Gasto confirmado','Expense confirmed') : tx ? t('Gasto actualizado','Expense updated') : repeat ? t('Gasto fijo creado: se registrará cada mes','Recurring expense created: it will be recorded monthly') : t('Gasto guardado','Expense saved')
      toast(result === 'queued' ? `${what}${t(' en este dispositivo: se enviará al volver la conexión',' on this device: it will be sent when you reconnect')}` : what)
      if (!tx) await putPreference('last-account', effectiveAccount).catch(() => {})
      onStateChange?.({ dirty: false, busy: false })
      onDone()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'version_conflict' && err.current) setConflict(err.current as Transaction)
      setError(errorMessage(err))
      if (tx) financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k })) // p. ej. cambió en otro dispositivo: se recarga
    } finally {
      setBusy(false)
      lock.current = false
      confirmRef.current = false
    }
  }
  async function remove() {
    if (!tx || lock.current) return
    lock.current = true
    if (!(await ask({ title: t('¿Borrar este gasto?','Delete this expense?'), body: t(`Se borrará ${tx.merchant || 'este gasto'} por ${money(tx.amount_cents, tx.currency)}. No se puede deshacer.`,`Delete ${tx.merchant || 'this expense'} for ${money(tx.amount_cents, tx.currency)}? This cannot be undone.`), confirm: t('Borrar gasto','Delete expense'), danger: true }))) { lock.current = false; return }
    setBusy(true)
    setError('')
    try {
      const label = `${tx.merchant || categoryName || t('Gasto','Expense')} ${money(tx.amount_cents, tx.currency)}`
      const result = await sendOrQueue({ kind: 'tx.delete', entity: tx.id, version: tx.version || undefined, base: { ...tx }, label }, deletion.current)
      financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
      toast(result === 'queued' ? t('Gasto borrado en este dispositivo: se enviará al volver la conexión','Expense deleted on this device: it will be sent when you reconnect') : t('Gasto borrado','Expense deleted'))
      onStateChange?.({ dirty: false, busy: false }); onDone()
    } catch (err) {
      setError(errorMessage(err))
      financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
    } finally { lock.current = false; setBusy(false) }
  }

  return (
    <form ref={form} onSubmit={submit} className="stack tx-form" noValidate aria-busy={busy}>
      <fieldset className="form-controls" disabled={busy}>
      <label className="amount-input">
        <span aria-hidden="true">{currency === 'EUR' ? '€' : '$'}</span>
        <input
          aria-label={t('Monto','Amount')}
          data-field="amount"
          aria-describedby={fieldError === 'amount' ? 'tx-amount-error' : undefined}
          inputMode="decimal"
          autoComplete="off"
          placeholder={language === 'en' ? '0.00' : '0,00'}
          autoFocus={!tx && finePointer()}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={fieldError === 'amount' || (amount !== '' && cents === null)}
        />
      </label>
      {fieldError === 'amount' && <p id="tx-amount-error" className="error" role="alert">{error}</p>}
      {fee > 0 && <p className="small muted">{t('Comisión informada por el banco','Fee reported by the bank')}: {money(fee)} USD. {t('Se muestra aparte del importe del consumo.','Shown separately from the purchase amount.')}</p>}
      <div className="seg" role="group" aria-label={t('Tipo','Type')}>
        <button type="button" aria-pressed={kind === 'purchase'} onClick={() => setKind('purchase')}>{t('Gasto','Expense')}</button>
        <button type="button" aria-pressed={kind === 'refund'} onClick={() => { setKind('refund'); setRepeat(false) }}>{t('Devolución','Refund')}</button>
      </div>
      <fieldset tabIndex={-1} data-field="category" aria-describedby={fieldError === 'category' ? 'tx-category-error' : undefined} aria-invalid={fieldError === 'category'} style={{ border: 0, padding: 0, margin: '14px 0 0' }}>
        <legend className="small muted" style={{ fontWeight: 600, marginBottom: 8 }}>{t('Categoría','Category')}</legend>
        <div className="chips">
          {tops.map((c) => (
            <button type="button" key={c.id} className="chip" aria-pressed={selectedParent === c.id && categoryId === c.id} onClick={() => setCategoryId(c.id)}>
              <span aria-hidden="true">{c.icon}</span>
              {c.name}
            </button>
          ))}
        </div>
        {selectedParent && children(selectedParent).length > 0 && (
          <div className="chips" style={{ marginTop: 8 }}>
            {children(selectedParent).map((c) => (
              <button type="button" key={c.id} className="chip" aria-pressed={categoryId === c.id} onClick={() => setCategoryId(c.id)}>
                {c.name}
              </button>
            ))}
          </div>
        )}
      </fieldset>
      {fieldError === 'category' && <p id="tx-category-error" className="error" role="alert">{error}</p>}
      <div className="grid-2">
        <label className="field">
          <span id="tx-account-label">{t('Cuenta','Account')}</span>
          <select className="select" data-field="account" aria-labelledby="tx-account-label" aria-invalid={fieldError === 'account'} aria-describedby={fieldError === 'account' ? 'tx-account-error' : undefined} value={effectiveAccount} onChange={(e) => setAccountId(e.target.value)}>
            {choices.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.card_suffix ? ` (…${a.card_suffix})` : ''}
              </option>
            ))}
          </select>
          {fieldError === 'account' && <span id="tx-account-error" className="error" role="alert">{error}</span>}
        </label>
        <label className="field">
          <span id="tx-when-label">{t('Fecha y hora','Date and time')}</span>
          <input className="input" data-field="when" aria-labelledby="tx-when-label" aria-invalid={fieldError === 'when'} aria-describedby={fieldError === 'when' ? 'tx-when-error' : undefined} type="datetime-local" required value={when} onChange={(e) => { dateTouched.current = true; setWhen(e.target.value) }} />
          {fieldError === 'when' && <span id="tx-when-error" className="error" role="alert">{error}</span>}
        </label>
      </div>
      {!repeat && <label className="field">
        <span id="tx-timezone-label">{t('Zona horaria del gasto','Expense time zone')}</span>
        <select className="select" aria-labelledby="tx-timezone-label" value={timezone} onChange={(e) => chooseTimezone(e.target.value)}>
          {timezones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
        </select>
      </label>}
      {!tx && !repeat && <div>
        <button type="button" className="btn btn-sm" disabled={busy || locating} onClick={useLocation}>
          {locating ? t('Detectando zona horaria…','Detecting time zone…') : t('Detectar zona con mi ubicación','Detect time zone from my location')}
        </button>
        <div className={locationMessage ? 'hint' : undefined} role="status">{locationMessage}</div>
      </div>}
      <label className="field">
        <span>{t('Comercio','Merchant')}</span>
        <input className="input" name="merchant" autoComplete="off" maxLength={120} placeholder={t('Ej. Supermaxi…','E.g. grocery store…')} value={merchant} onChange={(e) => setMerchant(e.target.value)} />
      </label>
      <details className="more" open={!!tx?.notes}>
        <summary>{t('Notas','Notes')}</summary>
        <textarea className="textarea" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} aria-label={t('Notas','Notes')} />
      </details>
      {!tx && kind === 'purchase' && (
        <label className="check">
          <input type="checkbox" checked={repeat} onChange={(e) => { if (e.target.checked) chooseTimezone(timezone); setRepeat(e.target.checked) }} />
          <span>{t('Repetir cada mes este día (gasto fijo)','Repeat on this day each month (recurring expense)')}</span>
        </label>
      )}
      {categoryChanged && (
        <label className="check">
          <input type="checkbox" checked={learn} onChange={(e) => setLearn(e.target.checked)} />
          <span>{t('Usar siempre','Always use')} {categoryName} {t('para','for')} “{merchant.trim()}”</span>
        </label>
      )}
      {pending && <p className="small muted">{t('Este gasto llegó por correo. Revísalo y confírmalo.','This expense came from email. Review and confirm it.')}</p>}
      {error && !fieldError && <p className={error.startsWith('Confirmación cancelada') || error.startsWith('Confirmation was cancelled') ? 'hint' : 'error'} role={error.startsWith('Confirmación cancelada') || error.startsWith('Confirmation was cancelled') ? 'status' : 'alert'}>{error}</p>}
      {conflict && onReplace && <button type="button" className="btn" onClick={async () => {
        if (await ask({ title: t('¿Cargar la versión actual?','Load the current version?'), body: t('Se descartarán los cambios de este formulario.','Changes in this form will be discarded.'), cancel: t('Seguir editando','Keep editing'), confirm: t('Cargar versión actual','Load current version') })) onReplace(conflict)
      }}>{t('Cargar versión actual','Load current version')}</button>}
      {pending ? (
        <button className="btn btn-primary btn-block" disabled={busy} onClick={() => (confirmRef.current = true)}>{busy ? t('Guardando…','Saving…') : t('Confirmar gasto','Confirm expense')}</button>
      ) : (
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? t('Guardando…','Saving…') : tx ? t('Guardar cambios','Save changes') : t('Guardar gasto','Save expense')}</button>
      )}
      {tx && (
        <button type="button" disabled={busy} className="btn btn-danger btn-block" onClick={remove}>{t('Borrar gasto','Delete expense')}</button>
      )}
      </fieldset>
    </form>
  )
}
