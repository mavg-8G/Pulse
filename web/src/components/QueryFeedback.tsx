import { errorMessage } from '../lib/api'
import { useSharedLanguage } from '../lib/sharedLanguage'

export function QueryFeedback({ error, retry, updating = false }: { error?: unknown; retry: () => unknown; updating?: boolean }) {
  const language = useSharedLanguage()
  if (error) return <div className="query-feedback error" role="alert"><p>{errorMessage(error)}</p><button className="btn btn-sm" type="button" onClick={() => retry()}>{language === 'en' ? 'Retry' : 'Reintentar'}</button></div>
  return <div className="query-feedback" role="status">{updating ? (language === 'en' ? 'Updating…' : 'Actualizando…') : ''}</div>
}
