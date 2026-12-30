import { useConfirm } from './Confirm'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { QueryFeedback } from './QueryFeedback'
import { api, del, errorMessage, get, post } from '../lib/api'
import { dateTimeLabel } from '../lib/dates'
import { mailTimezoneHeaders } from '../lib/mailTimezone'
import { financeKeys } from '../lib/queries'
import type { GmailStatus, GmailSyncResult } from '../lib/types'
import { useToast } from './Toast'
import { SettingsHeading } from './SettingsNavigation'
import { GmailServerSettings } from './GmailServerSettings'
import { useMe } from '../lib/queries'
import { legalPage, useText } from '../lib/i18n'
import { getLanguage } from '../lib/sharedLanguage'

const errorText: Record<string, string> = {
  revocado: 'Google retiró el acceso (lo quitaste desde tu cuenta de Google o cambiaste la contraseña).',
  sin_autorizacion: 'Google ya no acepta el acceso de Pulse.',
  limite_de_google: 'Google pidió esperar un momento.',
  google_no_disponible: 'Gmail no respondió.',
  red: 'No se pudo contactar con Google.',
  tiempo_agotado: 'Google tardó demasiado en responder.',
}

export function syncSummary(r: GmailSyncResult): string {
  if (getLanguage() === 'en') {
    const pending = `${r.unrecognized ? ` ${r.unrecognized} email${r.unrecognized === 1 ? ' remains' : 's remain'} unrecognized; see the pending list below.` : ''}${r.exchange_pending ? ` ${r.exchange_pending} recognized transaction${r.exchange_pending === 1 ? ' is' : 's are'} awaiting conversion. Check Settings → Currency exchange and try again.` : ''}`
    if (!r.created) return (r.found ? 'No new expenses.' : 'No new bank emails.') + pending
    return `${r.created} new expense${r.created === 1 ? '' : 's'}${r.confirmed ? `, ${r.confirmed} automatically confirmed` : ''}. Review them in Transactions.` + pending
  }
  const unrecognized = r.unrecognized ? ` ${r.unrecognized} correo${r.unrecognized > 1 ? 's siguen' : ' sigue'} sin reconocer; consulta los pendientes abajo.` : ''
  const exchange = r.exchange_pending
    ? ` ${r.exchange_pending === 1 ? 'Un consumo reconocido quedó pendiente' : `${r.exchange_pending} consumos reconocidos quedaron pendientes`} de conversión. Revisa Ajustes → Cambio de moneda y vuelve a intentarlo.`
    : ''
  const pending = unrecognized + exchange
  if (r.created === 0) return (r.found === 0 ? 'No hay correos nuevos del banco.' : 'No hay gastos nuevos.') + pending
  const confirmed = r.confirmed ? `, ${r.confirmed} confirmado${r.confirmed > 1 ? 's' : ''} solo${r.confirmed > 1 ? 's' : ''}` : ''
  return `${r.created} gasto${r.created > 1 ? 's' : ''} nuevo${r.created > 1 ? 's' : ''}${confirmed}. Revísalos en Movimientos.` + pending
}

export function GmailSettings({ tz }: { tz: string }) {
  const t = useText()
  const ask = useConfirm()
  const qc = useQueryClient()
  const toast = useToast()
  const isAdmin = useMe().data?.role === 'admin'
  const status = useQuery({ queryKey: ['gmail'], queryFn: () => get<GmailStatus>('/api/gmail') })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const s = status.data
  const pendingCount = s?.template_alerts_total ?? s?.template_alerts.length ?? 0

  async function run(fn: () => Promise<void | string>) {
    setError('')
    setBusy(true)
    let message: void | string = undefined
    try {
      message = await fn()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      await qc.invalidateQueries({ queryKey: ['gmail'] })
      setBusy(false)
    }
    if (message) toast(message)
  }
  const connect = () =>
    run(async () => {
      // Pide confirmar identidad (step-up) y luego lleva a Google; vuelve a /ajustes/gmail.
      const { url } = await post<{ url: string }>('/api/gmail/connect')
      window.location.assign(url)
    })
  const sync = (retry = false) =>
    run(async () => {
      try {
        const r = await api<GmailSyncResult>('POST', `/api/gmail/sync${retry ? '?retry_unrecognized=true' : ''}`, undefined, mailTimezoneHeaders())
        return retry ? `${t('Reintento terminado.', 'Retry completed.')} ${syncSummary(r)}` : syncSummary(r)
      } finally {
        financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
        qc.invalidateQueries({ queryKey: ['accounts'] })
      }
    })
  const disconnect = async () => {
    if (!(await ask({ title: t('¿Desconectar Gmail?', 'Disconnect Gmail?'), body: t('Pulse dejará de leer tus correos y Google revocará el acceso. Los gastos ya importados se conservan.', 'Pulse will stop reading your emails and Google will revoke access. Imported expenses will be kept.'), confirm: t('Desconectar Gmail', 'Disconnect Gmail'), danger: true }))) return
    run(async () => {
      await del('/api/gmail')
      return t('Gmail desconectado', 'Gmail disconnected')
    })
  }
  const setGemini = async (enabled: boolean) => {
    if (enabled && !(await ask({ title: t('¿Activar Gemini?', 'Enable Gemini?'), body: t('Los correos del banco que Pulse no sepa leer se enviarán a Gemini (Google) sin tu nombre, emails ni números largos.', 'Bank emails Pulse cannot read will be sent to Gemini (Google) without your name, email addresses or long numbers.'), confirm: t('Activar Gemini', 'Enable Gemini') }))) return
    run(async () => {
      await api('PUT', '/api/gmail/gemini', { enabled })
      return enabled ? t('Gemini activado', 'Gemini enabled') : t('Gemini desactivado', 'Gemini disabled')
    })
  }

  return (
    <section className="section" aria-labelledby="h-gmail">
      <SettingsHeading id="h-gmail" title={t('Correo del banco (Gmail)', 'Bank email (Gmail)')} description={t('Conexión, sincronización y correos pendientes de importación.', 'Connection, synchronization and emails pending import.')} />
      {error && <p className="error" role="alert" style={{ marginBottom: 10 }}>{error}</p>}
      {status.error && <QueryFeedback error={status.error} retry={status.refetch} />}
      {s && !s.available && (
        <p className="hint">
          {t('La conexión con Gmail todavía no está configurada', 'The Gmail connection is not configured yet')}{isAdmin ? t('. Añade abajo las credenciales de Google.', '. Add Google credentials below.') : t('; pide a quien administra Pulse que la active en Ajustes.', '; ask the Pulse administrator to enable it in Settings.')}{t(' Mientras tanto puedes importar correos .eml desde Movimientos.', ' Meanwhile, you can import .eml emails from Transactions.')}
        </p>
      )}
      {s?.available && !s.connected && (
        <div className="list">
          <div className="settings-row">
            <span className="grow">
              {t('Registrar gastos automáticamente', 'Record expenses automatically')}
              <br />
              <span className="small faint">
                {t('Pulse lee solo las notificaciones de tus bancos y nunca guarda tus correos.', 'Pulse reads only your bank notifications and never stores your emails.')}{' '}
                <a href={legalPage('privacy', '#gmail')}>{t('Qué datos usa', 'Data used')}</a>
              </span>
            </span>
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={connect}>{t('Conectar Gmail', 'Connect Gmail')}</button>
          </div>
        </div>
      )}
      {s?.connected && (
        <div className="list">
          <div className="settings-row">
            <span className="grow">
              {s.email} {s.status === 'active' ? <span className="badge">{t('Conectado', 'Connected')}</span> : <span className="badge warn">{t('Sin acceso', 'No access')}</span>}
              <br />
              <span className="small faint" data-testid="gmail-sync-info">
                {s.status === 'broken'
                  ? t(errorText[s.last_error ?? ''] ?? 'La conexión se perdió.', ({ revocado: 'Google revoked access.', sin_autorizacion: 'Google no longer accepts Pulse access.', limite_de_google: 'Google requested a delay.', google_no_disponible: 'Gmail did not respond.', red: 'Could not contact Google.', tiempo_agotado: 'Google took too long to respond.' } as Record<string, string>)[s.last_error ?? ''] ?? 'The connection was lost.') + t(' Vuelve a conectar.', ' Reconnect to continue.')
                  : s.last_ok_at
                    ? `${t('Última lectura', 'Last checked')} ${dateTimeLabel(s.last_ok_at, tz)}${s.last_error ? ` · ${t(errorText[s.last_error] ?? 'reintentando', 'retrying')}` : ''}`
                    : t('Leyendo tus correos por primera vez…', 'Reading your emails for the first time…')}
                {s.status === 'active' && (s.realtime ? t(' · al instante', ' · in real time') : t(` · cada ${s.poll_minutes} min`, ` · every ${s.poll_minutes} min`))}
                {s.imported > 0 && t(` · ${s.imported} importado${s.imported > 1 ? 's' : ''}`, ` · ${s.imported} imported`)}
              </span>
            </span>
            <span className="row-actions">
              {s.status === 'active' ? (
                <button className="btn btn-sm" disabled={busy} onClick={() => sync()}>{t('Sincronizar ahora', 'Sync now')}</button>
              ) : (
                <button className="btn btn-sm btn-primary" disabled={busy} onClick={connect}>{t('Reconectar', 'Reconnect')}</button>
              )}
              <button className="btn btn-sm btn-danger" disabled={busy} onClick={disconnect}>{t('Desconectar', 'Disconnect')}</button>
            </span>
          </div>
          <label className="settings-row">
            <span className="grow">
              {t('Modo sombra', 'Shadow mode')}
              <br />
              <span className="small faint">{t('Todo lo que llega por correo queda “Por revisar”. Revisa y confirma cada gasto: el formato y el remitente visible no prueban su autenticidad.', 'Everything received by email is marked “To review”. Review and confirm every expense: its format and visible sender do not prove authenticity.')}</span>
            </span>
            <input type="checkbox" checked disabled aria-label={t('Modo sombra: revisión manual obligatoria', 'Shadow mode: manual review required')} />
          </label>
          {s.gemini_available && (
            <label className="settings-row">
              <span className="grow">
                {t('Usar Gemini con correos no reconocidos', 'Use Gemini for unrecognized emails')}
                <br />
                <span className="small faint">{t('Solo para remitentes bancarios con un formato nuevo. Se envía sin tu nombre, emails ni números largos.', 'Only for bank senders using a new format. Sent without your name, email addresses or long numbers.')}</span>
              </span>
              <input type="checkbox" checked={s.gemini} disabled={busy} onChange={(e) => setGemini(e.target.checked)} />
            </label>
          )}
        </div>
      )}
      {s && s.accuracy.length > 0 && (
        <div className="section">
          <h3 className="small">{t('Aciertos al leer tus correos', 'Email reading accuracy')}</h3>
          <ul className="list" aria-label={t('Aciertos por banco', 'Accuracy by bank')}>
            {s.accuracy.map((a) => (
              <li key={a.parser} className="settings-row">
                <span className="grow">{a.bank}<br /><span className="small faint">{t(`${a.correct} de ${a.reviewed} revisados sin corregir`, `${a.correct} of ${a.reviewed} reviewed without corrections`)}{a.reviewed < 20 ? t(` · faltan ${20 - a.reviewed} revisiones para evaluarlo`, ` · ${20 - a.reviewed} more reviews needed for evaluation`) : ''}</span></span>
                <span className={`badge ${a.trusted ? '' : 'warn'}`}>{a.trusted ? t('Confiable', 'Reliable') : `${Math.round((a.correct / a.reviewed) * 100)} %`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {s && s.template_alerts.length > 0 && (
        <div className="section">
          <p className="notice over" role="status">{t(`${pendingCount === 1 ? 'Hay un correo bancario pendiente de lectura' : `Hay ${pendingCount} correos bancarios pendientes de lectura`}, detectado${pendingCount === 1 ? '' : 's'} en los últimos 30 días. Reintenta su lectura con el formato actualizado. Las promociones y los pagos de tarjeta no se registran como gastos.`, `${pendingCount} bank email${pendingCount === 1 ? '' : 's'} detected in the last 30 days ${pendingCount === 1 ? 'is' : 'are'} waiting to be read. Retry with the updated format. Promotions and card payments are not recorded as expenses.`)}</p>
          {s.connected && s.status === 'active' && (
            <p><button className="btn btn-sm" disabled={busy} onClick={() => sync(true)}>{t('Reintentar correos pendientes', 'Retry pending emails')}</button></p>
          )}
          <p className="hint">{t('Estos correos todavía no han generado movimientos. El reintento busca correos de los últimos 90 días y conserva los gastos ya importados. También puedes importar el archivo .eml desde Movimientos.', 'These emails have not generated transactions yet. Retrying searches the last 90 days and keeps imported expenses. You can also import an .eml file from Transactions.')}</p>
          {pendingCount > s.template_alerts.length && <p className="small faint">{t(`Mostrando los ${s.template_alerts.length} pendientes más recientes.`, `Showing the ${s.template_alerts.length} most recent pending emails.`)}</p>}
          <ul className="list" aria-label={t('Correos no reconocidos', 'Unrecognized emails')}>
            {s.template_alerts.map((a, i) => (
              <li key={i} className="settings-row"><span className="grow">{a.subject || t('(sin asunto)', '(no subject)')}<br /><span className="small faint">{a.bank} · {t('Detectado', 'Detected')} {dateTimeLabel(a.created_at, tz)}</span></span></li>
            ))}
          </ul>
        </div>
      )}
      {s?.available && (
        <p className="hint" style={{ marginTop: 8 }}>
          {t('Remitentes que lee Pulse:', 'Senders read by Pulse:')} {s.senders.join(', ')}.
        </p>
      )}
      {isAdmin && <GmailServerSettings />}
    </section>
  )
}
