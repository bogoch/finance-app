// Google sign-in (Google Identity Services token model) and Sheets REST calls.
export const CLIENT_ID = '334623218166-409q83of7jjfbrst2bqd93c3m27jekqf.apps.googleusercontent.com'
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets'
const TOKEN_KEY = 'fa.token'

type Token = { access_token: string; expires_at: number }

declare global {
  interface Window {
    google?: any
  }
}

export class AuthError extends Error {}

let gisLoaded: Promise<void> | null = null
function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  gisLoaded ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('לא הצלחתי לטעון את ההתחברות של Google. בדוק חיבור לאינטרנט.'))
    document.head.appendChild(s)
  })
  return gisLoaded
}

/** Load Google's script early so the sign-in popup opens right on tap (popup blockers). */
export const preloadGis = () => loadGis().catch(() => {})

export function storedToken(): string | null {
  try {
    const t: Token = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null')
    if (t && t.expires_at > Date.now() + 60_000) return t.access_token
  } catch {
    /* ignore */
  }
  return null
}

const HINT_KEY = 'fa.hint'
const SCOPES = `${SCOPE} email`

/** Minutes left on the stored token (0 when missing or expired). */
export function tokenMinutesLeft(): number {
  try {
    const t: Token = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null')
    if (t) return Math.max(0, (t.expires_at - Date.now()) / 60_000)
  } catch {
    /* ignore */
  }
  return 0
}

export const hasHint = () => !!localStorage.getItem(HINT_KEY)

let pending: Promise<string> | null = null

/**
 * Gets a fresh access token from Google. Must be called from a tap (it opens a popup).
 * silent: no account picker or consent screen; the popup closes by itself, and it fails
 * if Google needs the user (then call again without silent).
 * Google tokens last one hour and browser apps get no refresh token, so the app renews
 * on the first tap after the token runs out, and on any tap in its last 10 minutes.
 */
export function signIn(opts: { silent?: boolean } = {}): Promise<string> {
  pending ??= (async () => {
    await loadGis()
    const hint = localStorage.getItem(HINT_KEY) ?? undefined
    if (opts.silent && !hint) throw new AuthError('צריך להתחבר.')
    return new Promise<string>((resolve, reject) => {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        include_granted_scopes: true,
        login_hint: hint,
        callback: async (resp: any) => {
          if (resp.error) return reject(new AuthError('ההתחברות בוטלה או נכשלה.'))
          const t: Token = { access_token: resp.access_token, expires_at: Date.now() + Number(resp.expires_in) * 1000 }
          localStorage.setItem(TOKEN_KEY, JSON.stringify(t))
          if (!hint) await saveHint(t.access_token)
          resolve(t.access_token)
        },
        error_callback: () => reject(new AuthError('חלון ההתחברות נסגר.')),
      })
      client.requestAccessToken({ prompt: opts.silent ? 'none' : '' })
    })
  })().finally(() => (pending = null))
  return pending
}

/** Remember which Google account signed in, so renewals skip the account picker. */
async function saveHint(token: string) {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } })
    const email = res.ok ? (await res.json()).email : null
    if (email) localStorage.setItem(HINT_KEY, email)
  } catch {
    /* not critical */
  }
}

export function signOut() {
  const t = storedToken()
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(HINT_KEY)
  if (t && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(t, () => {})
}

// A request that never answers would hold up every later write, so it is cut off (the reply body included).
const onTimeout = (e: unknown): never => {
  throw (e as Error).name === 'TimeoutError' ? new Error('הגיליון לא הגיב בזמן. נסה שוב.') : e
}

async function api(token: string, path: string, init?: RequestInit) {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, {
    ...init,
    signal: AbortSignal.timeout(45_000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  }).catch(onTimeout)
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    throw new AuthError('צריך להתחבר שוב.')
  }
  if (res.status === 403 || res.status === 404) throw new Error('אין גישה לגיליון. בדוק שהקישור נכון ושאתה מחובר עם החשבון שבבעלותו הגיליון.')
  if (!res.ok) throw new Error(`שגיאה בקריאה מהגיליון (${res.status}). נסה שוב.`)
  return res.json().catch(onTimeout)
}

export async function batchGet(token: string, sheetId: string, ranges: string[]): Promise<Record<string, unknown[][]>> {
  const meta = await api(token, `${sheetId}?fields=sheets.properties.title`)
  const titles: string[] = meta.sheets.map((s: any) => s.properties.title)
  const existing = ranges.filter((r) => titles.includes(r.split('!')[0]))
  const out: Record<string, unknown[][]> = {}
  if (!existing.length) return out
  const q = existing.map((r) => `ranges=${encodeURIComponent(r)}`).join('&')
  const data = await api(token, `${sheetId}/values:batchGet?${q}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`)
  existing.forEach((r, i) => (out[r.split('!')[0]] = data.valueRanges?.[i]?.values ?? []))
  return out
}

/** Makes sure one of the app's own small tabs exists and has its header row. */
export async function ensureTab(token: string, sheetId: string, title: string, header: string[]) {
  const exists = async () => {
    const meta = await api(token, `${sheetId}?fields=sheets.properties.title`)
    return meta.sheets.some((s: any) => s.properties.title === title)
  }
  if (await exists()) {
    // Created earlier but the header was never written: without it the first row would be taken for the header.
    const { values } = await api(token, `${sheetId}/values/${encodeURIComponent(`${title}!A:Z`)}`)
    if (!values?.length) await append(token, sheetId, title, [header])
    return
  }
  try {
    await api(token, `${sheetId}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }) })
  } catch (e) {
    // Another device may have created it in the meantime.
    if (await exists()) return
    throw e
  }
  await append(token, sheetId, title, [header])
}

export async function append(token: string, sheetId: string, tab: string, rows: (string | number)[][]) {
  await api(token, `${sheetId}/values/${encodeURIComponent(tab + '!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    body: JSON.stringify({ values: rows }),
  })
}

/** Replaces a tab's content. Writes first and only then clears leftover rows, so a failed call never empties the tab. */
export async function overwrite(token: string, sheetId: string, tab: string, rows: (string | number)[][]) {
  await api(token, `${sheetId}/values/${encodeURIComponent(tab + '!A1')}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: rows }) })
  await api(token, `${sheetId}/values/${encodeURIComponent(`${tab}!A${rows.length + 1}:Z`)}:clear`, { method: 'POST', body: '{}' })
}

export function parseSheetId(input: string): string | null {
  const m = input.match(/\/d\/([a-zA-Z0-9_-]{20,})/) ?? input.trim().match(/^([a-zA-Z0-9_-]{20,})$/)
  return m ? m[1] : null
}
