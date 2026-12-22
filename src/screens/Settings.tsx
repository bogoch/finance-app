import { useEffect, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { COMPANIES, OTHER, companyOf, displayName, quietAccounts, spend, upTo, bankFreshness, parseRuleKey, type Settings, type Tx } from '../lib/model.ts'
import { parseBankSheet, toSheetRows } from '../lib/bank.ts'
import { addBankRows, clearAll, deleteRule, saveSettings } from '../lib/store.ts'
import { Card, Icon, Total, catColor, shortDate, since, todayIso } from '../ui.tsx'
import { AuthError } from '../lib/google.ts'
import { getGhToken, setGhToken, testToken } from '../lib/github.ts'

export function SettingsScreen({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const s = ctx.data.settings
  const [budget, setBudget] = useState(s.budget ? String(s.budget) : '')
  const [threshold, setThreshold] = useState(String(s.alertThreshold))
  const [newCat, setNewCat] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const save = (next: Partial<Settings>) =>
    ctx.run(async () => {
      ctx.setData(await saveSettings(ctx.sheetId, ctx.data, next))
      setMsg('נשמר')
      setTimeout(() => setMsg(null), 1500)
    })

  const names = new Map<string, string>()
  for (const t of txs) if (!names.has(t.merchant)) names.set(t.merchant, displayName(t.description))
  const used = new Map<string, number>()
  for (const t of txs) used.set(t.category, (used.get(t.category) ?? 0) + 1)

  return (
    <div class="stack settings">
      {msg && <p class="toast" role="status">{msg}</p>}
      <BankCard ctx={ctx} txs={txs} />

      <div class="grid-2">
        <Card title="תקציב חודשי">
          <p class="muted small">לא חובה. משמש רק למעקב במסך הראשי.</p>
          <div class="form-inline">
            <label class="field">
              <span>סכום לחודש (₪)</span>
              <input inputMode="numeric" value={budget} placeholder="למשל 6000" onInput={(e) => setBudget((e.target as HTMLInputElement).value.replace(/[^\d]/g, ''))} />
            </label>
            <button class="btn primary" onClick={() => save({ budget: Number(budget) > 0 ? Number(budget) : null })}>שמירה</button>
          </div>
        </Card>

        <Card title="התראה על חיוב גדול">
          <p class="muted small">חיוב בודד מעל הסכום הזה יופיע כהתראה במסך הראשי.</p>
          <div class="form-inline">
            <label class="field">
              <span>סף (₪)</span>
              <input inputMode="numeric" value={threshold} onInput={(e) => setThreshold((e.target as HTMLInputElement).value.replace(/[^\d]/g, ''))} />
            </label>
            <button class="btn primary" onClick={() => Number(threshold) > 0 && save({ alertThreshold: Number(threshold) })}>שמירה</button>
          </div>
        </Card>
      </div>

      <Card title="קטגוריות">
        <ul class="cat-list">
          {s.categories.map((c, i) => (
            <li>
              <span class="cat-label"><i class="dot" style={{ background: catColor(c, s.categories) }} />{c} <span class="muted small">{used.get(c) ?? 0}</span></span>
              <span class="row-actions">
                <button class="icon-btn small" aria-label={`הזזה למעלה: ${c}`} disabled={i === 0} onClick={() => {
                  const list = [...s.categories]; [list[i - 1], list[i]] = [list[i], list[i - 1]]; save({ categories: list })
                }}><Icon name="top" size={18} /></button>
                {c !== OTHER && (
                  <button class="icon-btn small" aria-label={`שינוי שם: ${c}`} onClick={() => {
                    const name = prompt('שם חדש לקטגוריה', c)?.trim()
                    if (name && name !== c && !s.categories.includes(name)) save({ categories: s.categories.map((x) => (x === c ? name : x)) })
                  }}><Icon name="edit" size={18} /></button>
                )}
                {c !== OTHER && (
                  <button class="icon-btn small danger" aria-label={`מחיקה: ${c}`} onClick={() => { if (confirm(`למחוק את הקטגוריה "${c}"?`)) save({ categories: s.categories.filter((x) => x !== c) }) }}><Icon name="trash" size={18} /></button>
                )}
              </span>
            </li>
          ))}
        </ul>
        <div class="form-inline">
          <label class="field">
            <span>קטגוריה חדשה</span>
            <input value={newCat} onInput={(e) => setNewCat((e.target as HTMLInputElement).value)} />
          </label>
          <button class="btn" disabled={!newCat.trim() || s.categories.includes(newCat.trim())} onClick={() => {
            save({ categories: [...s.categories.filter((x) => x !== OTHER), newCat.trim(), OTHER] }); setNewCat('')
          }}>הוספה</button>
        </div>
        <p class="muted small">עסקאות בקטגוריה שנמחקה יעברו ל"אחר" עד שתסווג אותן מחדש. שינוי שם לא מעדכן כללים קיימים.</p>
      </Card>

      <Card title="כללי סיווג שלי">
        {ctx.data.rules.length === 0 && <p class="muted small">עוד אין כללים. לחיצה על עסקה ברשימת העסקאות ובחירת קטגוריה יוצרת כלל.</p>}
        <ul class="cat-list">
          {ctx.data.rules.map(([key, c]) => {
            const { merchant, moneyIn } = parseRuleKey(key)
            const name = names.get(merchant) ?? merchant
            return <li>
              <span class="cat-label">
                <i class="dot" style={{ background: catColor(c, s.categories) }} />
                <span><bdi>{name}</bdi> <span class="muted small">{moneyIn && '· זיכויים והכנסות '}· {c}</span></span>
              </span>
              <button class="icon-btn small danger" aria-label={`מחיקת הכלל של ${name}${moneyIn ? ' (זיכויים והכנסות)' : ''}`} onClick={() => ctx.run(async () => ctx.setData(await deleteRule(ctx.sheetId, ctx.data, key)))}><Icon name="trash" size={18} /></button>
            </li>
          })}
        </ul>
      </Card>

      <AccountsCard txs={txs} lastRun={ctx.data.lastRun} />
      <InstallCard />
      <GitHubCard />

      <Card title="חשבון">
        <p class="muted small">{txs.length} עסקאות בגיליון · סך הכל הוצאות <Total value={Math.round(spend(upTo(txs, todayIso())))} /></p>
        <div class="action-row">
          <button class="btn" onClick={() => dispatchEvent(new Event('fa:signout'))}>התנתקות מ-Google</button>
          <button class="btn danger" onClick={() => { if (confirm('לנתק את הגיליון מהאפליקציה בטלפון הזה? הנתונים בגיליון לא יימחקו.')) { clearAll(); location.reload() } }}>ניתוק הגיליון</button>
        </div>
      </Card>

      <p class="muted small app-version" dir="ltr">v{__APP_VERSION__} · {__BUILD_DATE__}</p>
    </div>
  )
}

/** The monthly bank file: how far it reaches, and what the last upload did. */
function BankCard({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState<{ text?: string; error?: string }>({})
  const bank = bankFreshness(txs, todayIso())

  const upload = async (file: File) => {
    setUploading(true)
    setResult({})
    await ctx.run(async () => {
      try {
        // Loaded only now: the Excel reader is a big part of the app and is needed once a month.
        const { readSheet } = await import('read-excel-file/browser').catch(() => {
          throw new Error('לא הצלחתי לטעון את קורא קבצי ה-Excel. בדוק את החיבור לאינטרנט, סגור ופתח את האפליקציה ונסה שוב.')
        })
        const rows = (await readSheet(file)) as unknown[][]
        const parsed = parseBankSheet(rows)
        if (!parsed.length) throw new Error('לא מצאתי תנועות בקובץ.')
        const { data, added, skipped } = await addBankRows(ctx.sheetId, toSheetRows(parsed, new Date().toISOString().slice(0, 10)))
        ctx.setData(data)
        const dates = parsed.map((r) => r.date).sort()
        const news = added === 1 ? 'נוספה תנועה אחת' : `נוספו ${added} תנועות`
        const old = skipped === 1 ? 'אחת כבר הייתה בגיליון' : `${skipped} כבר היו בגיליון`
        setResult({ text: `${news}, ${old}. בקובץ: ${shortDate(dates[0])} עד ${shortDate(dates[dates.length - 1])}.` })
      } catch (e) {
        setResult({ error: (e as Error).message })
        if (e instanceof AuthError) throw e // the app's banner offers to sign in again
      }
    })
    setUploading(false)
  }

  return (
    <div id="bank-upload">
      <Card title="העלאת קובץ בנק">
        <p>{bank ? `הנתונים מהבנק: עד ${shortDate(bank.last)} (${bank.count} תנועות)` : 'עוד לא הועלה קובץ מהבנק.'}</p>
        <p class="muted small">
          באתר אוצר החייל: עובר ושב ← תנועות בחשבון ← ייצוא ל-Excel. תנועות שכבר הועלו לא יוכפלו. חיובי כרטיסי אשראי מהבנק מסומנים "חיוב כרטיס" ולא נספרים פעמיים.
        </p>
        <label class="btn primary file-btn" aria-busy={uploading}>
          <Icon name="upload" size={18} /> {uploading ? 'מעלה...' : 'בחירת קובץ Excel'}
          <input type="file" disabled={uploading} accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0]
            if (f) upload(f)
            ;(e.target as HTMLInputElement).value = ''
          }} />
        </label>
        {result.text && <p class="upload-result" role="status">{result.text}</p>}
        {result.error && <p class="upload-result error" role="alert">{result.error}</p>}
      </Card>
    </div>
  )
}

/** Which accounts send data and when each last had a transaction, so a stuck card is noticed. */
function AccountsCard({ txs, lastRun }: { txs: Tx[]; lastRun: string | null }) {
  const today = todayIso()
  const quiet = new Set(since(lastRun).stale ? [] : quietAccounts(txs, today, lastRun).map((q) => q.account))
  const map = new Map<string, { count: number; last: string; company: string }>()
  for (const t of txs) {
    const key = t.account || '?'
    const company = t.source === 'bank' ? 'בנק (קובץ)' : COMPANIES[companyOf(t)] ?? ''
    const cur = map.get(key)
    if (!cur) map.set(key, { count: 1, last: t.date, company })
    else {
      cur.count++
      if (t.date > cur.last) cur.last = t.date
      if (!cur.company) cur.company = company
    }
  }
  const rows = [...map].sort((a, b) => b[1].count - a[1].count)
  if (!rows.length) return null
  return (
    <div id="accounts">
      <Card title="מצב החשבונות">
        <ul class="acc-list">
          {rows.map(([acc, r]) => {
            const age = Math.round((Date.parse(today) - Date.parse(r.last)) / 86400000)
            const stale = quiet.has(acc)
            return (
              <li>
                <span class="acc-name">{acc === 'בנק' ? 'בנק' : `כרטיס ${acc}`}{r.company && <span class="muted small"> · {r.company}</span>}</span>
                <span class={`acc-meta ${stale ? 'warn' : ''}`}>
                  {stale && <Icon name="alert" size={14} />} {r.count} עסקאות · אחרונה {age <= 0 ? 'היום' : age === 1 ? 'אתמול' : `לפני ${age} ימים`}
                </span>
              </li>
            )
          })}
        </ul>
        <p class="muted small">כרטיס שאין בו עסקאות הרבה יותר זמן מהרגיל אצלו (יותר מ-10 ימים) מסומן, למקרה שהסריקה שלו נתקעה.</p>
      </Card>
    </div>
  )
}

function InstallCard() {
  const standalone = matchMedia('(display-mode: standalone)').matches
  const [can, setCan] = useState(!!(window as any).__installPrompt)
  useEffect(() => {
    const on = () => setCan(true)
    addEventListener('fa:installable', on)
    return () => removeEventListener('fa:installable', on)
  }, [])
  if (standalone || !can) return null
  return (
    <Card title="התקנה בטלפון">
      <p class="muted">האפליקציה תופיע במסך הבית ותיפתח במסך מלא, כמו אפליקציה רגילה.</p>
      <button class="btn primary" onClick={async () => {
        const p = (window as any).__installPrompt
        if (!p) return
        p.prompt()
        await p.userChoice
        ;(window as any).__installPrompt = null
        setCan(false)
      }}><Icon name="download" size={18} /> התקנה</button>
    </Card>
  )
}

// Fine-grained token template: only Actions read/write. Repository must still be picked by hand.
const NEW_TOKEN_URL =
  'https://github.com/settings/personal-access-tokens/new?name=finance-app+update+now&description=Lets+the+finance+app+start+the+scrape+workflow&target_name=bogoch&expires_in=366&actions=write'

/** "Update now" needs a GitHub token. It stays only in this browser. */
function GitHubCard() {
  const [has, setHas] = useState(!!getGhToken())
  const [value, setValue] = useState('')
  const [state, setState] = useState<{ busy?: boolean; msg?: string; err?: boolean }>({})

  const save = async () => {
    const t = value.trim()
    setGhToken(t)
    setState({ busy: true })
    try {
      await testToken()
      setHas(true)
      setValue('')
      setState({ msg: 'מחובר. אפשר ללחוץ "עדכן עכשיו" במסך הראשי.' })
    } catch (e) {
      setGhToken(null)
      setState({ msg: (e as Error).message, err: true })
    }
  }

  return (
    <div id="update-now">
      <Card title="כפתור עדכן עכשיו">
        {has ? (
          <>
            <p class="muted small">מחובר ל-GitHub. הטוקן שמור רק בדפדפן הזה ויכול רק להפעיל את הסריקה.</p>
            <div class="action-row">
              <button class="btn danger" onClick={() => { setGhToken(null); setHas(false); setState({}) }}>הסרת הטוקן</button>
            </div>
          </>
        ) : (
          <>
            <p class="muted small">כדי שהאפליקציה תוכל להפעיל סריקה, צריך פעם אחת טוקן מוגבל מ-GitHub. הוא נשמר רק בטלפון הזה.</p>
            <details class="setup">
              <summary>איך מחברים (פעם אחת)</summary>
              <ol class="steps small">
                <li><a href={NEW_TOKEN_URL} target="_blank" rel="noopener">פתח את דף יצירת הטוקן ב-GitHub</a> (השם וההרשאה כבר ממולאים).</li>
                <li>ב-Repository access בחר <b>Only select repositories</b> ואז <bdi>Finance-manager</bdi>.</li>
                <li>ודא שב-Permissions מופיע <bdi>Actions: Read and write</bdi> ושום דבר אחר.</li>
                <li>לחץ Generate token, העתק, והדבק כאן.</li>
              </ol>
              <div class="form-inline">
                <label class="field">
                  <span>טוקן</span>
                  <input class="token-input" dir="ltr" type="password" autocomplete="off" placeholder="github_pat_..." value={value} onInput={(e) => setValue((e.target as HTMLInputElement).value)} />
                </label>
                <button class="btn primary" disabled={!value.trim() || state.busy} onClick={save}>{state.busy ? 'בודק...' : 'שמירה'}</button>
              </div>
            </details>
          </>
        )}
        {state.msg && <p class={`small ${state.err ? 'error' : 'muted'}`} role="status">{state.msg}</p>}
      </Card>
    </div>
  )
}
