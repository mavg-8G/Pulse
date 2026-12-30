import { useConfirm } from '../components/Confirm'
import { ExchangeSettings } from '../components/ExchangeSettings'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Sheet } from '../components/Sheet'
import { QueryFeedback } from '../components/QueryFeedback'
import { useMotion } from '../components/AppShell'
import { IconChevronRight, IconKey, IconPause, IconPulse, IconReport, IconTag, IconWallet } from '../components/icons'
import { SettingsHeading, SettingsNavigation } from '../components/SettingsNavigation'
import { BackupSettings } from '../components/BackupSettings'
import { InviteSettings } from '../components/InviteSettings'
import { GmailSettings } from '../components/GmailSettings'
import { NotificationSettings } from '../components/NotificationSettings'
import { useToast } from '../components/Toast'
import { ApiError, del, errorMessage, get, patch, post } from '../lib/api'
import { useAuth, wipeLocalData } from '../lib/auth'
import { snapshot } from '../lib/outbox'
import { dateTimeLabel, deviceTimezone, timezoneOptions } from '../lib/dates'
import { useMe } from '../lib/queries'
import { applyTheme } from '../lib/theme'
import { setSharedLanguage, useSharedLanguage } from '../lib/sharedLanguage'
import type { AuditEntry, PasskeyInfo, SessionInfo, Theme } from '../lib/types'
import { deviceName, passkeyError, passkeysSupported, registerPasskey } from '../lib/webauthn'
import { RecoveryCodes, TotpSetup } from './AuthPages'
import { legalPage, text, useText } from '../lib/i18n'

const eventText: Record<string, string> = {
  invite_created: 'Invitación de registro creada',
  sensitive_access: 'Acceso autorizado a una operación sensible',
  factor_enrollment_started: 'Inicio de configuración de segundo factor',
  register: 'Cuenta creada',
  login_password_ok: 'Contraseña correcta',
  login_ok: 'Inicio de sesión',
  login_failed: 'Intento de inicio fallido',
  login_locked: 'Intento con la cuenta bloqueada',
  mfa_failed: 'Segundo factor incorrecto',
  mfa_enrolled: 'Segundo factor configurado',
  totp_enabled: 'App de autenticación activada',
  totp_disabled: 'App de autenticación quitada',
  passkey_added: 'Passkey agregada',
  passkey_removed: 'Passkey quitada',
  passkey_register_failed: 'Passkey rechazada',
  recovery_regenerated: 'Códigos de recuperación nuevos',
  password_changed: 'Contraseña cambiada',
  password_change_failed: 'Cambio de contraseña fallido',
  session_revoked: 'Sesión cerrada a distancia',
  logout: 'Cierre de sesión',
  step_up: 'Identidad confirmada',
  gmail_connected: 'Gmail conectado',
  gmail_disconnected: 'Gmail desconectado',
  gmail_broken: 'Pulse perdió el acceso a Gmail',
  gmail_connect_failed: 'Conexión con Gmail fallida',
  gmail_shadow_changed: 'Modo sombra cambiado',
  gmail_server_configured: 'Credenciales de Google del servidor cambiadas',
  gmail_server_cleared: 'Credenciales de Google del servidor borradas',
  gemini_enabled: 'Gemini activado',
  gemini_disabled: 'Gemini desactivado',
  email_imported: 'Correo importado',
  csv_exported: 'Movimientos exportados a CSV',
  template_unknown: 'Correo del banco que Pulse no supo leer',
  backup_manual: 'Respaldo cifrado hecho a mano',
  backup_downloaded: 'Copia cifrada del respaldo descargada',
}

const dataLinks = [
  { to: '/compartidos', title: 'Gastos compartidos', description: 'Grupos, gastos y cierres compartidos', icon: IconWallet },
  { to: '/ajustes/cuenta', title: 'Mi cuenta', description: 'Contraseña, seguridad y sesiones', icon: IconKey },
  { to: '/ajustes/cuentas', title: 'Cuentas y tarjetas', description: 'Bancos, tarjetas y moneda de cada cuenta', icon: IconWallet },
  { to: '/ajustes/categorias', title: 'Categorías', description: 'Organiza tus gastos', icon: IconTag },
  { to: '/reportes', title: 'Reportes y exportar', description: 'Resumen de gastos, conciliación y CSV', icon: IconReport },
]
const englishLinks: Record<string, [string, string]> = { '/compartidos': ['Shared expenses', 'Groups, expenses and closures'], '/ajustes/cuenta': ['My account', 'Password, security and sessions'], '/ajustes/cuentas': ['Accounts and cards', 'Banks, cards and each account’s currency'], '/ajustes/categorias': ['Categories', 'Organize your expenses'], '/reportes': ['Reports and export', 'Spending overview, reconciliation and CSV'] }
const englishEvents: Record<string, string> = { invite_created: 'Registration invitation created', sensitive_access: 'Sensitive operation authorized', factor_enrollment_started: 'Second factor setup started', register: 'Account created', login_password_ok: 'Password accepted', login_ok: 'Signed in', login_failed: 'Failed sign-in attempt', login_locked: 'Sign-in attempted with locked account', mfa_failed: 'Incorrect second factor', mfa_enrolled: 'Second factor configured', totp_enabled: 'Authenticator app enabled', totp_disabled: 'Authenticator app removed', passkey_added: 'Passkey added', passkey_removed: 'Passkey removed', passkey_register_failed: 'Passkey rejected', recovery_regenerated: 'New recovery codes', password_changed: 'Password changed', password_change_failed: 'Password change failed', session_revoked: 'Session signed out remotely', logout: 'Signed out', step_up: 'Identity confirmed', gmail_connected: 'Gmail connected', gmail_disconnected: 'Gmail disconnected', gmail_broken: 'Pulse lost Gmail access', gmail_connect_failed: 'Gmail connection failed', gmail_shadow_changed: 'Shadow mode changed', gmail_server_configured: 'Server Google credentials changed', gmail_server_cleared: 'Server Google credentials cleared', gemini_enabled: 'Gemini enabled', gemini_disabled: 'Gemini disabled', email_imported: 'Email imported', csv_exported: 'Transactions exported to CSV', template_unknown: 'Unrecognized bank email', backup_manual: 'Manual encrypted backup created', backup_downloaded: 'Encrypted backup downloaded' }

function browserName(ua: string) {
  const b = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : text('Navegador', 'Browser')
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? text(`${b} en ${os}`, `${b} on ${os}`) : b
}

/** Ajustes (preferencias) y Mi cuenta (sesiones y seguridad) comparten estado; `view` elige qué se muestra. */
export function Settings({ view = 'prefs' }: { view?: 'prefs' | 'account' }) {
  const ask = useConfirm()
  const sharedLanguage = useSharedLanguage()
  const tr = (es: string, en: string) => sharedLanguage === 'en' ? en : es
  const { motion, toggleMotion } = useMotion()
  const { data: me } = useMe()
  const { refresh } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  const tz = me?.timezone ?? 'America/Guayaquil'

  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => get<SessionInfo[]>('/api/security/sessions') })
  const passkeys = useQuery({ queryKey: ['passkeys'], queryFn: () => get<PasskeyInfo[]>('/api/security/passkeys') })
  const activity = useQuery({ queryKey: ['activity'], queryFn: () => get<AuditEntry[]>('/api/security/activity') })
  const [sheet, setSheet] = useState<null | 'totp' | 'codes' | 'password'>(null)
  const [codes, setCodes] = useState<string[]>([])
  const [error, setError] = useState('')
  const [savingTimezone, setSavingTimezone] = useState(false)
  const [savingLanguage, setSavingLanguage] = useState(false)
  const [languageError, setLanguageError] = useState('')
  const [timezoneError, setTimezoneError] = useState('')

  const reloadSecurity = () => ['me', 'passkeys', 'sessions', 'activity'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))

  async function setTheme(t: Theme) {
    applyTheme(t)
    await patch('/api/me', { theme: t })
    qc.invalidateQueries({ queryKey: ['me'] })
  }
  async function setLanguage(language: 'es' | 'en') {
    setSavingLanguage(true); setLanguageError('')
    try { await patch('/api/me', { language }); setSharedLanguage(language); await qc.invalidateQueries({ queryKey: ['me'] }) }
    catch (e) { setLanguageError(errorMessage(e)) }
    finally { setSavingLanguage(false) }
  }
  async function setTimezone(zone: string) {
    setSavingTimezone(true)
    setTimezoneError('')
    try {
      await patch('/api/me', zone ? { timezone: zone } : {
        timezone_automatic: true, browser_timezone: deviceTimezone('') || undefined,
      })
      await qc.invalidateQueries({ queryKey: ['me'] })
    } catch (e) {
      setTimezoneError(errorMessage(e))
    } finally {
      setSavingTimezone(false)
    }
  }
  async function addPasskey() {
    setError('')
    try {
      // Pide step-up primero (el reintento automático no sirve aquí: la ceremonia WebAuthn necesita un desafío nuevo).
      const ready = await post('/api/auth/enroll/passkey/begin').then(() => true, () => false)
      if (!ready) return
      await registerPasskey(deviceName())
      toast(tr('Passkey agregada', 'Passkey added'))
      reloadSecurity()
    } catch (e) {
      setError(passkeyError(e) ?? errorMessage(e))
    }
  }
  async function removePasskey(p: PasskeyInfo) {
    if (!(await ask({ title: tr(`¿Quitar la passkey “${p.name}”?`, `Remove passkey “${p.name}”?`), body: tr('Ya no podrás entrar con ella.', 'You will no longer be able to sign in with it.'), confirm: tr('Quitar passkey', 'Remove passkey'), danger: true }))) return
    try {
      await del(`/api/security/passkeys/${p.id}`)
      toast(tr('Passkey quitada', 'Passkey removed'))
      reloadSecurity()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  async function removeTotp() {
    if (!(await ask({ title: tr('¿Quitar la app de autenticación?', 'Remove the authenticator app?'), body: tr('Sus códigos dejarán de servir para entrar.', 'Its codes will no longer work for signing in.'), confirm: tr('Quitar app', 'Remove app'), danger: true }))) return
    try {
      await del('/api/security/totp')
      toast(tr('App de autenticación quitada', 'Authenticator app removed'))
      reloadSecurity()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  async function newCodes() {
    if (!(await ask({ title: tr('¿Generar códigos nuevos?', 'Generate new codes?'), body: tr('Los códigos de recuperación anteriores dejarán de funcionar.', 'Previous recovery codes will stop working.'), confirm: tr('Generar códigos', 'Generate codes') }))) return
    try {
      const r = await post<{ recovery_codes: string[] }>('/api/security/recovery-codes')
      setCodes(r.recovery_codes)
      setSheet('codes')
      reloadSecurity()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  async function revoke(s: SessionInfo) {
    await del(`/api/security/sessions/${s.id}`)
    toast(tr('Sesión cerrada', 'Session signed out'))
    reloadSecurity()
  }
  async function logout() {
    const waiting = snapshot().length
    if (waiting > 0 && !(await ask({ title: tr(`¿Cerrar sesión con ${waiting === 1 ? 'un cambio' : `${waiting} cambios`} sin enviar?`, `Sign out with ${waiting} unsent ${waiting === 1 ? 'change' : 'changes'}?`),
      body: tr('Están guardados solo en este dispositivo. Al cerrar sesión se borran y no llegarán a tu cuenta. Conéctate y espera a que se envíen si quieres conservarlos.', 'These changes are saved only on this device. Signing out deletes them before they reach your account. Connect and wait for them to send if you want to keep them.'),
      confirm: tr('Cerrar sesión y borrarlos', 'Sign out and delete them'), danger: true }))) return
    try {
      await post('/api/auth/logout')
    } catch (e) {
      // Sin red la sesión seguiría abierta en el servidor: no se finge un cierre que no ocurrió.
      if (e instanceof ApiError && e.status === 0) return toast(tr('Sin conexión: conéctate para cerrar la sesión.', 'Offline: connect to sign out.'))
    }
    qc.clear()
    await wipeLocalData()
    await refresh()
    navigate('/entrar')
  }

  return (
    <>
      {view === 'account' ? <>
      <div className="page-head">
        <div><p className="small"><Link to="/ajustes">{tr('Ajustes', 'Settings')}</Link></p><h1>{tr('Mi cuenta', 'My account')}</h1><p className="page-description">{tr('Tu perfil, tus dispositivos y la seguridad de tu espacio.', 'Your profile, devices and account security.')}</p></div>
      </div>

      <section className="account-card" aria-label={tr('Tu cuenta', 'Your account')}>
        <span className="avatar avatar-lg" aria-hidden="true">{me?.email.slice(0, 1).toUpperCase()}</span>
        <span className="grow"><strong>{me?.email}</strong><span className="small faint">{tr('Zona horaria', 'Time zone')} {tz}</span></span>
        <span className="row-actions">
          <button className="btn btn-sm btn-danger" onClick={logout}>{tr('Cerrar sesión', 'Sign out')}</button>
        </span>
      </section>

      <section className="section" aria-labelledby="h-sessions">
        {(sessions.error || passkeys.error || activity.error) && <QueryFeedback error={sessions.error || passkeys.error || activity.error} retry={() => [sessions, passkeys, activity].filter((q) => q.error).forEach((q) => q.refetch())} />}
        <div className="section-head"><h2 id="h-sessions">{tr('Dispositivos con sesión abierta', 'Signed-in devices')}</h2></div>
        <ul className="list">
          {(sessions.data ?? []).map((s) => (
            <li key={s.id} className="settings-row">
              <span className="grow">
                {browserName(s.user_agent)} {s.current && <span className="badge">{tr('Este dispositivo', 'This device')}</span>}
                <br />
                <span className="small faint">IP {s.ip}, {tr('activo', 'active')} {dateTimeLabel(s.last_seen_at, tz)}</span>
              </span>
              {!s.current && <button className="btn btn-sm btn-danger" onClick={() => revoke(s)} aria-label={tr(`Cerrar la sesión de ${browserName(s.user_agent)}`, `Sign out ${browserName(s.user_agent)}`)}>{tr('Cerrar', 'Sign out')}</button>}
            </li>
          ))}
        </ul>
      </section>

      <section className="section" aria-labelledby="h-sec">
        <div className="section-head"><h2 id="h-sec">{tr('Seguridad', 'Security')}</h2></div>
        {error && <p className="error" role="alert" style={{ marginBottom: 10 }}>{error}</p>}
        <ul className="list">
          {(passkeys.data ?? []).map((p) => (
            <li key={p.id} className="settings-row">
              <span className="grow">
                Passkey: {p.name}
                <br />
                <span className="small faint">
                  {p.last_used_at ? tr(`Último uso ${dateTimeLabel(p.last_used_at, tz)}`, `Last used ${dateTimeLabel(p.last_used_at, tz)}`) : tr(`Agregada ${dateTimeLabel(p.created_at, tz)}`, `Added ${dateTimeLabel(p.created_at, tz)}`)}
                </span>
              </span>
              <button className="btn btn-sm btn-danger" onClick={() => removePasskey(p)}>{tr('Quitar', 'Remove')}</button>
            </li>
          ))}
          {passkeysSupported() && (
            <li className="settings-row">
              <span className="grow">{tr('Agregar una passkey de este dispositivo', 'Add a passkey from this device')}</span>
              <button className="btn btn-sm" onClick={addPasskey}>{tr('Agregar passkey', 'Add passkey')}</button>
            </li>
          )}
          <li className="settings-row">
            <span className="grow">
              {tr('App de autenticación', 'Authenticator app')}
              <br />
              <span className="small faint">{me?.mfa.totp ? tr('Activada', 'Enabled') : tr('Sin configurar', 'Not configured')}</span>
            </span>
            <span className="row-actions">
              <button className="btn btn-sm" onClick={() => setSheet('totp')}>{me?.mfa.totp ? tr('Cambiar', 'Change') : tr('Configurar', 'Set up')}</button>
              {me?.mfa.totp && <button className="btn btn-sm btn-danger" onClick={removeTotp}>{tr('Quitar', 'Remove')}</button>}
            </span>
          </li>
          <li className="settings-row">
            <span className="grow">
              {tr('Códigos de recuperación', 'Recovery codes')}
              <br />
              <span className="small faint">{tr(`Te quedan ${me?.mfa.recovery_remaining ?? 0} sin usar`, `${me?.mfa.recovery_remaining ?? 0} unused`)}</span>
            </span>
            <button className="btn btn-sm" onClick={newCodes}>{tr('Generar nuevos', 'Generate new codes')}</button>
          </li>
          <li className="settings-row">
            <span className="grow">{tr('Contraseña', 'Password')}</span>
            <button className="btn btn-sm" onClick={() => setSheet('password')}>{tr('Cambiar', 'Change')}</button>
          </li>
        </ul>
      </section>

      <section className="section" aria-labelledby="h-activity">
        <div className="section-head"><h2 id="h-activity">{tr('Actividad de seguridad', 'Security activity')}</h2></div>
        <ul className="list">
          {(activity.data ?? []).slice(0, 12).map((a) => (
            <li key={a.id} className="settings-row">
              <span className="grow">
                {tr(eventText[a.event] ?? a.event, englishEvents[a.event] ?? a.event)}
                {a.meta?.method && <span className="faint"> {tr('con', 'with')} {a.meta.method === 'totp' ? tr('código', 'code') : a.meta.method === 'passkey' ? 'passkey' : tr('código de recuperación', 'recovery code')}</span>}
                <br />
                <span className="small faint">{dateTimeLabel(a.created_at, tz)}, IP {a.ip}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      </> : <>
      <div className="page-head">
        <div><h1>{tr('Ajustes','Settings')}</h1><p className="page-description">{tr('Administra tu cuenta, tus preferencias y las conexiones con tus bancos.','Manage your account, preferences, and bank connections.')}</p></div>
      </div>
      <div className="settings-workspace">
      <SettingsNavigation admin={me?.role === 'admin'} />
      <div className="settings-panels">
      <section aria-labelledby="h-look">
        <SettingsHeading id="h-look" title={tr('Apariencia','Appearance')} />
        <div className="list">
          <div className="settings-row"><label className="grow" htmlFor="profile-language">{sharedLanguage === 'en' ? 'Language' : 'Idioma'}</label><select id="profile-language" className="select" disabled={!me || savingLanguage} value={sharedLanguage} onChange={(e) => void setLanguage(e.target.value as 'es'|'en')}><option value="es">Español</option><option value="en">English</option></select></div>
          {languageError && <p className="error" role="alert">{languageError}</p>}
          <div className="settings-row">
            <span className="grow">{tr('Tema','Theme')}</span>
            <div className="seg" role="group" aria-label={tr('Tema','Theme')}>
              {(['system', 'light', 'dark'] as Theme[]).map((t) => (
                <button key={t} aria-pressed={me?.theme === t} onClick={() => setTheme(t)}>
                  {t === 'system' ? tr('Sistema','System') : t === 'light' ? tr('Claro','Light') : tr('Oscuro','Dark')}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <span className="grow">{tr('Animaciones','Animations')}<br /><span className="small faint">{tr('El latido de Pulse y las transiciones. Tu preferencia se guarda en este dispositivo.','Pulse’s heartbeat and transitions. This preference is saved on this device.')}</span></span>
            <button className="btn btn-sm" onClick={toggleMotion} aria-pressed={motion} aria-label={motion ? tr('Pausar animaciones','Pause animations') : tr('Activar animaciones','Enable animations')}>
              {motion ? <IconPause /> : <IconPulse />}{motion ? tr('Pausar','Pause') : tr('Activar','Enable')}
            </button>
          </div>
          <div className="settings-row">
            <label className="grow" htmlFor="profile-timezone">{tr('Zona horaria del perfil','Profile time zone')}<br /><span className="small faint">{tr('Se usa para los periodos del presupuesto y los reportes.','Used for budget periods and reports.')}</span></label>
            <select id="profile-timezone" aria-label={tr('Zona horaria del perfil','Profile time zone')} className="select" disabled={!me || savingTimezone}
              value={me?.timezone_automatic === false ? tz : ''} onChange={(e) => setTimezone(e.target.value)}>
              <option value="">{tr('Automática','Automatic')} ({me?.timezone_automatic === false ? deviceTimezone(tz) : tz})</option>
              {timezoneOptions(tz, deviceTimezone('')).map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
            </select>
          </div>
          {timezoneError && <p className="error" role="alert">{timezoneError}</p>}
          <div className="settings-row">
            <span className="grow">{tr('Zona horaria del correo','Email time zone')}<br /><span className="small faint">{tr('Sigue la zona del navegador al importar compras.','Uses your browser time zone when importing purchases.')}</span></span>
            <span className="muted">{me?.mail_timezone || tz}</span>
          </div>
        </div>
      </section>

      <NotificationSettings />

      <section className="section" aria-labelledby="h-data">
        <SettingsHeading id="h-data" title={tr('Tus datos', 'Your data')} />
        <div className="settings-shortcuts">
          {dataLinks.map(({ to, title, description, icon: Icon }) => (
            <Link className="settings-shortcut" key={to} to={to}>
              <span className="settings-icon"><Icon /></span>
              <span><strong>{tr(title, englishLinks[to][0])}</strong><small>{tr(description, englishLinks[to][1])}</small></span>
              <span className="settings-nav-chevron"><IconChevronRight /></span>
            </Link>
          ))}
        </div>
      </section>

      <GmailSettings tz={tz} />

      <ExchangeSettings />

      <section className="section" aria-labelledby="h-legal">
        <SettingsHeading id="h-legal" title={tr('Privacidad', 'Privacy')} />
        <div className="list">
          <a className="settings-row" href={legalPage('privacy')}>
            <span className="grow">{tr('Política de privacidad', 'Privacy policy')}<br /><span className="small muted">{tr('Qué datos usa Pulse y cómo descargar o eliminar los tuyos', 'What data Pulse uses and how to download or delete yours')}</span></span>
          </a>
          <a className="settings-row" href={legalPage('terms')}>
            <span className="grow">{tr('Términos y condiciones', 'Terms and conditions')}</span>
          </a>
        </div>
      </section>

      {me?.role === 'admin' && <>
        <BackupSettings tz={tz} />
        <InviteSettings />
      </>}
      </div>
      </div>

      </>}

      <Sheet open={sheet === 'totp'} title={tr('App de autenticación', 'Authenticator app')} onClose={() => setSheet(null)}>
        <TotpSetup onDone={() => { setSheet(null); toast(tr('App de autenticación activada', 'Authenticator app enabled')); reloadSecurity() }} />
      </Sheet>
      <Sheet open={sheet === 'codes'} title={tr('Códigos de recuperación nuevos', 'New recovery codes')} onClose={() => setSheet(null)}>
        <RecoveryCodes codes={codes} onDone={() => setSheet(null)} />
      </Sheet>
      <Sheet open={sheet === 'password'} title={tr('Cambiar contraseña', 'Change password')} onClose={() => setSheet(null)}>
        <PasswordForm onDone={() => { setSheet(null); toast(tr('Contraseña cambiada. Cerramos tus otras sesiones.', 'Password changed. Your other sessions were signed out.')); reloadSecurity() }} />
      </Sheet>
    </>
  )
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const t = useText()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    try {
      await post('/api/me/password', { current_password: current, new_password: next })
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      <label className="field">
        <span>{t('Contraseña actual', 'Current password')}</span>
        <input className="input" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </label>
      <div className="field">
        <label htmlFor="new-pw">{t('Contraseña nueva', 'New password')}</label>
        <input id="new-pw" className="input" type="password" autoComplete="new-password" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} aria-describedby="new-pw-hint" />
        <small id="new-pw-hint" className="hint">{t('Mínimo 12 caracteres. Al cambiarla se cierran tus otras sesiones.', 'At least 12 characters. Changing it signs out your other sessions.')}</small>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary btn-block">{t('Cambiar contraseña', 'Change password')}</button>
    </form>
  )
}
