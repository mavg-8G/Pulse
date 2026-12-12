import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { StepUpHost } from './components/StepUp'
import { useAuth } from './lib/auth'
import { api } from './lib/api'
import { deviceTimezone } from './lib/dates'
import { useMe } from './lib/queries'
import { applyTheme } from './lib/theme'
import { EnrollPage, LoginPage, RegisterPage, VerifyPage } from './pages/AuthPages'
import { GmailCallback } from './pages/GmailCallback'
import { Home } from './pages/Home'
import { Landing } from './pages/Landing'
import { Movements } from './pages/Movements'
import { Plan } from './pages/Plan'

const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })))
const Accounts = lazy(() => import('./pages/Accounts').then((m) => ({ default: m.Accounts })))
const Categories = lazy(() => import('./pages/Categories').then((m) => ({ default: m.Categories })))
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })))

function Authenticated() {
  const { data: me } = useMe()
  const userId = me?.id
  useEffect(() => {
    if (me) applyTheme(me.theme)
  }, [me?.theme])
  useEffect(() => {
    if (!userId) return
    const lifetime = new AbortController()
    let sent = ''
    const syncMailZone = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return
      const zone = deviceTimezone('')
      if (!zone || zone === sent) return
      sent = zone
      api('PATCH', '/api/me', { mail_timezone: zone }, undefined, lifetime.signal).catch(() => {
        if (sent === zone) sent = ''
      })
    }
    syncMailZone()
    document.addEventListener('visibilitychange', syncMailZone)
    window.addEventListener('focus', syncMailZone)
    window.addEventListener('online', syncMailZone)
    return () => {
      lifetime.abort()
      document.removeEventListener('visibilitychange', syncMailZone)
      window.removeEventListener('focus', syncMailZone)
      window.removeEventListener('online', syncMailZone)
    }
  }, [userId])
  return (
    <AppShell>
      <StepUpHost />
      <Suspense fallback={<div className="content-loading" role="status">Cargando vista…</div>}><Routes>
        <Route path="/" element={<Home />} />
        <Route path="/movimientos" element={<Movements />} />
        <Route path="/plan" element={<Plan />} />
        <Route path="/reportes" element={<Reports />} />
        <Route path="/ajustes" element={<Settings />} />
        <Route path="/ajustes/cuenta" element={<Settings view="account" />} />
        <Route path="/ajustes/cuentas" element={<Accounts />} />
        <Route path="/ajustes/categorias" element={<Categories />} />
        <Route path="/ajustes/gmail" element={<GmailCallback />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes></Suspense>
    </AppShell>
  )
}

export function App() {
  const { state, userId, offline, refresh } = useAuth()
  if (state === 'loading') return <p className="loading">Cargando…</p>
  if (state === 'mfa') return <VerifyPage />
  if (state === 'enroll') return <EnrollPage />
  if (state === 'none' && offline) return (
    <main className="loading">
      <h1>Conéctate para desbloquear Pulse</h1>
      <p>Necesitamos verificar tu sesión. Los cambios pendientes siguen cifrados en este dispositivo.</p>
      <button className="btn" onClick={() => refresh()}>Reintentar conexión</button>
    </main>
  )
  if (state === 'none')
    return (
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/registro" element={<RegisterPage />} />
        {/* /entrar y cualquier ruta privada sin sesión: al entrar se abre esa misma ruta */}
        <Route path="*" element={<LoginPage />} />
      </Routes>
    )
  return <Authenticated key={userId ?? 'session'} />
}
