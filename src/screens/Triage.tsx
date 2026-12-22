import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { OTHER, pickable, type Tx } from '../lib/model.ts'
import { cached, ruleOf, saveRules } from '../lib/store.ts'
import { back, choose, requeue, restore, skip, startTriage, suggestCategory, triageSummary, type Choice, type Triage, type TriageItem } from '../lib/triage.ts'
import { Money, Name, dayLabel, todayIso } from '../ui.tsx'

// Choices whose save hasn't finished. They outlive the sheet, so opening it again doesn't offer these merchants.
const onTheWay = new Map<string, Choice>()
export const isOnTheWay = (key: string) => onTheWay.has(key)

const charges = (n: number) => (n === 1 ? 'חיוב אחד' : `${n} חיובים`)
const shops = (n: number) => (n === 1 ? 'בית עסק אחד' : `${n} בתי עסק`)
export const triageLabel = (n: number) => `לסווג ${shops(n)}${n > 1 ? ' ברצף' : ''}`

/** One merchant at a time. The next one shows at once; the save goes on behind it and brings the merchant back if it fails. */
export function TriageRun({ items, txs, ctx, onClose }: { items: TriageItem[]; txs: Tx[]; ctx: Ctx; onClose: () => void }) {
  const [s, setState] = useState<Triage>(() => startTriage(items))
  const now = useRef(s) // taps and saves can land between two renders
  const update = (f: (s: Triage) => Triage) => setState((now.current = f(now.current)))
  const [note, setNote] = useState('')
  const item = s.items[s.at] as TriageItem | undefined

  const pick = (category: string) => {
    const cur = now.current.items[now.current.at]
    if (!cur) return
    const { key, name } = cur
    const choice = { category }
    update((s) => choose(s, choice))
    setNote('')
    ctx.toast(null) // an undo of an earlier choice must not run on top of this one
    onTheWay.set(key, choice)
    void ctx.run(async () => {
      try {
        ctx.setData(await saveRules(ctx.sheetId, ctx.data, [[key, category]]))
      } catch (e) {
        if (onTheWay.get(key) !== choice) return // undone or chosen again meanwhile
        update((s) => requeue(s, key, choice))
        const { items, at, failed } = now.current
        if (failed.size > 1) setNote(`${failed.size} סיווגים לא נשמרו וחזרו לסוף התור.`)
        else if (items[at]?.key !== key) setNote(`הסיווג של \u2068${name}\u2069 לא נשמר, והוא חזר לסוף התור.`)
        throw e
      } finally {
        if (onTheWay.get(key) === choice) onTheWay.delete(key)
      }
    })
  }

  const goBack = () => {
    ctx.toast(null)
    const prev = now.current.items[now.current.at - 1]
    if (!prev) return
    const { key, before } = prev
    const choice = now.current.choices.get(key)
    update(back)
    setNote(choice ? `הבחירה "${choice.category}" בוטלה.` : '')
    if (!choice) return
    onTheWay.delete(key)
    void ctx.run(async () => {
      try {
        ctx.setData(await saveRules(ctx.sheetId, ctx.data, [[key, before ?? null]]))
      } catch (e) {
        const d = cached()
        if (!d || ruleOf(d, key) !== choice.category) return // the choice was never saved, so nothing is left to undo
        update((s) => restore(s, key, choice))
        setNote('הביטול לא נשמר.')
        throw e
      }
    })
  }

  // Worked out once per merchant: the chips must not move under the finger when a save lands.
  const suggestion = useMemo(() => {
    if (!item) return null
    const chosen = [...s.choices].map(([k, c]): [string, string] => [k, c.category])
    return suggestCategory(item.key, txs, [...ctx.data.rules, ...chosen], ctx.data.settings)
  }, [item?.key])

  // On a small screen the sheet scrolls: every merchant starts with its name in view.
  const top = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => top.current?.closest('.sheet')?.scrollTo(0, 0), [item?.key])

  if (!item) return <Summary s={s} saving={[...s.choices].some(([k, c]) => onTheWay.get(k) === c)} onBack={goBack} onClose={onClose} />

  const options = pickable(ctx.data.settings.categories, -1).filter((c) => c !== OTHER && c !== suggestion)
  const chosen = s.choices.get(item.key)?.category
  return (
    <div class="stack triage" ref={top}>
      <div>
        <p class="muted small">{s.at + 1} מתוך {s.items.length}</p>
        <span class="bar" aria-hidden="true"><span class="fill" style={{ inlineSize: `${(s.at / s.items.length) * 100}%` }} /></span>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h3 class="triage-name"><Name>{item.name}</Name></h3>
        <p class="sheet-amount"><Money value={item.total} /></p>
        <p class="muted small">{charges(item.count)} · {item.count > 1 ? 'אחרון: ' : ''}{dayLabel(item.last, todayIso())}</p>
      </div>
      <p class="small triage-note" role="status">{note || (s.failed.has(item.key) ? 'הסיווג לא נשמר בפעם הקודמת. נסה שוב.' : 'הבחירה חלה על כל החיובים שם, גם בחודשים אחרים.')}</p>
      <div class="chips">
        {[...(suggestion ? [suggestion] : []), ...options, OTHER].map((c) => (
          <button
            key={c}
            class={`chip ${chosen === c ? 'selected' : ''}`}
            aria-pressed={chosen === c}
            // The second tap of a double tap would land on the next merchant.
            onClick={(e) => { if (e.detail < 2) pick(c) }}
          >
            {c === OTHER ? `להשאיר ב"${OTHER}"` : c}
            {c === suggestion && <small>הצעה</small>}
          </button>
        ))}
      </div>
      <div class="triage-nav">
        <button class="btn" disabled={!s.at} onClick={(e) => { if (e.detail < 2) goBack() }}>חזרה</button>
        <button class="btn" onClick={(e) => { if (e.detail < 2) { setNote(''); update(skip) } }}>דילוג</button>
      </div>
    </div>
  )
}

function Summary({ s, saving, onBack, onClose }: { s: Triage; saving: boolean; onBack: () => void; onClose: () => void }) {
  const { moved, amount, left, skipped } = triageSummary(s)
  const done = useRef<HTMLButtonElement>(null)
  useEffect(() => done.current?.focus({ preventScroll: true }), []) // the tapped chip is gone
  const rest = [left && `השארת ${shops(left)} ב"${OTHER}"`, skipped && `דילגת על ${shops(skipped)}`].filter(Boolean)
  return (
    <div class="stack triage">
      <div role="status">
        <p class="triage-name">
          {moved ? <>סיווגת {shops(moved)}, <Money value={Math.round(amount)} /> יצאו מ"{OTHER}"</> : 'לא סיווגת בתי עסק הפעם'}
        </p>
        {rest.length > 0 && <p class="muted small">{rest.join(' · ')}</p>}
        <p class="small triage-note">{saving && 'שומר...'}</p>
      </div>
      <div class="triage-nav">
        <button class="btn" onClick={(e) => { if (e.detail < 2) onBack() }}>חזרה</button>
        <button class="btn primary" ref={done} onClick={(e) => { if (e.detail < 2) onClose() }}>סיום</button>
      </div>
    </div>
  )
}
