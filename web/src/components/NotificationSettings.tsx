import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { QueryFeedback } from './QueryFeedback'
import { api, del, errorMessage, get, post } from '../lib/api'
import { disablePush, enablePush, pushSupported, type NotificationPreferences, type PushDevice } from '../lib/push'
import { useToast } from './Toast'
import { SettingsHeading } from './SettingsNavigation'
import { useSharedLanguage } from '../lib/sharedLanguage'

export function NotificationSettings() {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const qc = useQueryClient()
  const toast = useToast()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const config = useQuery({ queryKey: ['push-config'], queryFn: () => get<{ enabled: boolean }>('/api/push/vapid-key') })
  const devices = useQuery({ queryKey: ['push-devices'], queryFn: () => get<PushDevice[]>('/api/push/subscriptions') })
  const prefs = useQuery({ queryKey: ['push-prefs'], queryFn: () => get<NotificationPreferences>('/api/push/preferences') })
  const current = devices.data?.some((d) => d.current)
  const reload = () => qc.invalidateQueries({ queryKey: ['push-devices'] })
  async function action(fn: () => Promise<unknown>, message: string) {
    setError(''); setBusy(true)
    try { await fn(); await reload(); toast(message) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <section className="section" aria-labelledby="h-notifications">
      <SettingsHeading id="h-notifications" title={t('Notificaciones','Notifications')} description={t('Elige qué avisos recibir y cuándo silenciarlos.','Choose which notifications to receive and when to silence them.')} />
      <p className="hint">{t('Configura los tipos de avisos compartidos en','Choose shared notification types in')} <Link to="/compartidos">{t('Gastos compartidos','Shared expenses')}</Link>.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {(config.error || devices.error || prefs.error) && <QueryFeedback error={config.error || devices.error || prefs.error} retry={() => [config, devices, prefs].filter((q) => q.error).forEach((q) => q.refetch())} />}
      {config.data && !config.data.enabled && <p className="hint">{t('Las notificaciones todavía no están configuradas en el servidor.','Notifications have not been configured on the server yet.')}</p>}
      {!pushSupported() && <p className="hint">{t('Este navegador no admite notificaciones. En iPhone, instala Pulse en la pantalla de inicio.','This browser does not support notifications. On iPhone, add Pulse to your home screen.')}</p>}
      <div className="list">
        <div className="settings-row">
          <span className="grow">{t('Este dispositivo','This device')}<br /><span className="small faint">{current ? t('Notificaciones activadas','Notifications enabled') : t('Notificaciones desactivadas','Notifications disabled')}</span></span>
          <button className="btn btn-sm" disabled={busy || !config.data?.enabled || !pushSupported()} onClick={() => action(current ? disablePush : enablePush, current ? t('Notificaciones desactivadas','Notifications disabled') : t('Notificaciones activadas','Notifications enabled'))}>
            {current ? t('Desactivar notificaciones','Disable notifications') : t('Activar notificaciones','Enable notifications')}
          </button>
        </div>
        {(devices.data ?? []).filter((d) => !d.current).map((d) => (
          <div key={d.id} className="settings-row"><span className="grow">{d.device_label}</span><button className="btn btn-sm btn-danger" disabled={busy} onClick={() => action(() => del(`/api/push/subscriptions/${d.id}`), t('Dispositivo quitado','Device removed'))}>{t('Quitar dispositivo','Remove device')}</button></div>
        ))}
      </div>
      {prefs.data && <PreferenceForm key={JSON.stringify(prefs.data)} prefs={prefs.data} onSave={async (p) => {
        await api('PUT', '/api/push/preferences', p)
        await qc.invalidateQueries({ queryKey: ['push-prefs'] })
        toast(t('Preferencias guardadas','Preferences saved'))
      }} />}
      {current && <button className="btn btn-sm" disabled={busy} onClick={() => action(() => post('/api/push/test'), t('Aviso en cola. Se enviará al terminar el horario silencioso, si está activo.','Notification queued. It will be sent after quiet hours, if enabled.'))}>{t('Enviar notificación de prueba','Send test notification')}</button>}
      <p className="hint">{t('Resúmenes: domingos y primer día del mes, desde las 09:00 en tu zona horaria. Al cerrar la sesión de un dispositivo, deja de recibir avisos.','Summaries arrive on Sundays and the first day of the month, after 9:00 in your time zone. Signing out a device stops its notifications.')}</p>
    </section>
  )
}

const timeText = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
const minutes = (text: string) => { const [h, m] = text.split(':').map(Number); return h * 60 + m }

function PreferenceForm({ prefs, onSave }: { prefs: NotificationPreferences; onSave: (p: NotificationPreferences) => Promise<void> }) {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const [form, setForm] = useState(prefs)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault(); setError(''); setBusy(true)
    try { await onSave(form) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  const toggles = [['budgets', t('Alertas de presupuesto','Budget alerts')], ['security', t('Avisos de seguridad','Security alerts')], ['weekly', t('Resumen semanal','Weekly summary')], ['monthly', t('Resumen mensual','Monthly summary')], ['hide_amounts', t('Ocultar montos en las notificaciones','Hide amounts in notifications')], ['quiet_enabled', t('Horario silencioso','Quiet hours')]] as const
  return (
    <form className="stack section settings-notification-form" onSubmit={save}>
      <div className="list toggle-list">{toggles.map(([key, label]) => <label key={key} className="settings-row"><span className="grow">{label}</span><input type="checkbox" checked={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} /></label>)}</div>
      {form.quiet_enabled && <div className="row-actions">
        <label className="field"><span>{t('Silencio desde','Quiet hours start')}</span><input className="input" type="time" required value={timeText(form.quiet_start)} onChange={(e) => setForm({ ...form, quiet_start: minutes(e.target.value) })} /></label>
        <label className="field"><span>{t('Silencio hasta','Quiet hours end')}</span><input className="input" type="time" required value={timeText(form.quiet_end)} onChange={(e) => setForm({ ...form, quiet_end: minutes(e.target.value) })} /></label>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-sm" disabled={busy}>{t('Guardar notificaciones','Save notifications')}</button>
    </form>
  )
}
