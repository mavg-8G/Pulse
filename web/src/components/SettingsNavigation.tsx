import { useEffect, useState, type ComponentType } from 'react'
import { Link } from 'react-router-dom'
import { IconBell, IconChevronRight, IconExchange, IconKey, IconMail, IconReport, IconSettings, IconWallet } from './icons'
import { useSharedLanguage } from '../lib/sharedLanguage'

const english: Record<string,string> = { 'Personal':'Personal', 'Finanzas':'Finances', 'Privacidad y respaldo':'Privacy and backup', 'Apariencia':'Appearance', 'Notificaciones':'Notifications', 'Cuentas y tarjetas':'Accounts and cards', 'Tus datos':'Your data', 'Correo del banco':'Bank email', 'Cambio de moneda':'Currency conversion', 'Privacidad':'Privacy', 'Respaldo':'Backup', 'Administración':'Administration', 'Invitaciones':'Invitations' }

type Section = { label: string; icon: ComponentType; adminOnly?: boolean } & ({ id: string; to?: never } | { to: string; id?: never })
const groups: { label: string; sections: Section[]; adminOnly?: boolean }[] = [
  { label: 'Personal', sections: [
    { id: 'h-look', label: 'Apariencia', icon: IconSettings },
    { id: 'h-notifications', label: 'Notificaciones', icon: IconBell },
  ] },
  { label: 'Finanzas', sections: [
    { to: '/ajustes/cuentas', label: 'Cuentas y tarjetas', icon: IconWallet },
    { id: 'h-data', label: 'Tus datos', icon: IconWallet },
    { id: 'h-gmail', label: 'Correo del banco', icon: IconMail },
    { id: 'h-exchange', label: 'Cambio de moneda', icon: IconExchange },
  ] },
  { label: 'Privacidad y respaldo', sections: [
    { id: 'h-legal', label: 'Privacidad', icon: IconKey },
    { id: 'h-backup', label: 'Respaldo', icon: IconReport, adminOnly: true },
  ] },
  { label: 'Administración', adminOnly: true, sections: [
    { id: 'h-invites', label: 'Invitaciones', icon: IconKey },
  ] },
]

export function SettingsNavigation({ admin }: { admin: boolean }) {
  const language = useSharedLanguage()
  const labelFor = (text: string) => language === 'en' ? english[text] ?? text : text
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const update = () => setHash(window.location.hash)
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    // A direct URL can finish loading after the browser's first fragment lookup.
    if (!window.location.hash) return
    const frame = requestAnimationFrame(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView())
    return () => cancelAnimationFrame(frame)
  }, [admin])

  return (
    <nav className="settings-index" aria-label={language === 'en' ? 'Settings sections' : 'Secciones de ajustes'} lang={language}>
      {groups.filter((group) => !group.adminOnly || admin).map((group) => (
        <div className="settings-nav-group" key={group.label}>
          <p>{labelFor(group.label)}</p>
          <ul>
            {group.sections.filter((section) => !section.adminOnly || admin).map(({ id, to, label, icon: Icon }) => {
              const content = <>
                <span className="settings-icon"><Icon /></span>
                <span>{labelFor(label)}</span>
                <span className="settings-nav-chevron"><IconChevronRight /></span>
              </>
              return <li key={to ?? id}>
                {to ? <Link to={to}>{content}</Link> : <a href={`#${id}`} aria-current={hash === `#${id}` ? 'location' : undefined}>{content}</a>}
              </li>
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

export function SettingsHeading({ id, title, description }: { id: string; title: string; description?: string }) {
  const Icon = groups.flatMap(({ sections }) => sections).find((section) => section.id === id)?.icon ?? IconSettings
  return (
    <div className="section-head settings-heading">
      <span className="settings-icon"><Icon /></span>
      <div>
        <h2 id={id} tabIndex={-1}>{title}</h2>
        {description && <p className="small muted">{description}</p>}
      </div>
    </div>
  )
}
