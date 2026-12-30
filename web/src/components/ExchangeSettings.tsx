import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, del, errorMessage, get } from '../lib/api'
import { QueryFeedback } from './QueryFeedback'
import { SettingsHeading } from './SettingsNavigation'
import { useToast } from './Toast'
import { useText } from '../lib/i18n'

export function ExchangeSettings() {
  const t = useText()
  const qc = useQueryClient()
  const toast = useToast()
  const status = useQuery({ queryKey: ['exchange-settings'], queryFn: () => get<{ configured: boolean }>('/api/exchange-settings') })
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(fn: () => Promise<unknown>, message: string) {
    setBusy(true); setError('')
    try { await fn(); setKey(''); await qc.invalidateQueries({ queryKey: ['exchange-settings'] }); toast(message) }
    catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }
  function save(e: FormEvent) {
    e.preventDefault()
    void run(() => api('PUT', '/api/exchange-settings', { api_key: key }), t('Clave guardada', 'Key saved'))
  }
  const configured = status.data?.configured === true
  const keyStatus = status.isPending
    ? t('Consultando estado…', 'Checking status…')
    : configured
      ? t('Clave guardada', 'Key saved')
      : t('Sin clave guardada', 'No key saved')

  return <section className="section" aria-labelledby="h-exchange">
    <SettingsHeading id="h-exchange" title={t('Cambio de moneda', 'Currency exchange')} description={t('Conversión automática entre EUR y USD.', 'Automatic conversion between EUR and USD.')} />
    <div className="settings-exchange">
      <div className="settings-provider">
        <h3>Exchange Rates API</h3>
        {status.isError
          ? <QueryFeedback error={status.error} retry={status.refetch} />
          : <p role="status"><span className={configured ? 'badge' : 'settings-provider-status'}>{keyStatus}</span></p>}
        <p className="small muted">{t('Pulse reutiliza la tasa durante 8 horas. Sin clave usa la tasa histórica de referencia del BCE.', 'Pulse reuses the exchange rate for eight hours. Without a key, it uses the historical ECB reference rate.')}</p>
        <a className="small" href="https://manage.exchangeratesapi.io/dashboard" target="_blank" rel="noreferrer">{t('Abrir Exchange Rates API ↗', 'Open Exchange Rates API ↗')}</a>
      </div>
      <form className="stack" onSubmit={save}>
      <label className="field"><span>{t('Clave de Exchange Rates API', 'Exchange Rates API key')}</span>
        <input className="input" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={configured ? t('Escribe una clave nueva para cambiarla', 'Enter a new key to replace it') : t('Pega tu clave de API', 'Paste your API key')} required />
        <small className="hint">{t('Se guarda cifrada en el servidor para tu usuario.', 'It is encrypted and stored on the server for your account.')}</small>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row-actions"><button className="btn btn-primary btn-sm" disabled={busy}>{t('Guardar clave', 'Save key')}</button>
        {configured && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void run(() => del('/api/exchange-settings'), t('Clave eliminada', 'Key removed'))}>{t('Quitar clave', 'Remove key')}</button>}</div>
      </form>
    </div>
  </section>
}
