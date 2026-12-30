import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { sharedErrorMessage } from '../lib/sharedMessages'
import type { SharedLanguage } from '../lib/sharedLanguage'

type Alert = { id: string; group_id: string; group_name: string; kind: 'invitation' | 'expense' | 'closure' | 'payment'; created_at: string; read_at: string | null }
type Preferences = { invitations: boolean; expenses: boolean; closures: boolean; payments: boolean }
type Props = { lang: SharedLanguage; revision: number; onSelect: (id: string) => void }

export function SharedAlerts({ lang, revision, onSelect }: Props) {
  const [open, setOpen] = useState(false)
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const t = (es: string, en: string) => lang === 'en' ? en : es
  useEffect(() => {
    if (!open) return
    let active = true
    const controller = new AbortController()
    setLoading(true)
    Promise.all([api<Alert[]>('GET', '/api/shared-alerts', undefined, undefined, controller.signal), api<Preferences>('GET', '/api/shared-alert-preferences', undefined, undefined, controller.signal)])
      .then(([a, p]) => { if (active) { setAlerts(a); setPrefs(p); setError(null) } })
      .catch(e => { if (active) setError(e) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false; controller.abort() }
  }, [open, revision])
  const updatePreference = async (key: keyof Preferences, checked: boolean) => {
    if (!prefs || saving) return
    const next = { ...prefs, [key]: checked }
    setSaving(true); setError(null)
    try { await api('PUT', '/api/shared-alert-preferences', next); setPrefs(next) }
    catch (e) { setError(e) } finally { setSaving(false) }
  }
  const select = async (alert: Alert) => {
    try {
      if (!alert.read_at) await api('POST', `/api/shared-alerts/${encodeURIComponent(alert.id)}/read`)
      setAlerts(list => list.map(a => a.id === alert.id ? { ...a, read_at: new Date().toISOString() } : a))
      window.dispatchEvent(new Event('pulse-shared-alerts-changed'))
      onSelect(alert.group_id)
    } catch (e) { setError(e) }
  }
  const texts = { invitation: t('Te han invitado a un grupo.', 'You were invited to a group.'), expense: t('Se ha actualizado un gasto.', 'An expense was updated.'), closure: t('Se ha cerrado un periodo.', 'A period was closed.'), payment: t('Se ha registrado un pago.', 'A payment was recorded.') }
  return <section className="panel shared-panel shared-alerts">
    <div className="shared-section-head"><div><p className="shared-eyebrow">{t('Al día','Stay informed')}</p><h2>{t('Avisos compartidos','Shared notifications')}</h2></div><button className="btn btn-sm" type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? t('Ocultar','Hide') : t('Ver avisos','View notifications')}</button></div>
    {open && <div>
      <p className="shared-hint">{t('Recibe avisos aquí y, si activaste las notificaciones de este dispositivo en Ajustes, también como notificaciones push. No incluyen importes ni descripciones.','Receive alerts here and, if you enabled notifications for this device in Settings, as push notifications too. They do not include amounts or descriptions.')}</p>
      {error !== null && <p role="alert" className="shared-notice">{sharedErrorMessage(error, lang)}</p>}
      {loading && <p role="status" className="shared-hint">{t('Cargando avisos…','Loading notifications…')}</p>}
      {!loading && alerts.length === 0 && <p className="shared-empty">{t('No tienes avisos.','You have no notifications.')}</p>}
      <ul className="shared-alert-list">{alerts.map(a => <li key={a.id}><button type="button" className="shared-alert-item" onClick={() => void select(a)}><span><strong>{a.group_name}</strong> · {texts[a.kind]}<small>{new Date(a.created_at).toLocaleString(lang === 'en' ? 'en-US' : 'es-ES')}</small></span>{!a.read_at && <span className="badge warn">{t('Nuevo','New')}</span>}</button></li>)}</ul>
      {prefs && <fieldset className="shared-alert-preferences" disabled={saving}><legend>{t('Recibir avisos de','Notify me about')}</legend>{(['invitations', 'expenses', 'closures', 'payments'] as const).map(key => <label key={key}><input type="checkbox" checked={prefs[key]} onChange={e => void updatePreference(key, e.target.checked)} /> {({ invitations: t('Invitaciones','Invitations'), expenses: t('Gastos','Expenses'), closures: t('Cierres','Closures'), payments: t('Pagos','Payments') })[key]}</label>)}</fieldset>}
    </div>}
  </section>
}
