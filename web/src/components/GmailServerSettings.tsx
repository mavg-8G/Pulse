import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, del, errorMessage, get } from '../lib/api'
import type { GmailServerConfig } from '../lib/types'
import { useConfirm } from './Confirm'
import { useToast } from './Toast'
import { QueryFeedback } from './QueryFeedback'
import { useText } from '../lib/i18n'

const empty = { client_id: '', client_secret: '', pubsub_topic: '', pubsub_sa: '', gemini_key: '' }

/** Credenciales de Google del servidor (solo admin). Se aplican sin reiniciar Pulse. */
export function GmailServerSettings() {
  const t = useText()
  const ask = useConfirm()
  const qc = useQueryClient()
  const toast = useToast()
  const cfg = useQuery({ queryKey: ['admin-gmail'], queryFn: () => get<GmailServerConfig>('/api/admin/gmail') })
  const [f, setF] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const c = cfg.data

  useEffect(() => {
    if (c) setF({ ...empty, client_id: c.client_id, pubsub_topic: c.pubsub_topic, pubsub_sa: c.pubsub_sa })
  }, [c])

  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }))

  async function run(fn: () => Promise<unknown>, done: string) {
    setError('')
    setBusy(true)
    try {
      await fn()
      toast(done)
      qc.invalidateQueries({ queryKey: ['admin-gmail'] })
      qc.invalidateQueries({ queryKey: ['gmail'] })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const save = (e: FormEvent) => {
    e.preventDefault()
    run(() => api('PUT', '/api/admin/gmail', f), t('Credenciales de Google guardadas', 'Google credentials saved'))
  }
  const removeGemini = () => run(() => api('PUT', '/api/admin/gmail', { ...f, gemini_key: '-' }), t('Clave de Gemini quitada', 'Gemini key removed'))
  const clear = async () => {
    if (!(await ask({ title: t('¿Borrar las credenciales de Google?', 'Delete Google credentials?'), body: t('Pulse dejará de leer Gmail para todos hasta que vuelvas a configurarlas (salvo que el servidor tenga variables de entorno).', 'Pulse will stop reading Gmail for everyone until you configure the credentials again, unless the server has environment variables.'), confirm: t('Borrar credenciales', 'Delete credentials'), danger: true }))) return
    run(() => del('/api/admin/gmail'), t('Credenciales borradas', 'Credentials deleted'))
  }

  if (!c) return cfg.error ? <QueryFeedback error={cfg.error} retry={cfg.refetch} /> : null
  const changedClient = c.client_secret_set && f.client_id.trim() !== c.client_id

  return (
    <details className="more" style={{ marginTop: 12 }} open={!c.source}>
      <summary>{t('Configuración del servidor (admin)', 'Server configuration (admin)')}</summary>
      <form className="stack" onSubmit={save} style={{ marginTop: 10 }} aria-label={t('Credenciales de Google', 'Google credentials')}>
        <p className="hint">
          {c.source === 'env'
            ? t('Ahora se usan las variables de entorno del servidor. Lo que guardes aquí tiene prioridad.', 'Server environment variables are currently in use. Credentials saved here take priority.')
            : c.source === 'ajustes'
              ? t('Pulse usa las credenciales guardadas aquí, cifradas con la clave maestra.', 'Pulse uses credentials saved here, encrypted with the master key.')
              : t('Crea en Google Cloud un ID de cliente de OAuth (Aplicación web) con la Gmail API habilitada y pega aquí sus datos.', 'Create an OAuth client ID (Web application) in Google Cloud with the Gmail API enabled and paste its details here.')}
        </p>
        <p className="small">
          {t('URI de redireccionamiento autorizado:', 'Authorized redirect URI:')} <code data-testid="gmail-redirect-uri">{c.redirect_uri}</code>
        </p>
        <label className="field">
          <span>{t('ID de cliente', 'Client ID')}</span>
          <input className="input" required autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder="1234-abc.apps.googleusercontent.com…" value={f.client_id} onChange={set('client_id')} />
        </label>
        <label className="field">
          <span>{t('Secreto del cliente', 'Client secret')}</span>
          <input className="input" type="password" autoComplete="off" spellCheck={false} required={!c.client_secret_set || changedClient}
            placeholder={c.client_secret_set && !changedClient ? t('Guardado; déjalo vacío para conservarlo', 'Saved; leave empty to keep it') : 'GOCSPX-…'} value={f.client_secret} onChange={set('client_secret')} />
        </label>
        <details className="more">
          <summary>{t('Tiempo real con Pub/Sub (opcional)', 'Real time with Pub/Sub (optional)')}</summary>
          <p className="small faint">{t('Suscripción push al endpoint', 'Push subscription to endpoint')} <code>{c.webhook_url}</code> {t('con autenticación y audiencia', 'with authentication and audience')} <code>{c.audience}</code>.</p>
          <label className="field">
            <span>{t('Tema', 'Topic')}</span>
            <input className="input" autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder="projects/mi-proyecto/topics/gmail-pulse…" value={f.pubsub_topic} onChange={set('pubsub_topic')} />
          </label>
          <label className="field">
            <span>{t('Cuenta de servicio que firma los avisos', 'Service account that signs notifications')}</span>
            <input className="input" autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder="pubsub-push@mi-proyecto.iam.gserviceaccount.com…" value={f.pubsub_sa} onChange={set('pubsub_sa')} />
          </label>
        </details>
        <details className="more">
          <summary>{t('Gemini para plantillas nuevas (opcional)', 'Gemini for new templates (optional)')}</summary>
          <label className="field">
            <span>{t('Clave de API de Gemini', 'Gemini API key')}</span>
            <input className="input" type="password" autoComplete="off" spellCheck={false}
              placeholder={c.gemini_key_set ? t('Guardada; déjala vacía para conservarla', 'Saved; leave empty to keep it') : 'AIza…'} value={f.gemini_key} onChange={set('gemini_key')} />
          </label>
          {c.gemini_key_set && <button type="button" className="btn btn-sm" disabled={busy} onClick={removeGemini}>{t('Quitar clave de Gemini', 'Remove Gemini key')}</button>}
        </details>
        {changedClient && <p className="hint">{t('Con otro ID de cliente, cada persona tendrá que volver a conectar su Gmail.', 'With a different client ID, everyone will need to reconnect Gmail.')}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row-actions">
          <button className="btn btn-primary" disabled={busy}>{t('Guardar credenciales', 'Save credentials')}</button>
          {c.source === 'ajustes' && <button type="button" className="btn btn-danger" disabled={busy} onClick={clear}>{t('Borrar', 'Delete')}</button>}
        </div>
      </form>
    </details>
  )
}
