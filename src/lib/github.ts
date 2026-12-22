// "Update now": starts the scrape workflow in the private moneyman repo and follows the run.
// The GitHub token is pasted by the user and kept only in this browser (localStorage).
// It should be a fine-grained token limited to that one repo with "Actions: read and write".
const TOKEN_KEY = 'fa.ghToken'
const RUN_KEY = 'fa.ghRun'
const REPO = 'bogoch/Finance-manager'
const WORKFLOW = 'scrape.yml'
const API = 'https://api.github.com'

export const getGhToken = () => localStorage.getItem(TOKEN_KEY)
export function setGhToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t)
  else {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(RUN_KEY)
  }
}

export type Run = { id: number; status: string; conclusion: string | null; url: string; started: string }
type Pending = { id?: number; since: number }

export const pendingRun = (): Pending | null => {
  try {
    const p: Pending | null = JSON.parse(localStorage.getItem(RUN_KEY) ?? 'null')
    // Forget a run older than 30 minutes (app was closed, or the run got lost).
    return p && Date.now() - p.since < 30 * 60_000 ? p : null
  } catch {
    return null
  }
}
const savePending = (p: Pending | null) => (p ? localStorage.setItem(RUN_KEY, JSON.stringify(p)) : localStorage.removeItem(RUN_KEY))

async function gh(path: string, init: RequestInit = {}) {
  const token = getGhToken()
  if (!token) throw new Error('לא הוגדר טוקן של GitHub.')
  const timedOut = 'GitHub לא הגיב בזמן. נסה שוב.'
  let res: Response
  try {
    res = await fetch(API + path, {
      ...init,
      signal: AbortSignal.timeout(45_000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(init.headers ?? {}) },
    })
  } catch (e) {
    throw new Error((e as Error).name === 'TimeoutError' ? timedOut : 'אין חיבור ל-GitHub. בדוק חיבור לאינטרנט.')
  }
  if (res.status === 401) throw new Error('הטוקן של GitHub לא תקף או שפג תוקפו. צריך ליצור חדש בהגדרות.')
  if (res.status === 403 || res.status === 404) throw new Error('לטוקן אין הרשאה להפעיל את הסריקה. ודא שבחרת את ה-repo ונתת Actions: Read and write.')
  if (!res.ok) throw new Error(`GitHub החזיר שגיאה (${res.status}).`)
  if (res.status === 204) return null
  return res.json().catch((e: Error) => {
    throw e.name === 'TimeoutError' ? new Error(timedOut) : e
  })
}

const toRun = (r: any): Run => ({ id: r.id, status: r.status, conclusion: r.conclusion, url: r.html_url, started: r.run_started_at ?? r.created_at })

/** Checks the token can see the workflow. Throws a Hebrew message if not. */
export async function testToken(): Promise<void> {
  await gh(`/repos/${REPO}/actions/workflows/${WORKFLOW}`)
}

/** Starts a run. Remembers it so progress survives closing the app. */
export async function startScrape(): Promise<void> {
  const since = Date.now()
  const r = await gh(`/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({ ref: 'main', return_run_details: true }),
  })
  savePending({ id: typeof r?.workflow_run_id === 'number' ? r.workflow_run_id : undefined, since })
}

/** Latest state of the pending run, or null if it can't be found yet. Clears it once done. */
export async function checkRun(): Promise<Run | null> {
  const p = pendingRun()
  if (!p) return null
  let run: Run | null = null
  if (p.id) run = toRun(await gh(`/repos/${REPO}/actions/runs/${p.id}`))
  else {
    // Older API without run details: take the newest manual run created after we pressed the button.
    const list = await gh(`/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=5`)
    const found = (list?.workflow_runs ?? []).find((x: any) => Date.parse(x.created_at) >= p.since - 15_000)
    if (found) {
      run = toRun(found)
      savePending({ ...p, id: run.id })
    }
  }
  if (run?.status === 'completed') savePending(null)
  return run
}

export const forgetRun = () => savePending(null)

/** Next scheduled scrape (cron "5 10,22 * * *" UTC), shown in local time. GitHub often starts it late. */
export function nextAuto(now = new Date()): Date {
  const c = [10, 22, 34].map((h) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, 5)))
  return c.find((d) => d > now)!
}
