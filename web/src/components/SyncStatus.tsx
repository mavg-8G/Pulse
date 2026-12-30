import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { dateTimeLabel } from '../lib/dates'
import { money } from '../lib/money'
import { useNetwork, usePendingOps } from '../lib/offline'
import { conflicts, flush, pendingCount, resolve, type Op } from '../lib/outbox'
import { financeKeys } from '../lib/queries'
import { Sheet } from './Sheet'
import { useToast } from './Toast'
import { text, useText } from '../lib/i18n'

const RETRY_MS = 30_000

const verbText: Record<string, string> = {
  'tx.create': 'Gasto nuevo',
  'tx.update': 'Cambio en un gasto',
  'tx.delete': 'Gasto borrado',
  'rec.create': 'Gasto fijo nuevo',
  'rec.update': 'Cambio en un gasto fijo',
  'rec.delete': 'Gasto fijo quitado',
}
const englishVerbs: Record<string, string> = { 'tx.create': 'New expense', 'tx.update': 'Changed expense', 'tx.delete': 'Deleted expense', 'rec.create': 'New fixed expense', 'rec.update': 'Changed fixed expense', 'rec.delete': 'Removed fixed expense' }

/** Envía la cola al volver la conexión (y cada 30 s mientras quede algo) y muestra qué falta enviar. */
export function SyncStatus({ tz }: { tz: string }) {
  const t = useText()
  const ops = usePendingOps()
  const net = useNetwork()
  const qc = useQueryClient()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const syncing = useRef(false)
  const syncAgain = useRef(false)
  const [rejected, setRejected] = useState<string[]>([])
  const waiting = pendingCount(ops)
  const conflicted = conflicts(ops)

  async function sync(manual = false) {
    if (syncing.current) { syncAgain.current = true; return }
    syncing.current = true
    setBusy(true)
    try {
      const r = await flush()
      if (r.sent) {
        financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
        qc.invalidateQueries({ queryKey: ['recurring'] })
        toast(r.sent === 1 ? t('Se envió un cambio hecho sin conexión', 'One offline change was sent') : t(`Se enviaron ${r.sent} cambios hechos sin conexión`, `${r.sent} offline changes were sent`))
      }
      if (r.conflicts) {
        toast(r.conflicts === 1 ? t('Un cambio choca con otro dispositivo: elige cuál conservar', 'A change conflicts with another device: choose which to keep') : t(`${r.conflicts} cambios chocan con otro dispositivo: elige cuáles conservar`, `${r.conflicts} changes conflict with another device: choose which to keep`))
        setOpen(true)
      }
      if (r.rejected.length) { setRejected((prev) => [...prev, ...r.rejected]); setOpen(true) }
      if (manual && !r.sent && !r.conflicts && waiting) toast(t('Los cambios siguen pendientes. Se reintentará al recuperar la conexión o cuando el servidor esté disponible.', 'Changes are still pending. Pulse will retry when the connection or server is available.'))
    } catch {
      /* sin almacén local */
    } finally {
      setBusy(false)
      syncing.current = false
      if (syncAgain.current) { syncAgain.current = false; queueMicrotask(() => sync()) }
    }
  }

  useEffect(() => {
    const onOnline = () => sync()
    window.addEventListener('online', onOnline)
    const t = waiting > 0 ? window.setInterval(() => navigator.onLine !== false && sync(), RETRY_MS) : undefined
    return () => {
      window.removeEventListener('online', onOnline)
      if (t) window.clearInterval(t)
    }
  }, [waiting]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!net.offline && ops.length === 0 && rejected.length === 0) return null
  const label = conflicted.length
    ? t(`${conflicted.length} requieren tu atención`, `${conflicted.length} need your attention`)
    : waiting
      ? t(`${waiting} pendiente${waiting === 1 ? '' : 's'} de enviar`, `${waiting} pending`)
      : rejected.length ? t('Requiere tu atención', 'Needs your attention') : t('Sin conexión', 'Offline')
  return (
    <>
      <button className={`sync-pill ${conflicted.length ? 'sync-conflict' : ''}`} onClick={() => setOpen(true)} aria-haspopup="dialog" data-testid="sync-status">
        <span className="sync-dot" aria-hidden="true" />
        {/* En móvil se ve solo el número (vía CSS, sin duplicar el texto accesible). */}
        <span className="sync-long" data-short={conflicted.length || waiting || (rejected.length ? t('Revisar', 'Review') : t('Sin red', 'Offline'))}>{busy ? t('Sincronizando…', 'Syncing…') : label}</span>
      </button>
      <Sheet open={open} title={t('Cambios en este dispositivo', 'Changes on this device')} onClose={() => setOpen(false)}>
        <div className="stack">
          {rejected.length > 0 && <section aria-label={t('Cambios rechazados', 'Rejected changes')}><h3>{t('No se pudieron guardar estos cambios', 'These changes could not be saved')}</h3><p className="small">{t('El servidor los rechazó y ya no están en la cola. Revisa los datos antes de volver a crearlos.', 'The server rejected them and they are no longer queued. Check the data before creating them again.')}</p><ul>{rejected.map((m, i) => <li key={i}>{m}</li>)}</ul><button className="btn btn-sm" onClick={() => setRejected([])}>{t('Entendido', 'Got it')}</button></section>}
          {net.offline && (
            <p className="hint" role="status">
              {t('Sin conexión.', 'Offline.')} {net.cachedAt ? t(`Ves lo guardado el ${dateTimeLabel(new Date(net.cachedAt).toISOString(), tz)}.`, `Showing data saved on ${dateTimeLabel(new Date(net.cachedAt).toISOString(), tz)}.`) : ''} {t('Lo que hagas se guarda cifrado en este dispositivo y se envía solo al volver la conexión.', 'Your changes are encrypted on this device and sent automatically when you reconnect.')}
            </p>
          )}
          {conflicted.map((op) => (
            <Conflict key={op.id} op={op} tz={tz} onDone={() => { sync(); financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k })) }} />
          ))}
          {waiting > 0 && (
            <>
              <h3 className="small">{t('Pendientes de enviar', 'Pending changes')}</h3>
              <ul className="list">
                {ops.filter((o) => o.state === 'pending').map((o) => (
                  <li key={o.id} className="settings-row">
                    <span className="grow">{t(verbText[o.kind], englishVerbs[o.kind])}<br /><span className="small faint">{o.label} · {dateTimeLabel(new Date(o.at).toISOString(), tz)}</span></span>
                  </li>
                ))}
              </ul>
              <button className="btn btn-primary" disabled={busy} onClick={() => sync(true)}>{busy ? t('Enviando…', 'Sending…') : t('Reintentar ahora', 'Retry now')}</button>
            </>
          )}
          {ops.length === 0 && <p className="hint">{t('No hay cambios pendientes.', 'No pending changes.')}</p>}
        </div>
      </Sheet>
    </>
  )
}

function describe(v: Record<string, unknown> | null | undefined) {
  if (!v) return ''
  const parts = [v.merchant, typeof v.amount_cents === 'number' ? money(v.amount_cents) : '', v.kind === 'refund' ? text('devolución', 'refund') : ''].filter(Boolean)
  return parts.join(' · ')
}

function Conflict({ op, tz, onDone }: { op: Op; tz: string; onDone: () => void }) {
  const t = useText()
  const choose = async (c: 'mine' | 'theirs' | 'recreate') => {
    await resolve(op.id, c)
    onDone()
  }
  const isDelete = op.kind.endsWith('.delete')
  return (
    <div className="panel conflict" role="group" aria-label={t(`Conflicto: ${op.label}`, `Conflict: ${op.label}`)}>
      <p><strong>{op.label}</strong></p>
      {op.reason === 'deleted' ? (
        <>
          <p className="small">{t('Lo borraron en otro dispositivo mientras lo editabas aquí', 'This was deleted on another device while you edited it here')} ({dateTimeLabel(new Date(op.at).toISOString(), tz)}).</p>
          <div className="row-actions">
            <button className="btn btn-primary btn-sm" onClick={() => choose('recreate')}>{t('Volver a crearlo con mis cambios', 'Recreate with my changes')}</button>
            <button className="btn btn-sm" onClick={() => choose('theirs')}>{t('Descartar mis cambios', 'Discard my changes')}</button>
          </div>
        </>
      ) : (
        <>
          <p className="small">
            {isDelete ? t('Lo borraste aquí, pero cambió en otro dispositivo.', 'You deleted it here, but it changed on another device.') : t('Lo cambiaste aquí y también en otro dispositivo.', 'You changed it here and on another device.')}
            <br />{t('En el servidor ahora:', 'Currently on the server:')} {describe(op.current)}
            {!isDelete && <><br />{t('Tu versión:', 'Your version:')} {describe({ ...op.base, ...op.body })}</>}
          </p>
          <div className="row-actions">
            <button className="btn btn-primary btn-sm" onClick={() => choose('mine')}>{isDelete ? t('Borrarlo igual', 'Delete anyway') : t('Usar la mía', 'Use mine')}</button>
            <button className="btn btn-sm" onClick={() => choose('theirs')}>{t('Conservar la del servidor', 'Keep the server version')}</button>
          </div>
        </>
      )}
    </div>
  )
}
