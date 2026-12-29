// Shared HTTP client for the API-backed pages. The existing App.tsx used a
// private copy of this helper; new modules import this single source so the
// timeout, credential, and error behaviour stay consistent.

export const IS_MOCK_QUERY = typeof window !== 'undefined' && (
  new URLSearchParams(window.location.search).get('mock') === '1'
  || new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('mock') === '1'
)

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') ?? ''
export const API_MODE = !IS_MOCK_QUERY && API_BASE_URL.length > 0
export const REGISTRATION_ENABLED = String(import.meta.env.VITE_ENABLE_REGISTRATION ?? '').toLowerCase() === 'true'

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(15_000),
      credentials: 'include',
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      const method = init?.method?.toUpperCase() ?? 'GET'
      throw new Error(`The API request ${method} ${path} timed out after 15 seconds. The API may be running, but this request did not finish.`)
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('The request was cancelled or timed out before completing.')
    }
    throw new Error(`Could not connect to the API at ${API_BASE_URL}. Check that it is running and reachable from this browser.`)
  }
  let payload: unknown = null
  const rawText = typeof response.text === 'function' ? await response.text() : undefined
  if (rawText !== undefined) {
    if (rawText.trim().length > 0) {
      try {
        payload = JSON.parse(rawText)
      } catch {
        throw new Error(`The API returned an invalid response (${response.status}).`)
      }
    } else if (!response.ok) {
      throw new Error(`The API request failed (${response.status}).`)
    }
  } else {
    try {
      payload = await response.json()
    } catch {
      throw new Error(`The API returned an invalid response (${response.status}).`)
    }
  }
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
      ? payload.error
      : payload && typeof payload === 'object' && 'message' in payload && typeof payload.message === 'string'
        ? payload.message
        : `The API request failed (${response.status}).`
    throw new Error(message)
  }
  return payload as T
}

/**
 * Downloads an authenticated API file (for example a CSV export) and returns
 * its blob plus the server-provided filename.
 */
export async function apiDownload(path: string): Promise<{ blob: Blob; filename: string }> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      credentials: 'include',
      signal: AbortSignal.timeout(30_000),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new Error(`The API download ${path} timed out after 30 seconds.`)
    }
    throw new Error(`Could not connect to the API at ${API_BASE_URL}. Check that it is running and reachable from this browser.`)
  }
  if (!response.ok) {
    let message = `The API download failed (${response.status}).`
    try {
      const payload = await response.json() as { error?: unknown }
      if (typeof payload.error === 'string') message = payload.error
    } catch {
      // Keep the generic status message for non-JSON error responses.
    }
    throw new Error(message)
  }
  const disposition = response.headers.get('content-disposition') ?? ''
  const match = /filename="?([^";]+)"?/i.exec(disposition)
  return { blob: await response.blob(), filename: match?.[1] ?? 'download.csv' }
}
