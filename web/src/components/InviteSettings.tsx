import { useState, type FormEvent } from 'react'
import { errorMessage, post } from '../lib/api'
import { useText } from '../lib/i18n'
import { SettingsHeading } from './SettingsNavigation'
import { useToast } from './Toast'

type Invite = { code: string; email: string }

export function InviteSettings() {
  const t = useText()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [invite, setInvite] = useState<Invite | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copyError, setCopyError] = useState('')
  const registrationURL = new URL('/registro', window.location.origin).href

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setInvite(await post<Invite>('/api/admin/invites', { email }))
      setEmail('')
      setCopyError('')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function copyInvitation(current: Invite) {
    const message = t(
      `Te invito a Pulse. Abre ${registrationURL} y regístrate con ${current.email}. Usa este código de invitación: ${current.code}`,
      `You're invited to Pulse. Open ${registrationURL} and sign up with ${current.email}. Use this invitation code: ${current.code}`,
    )
    setCopyError('')
    try {
      await navigator.clipboard.writeText(message)
      toast(t('Invitación copiada', 'Invitation copied'))
    } catch {
      setCopyError(t('Copia el código manualmente y compártelo con el enlace de registro.', 'Copy the code manually and share it with the registration link.'))
    }
  }

  return (
    <section className="section stack" aria-labelledby="h-invites">
      <SettingsHeading id="h-invites" title={t('Invitaciones', 'Invitations')}
        description={t('Invita a alguien a crear una cuenta de usuario. El código es de un solo uso y caduca en 72 horas.', 'Invite someone to create a user account. The code can be used once and expires in 72 hours.')} />
      <form className="stack" onSubmit={create}>
        <label className="field">
          <span>{t('Correo de la persona invitada', 'Invitee email address')}</span>
          <input className="input" type="email" autoComplete="off" required disabled={busy}
            value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('Generando…', 'Generating…') : t('Generar código', 'Generate code')}
          </button>
        </div>
      </form>
      {invite && (
        <div className="stack">
          <p role="status">{t(`Invitación creada para ${invite.email}. Copia el código antes de salir de Ajustes.`, `Invitation created for ${invite.email}. Copy the code before leaving Settings.`)}</p>
          <label className="field">
            <span>{t('Código generado', 'Generated code')}</span>
            <input className="input num" readOnly value={invite.code} />
          </label>
          <label className="field">
            <span>{t('Enlace de registro', 'Registration link')}</span>
            <input className="input" readOnly value={registrationURL} />
          </label>
          <div>
            <button type="button" className="btn" onClick={() => void copyInvitation(invite)}>{t('Copiar invitación', 'Copy invitation')}</button>
          </div>
          {copyError && <p className="error" role="alert">{copyError}</p>}
        </div>
      )}
    </section>
  )
}
