import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource-variable/hanken-grotesk'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import './design.css'
import { App } from './App'
import { ToastProvider } from './components/Toast'
import { ConfirmProvider } from './components/Confirm'
import { retryQuery, retryQueryDelay } from './lib/queryRetry'
import { AuthProvider } from './lib/auth'
import { useText } from './lib/i18n'

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: retryQuery,
      retryDelay: retryQueryDelay,
      refetchOnWindowFocus: true,
    },
  },
})

let updateSW: ((reload?: boolean) => Promise<void>) | undefined
let notifyUpdate: (() => void) | undefined
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  updateSW = registerSW({ onNeedRefresh: () => notifyUpdate?.() })
}

function UpdateBar() {
  const t = useText()
  const [show, setShow] = useState(false)
  useEffect(() => {
    notifyUpdate = () => setShow(true)
  }, [])
  if (!show) return null
  return (
    <div className="update-bar" role="status">
      {t('Hay una versión nueva de Pulse.', 'A new version of Pulse is available.')}
      <button className="btn btn-primary btn-sm" onClick={() => updateSW?.(true)}>{t('Actualizar', 'Update')}</button>
    </div>
  )
}

const router = createBrowserRouter([{
  path: '*',
  element: (
    <AuthProvider>
      <ToastProvider>
        <ConfirmProvider>
          <UpdateBar />
          <App />
        </ConfirmProvider>
      </ToastProvider>
    </AuthProvider>
  ),
}])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
