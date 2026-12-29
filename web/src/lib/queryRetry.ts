import { ApiError } from './api'

// A saturated finance worker responds with 429 and Retry-After. A temporary
// refusal should not leave a successful edit hidden behind stale query data.
export function retryQuery(attempt: number, error: unknown): boolean {
  return attempt < 2 && (!(error instanceof ApiError) || error.status === 429 || error.status < 400 || error.status >= 500)
}

export function retryQueryDelay(attempt: number, error: unknown): number {
  if (error instanceof ApiError && error.status === 429) return error.retryAfterMs ?? 5_000
  return Math.min(1_000 * 2 ** attempt, 30_000)
}
