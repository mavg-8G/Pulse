import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import QRCode from 'qrcode'
import { errorMessage, post } from '../lib/api'
import { useAuth } from '../lib/auth'
import { deviceName, passkeyAssertion, passkeyError, passkeysSupported, registerPasskey } from '../lib/webauthn'
import { PulseMark } from '../components/icons'
import { finePointer } from '../lib/device'
import { MoneyScene } from '../components/MoneyScene'
import { getLanguage, setSharedLanguage, useSharedLanguage } from '../lib/sharedLanguage'
import { legalPage } from '../lib/i18n'

function useText() {
  const language = useSharedLanguage()
  return (es: string, en: string) => language === 'en' ? en : es
}

function AuthLayout({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  return (
    <main className="auth">
      <div className="auth-frame">
      <aside className="auth-story" aria-label={t('Bienvenido a Pulse','Welcome to Pulse')}>
        <span className="page-kicker">{t('Menos ruido. Más claridad.','Less noise. More clarity.')}</span>
        <h2>{t('Un poco de orden.','A little organization.')}<br />{t('Más tranquilidad.','More peace of mind.')}</h2>
        <p>{t('Tus gastos, tus planes y lo que viene. Un espacio para entender tu dinero a tu manera.','Your expenses, your plans and what comes next. A space to understand your money your way.')}</p>
        <MoneyScene />
        <div className="auth-story-tags"><span>{t('Registra','Record')}</span><span>{t('Organiza','Organize')}</span><span>{t('Anticipa','Plan ahead')}</span></div>
      </aside>
      <div className="auth-card">
        <Link to="/" className="brand" aria-label={t('Pulse, volver al inicio','Pulse, back to home')}>
          <PulseMark />
          <span translate="no">Pulse</span>
        </Link>
        <label className="field shared-language"><span>{t('Idioma','Language')}</span><select className="select" value={language} onChange={e=>setSharedLanguage(e.target.value as 'es'|'en')}><option value="es">Español</option><option value="en">English</option></select></label>
        <h1>{title}</h1>
        {lead && <p className="muted">{lead}</p>}
        {children}
        <p className="auth-legal small muted">
          <Link to="/">{t('Qué es Pulse','About Pulse')}</Link>
          <a href={legalPage('privacy')}>{t('Privacidad','Privacy')}</a>
          <a href={legalPage('terms')}>{t('Términos','Terms')}</a>
        </p>
      </div>
      </div>
    </main>
  )
}

export function LoginPage() {
  const t = useText()
  const { refresh } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await post('/api/auth/login', { email, password, remember })
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AuthLayout title={t('Entrar','Sign in')} lead={t('Tus gastos, tu plan del mes.','Your expenses, your plan for the month.')}>
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Contraseña','Password')}</span>
          <input className="input" type="password" name="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <span>{t('Recordar este dispositivo durante 7 días','Remember this device for 7 days')}</span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? t('Entrando…','Signing in…') : t('Continuar','Continue')}
        </button>
        <p className="muted small">
          {t('¿Tienes una invitación?','Have an invitation?')} <Link to="/registro">{t('Crea tu cuenta','Create your account')}</Link>
        </p>
      </form>
    </AuthLayout>
  )
}

export function RegisterPage() {
  const t = useText()
  const { refresh } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ invite_code: '', email: '', password: '', confirm: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value })
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (form.password !== form.confirm) return setError(t('Las contraseñas no coinciden.','Passwords do not match.'))
    if ([...form.password].length < 12) return setError(t('La contraseña debe tener al menos 12 caracteres.','The password must contain at least 12 characters.'))
    setBusy(true)
    try {
      await post('/api/auth/register', {
        invite_code: form.invite_code,
        email: form.email,
        password: form.password,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        language: getLanguage(),
      })
      await refresh()
      navigate('/')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AuthLayout title={t('Crear cuenta','Create account')} lead={t('Pulse es solo por invitación. Pide tu código a quien administra el servidor.','Pulse is invitation only. Ask your server administrator for a code.')}>
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>{t('Código de invitación','Invitation code')}</span>
          <input className="input num" name="invite_code" required autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="PLS-XXXX-XXXX-XXXX-XXXX-XXXX" value={form.invite_code} onChange={set('invite_code')} />
        </label>
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={form.email} onChange={set('email')} />
        </label>
        <div className="field">
          <label htmlFor="reg-pw">{t('Contraseña','Password')}</label>
          <input id="reg-pw" className="input" type="password" name="new-password" autoComplete="new-password" required minLength={12} value={form.password} onChange={set('password')} aria-describedby="pw-hint" />
          <small id="pw-hint" className="hint">{t('Mínimo 12 caracteres. Una frase de varias palabras es fácil de recordar y difícil de adivinar.','At least 12 characters. A phrase of several words is easy to remember and hard to guess.')}</small>
        </div>
        <label className="field">
          <span>{t('Repite la contraseña','Repeat password')}</span>
          <input className="input" type="password" autoComplete="new-password" required value={form.confirm} onChange={set('confirm')} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="small muted">
          {t('Al crear tu cuenta aceptas los','By creating your account you accept the')} <a href={legalPage('terms')}>{t('Términos y condiciones','Terms and conditions')}</a> {t('y confirmas que leíste la','and confirm that you have read the')}{' '}
          <a href={legalPage('privacy')}>{t('Política de privacidad','Privacy policy')}</a>.
        </p>
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? t('Creando…','Creating…') : t('Crear cuenta','Create account')}
        </button>
        <p className="muted small">
          {t('¿Ya tienes cuenta?','Already have an account?')} <Link to="/entrar">{t('Entrar','Sign in')}</Link>
        </p>
      </form>
    </AuthLayout>
  )
}

export function VerifyPage() {
  const t = useText()
  const { methods = [], email, refresh } = useAuth()
  const [mode, setMode] = useState<'passkey' | 'totp' | 'recovery'>(methods.includes('passkey') && passkeysSupported() ? 'passkey' : 'totp')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function withPasskey() {
    setBusy(true)
    setError('')
    try {
      const credential = await passkeyAssertion()
      await post('/api/auth/mfa/passkey/finish', { credential })
      await refresh()
    } catch (err) {
      setError(passkeyError(err) ?? errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  async function withCode(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await post(mode === 'totp' ? '/api/auth/mfa/totp' : '/api/auth/mfa/recovery', { code })
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
      setCode('')
    } finally {
      setBusy(false)
    }
  }
  async function cancel() {
    await post('/api/auth/logout').catch(() => {})
    await refresh()
  }

  return (
    <AuthLayout title={t('Confirma que eres tú','Confirm it is you')} lead={email ? t(`Segundo paso para ${email}.`,`Second step for ${email}.`) : undefined}>
      <div className="stack" style={{ marginTop: 24 }}>
        {mode === 'passkey' ? (
          <button className="btn btn-primary btn-block" onClick={withPasskey} disabled={busy}>
            {t('Usar mi passkey','Use my passkey')}
          </button>
        ) : (
          <form onSubmit={withCode} className="stack" style={{ marginTop: 0 }}>
            <label className="field">
              <span>{mode === 'totp' ? t('Código de tu app de autenticación','Code from your authenticator app') : t('Código de recuperación','Recovery code')}</span>
              <input
                className="input num"
                autoFocus={finePointer()}
                required
                autoComplete="one-time-code"
                inputMode={mode === 'totp' ? 'numeric' : 'text'}
                pattern={mode === 'totp' ? '[0-9 ]{6,7}' : undefined}
                maxLength={mode === 'totp' ? 7 : 14}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <button className="btn btn-primary btn-block" disabled={busy}>
              {t('Verificar','Verify')}
            </button>
          </form>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row-actions">
          {mode !== 'passkey' && methods.includes('passkey') && passkeysSupported() && (
            <button className="btn btn-ghost btn-sm" onClick={() => setMode('passkey')}>{t('Usar passkey','Use passkey')}</button>
          )}
          {mode !== 'totp' && methods.includes('totp') && (
            <button className="btn btn-ghost btn-sm" onClick={() => setMode('totp')}>{t('Usar código de la app','Use authenticator code')}</button>
          )}
          {mode !== 'recovery' && methods.includes('recovery') && (
            <button className="btn btn-ghost btn-sm" onClick={() => setMode('recovery')}>{t('Usar código de recuperación','Use recovery code')}</button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={cancel}>{t('Cancelar','Cancel')}</button>
        </div>
      </div>
    </AuthLayout>
  )
}

/** Muestra los códigos de recuperación una sola vez. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const t = useText()
  const [saved, setSaved] = useState(false)
  const text = `${t('Pulse — códigos de recuperación\nCada código sirve una sola vez.','Pulse — recovery codes\nEach code can be used once.')}\n\n${codes.join('\n')}\n`
  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'pulse-codigos-de-recuperacion.txt'
    a.click()
    URL.revokeObjectURL(url)
  }
  return (
    <div className="stack">
      <p className="muted">
        {t('Si pierdes tu teléfono o tu passkey, estos códigos te dejan entrar. Cada uno sirve una vez. Guárdalos en tu gestor de contraseñas: no se volverán a mostrar.','If you lose your phone or passkey, these codes let you sign in. Each code works once. Save them in your password manager: they will not be shown again.')}
      </p>
      <div className="codes" data-testid="recovery-codes">
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className="row-actions">
        <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(text)}>{t('Copiar','Copy')}</button>
        <button className="btn btn-sm" onClick={download}>{t('Descargar .txt','Download .txt')}</button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>{t('Ya los guardé en un lugar seguro','I have saved them somewhere safe')}</span>
      </label>
      <button className="btn btn-primary btn-block" disabled={!saved} onClick={onDone}>
        {t('Continuar','Continue')}
      </button>
    </div>
  )
}

export function TotpSetup({ onDone }: { onDone: (codes?: string[]) => void }) {
  const t = useText()
  const [data, setData] = useState<{ secret: string; uri: string } | null>(null)
  const [qr, setQr] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    post<{ secret: string; uri: string }>('/api/auth/enroll/totp/begin')
      .then(async (d) => {
        setData(d)
        setQr(await QRCode.toDataURL(d.uri, { margin: 0, width: 344, errorCorrectionLevel: 'M' }))
      })
      .catch((e) => setError(errorMessage(e)))
  }, [])
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await post<{ recovery_codes?: string[] }>('/api/auth/enroll/totp/finish', { code })
      onDone(r.recovery_codes)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      <p className="muted">{t('Escanea el código con Google Authenticator, 1Password, Aegis u otra app compatible.','Scan the code with Google Authenticator, 1Password, Aegis or another compatible app.')}</p>
      {qr ? <img className="qr" src={qr} width={196} height={196} alt={t('Código QR para la app de autenticación','QR code for the authenticator app')} /> : <div className="qr" aria-hidden="true" />}
      {data && (
        <details>
          <summary className="small muted">{t('¿No puedes escanear? Escribe la clave','Cannot scan? Enter the key')}</summary>
          <p className="secret" data-testid="totp-secret">{data.secret}</p>
        </details>
      )}
      <label className="field">
        <span>{t('Código de 6 dígitos que muestra la app','6-digit code shown in the app')}</span>
        <input className="input num" name="totp" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary btn-block" disabled={busy || !data}>{t('Activar','Enable')}</button>
    </form>
  )
}

export function EnrollPage() {
  const t = useText()
  const { refresh } = useAuth()
  const [step, setStep] = useState<'choose' | 'totp' | 'codes'>('choose')
  const [codes, setCodes] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const done = (c?: string[]) => {
    if (c?.length) {
      setCodes(c)
      setStep('codes')
    } else refresh()
  }
  async function passkey() {
    setBusy(true)
    setError('')
    try {
      const r = await registerPasskey(deviceName())
      done(r.recovery_codes)
    } catch (err) {
      setError(passkeyError(err) ?? errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  if (step === 'codes')
    return (
      <AuthLayout title={t('Guarda tus códigos de recuperación','Save your recovery codes')}>
        <div style={{ marginTop: 20 }}>
          <RecoveryCodes codes={codes} onDone={refresh} />
        </div>
      </AuthLayout>
    )
  if (step === 'totp')
    return (
      <AuthLayout title={t('App de autenticación','Authenticator app')}>
        <div style={{ marginTop: 20 }}>
          <TotpSetup onDone={done} />
          <button className="btn btn-ghost btn-sm" style={{ marginTop: 12 }} onClick={() => setStep('choose')}>{t('Volver','Back')}</button>
        </div>
      </AuthLayout>
    )
  return (
    <AuthLayout title={t('Protege tu cuenta','Protect your account')} lead={t('Pulse guarda datos de tus tarjetas. Además de la contraseña, cada inicio de sesión pedirá un segundo factor.','Pulse stores your card information. In addition to your password, each sign-in requires a second factor.')}>
      <div className="stack" style={{ marginTop: 24 }}>
        {passkeysSupported() && (
          <div className="panel stack">
            <h3>{t('Passkey (recomendada)','Passkey (recommended)')}</h3>
            <p className="muted small">{t('Usa la huella, la cara o el PIN de este dispositivo. No se puede robar con un correo falso.','Use this device’s fingerprint, face recognition or PIN. It cannot be stolen with a fake email.')}</p>
            <button className="btn btn-primary" onClick={passkey} disabled={busy}>{t('Crear passkey','Create passkey')}</button>
          </div>
        )}
        <div className="panel stack">
          <h3>{t('App de autenticación','Authenticator app')}</h3>
          <p className="muted small">{t('Un código de 6 dígitos que cambia cada 30 segundos.','A 6-digit code that changes every 30 seconds.')}</p>
          <button className="btn" onClick={() => setStep('totp')}>{t('Configurar app','Set up app')}</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </AuthLayout>
  )
}
