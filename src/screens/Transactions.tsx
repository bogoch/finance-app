import { useMemo, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { NON_SPENDING, displayName, monthKey, type Tx } from '../lib/model.ts'
import { saveRule } from '../lib/store.ts'
import { Icon, Money, Sheet, catColor, dayLabel, monthName, todayIso } from '../ui.tsx'

export function TxRow({ tx, cats, onClick }: { tx: Tx; cats: string[]; onClick?: () => void }) {
  const inst = tx.memo.match(/תשלום\s*(\d+)\s*מתוך\s*(\d+)/)
  const Tag = onClick ? 'button' : 'div'
  return (
    <li>
      <Tag class="tx-row" onClick={onClick}>
        <i class="dot" style={{ background: NON_SPENDING.has(tx.category) ? '#94a3b8' : catColor(tx.category, cats) }} />
        <span class="tx-main">
          <span class="tx-desc"><bdi>{displayName(tx.description)}</bdi></span>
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

export function Transactions({ ctx, txs, initialCategory }: { ctx: Ctx; txs: Tx[]; initialCategory: string }) {
  const today = todayIso()
  const [q, setQ] = useState('')
  const [month, setMonth] = useState(initialCategory ? monthKey(today) : '')
  const [cat, setCat] = useState(initialCategory)
  const [account, setAccount] = useState('')
  const [open, setOpen] = useState<Tx | null>(null)
  const cats = ctx.data.settings.categories

  const months = useMemo(() => [...new Set(txs.map((t) => monthKey(t.date)))].sort().reverse(), [txs])
  const accounts = useMemo(() => [...new Set(txs.map((t) => t.account))].filter(Boolean).sort(), [txs])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return txs.filter(
      (t) =>
        (!month || monthKey(t.date) === month) &&
        (!cat || t.category === cat) &&
        (!account || t.account === account) &&
        (!s || t.description.toLowerCase().includes(s) || t.memo.toLowerCase().includes(s)),
    )
  }, [txs, q, month, cat, account])

  const groups = useMemo(() => {
    const g: [string, Tx[]][] = []
    for (const t of list) {
      const last = g[g.length - 1]
      if (last && last[0] === t.date) last[1].push(t)
      else g.push([t.date, [t]])
    }
    return g
  }, [list])

  const total = list.filter((t) => !NON_SPENDING.has(t.category)).reduce((s, t) => s - t.amount, 0)

  return (
    <div class="stack">
      <div class="filters">
        <label class="search">
          <Icon name="search" size={18} />
          <input type="search" placeholder="חיפוש בית עסק" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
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
        <p class="muted small">{list.length} עסקאות · סך הוצאות <Money value={total} /></p>
      </div>

      {groups.length === 0 && <p class="muted center">לא נמצאו עסקאות.</p>}
      {groups.map(([date, items]) => (
        <section class="day-group">
          <h3>{dayLabel(date, today)}</h3>
          <ul class="tx-list card">
            {items.map((t) => <TxRow tx={t} cats={cats} onClick={() => setOpen(t)} />)}
          </ul>
        </section>
      ))}

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.description ?? ''}>
        {open && (
          <div class="stack">
            <p class="sheet-amount"><Money value={open.amount} signed={open.amount > 0} /></p>
            <dl class="details">
              <dt>תאריך</dt><dd>{dayLabel(open.date, today)}</dd>
              <dt>חשבון</dt><dd>{open.account === 'בנק' ? 'בנק' : `כרטיס ${open.account}`}</dd>
              {open.memo && <><dt>הערה</dt><dd>{open.memo}</dd></>}
              {open.cardCategory && <><dt>קטגוריה של חברת האשראי</dt><dd>{open.cardCategory}</dd></>}
            </dl>
            <h3>קטגוריה</h3>
            <p class="muted small">הבחירה תחול על כל העסקאות ב"{open.merchant}", גם בעתיד.</p>
            <div class="chips">
              {[...cats, ...NON_SPENDING].map((c) => (
                <button
                  class={`chip ${open.category === c ? 'selected' : ''}`}
                  onClick={() =>
                    ctx.run(async () => {
                      ctx.setData(await saveRule(ctx.sheetId, ctx.data, open.merchant, c))
                      setOpen(null)
                    })
                  }
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}
      </Sheet>
    </div>
  )
}
