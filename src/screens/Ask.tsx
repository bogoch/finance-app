import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { count, merchantKey, type Tx } from '../lib/model.ts'
import { MAX_QUESTION, askQuestion, dmy, type Answer, type Result } from '../lib/questions.ts'
import { Card, Icon, Name, Total, claudeError, dayLabel, monthName, todayIso } from '../ui.tsx'
import { TxRow, TxSheet, merchantQuery } from './Transactions.tsx'

const EXAMPLES = ['כמה הוצאתי על דלק מאז הקיץ?', 'על מה הוצאתי הכי הרבה החודש?', 'כמה עולה לי קפה בחודש בממוצע?', 'הוצאתי יותר על אוכל בחוץ או על סופר השנה?']

type Item = { id: number; question: string; answer?: Answer; error?: string }

// Kept while the app is open, so going to another screen and back doesn't lose the answers. Never saved anywhere.
let items: Item[] = []
let nextId = 1

export function Ask({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const today = todayIso()
  const [text, setText] = useState('')
  const [, render] = useState(0)
  const [open, setOpen] = useState<Tx | null>(null)
  const busy = items.some((i) => !i.answer && !i.error)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

  const ask = async (q: string) => {
    const question = q.trim()
    if (!question || busy || !txs.length) return
    const earlier = items.filter((i) => i.answer).slice(0, 3).map((i) => i.question).reverse()
    const item: Item = { id: nextId++, question }
    items = [item, ...items]
    setText('')
    const update = (done: Partial<Item>) => {
      items = items.map((i) => (i.id === item.id ? { ...i, ...done } : i))
      if (alive.current) render((n) => n + 1)
    }
    render((n) => n + 1)
    try {
      update({ answer: await askQuestion(question, earlier, txs, ctx.data.settings, today) })
    } catch (e) {
      console.error(e)
      update({ error: (e as Error).message })
    }
  }
  const retry = (item: Item) => {
    items = items.filter((i) => i.id !== item.id)
    void ask(item.question)
  }

  return (
    <div class="stack ask">
      <Card>
        <form class="ask-form" onSubmit={(e) => { e.preventDefault(); void ask(text) }}>
          <label class="field">
            <span>מה תרצה לדעת על ההוצאות?</span>
            <input type="text" enterKeyHint="send" autoComplete="off" maxLength={MAX_QUESTION} value={text} placeholder="כמה הוצאתי על..." onInput={(e) => setText((e.target as HTMLInputElement).value)} />
          </label>
          <button class="btn primary" disabled={busy || !text.trim() || !txs.length}>{busy ? 'בודק...' : 'שאל'}</button>
        </form>
        {items.length === 0 && (
          <div class="chips ask-examples">
            {EXAMPLES.map((q) => <button class="chip" disabled={!txs.length} onClick={() => void ask(q)}>{q}</button>)}
          </div>
        )}
        <details class="setup ask-privacy">
          <summary>מה נשלח ל-Claude?</summary>
          <p class="muted small">
            השאלה כמו שכתבת אותה, עם השאלות האחרונות שלפניה, שמות בתי העסק מהכרטיסים, הקטגוריה וסוג העסק של כל אחד. אחר כך נשלחים גם הסכומים שהאפליקציה חישבה
            בשביל התשובה, ולפעמים תאריכים וסכומים של עסקאות בודדות. לא נשלחים מספרי כרטיסים, ובמקום שמות מהעברות ומקובץ הבנק נשלח "שם 1".
            התשובות לא נשמרות אחרי שסוגרים את האפליקציה.
          </p>
        </details>
      </Card>

      <div class="stack" role="log" aria-label="תשובות">
        {items.map((item) => (
          <section class="card ask-item" key={item.id} aria-busy={!item.answer && !item.error}>
            <h2>{item.question}</h2>
            {item.error ? (
              <>
                <p class="error">{askError(item.error)}</p>
                <button class="btn small" disabled={busy} onClick={() => retry(item)}>לנסות שוב</button>
              </>
            ) : item.answer ? (
              <AnswerView answer={item.answer} ctx={ctx} today={today} onOpen={setOpen} />
            ) : (
              <p class="muted">מחשב את התשובה...</p>
            )}
          </section>
        ))}
      </div>
      <TxSheet tx={open} txs={txs} ctx={ctx} onClose={() => setOpen(null)} onShowAll={(t) => ctx.go('tx', merchantQuery(merchantKey(t)))} />
    </div>
  )
}

const askError = (e: string) =>
  e === 'sign_in' ? 'ההתחברות ל-Google פגה. רענן את האפליקציה למעלה ונסה שוב.'
    : e === 'Failed to fetch' ? 'אין חיבור לאינטרנט כרגע.'
      : `לא הצלחתי לענות. ${claudeError(e) ?? 'נסה שוב עוד רגע.'}`

/** Amounts in the text get the same treatment as everywhere else, so hiding the sums hides these too. */
function Text({ children }: { children: string }) {
  return <>{children.split(/(₪\s?-?\d[\d,]*(?:\.\d+)?)/).map((part, i) => (i % 2 ? <bdi class="money" dir="ltr">{part.replace(/\s/g, '')}</bdi> : part))}</>
}

function AnswerView({ answer, ctx, today, onOpen }: { answer: Answer; ctx: Ctx; today: string; onOpen: (t: Tx) => void }) {
  return (
    <>
      <p class="ask-text"><Text>{answer.text}</Text></p>
      {answer.results.map((r) => <ResultView r={r} cats={ctx.data.settings.categories} today={today} onOpen={onOpen} />)}
      {answer.notes.map((n) => <p class="ask-note small">{n}</p>)}
    </>
  )
}

const rowName = (r: Result, name: string) => (r.group === 'month' ? monthName(name, true) : name)

/** The sums behind an answer, and the transactions they are made of: this part never comes from Claude. */
function ResultView({ r, cats, today, onOpen }: { r: Result; cats: string[]; today: string; onOpen: (t: Tx) => void }) {
  const [limit, setLimit] = useState(20)
  const max = useMemo(() => Math.max(...r.rows.map((x) => x.amount), 1), [r])
  const single = r.group === 'largest' || r.group === 'latest'
  return (
    <div class="ask-result">
      <div class="ask-total">
        <span><span class="ask-label">{r.label}</span><span class="muted small">{dmy(r.from)} עד {dmy(r.to)}</span></span>
        <b><Total value={Math.round(r.total)} /></b>
      </div>
      {r.average && <p class="muted small">בממוצע <Total value={Math.round(r.average.perMonth)} /> בחודש, לפי {r.average.months} חודשים מלאים</p>}
      {r.rows.length > 0 && (
        <ul class="ask-rows">
          {r.rows.map((x) => (
            <li>
              <span class="ask-name"><Name>{rowName(r, x.name)}</Name>{x.date && <span class="muted small"> {dayLabel(x.date, today)}</span>}</span>
              <Total value={Math.round(x.amount)} />
              {!single && <span class="bar thin"><span class="fill" style={{ inlineSize: `${Math.max(0, x.amount / max) * 100}%` }} /></span>}
            </li>
          ))}
        </ul>
      )}
      {r.more > 0 && <p class="muted small">{r.more === 1 ? 'ועוד שורה אחת קטנה יותר' : `ועוד ${r.more} שורות`}</p>}
      {r.txs.length > 0 && (
        <details class="setup">
          <summary>{count(r.txs.length, 'העסקה שנספרה', 'עסקאות שנספרו')}</summary>
          <ul class="tx-list ask-txs">
            {r.txs.slice(0, limit).map((t) => <li class="ask-tx"><span class="muted small ask-day">{dayLabel(t.date, today)}</span><ul class="tx-list"><TxRow tx={t} cats={cats} onClick={() => onOpen(t)} /></ul></li>)}
          </ul>
          {r.txs.length > limit && <button class="btn link" onClick={() => setLimit(limit + 100)}>הצג עוד</button>}
        </details>
      )}
    </div>
  )
}

/** The way in from the home screen. */
export const AskEntry = () => (
  <a class="ask-entry" href="#/ask">
    <Icon name="search" size={20} />
    <span>שאל על ההוצאות שלך</span>
    <Icon name="chevron" size={18} />
  </a>
)
