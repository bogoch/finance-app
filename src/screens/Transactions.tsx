import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { NON_SPENDING, count, displayName, merchantKey, monthKey, spend, upTo, ruleKey, type Tx, OTHER, pickable } from '../lib/model.ts'
import { cached, enqueue, saveRules, ruleOf } from '../lib/store.ts'
import { Icon, Money, Name, Sheet, Total, catColor, dayLabel, monthName, todayIso } from '../ui.tsx'
import { triageItems, type TriageItem } from '../lib/triage.ts'
import { TriageRun, isOnTheWay, triageLabel } from './Triage.tsx'

export function TxRow({ tx, cats, onClick }: { tx: Tx; cats: string[]; onClick?: () => void }) {
  const inst = tx.memo.match(/תשלום\s*(\d+)\s*מתוך\s*(\d+)/)
  const Tag = onClick ? 'button' : 'div'
  return (
    <li>
      <Tag class="tx-row" onClick={onClick}>
        <i class="dot" style={{ background: NON_SPENDING.has(tx.category) ? '#94a3b8' : catColor(tx.category, cats) }} />
        <span class="tx-main">
          <span class="tx-desc"><Name>{displayName(tx.description)}</Name></span>
          <span class="tx-sub">
            {tx.category}
            {inst && ` · תשלום ${inst[1]} מתוך ${inst[2]}`}
            {tx.account && ` · ${tx.account === 'בנק' ? 'בנק' : `כרטיס ${tx.account}`}`}
          </span>
        </span>
        <span class={`tx-amount ${tx.amount > 0 ? 'pos' : ''}`}><Money value={tx.amount} signed={tx.amount > 0} /></span>
      </Tag>
    </li>
  )
}

const MERCHANT = 'merchant:'
/** Query for ctx.go('tx', ...) that opens exactly one merchant (a merchantKey) over all months, instead of a category. */
export const merchantQuery = (key: string) => MERCHANT + key

export function Transactions({ ctx, txs, initialCategory: query, initialMonth = '' }: { ctx: Ctx; txs: Tx[]; initialCategory: string; initialMonth?: string }) {
  const today = todayIso()
  // Shown by name in the search box; editing the box turns it into a normal text search.
  const [merchant, setMerchant] = useState(query.startsWith(MERCHANT) ? query.slice(MERCHANT.length) : '')
  const initialCategory = query.startsWith(MERCHANT) ? '' : query
  const [q, setQuery] = useState(() => {
    const t = merchant && txs.find((t) => merchantKey(t) === merchant)
    return t ? displayName(t.description) : merchant
  })
  const setQ = (text: string) => {
    setMerchant('')
    setQuery(text)
  }
  const [month, setMonth] = useState(initialMonth || (initialCategory ? monthKey(today) : ''))
  const [cat, setCat] = useState(initialCategory)
  const [account, setAccount] = useState('')
  const [open, setOpen] = useState<Tx | null>(null)
  const [limit, setLimit] = useState(120)
  const [run, setRun] = useState<TriageItem[] | null>(null) // the merchants of the open quick run
  const cats = ctx.data.settings.categories

  // Coming from a tap further down another screen: start at the top of the list.
  useLayoutEffect(() => { if (query) scrollTo(0, 0) }, [])

  const months = useMemo(() => [...new Set(txs.map((t) => monthKey(t.date)))].sort().reverse(), [txs])
  const accounts = useMemo(() => [...new Set(txs.map((t) => t.account))].filter(Boolean).sort(), [txs])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return txs.filter(
      (t) =>
        (!month || monthKey(t.date) === month) &&
        (!cat || t.category === cat) &&
        (!account || t.account === account) &&
        (merchant ? merchantKey(t) === merchant : !s ||
          t.description.toLowerCase().includes(s) ||
          t.merchant.includes(s) ||
          t.memo.toLowerCase().includes(s) ||
          t.category.includes(s) ||
          String(Math.abs(t.amount)).startsWith(s)),
    )
  }, [txs, q, merchant, month, cat, account])

  const groups = useMemo(() => {
    const g: [string, Tx[]][] = []
    for (const t of list.slice(0, limit)) {
      const last = g[g.length - 1]
      if (last && last[0] === t.date) last[1].push(t)
      else g.push([t.date, [t]])
    }
    return g
  }, [list, limit])

  // Same filters as the list, so the amounts are the ones on screen.
  const unsorted = useMemo(() => (cat === OTHER ? triageItems(upTo(list, today), ctx.data.rules) : []), [list, cat, today, ctx.data.rules])
  const waiting = unsorted.filter((x) => !isOnTheWay(x.key))

  const total = spend(upTo(list, today))
  const later = spend(list) - total // rows dated after today: listed, but not spent yet

  return (
    <div class="stack">
      <div class="filters">
        <label class="search">
          <Icon name="search" size={18} />
          <input type="search" placeholder="חיפוש: בית עסק, קטגוריה או סכום" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        </label>
        <div class="filter-row">
          <select aria-label="חודש" value={month} onChange={(e) => setMonth((e.target as HTMLSelectElement).value)}>
            <option value="">כל חודש</option>
            {months.map((m) => <option value={m}>{monthName(m)} {m.slice(2, 4)}</option>)}
          </select>
          <select aria-label="קטגוריה" value={cat} onChange={(e) => setCat((e.target as HTMLSelectElement).value)}>
            <option value="">כל קטגוריה</option>
            {[...cats, ...NON_SPENDING].map((c) => <option value={c}>{c}</option>)}
          </select>
          <select aria-label="כרטיס" value={account} onChange={(e) => setAccount((e.target as HTMLSelectElement).value)}>
            <option value="">כל כרטיס</option>
            {accounts.map((a) => <option value={a}>{a === 'בנק' ? 'בנק' : `כרטיס ${a}`}</option>)}
          </select>
        </div>
        <p class="muted small">{count(list.length, 'עסקה אחת', 'עסקאות')} · סך הוצאות <Total value={total} />{Math.abs(later) >= 0.01 && <> · ועוד <Total value={later} /> בתאריכים הבאים</>}</p>
      </div>

      {waiting.length > 0 && <button class="btn primary big" onClick={() => { ctx.toast(null); setRun(waiting) }}>{triageLabel(waiting.length)}</button>}

      {groups.length === 0 && <p class="muted center">לא נמצאו עסקאות.</p>}
      {groups.length === 0 && (q || merchant || month || cat || account) && (
        <button class="btn ghost more" onClick={() => { setQ(''); setMonth(''); setCat(''); setAccount('') }}>ניקוי הסינון</button>
      )}
      {groups.map(([date, items]) => (
        <section class="day-group">
          <h3>
            <span>{dayLabel(date, today)}</span>
            <DayTotal items={items} />
          </h3>
          <ul class="tx-list card">
            {items.map((t) => <TxRow tx={t} cats={cats} onClick={() => setOpen(t)} />)}
          </ul>
        </section>
      ))}

      {list.length > limit && (
        <button class="btn ghost more" onClick={() => setLimit(limit + 200)}>{list.length - limit === 1 ? 'הצג עוד עסקה אחת' : `הצג עוד ${Math.min(200, list.length - limit)} עסקאות`}</button>
      )}
      <TxSheet tx={open} txs={txs} ctx={ctx} onClose={() => setOpen(null)} onShowAll={(t) => { setMerchant(merchantKey(t)); setQuery(displayName(t.description)); setMonth(''); setCat(''); setAccount(''); setOpen(null) }} />
      <Sheet open={!!run} onClose={() => setRun(null)} title="סיווג מהיר">
        {run && <TriageRun items={run} txs={txs} ctx={ctx} onClose={() => setRun(null)} />}
      </Sheet>
    </div>
  )
}

function DayTotal({ items }: { items: Tx[] }) {
  const out = items.filter((t) => !NON_SPENDING.has(t.category)).reduce((s, t) => s - t.amount, 0)
  if (Math.abs(out) < 0.01) return null
  return <span class="day-total"><Total value={Math.round(out)} /></span>
}

/** Transaction details + category picker + merchant history. Shared by the list and the home screen. */
export function TxSheet({ tx, txs, ctx, onClose, onShowAll }: { tx: Tx | null; txs: Tx[]; ctx: Ctx; onClose: () => void; onShowAll: (tx: Tx) => void }) {
  const [saving, setSaving] = useState<{ key: string; category: string } | null>(null)
  const openId = useRef<string | null>(null)
  openId.current = tx?.id ?? null

  const choose = async (tx: Tx, category: string) => {
    if (saving) return
    const key = ruleKey(tx)
    setSaving({ key, category })
    ctx.toast(null) // an undo of an earlier choice must not run on top of this one
    await ctx.run(async () => {
      // Read in the queue, after any write that is still on its way (such as an undo).
      const before = await enqueue(async () => ruleOf(cached() ?? ctx.data, key))
      ctx.setData(await saveRules(ctx.sheetId, ctx.data, [[key, category]]))
      if (openId.current === tx.id) onClose()
      ctx.toast({
        text: `סווג כ${category}`,
        undo: async () => ctx.setData(await saveRules(ctx.sheetId, ctx.data, [[key, before ?? null]])),
      })
    })
    setSaving(null)
  }

  return (
    <Sheet open={!!tx} onClose={onClose} title={tx ? displayName(tx.description) : ''}>
      {tx && <TxDetails tx={tx} txs={txs} cats={ctx.data.settings.categories} saving={saving} onChoose={(c) => choose(tx, c)} onShowAll={onShowAll} />}
    </Sheet>
  )
}

function TxDetails({ tx, txs, cats, saving, onChoose, onShowAll }: {
  tx: Tx
  txs: Tx[]
  cats: string[]
  saving: { key: string; category: string } | null
  onChoose: (category: string) => void
  onShowAll: (tx: Tx) => void
}) {
  const today = todayIso()
  const same = useMemo(() => txs.filter((t) => merchantKey(t) === merchantKey(tx)), [tx, txs])
  const name = displayName(tx.description)
  const spent = same.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0)
  const thisMonth = upTo(same, today).filter((t) => monthKey(t.date) === monthKey(today) && t.amount < 0).reduce((s, t) => s - t.amount, 0)
  const options = pickable(cats, tx.amount)
  const ordered = [...options.filter((c) => c === tx.category), ...options.filter((c) => c !== tx.category)]
  const pending = saving?.key === ruleKey(tx) ? saving.category : null
  return (
    <div class="stack">
      <p class="sheet-amount"><Money value={tx.amount} signed={tx.amount > 0} /></p>

      <div class="picker">
        <h3>קטגוריה <span class="muted small" role="status">{saving && 'שומר...'}</span></h3>
        <p class="muted small">הבחירה תחול על כל {tx.amount > 0 ? 'הזיכויים וההכנסות' : 'החיובים'} של <b><Name>{name}</Name></b>, גם בעתיד.</p>
        <div class="chips">
          {ordered.map((c) => (
            <button
              class={`chip ${tx.category === c ? 'selected' : ''} ${pending === c ? 'pending' : ''}`}
              aria-pressed={tx.category === c}
              aria-busy={pending === c}
              // The tapped chip is not disabled, so it keeps the keyboard focus.
              disabled={!!saving && pending !== c}
              onClick={() => onChoose(c)}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <dl class="details">
        <dt>תאריך</dt><dd>{dayLabel(tx.date, today)}</dd>
        <dt>חשבון</dt><dd>{tx.account === 'בנק' ? 'בנק' : `כרטיס ${tx.account}`}</dd>
        {tx.description.trim() !== name && <><dt>שם מקורי</dt><dd><Name>{tx.description}</Name></dd></>}
        {tx.memo && <><dt>הערה</dt><dd>{tx.memo}</dd></>}
        {tx.claude?.used && <><dt>מי סיווג</dt><dd>Claude, לפי שם בית העסק</dd></>}
        {tx.cardCategory && <><dt>קטגוריה של חברת האשראי</dt><dd>{tx.cardCategory}</dd></>}
      </dl>

      {same.length > 1 && (
        <div class="merchant-box">
          <h3>ב-<Name>{name}</Name></h3>
          <div class="stats">
            <span><b>{same.length}</b> עסקאות</span>
            <span><b><Money value={Math.round(spent)} /></b> בסך הכל</span>
            <span><b><Money value={Math.round(spent / same.length)} /></b> בממוצע</span>
            {thisMonth > 0 && <span><b><Money value={Math.round(thisMonth)} /></b> החודש</span>}
          </div>
          <ul class="hist">
            {same.slice(0, 5).map((t) => (
              <li class={t.id === tx.id ? 'current' : ''}><span>{dayLabel(t.date, today)}</span><Money value={t.amount} signed={t.amount > 0} /></li>
            ))}
          </ul>
          {same.length > 5 && <button class="btn link" onClick={() => onShowAll(tx)}>כל {same.length} העסקאות</button>}
        </div>
      )}
    </div>
  )
}
