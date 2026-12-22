import { useMemo, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { NON_SPENDING, displayName, merchantKey, monthKey, spend, upTo, INCOME, ruleKey, type Tx } from '../lib/model.ts'
import { saveRule } from '../lib/store.ts'
import { Icon, Money, Sheet, Total, catColor, dayLabel, monthName, todayIso } from '../ui.tsx'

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
        <p class="muted small">{list.length} עסקאות · סך הוצאות <Total value={total} />{Math.abs(later) >= 0.01 && <> · ועוד <Total value={later} /> בתאריכים הבאים</>}</p>
      </div>

      {groups.length === 0 && <p class="muted center">לא נמצאו עסקאות.</p>}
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
        <button class="btn ghost more" onClick={() => setLimit(limit + 200)}>הצג עוד {Math.min(200, list.length - limit)} עסקאות</button>
      )}
      <TxSheet tx={open} txs={txs} ctx={ctx} onClose={() => setOpen(null)} onShowAll={(name) => { setQ(name); setMonth(''); setCat(''); setAccount(''); setOpen(null) }} />
    </div>
  )
}

function DayTotal({ items }: { items: Tx[] }) {
  const out = items.filter((t) => !NON_SPENDING.has(t.category)).reduce((s, t) => s - t.amount, 0)
  if (Math.abs(out) < 0.01) return null
  return <span class="day-total"><Total value={Math.round(out)} /></span>
}

/** Transaction details + merchant history + category picker. Shared by the list and the home screen. */
export function TxSheet({ tx, txs, ctx, onClose, onShowAll }: { tx: Tx | null; txs: Tx[]; ctx: Ctx; onClose: () => void; onShowAll?: (name: string) => void }) {
  const today = todayIso()
  const cats = ctx.data.settings.categories
  const same = useMemo(() => (tx ? txs.filter((t) => t.merchant === tx.merchant) : []), [tx, txs])
  if (!tx) return null
  const name = displayName(tx.description)
  const spent = same.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0)
  const thisMonth = upTo(same, today).filter((t) => monthKey(t.date) === monthKey(today) && t.amount < 0).reduce((s, t) => s - t.amount, 0)
  return (
    <Sheet open onClose={onClose} title={tx.description}>
      <div class="stack">
        <p class="sheet-amount"><Money value={tx.amount} signed={tx.amount > 0} /></p>
        <dl class="details">
          <dt>תאריך</dt><dd>{dayLabel(tx.date, today)}</dd>
          <dt>חשבון</dt><dd>{tx.account === 'בנק' ? 'בנק' : `כרטיס ${tx.account}`}</dd>
          {tx.memo && <><dt>הערה</dt><dd>{tx.memo}</dd></>}
          {tx.cardCategory && <><dt>קטגוריה של חברת האשראי</dt><dd>{tx.cardCategory}</dd></>}
        </dl>

        {same.length > 1 && (
          <div class="merchant-box">
            <h3>ב-<bdi>{name}</bdi></h3>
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
            {onShowAll && same.length > 5 && <button class="btn link" onClick={() => onShowAll(name)}>כל {same.length} העסקאות</button>}
          </div>
        )}

        <h3>קטגוריה</h3>
        <p class="muted small">הבחירה תחול על כל {tx.amount > 0 ? 'הזיכויים וההכנסות' : 'החיובים'} של <b><bdi>{name}</bdi></b>, גם בעתיד.</p>
        <div class="chips">
          {[...cats, ...NON_SPENDING].filter((c) => tx.amount > 0 || c !== INCOME).map((c) => (
            <button
              class={`chip ${tx.category === c ? 'selected' : ''}`}
              onClick={() =>
                ctx.run(async () => {
                  ctx.setData(await saveRule(ctx.sheetId, ctx.data, ruleKey(tx), c))
                  onClose()
                })
              }
            >
              {c}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}
