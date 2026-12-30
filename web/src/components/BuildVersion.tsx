import { useQuery } from '@tanstack/react-query'
import { get } from '../lib/api'
import { versionLabel, type ServerVersion } from '../lib/version'
import { useText } from '../lib/i18n'

export function BuildVersion({ tz }: { tz: string }) {
  const t = useText()
  const version = useQuery({
    queryKey: ['server-version'],
    queryFn: () => get<ServerVersion>('/api/version'),
    staleTime: 0,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  })
  const data = version.data
  const label = data ? versionLabel(data.built_at, tz) : null
  const unverified = version.isError || version.fetchStatus === 'paused'
  const description = data
    ? `${t('Versión del servidor', 'Server version')} · ${tz}${data.built_at ? ` · UTC: ${data.built_at}` : ''}${data.revision ? ` · Commit: ${data.revision}` : ''}`
    : t('Consultar versión del servidor', 'Check server version')
  return (
    <span className="build-version" data-testid="server-version" title={description}>
      {label ? <time dateTime={data!.built_at}>{label}</time> : data ? t('Versión de desarrollo', 'Development version') : version.isPending && !unverified ? t('Consultando versión…', 'Checking version…') : t('Versión no disponible', 'Version unavailable')}
      {data?.revision && <span> · {data.revision.slice(0, 7)}</span>}
      {label && unverified && <span> · {t('sin verificar', 'unverified')}</span>}
    </span>
  )
}
