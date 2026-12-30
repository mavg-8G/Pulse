import { lazy, Suspense, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { StepUpHost } from './components/StepUp'
import { useAuth } from './lib/auth'
import { api } from './lib/api'
import { deviceTimezone } from './lib/dates'
import { financeKeys, useMe } from './lib/queries'
import { applyTheme } from './lib/theme'
import { EnrollPage, LoginPage, RegisterPage, VerifyPage } from './pages/AuthPages'
import { GmailCallback } from './pages/GmailCallback'
import { Home } from './pages/Home'
import { Landing } from './pages/Landing'
import { Movements } from './pages/Movements'
import { Plan } from './pages/Plan'
import { Shared } from './pages/Shared'
import { useSharedLanguage } from './lib/sharedLanguage'

const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })))
const Accounts = lazy(() => import('./pages/Accounts').then((m) => ({ default: m.Accounts })))
const Categories = lazy(() => import('./pages/Categories').then((m) => ({ default: m.Categories })))
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })))

function Authenticated() {
  const language = useSharedLanguage()
  const { data: me } = useMe()
  const qc = useQueryClient()
  const userId = me?.id
  const profileZone = useRef(me?.timezone)
  useEffect(() => {
    if (me) applyTheme(me.theme)
  }, [me?.theme])
  useEffect(() => {
    if (profileZone.current && me?.timezone && profileZone.current !== me.timezone) {
      for (const key of financeKeys) void qc.invalidateQueries({ queryKey: key })
    }
    profileZone.current = me?.timezone
  }, [me?.timezone, qc])
  useEffect(() => {
    if (!userId) return
    const lifetime = new AbortController()
    let sent = ''
    const syncBrowserZone = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return
      const zone = deviceTimezone('')
      if (!zone || zone === sent) return
      sent = zone
      api('PATCH', '/api/me', { browser_timezone: zone }, undefined, lifetime.signal)
        .then(() => { if (!lifetime.signal.aborted) void qc.invalidateQueries({ queryKey: ['me'] }) })
        .catch(() => { if (sent === zone) sent = '' })
    }
    syncBrowserZone()
    // Un cambio de zona del sistema también puede ocurrir con la pestaña visible.
    const timer = window.setInterval(syncBrowserZone, 30_000)
    document.addEventListener('visibilitychange', syncBrowserZone)
    window.addEventListener('focus', syncBrowserZone)
    window.addEventListener('online', syncBrowserZone)
    return () => {
      lifetime.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', syncBrowserZone)
      window.removeEventListener('focus', syncBrowserZone)
      window.removeEventListener('online', syncBrowserZone)
    }
  }, [userId, qc])
  return (
    <AppShell>
      <StepUpHost />
      <Suspense fallback={<div className="content-loading" role="status">{language === 'en' ? 'Loading view…' : 'Cargando vista…'}</div>}><Routes>
        <Route path="/" element={<Home />} />
        <Route path="/movimientos" element={<Movements />} />
        <Route path="/plan" element={<Plan />} />
        <Route path="/compartidos" element={<Shared />} />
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
  const language = useSharedLanguage()
  const { state, userId, offline, refresh } = useAuth()
  useEffect(() => { document.documentElement.lang = language }, [language])
  if (state === 'loading') return <p className="loading">{language === 'en' ? 'Loading…' : 'Cargando…'}</p>
  if (state === 'mfa') return <VerifyPage />
  if (state === 'enroll') return <EnrollPage />
  if (state === 'none' && offline) return (
    <main className="loading">
      <h1>{language === 'en' ? 'Connect to unlock Pulse' : 'Conéctate para desbloquear Pulse'}</h1>
      <p>{language === 'en' ? 'We need to verify your session. Pending changes remain encrypted on this device.' : 'Necesitamos verificar tu sesión. Los cambios pendientes siguen cifrados en este dispositivo.'}</p>
      <button className="btn" onClick={() => refresh()}>{language === 'en' ? 'Retry connection' : 'Reintentar conexión'}</button>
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
