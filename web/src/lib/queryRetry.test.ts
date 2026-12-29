import { describe, expect, it } from 'vitest'
import { ApiError } from './api'
import { retryQuery, retryQueryDelay } from './queryRetry'

describe('query retries', () => {
  it('retries temporary throttling twice and respects the retry delay', () => {
    const error = new ApiError(429, 'rate_limited', 'Demasiados intentos.')
    error.retryAfterMs = 5_000
    expect(retryQuery(0, error)).toBe(true)
    expect(retryQuery(1, error)).toBe(true)
    expect(retryQuery(2, error)).toBe(false)
    expect(retryQueryDelay(0, error)).toBe(5_000)
    error.retryAfterMs = 0
    expect(retryQueryDelay(1, error)).toBe(0)
    error.retryAfterMs = 120_000
    expect(retryQueryDelay(0, error)).toBe(120_000)
  })

  it('does not retry permanent client errors and keeps bounded network retries', () => {
    expect(retryQuery(0, new ApiError(401, 'unauthorized', ''))).toBe(false)
    expect(retryQuery(0, new ApiError(404, 'not_found', ''))).toBe(false)
    expect(retryQuery(0, new ApiError(409, 'conflict', ''))).toBe(false)
    expect(retryQuery(0, new ApiError(503, 'unavailable', ''))).toBe(true)
    expect(retryQuery(2, new TypeError('network'))).toBe(false)
    expect(retryQueryDelay(1, new TypeError('network'))).toBe(2_000)
  })
})
