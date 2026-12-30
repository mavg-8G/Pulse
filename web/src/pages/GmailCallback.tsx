import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useToast } from '../components/Toast'
import { api, errorMessage } from '../lib/api'
import { mailTimezoneHeaders } from '../lib/mailTimezone'
import { text, useText } from '../lib/i18n'

/**
 * Google vuelve aquí con ?code=…&state=… tras aceptar el permiso. El canje se hace con
 * fetch desde el propio origen (la cookie de sesión es SameSite=Strict) y el código se
 * borra de la barra de direcciones de inmediato.
 */
export function GmailCallback() {
  const t = useText()
  const navigate = useNavigate()
  const toast = useToast()
  const qc = useQueryClient()
  const [error, setError] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return // StrictMode monta dos veces: el código solo vale una
    started.current = true
    const q = new URLSearchParams(window.location.search)
    const code = q.get('code') ?? ''
    const state = q.get('state') ?? ''
    const denied = q.get('error')
    window.history.replaceState(null, '', '/ajustes/gmail')
    if (denied) {
      setError(denied === 'access_denied' ? text('Cancelaste el permiso en Google. Gmail no se conectó.', 'You canceled Google permission. Gmail was not connected.') : text('Google no completó la conexión.', 'Google did not complete the connection.'))
      return
    }
    if (!code || !state) {
      navigate('/ajustes', { replace: true })
      return
    }
    api<{ email: string }>('POST', '/api/gmail/callback', { code, state }, mailTimezoneHeaders())
      .then((r) => {
        qc.invalidateQueries({ queryKey: ['gmail'] })
        qc.invalidateQueries({ queryKey: ['activity'] })
        toast(text(`Gmail conectado: ${r.email}. Buscando gastos de los últimos 90 días…`, `Gmail connected: ${r.email}. Looking for expenses from the last 90 days…`))
        navigate('/ajustes', { replace: true })
      })
      .catch((e) => setError(errorMessage(e)))
  }, [])

  return (
    <>
      <div className="page-head">
        <h1>{t('Conectar Gmail', 'Connect Gmail')}</h1>
      </div>
      {error ? (
        <div className="stack">
          <p className="error" role="alert">{error}</p>
          <Link className="btn" to="/ajustes">{t('Volver a Ajustes', 'Back to Settings')}</Link>
        </div>
      ) : (
        <p className="muted">{t('Terminando la conexión con Google…', 'Finishing the Google connection…')}</p>
      )}
    </>
  )
}
