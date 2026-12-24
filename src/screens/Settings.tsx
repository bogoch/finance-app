import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { COMPANIES, OTHER, companyOf, count, displayName, quietAccounts, spend, upTo, parseRuleKey, type Settings, type Tx, categoryNameError, categoryResolver, cleanCategoryName, renameError, bankFreshness } from '../lib/model.ts'
import { parseBankSheet, toSheetRows } from '../lib/bank.ts'
import { addBankRows, clearAll, deleteRule, saveSettings } from '../lib/store.ts'
import { Card, Icon, Name, Total, catColor, since, todayIso, errorText, shortDate, Money } from '../ui.tsx'
import { AuthError } from '../lib/google.ts'
import { merchantQuery } from './Transactions.tsx'
import { getGhToken, setGhToken, testToken } from '../lib/github.ts'

export function SettingsScreen({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const s = ctx.data.settings
  const [budget, setBudget] = useState(s.budget ? String(s.budget) : '')
  const [threshold, setThreshold] = useState(String(s.alertThreshold))
  const [newCat, setNewCat] = useState('')

  const save = (next: Partial<Settings>, onSaved?: () => void) =>
    ctx.run(async () => {
      ctx.setData(await saveSettings(ctx.sheetId, ctx.data, next))
      onSaved?.()
      ctx.toast({ text: 'נשמר' })
    })

  const [editing, setEditing] = useState<string | null>(null)
  const [field, setField] = useState<'name' | 'budget'>('name') // which form is open for that category
  const catList = useRef<HTMLUListElement>(null)
  const refocus = useRef<string | null>(null)
  const editingNow = useRef(editing) // a save that ends later must see what is open then
  editingNow.current = editing
  const stopEditing = (category: string, focus = category) => {
    if (editingNow.current !== category) return // another category's form is open by now
    refocus.current = focus
    setEditing(null)
  }
  // The form is gone: give the focus back to the button that opened it.
  useEffect(() => {
    if (editing !== null || refocus.current === null) return
    const key = field === 'name' ? 'rename' : 'budget'
    const buttons = [...(catList.current?.querySelectorAll<HTMLElement>(`[data-${key}]`) ?? [])]
    buttons.find((b) => b.dataset[key] === refocus.current)?.focus()
    refocus.current = null
  }, [editing])
  // The form closes only after the save worked, so a failed one doesn't lose the text.
  const rename = async (from: string, to: string) => {
    let saved = false
    await save({ categories: s.categories.map((x) => (x === from ? to : x)) }, () => {
      saved = true
      stopEditing(from, to)
    })
    return saved
  }
  const budgets = new Map(Object.entries(s.categoryBudgets ?? {})) // a cache from an older version has none
  const budgetSum = [...budgets.values()].reduce((a, b) => a + b, 0)
  const setCategoryBudget = async (category: string, amount: number) => {
    let saved = false
    await save({ categoryBudgets: { [category]: amount } }, () => {
      saved = true
      stopEditing(category)
    })
    return saved
  }
  const resolve = categoryResolver(s)

  const names = new Map<string, string>()
  for (const t of txs) if (!names.has(t.merchant)) names.set(t.merchant, displayName(t.description))
  const used = new Map<string, number>()
  for (const t of txs) used.set(t.category, (used.get(t.category) ?? 0) + 1)

  return (
    <div class="stack settings">
      <div class="cols">
        <div class="stack">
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

          <div id="categories"><Card title="קטגוריות">
            <ul class="cat-list" ref={catList}>
              {s.categories.map((c, i) => c === editing ? (
                <li key={c}>{field === 'name'
                  ? <RenameForm name={c} settings={s} onSave={(name) => rename(c, name)} onClose={() => stopEditing(c)} />
                  : <BudgetForm category={c} budget={budgets.get(c) ?? 0} onSave={(amount) => setCategoryBudget(c, amount)} onClose={() => stopEditing(c)} />}</li>
              ) : (
                <li key={c}>
                  <span class="cat-main">
                    <span class="cat-label"><i class="dot" style={{ background: catColor(c, s.categories) }} />{c} <span class="muted small">{used.get(c) ?? 0}</span></span>
                    <button class={`budget-btn ${budgets.has(c) ? '' : 'unset'}`} aria-label={budgets.has(c) ? `תקציב ${budgets.get(c)} ₪ ל${c}, שינוי` : `הגדרת תקציב ל${c}`} data-budget={c} onClick={() => { setField('budget'); setEditing(c) }}>
                      {budgets.has(c) ? <>תקציב <Money value={budgets.get(c)!} /></> : 'הגדרת תקציב'}
                    </button>
                  </span>
                  <span class="row-actions">
                    <button class="icon-btn small" aria-label={`הזזה למעלה: ${c}`} disabled={i === 0} onClick={() => {
                      const list = [...s.categories]; [list[i - 1], list[i]] = [list[i], list[i - 1]]; save({ categories: list })
                    }}><Icon name="top" size={18} /></button>
                    {c !== OTHER && (
                      <button class="icon-btn small" aria-label={`שינוי שם: ${c}`} data-rename={c} onClick={() => { setField('name'); setEditing(c) }}><Icon name="edit" size={18} /></button>
                    )}
                    {c !== OTHER && (
                      <button class="icon-btn small danger" aria-label={`מחיקה: ${c}`} onClick={() => { if (confirm(`למחוק את הקטגוריה "${c}"?${budgets.has(c) ? ' גם התקציב שלה יימחק.' : ''}`)) save({ categories: s.categories.filter((x) => x !== c) }) }}><Icon name="trash" size={18} /></button>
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
              <button class="btn" disabled={!!categoryNameError(newCat, s.categories)} onClick={() => {
                save({ categories: [...s.categories.filter((x) => x !== OTHER), cleanCategoryName(newCat), OTHER] }); setNewCat('')
              }}>הוספה</button>
            </div>
            <p class="muted small">עסקאות בקטגוריה שנמחקה יעברו ל"אחר" עד שתסווג אותן מחדש. בשינוי שם, העסקאות והכללים עוברים לשם החדש.</p>
            {s.budget !== null && budgetSum > s.budget && <p class="muted small">התקציבים לקטגוריות מסתכמים ב-<Money value={budgetSum} />, יותר מהתקציב החודשי (<Money value={s.budget} />).</p>}
          </Card></div>
        </div>

        <div class="stack">
          <Card title="כללי סיווג שלי">
            {ctx.data.rules.length === 0 && <p class="muted small">עוד אין כללים. לחיצה על עסקה ברשימת העסקאות ובחירת קטגוריה יוצרת כלל.</p>}
            <ul class="cat-list">
              {ctx.data.rules.map(([key, saved]) => {
                const c = resolve(saved)
                const { merchant, moneyIn } = parseRuleKey(key)
                const name = names.get(merchant) ?? merchant
                return <li>
                  <span class="cat-label">
                    <i class="dot" style={{ background: catColor(c, s.categories) }} />
                    <span><Name>{name}</Name> <span class="muted small">{moneyIn && '· זיכויים והכנסות '}· {c}</span></span>
                  </span>
                  <button class="icon-btn small danger" aria-label={`מחיקת הכלל של ${name}${moneyIn ? ' (זיכויים והכנסות)' : ''}`} onClick={() => ctx.run(async () => ctx.setData(await deleteRule(ctx.sheetId, ctx.data, key)))}><Icon name="trash" size={18} /></button>
                </li>
              })}
            </ul>
          </Card>

          <ClaudeCard ctx={ctx} txs={txs} />
          <AccountsCard txs={txs} lastRun={ctx.data.lastRun} />
          <InstallCard />
          <GitHubCard />

          <Card title="חשבון">
            <p class="muted small">{count(txs.length, 'עסקה אחת', 'עסקאות')} בגיליון · סך הכל הוצאות <Total value={Math.round(spend(upTo(txs, todayIso())))} /></p>
            <div class="action-row">
              <button class="btn" onClick={() => dispatchEvent(new Event('fa:signout'))}>התנתקות מ-Google</button>
              <button class="btn danger" onClick={() => { if (confirm('לנתק את הגיליון מהאפליקציה בטלפון הזה? הנתונים בגיליון לא יימחקו.')) { clearAll(); location.reload() } }}>ניתוק הגיליון</button>
            </div>
          </Card>

          <p class="muted small app-version" dir="ltr">v{__APP_VERSION__} · {__BUILD_DATE__}</p>
        </div>
      </div>
    </div>
  )
}

const CLAUDE_ERRORS: Record<string, string> = {
  app_daily_cap: 'הגענו לתקרת ההוצאה היומית. ימשיך מחר.',
  monthly_cap: 'הגענו לתקרת ההוצאה החודשית של Claude.',
  no_credits: 'נגמרו הקרדיטים של Claude.',
  not_allowed: 'החשבון המחובר לא מורשה להשתמש ב-Claude.',
}

/** What Claude sorted, so a mistake is easy to find and fix. */
function ClaudeCard({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const { busy, error } = ctx.claude
  const sorted = new Map<string, Tx>()
  for (const t of txs) if (t.claude?.used && !sorted.has(t.merchant)) sorted.set(t.merchant, t)
  return (
    <Card title="זיהוי בתי עסק עם Claude">
      <p class="muted small">בתי עסק שהאפליקציה לא מכירה מקבלים קטגוריה וסוג בניין בעיר מ-Claude. נשלחים רק שמות בתי העסק מהכרטיסים ורשימת הקטגוריות, בלי סכומים ובלי תאריכים. מה שבחרת בעצמך תמיד קובע.</p>
      <p class="small" role="status">
        {busy ? 'מזהה עכשיו בתי עסק חדשים...' : error ? `הזיהוי האחרון לא הצליח. ${CLAUDE_ERRORS[error] ?? 'ינסה שוב ברענון הבא.'}` : sorted.size ? '' : 'אין כרגע בתי עסק ש-Claude סיווג.'}
      </p>
      {sorted.size > 0 && (
        <details class="setup">
          <summary>Claude סיווג {count(sorted.size, 'בית עסק אחד', 'בתי עסק')}</summary>
          <ul class="cat-list">
            {[...sorted.values()].map((t) => (
              <li key={t.merchant}>
                <span class="cat-label">
                  <i class="dot" style={{ background: catColor(t.category, ctx.data.settings.categories) }} />
                  <span><Name>{displayName(t.description)}</Name> <span class="muted small">· {t.category}</span></span>
                </span>
                <button class="btn small" aria-label={`לעסקאות של ${displayName(t.description)}`} onClick={() => ctx.go('tx', merchantQuery(t.merchant))}>לתיקון</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  )
}

/** The monthly bank file: how far it reaches, and what the last upload did. */
function BankCard({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState<{ text?: string; error?: string }>({})
  const bank = bankFreshness(txs, todayIso())
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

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
        const { data, added, skipped } = await addBankRows(ctx.sheetId, toSheetRows(parsed, todayIso()))
        ctx.setData(data)
        const dates = parsed.map((r) => r.date).sort()
        const news = added === 1 ? 'נוספה תנועה אחת' : `נוספו ${added} תנועות`
        const old = !skipped ? '' : skipped === 1 ? ', אחת כבר הייתה בגיליון' : `, ${skipped} כבר היו בגיליון`
        setResult({ text: `${news}${old}. בקובץ: ${shortDate(dates[0])} עד ${shortDate(dates[dates.length - 1])}.` })
      } catch (e) {
        // The app reports it instead: with the sign-in button, or on whichever screen is open now.
        if (e instanceof AuthError || !alive.current) throw e
        setResult({ error: errorText(e) })
      }
    })
    setUploading(false)
  }

  return (
    <div id="bank-upload">
      <Card title="העלאת קובץ בנק">
        <p>{bank ? `הנתונים מהבנק: עד ${shortDate(bank.last)} (${count(bank.count, 'תנועה אחת', 'תנועות')})` : 'עוד לא הועלה קובץ מהבנק.'}</p>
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
        <div role="status">{result.text && <p class="upload-result">{result.text}</p>}</div>
        {result.error && <p class="upload-result error" role="alert">{result.error}</p>}
      </Card>
    </div>
  )
}

/** Renames a category in place. Enter saves, Escape cancels. */
function RenameForm({ name, settings, onSave, onClose }: { name: string; settings: Settings; onSave: (name: string) => Promise<boolean>; onClose: () => void }) {
  const [value, setValue] = useState(name)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  const invalid = renameError(value, settings, name)
  const error = invalid ?? (failed ? 'לא נשמר, נסה שוב.' : null)
  const submit = async (e: Event) => {
    e.preventDefault()
    if (invalid || saving) return
    const next = cleanCategoryName(value)
    if (next === name) return onClose()
    setSaving(true)
    setFailed(false)
    setFailed(!(await onSave(next)))
    setSaving(false)
  }
  return (
    <form class="rename-form" onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape' && !saving) onClose() }}>
      <label class="field">
        <span>שם חדש ל"<bdi>{name}</bdi>"</span>
        <input ref={input} value={value} readOnly={saving} enterKeyHint="done" autocomplete="off" aria-invalid={!!invalid} aria-describedby={error ? 'rename-error' : undefined} onInput={(e) => { setValue((e.target as HTMLInputElement).value); setFailed(false) }} />
      </label>
      {error && <p id="rename-error" class="error small" role="alert">{error}</p>}
      <div class="rename-actions">
        <button type="submit" class="btn primary" disabled={!!invalid || saving}>{saving ? 'שומר...' : 'שמירה'}</button>
        <button type="button" class="btn" disabled={saving} onClick={onClose}>ביטול</button>
      </div>
    </form>
  )
}

/** Sets or removes the monthly budget of one category. Enter saves, Escape cancels. */
function BudgetForm({ category, budget, onSave, onClose }: { category: string; budget: number; onSave: (amount: number) => Promise<boolean>; onClose: () => void }) {
  const [value, setValue] = useState(budget ? String(budget) : '')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  const submit = async (amount: number) => {
    if (saving) return
    if (amount === budget) return onClose()
    setSaving(true)
    setFailed(false)
    setFailed(!(await onSave(amount)))
    setSaving(false)
  }
  return (
    <form class="rename-form" onSubmit={(e) => { e.preventDefault(); submit(Number(value)) }} onKeyDown={(e) => { if (e.key === 'Escape' && !saving) onClose() }}>
      <label class="field">
        <span>תקציב חודשי ל"<bdi>{category}</bdi>" (₪)</span>
        <input ref={input} inputMode="numeric" value={value} placeholder="למשל 800" maxLength={7} readOnly={saving} enterKeyHint="done" autocomplete="off" aria-describedby={failed ? 'budget-error' : undefined} onInput={(e) => { setValue((e.target as HTMLInputElement).value.replace(/[^\d]/g, '')); setFailed(false) }} />
      </label>
      {failed && <p id="budget-error" class="error small" role="alert">לא נשמר, נסה שוב.</p>}
      <div class="rename-actions">
        <button type="submit" class="btn primary" disabled={saving || (!budget && !Number(value))}>{saving ? 'שומר...' : 'שמירה'}</button>
        <button type="button" class="btn" disabled={saving} onClick={onClose}>ביטול</button>
        {budget > 0 && <button type="button" class="btn danger" disabled={saving} onClick={() => submit(0)}>הסרה</button>}
      </div>
    </form>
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
                  {stale && <Icon name="alert" size={14} />} {count(r.count, 'עסקה אחת', 'עסקאות')} · אחרונה {age <= 0 ? 'היום' : age === 1 ? 'אתמול' : `לפני ${age} ימים`}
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
