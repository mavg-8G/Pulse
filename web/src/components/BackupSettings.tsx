import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { errorMessage, get, getBlob, post } from '../lib/api'
import { dateTimeLabel } from '../lib/dates'
import type { BackupRun, BackupStatus } from '../lib/types'
import { useToast } from './Toast'
import { SettingsHeading } from './SettingsNavigation'
import { QueryFeedback } from './QueryFeedback'
import { useText, locale } from '../lib/i18n'

const stateText: Record<BackupStatus['state'], string> = {
  off: 'Apagado',
  pending: 'Aún no hay respaldos',
  ok: 'Al día',
  stale: 'Desactualizado',
  failing: 'El último intento falló',
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${new Intl.NumberFormat(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(bytes / 1024)} KB`
  return `${new Intl.NumberFormat(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(bytes / 1024 / 1024)} MB`
}

/** Respaldo externo cifrado (solo admin). Respaldar y descargar piden confirmar identidad. */
export function BackupSettings({ tz }: { tz: string }) {
  const t = useText()
  const qc = useQueryClient()
  const toast = useToast()
  const st = useQuery({ queryKey: ['admin-backups'], queryFn: () => get<BackupStatus>('/api/admin/backups') })
  const [busy, setBusy] = useState<'' | 'run' | 'download'>('')
  const [error, setError] = useState('')
  const s = st.data

  async function runNow() {
    setError('')
    setBusy('run')
    try {
      const run = await post<BackupRun>('/api/admin/backups')
      if (run.status === 'ok') toast(t(`Respaldo cifrado enviado (${sizeLabel(run.size_bytes)})`, `Encrypted backup sent (${sizeLabel(run.size_bytes)})`))
      else setError(t(`El respaldo falló: ${run.error}`, `Backup failed: ${run.error}`))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy('')
      qc.invalidateQueries({ queryKey: ['admin-backups'] })
    }
  }

  async function download() {
    setError('')
    setBusy('download')
    try {
      const blob = await getBlob('/api/admin/backups/latest')
      const name = s?.last_ok?.name || 'pulse-respaldo.db.age'
      const url = URL.createObjectURL(blob)
      const a = Object.assign(document.createElement('a'), { href: url, download: name })
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy('')
    }
  }

  return (
    <section className="section" aria-labelledby="h-backup">
      <SettingsHeading id="h-backup" title={t('Respaldo (admin)', 'Backup (admin)')} description={t('Estado y copias cifradas del servidor.', 'Server status and encrypted backups.')} />
      {!s ? (
        st.error ? <QueryFeedback error={st.error} retry={st.refetch} /> : <p className="hint">{t('Cargando…', 'Loading…')}</p>
      ) : !s.configured ? (
        <p className="hint">
          {t('El respaldo externo está apagado. Se activa en el servidor con ', 'External backups are disabled. Configure the server with ')}<code>PULSE_BACKUP_TARGET</code>{t(' y tu clave pública age (ver la guía de despliegue).', ' and your age public key (see the deployment guide).')}
        </p>
      ) : (
        <div className="stack">
          <div className="list">
            <div className="settings-row">
              <span className="grow">
                {t('Estado', 'Status')}<br />
                <span className="small faint">{t('Cifrado con age y enviado a', 'Encrypted with age and sent to')} {s.target} · {s.interval === 'manual' ? t('solo a mano', 'manual only') : t(`cada ${s.interval}`, `every ${s.interval}`)}</span>
              </span>
              <span className={s.state === 'ok' ? 'muted' : 'error'} data-testid="backup-state">{t(stateText[s.state], ({ off: 'Off', pending: 'No backups yet', ok: 'Up to date', stale: 'Out of date', failing: 'Last attempt failed' })[s.state])}</span>
            </div>
            {s.last_ok && (
              <div className="settings-row">
                <span className="grow">
                  {t('Último respaldo correcto', 'Last successful backup')}<br />
                  <span className="small faint">{dateTimeLabel(s.last_ok.finished_at, tz)} · {sizeLabel(s.last_ok.size_bytes)}</span>
                </span>
              </div>
            )}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row-actions">
            <button className="btn btn-primary" disabled={busy !== '' || s.running} onClick={runNow}>
              {busy === 'run' || s.running ? t('Respaldando…', 'Backing up…') : t('Respaldar ahora', 'Back up now')}
            </button>
            {s.download && (
              <button className="btn" disabled={busy !== ''} onClick={download}>
                {busy === 'download' ? t('Descargando…', 'Downloading…') : t('Descargar copia cifrada', 'Download encrypted backup')}
              </button>
            )}
          </div>
          <p className="small faint">
            {t('Pulse solo tiene la clave pública: para leer un respaldo hacen falta tu identidad age y la clave maestra, que guardas fuera del servidor.', 'Pulse only has the public key. Reading a backup requires your age identity and master key, stored outside the server.')}
          </p>
          {s.runs.length > 0 && (
            <div className="report-table-scroll" tabIndex={0}>
              <table className="report-table">
                <caption className="sr-only">{t('Últimos intentos de respaldo', 'Recent backup attempts')}</caption>
                <thead>
                  <tr><th scope="col">{t('Fecha', 'Date')}</th><th scope="col">{t('Origen', 'Source')}</th><th scope="col">{t('Tamaño', 'Size')}</th><th scope="col">{t('Resultado', 'Result')}</th></tr>
                </thead>
                <tbody>
                  {s.runs.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">{dateTimeLabel(r.finished_at, tz)}</th>
                      <td>{r.trigger === 'manual' ? t('A mano', 'Manual') : t('Programado', 'Scheduled')}</td>
                      <td className="num">{r.status === 'ok' ? sizeLabel(r.size_bytes) : '—'}</td>
                      <td>
                        {r.status === 'ok' ? (
                          <span title={`SHA-256 ${r.sha256}`}>{t('Correcto', 'Succeeded')}</span>
                        ) : (
                          <span className="error">{t(`Falló tras ${r.attempts} ${r.attempts === 1 ? 'intento' : 'intentos'}`, `Failed after ${r.attempts} ${r.attempts === 1 ? 'attempt' : 'attempts'}`)}: {r.error}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {s.last_ok && (
            <p className="small faint">{t('Huella del último respaldo correcto (para', 'Last successful backup fingerprint (for')} <code>pulse restore --sha256</code>): <code style={{ wordBreak: 'break-all' }}>{s.last_ok.sha256}</code></p>
          )}
        </div>
      )}
    </section>
  )
}
