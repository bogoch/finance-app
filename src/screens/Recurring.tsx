import { useMemo, useState, useRef } from 'preact/hooks'
import { count, type Tx } from '../lib/model.ts'
import { expectedCharges, findInstallments, findRecurring, type Recurring as Rec, hiddenRecurring } from '../lib/recurring.ts'
import { Card, Money, Name, Sheet, catColor, monthName, shortDate, todayIso, Icon } from '../ui.tsx'
import type { Ctx, Toast } from '../App.tsx'
import { NowAhead } from './Forward.tsx'

export function Recurring({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const { categories: cats, notRecurring } = ctx.data.settings
  const today = todayIso()
  const items = useMemo(() => findRecurring(txs, today), [txs, today])
  const plans = useMemo(() => findInstallments(txs, today), [txs, today])
  const hidden = useMemo(() => hiddenRecurring(txs, notRecurring), [txs, notRecurring])
  const hiddenTitle = useRef<HTMLElement>(null)
  const [open, setOpen] = useState<Rec | null>(null)
  const active = items.filter((r) => r.active)
  const stopped = items.filter((r) => !r.active && !r.unknown)
  const unknown = items.filter((r) => r.unknown)
  const monthly = active.reduce((s, r) => s + r.amount, 0) + plans.reduce((s, p) => s + p.amount, 0)
  // Payment plans end, so the year ahead counts only the payments left.
  const yearly = active.reduce((s, r) => s + r.amount * 12, 0) + plans.reduce((s, p) => s + p.amount * Math.min(12, p.total - p.paid), 0)
  // Late ones first, then the soonest, also when they are next month.
  const waiting = expectedCharges(active, today).filter((r) => r.next < today)
  const upcoming = [...waiting, ...active.filter((r) => r.next >= today).sort((a, b) => (a.next < b.next ? -1 : 1))].slice(0, 3)

  const hide = async (merchant: string) => {
    setOpen(null)
    const toast: Toast = { text: 'הוסתר מהקבועים', undone: 'הוחזר לקבועים', undo: () => ctx.setRecurring(merchant, true) }
    ctx.toast(toast)
    const ok = await ctx.run(() => ctx.setRecurring(merchant, false))
    if (!ok) ctx.toast((now) => (now === toast ? null : now)) // nothing to undo
  }
  const restore = (merchant: string) => {
    hiddenTitle.current?.focus() // the tapped button goes away
    ctx.toast(null) // an undo of hiding it has nothing left to do
    ctx.run(() => ctx.setRecurring(merchant, true))
  }

  return (
    <div class="stack">
      <NowAhead />
      <section class="card hero">
        <p class="eyebrow">חיובים קבועים בכל חודש</p>
        <p class="hero-amount"><Money value={Math.round(monthly)} /></p>
        <p class="delta-sub">
          בערך <Money value={Math.round(yearly)} /> בשנה הקרובה · {count(active.length, 'מנוי או חשבון אחד', 'מנויים וחשבונות')}{plans.length ? ` · ${count(plans.length, 'עסקה אחת בתשלומים', 'עסקאות בתשלומים')}` : ''}
        </p>
        {upcoming.length > 0 && (
          <div class="upcoming">
            <span class="muted small">החיובים הבאים</span>
            {upcoming.map((r) => (
              <span class="up-chip"><b>{r.late && 'היה צפוי ב-'}{shortDate(r.next)}</b> <Name>{r.name}</Name> <Money value={r.amount} /></span>
            ))}
          </div>
        )}
      </section>

      {items.length === 0 && plans.length === 0 && hidden.length === 0 && (
        <Card>
          <p class="muted">עוד לא זיהיתי חיובים קבועים. צריך לפחות חודשיים של נתונים עם חיוב אחד בחודש מאותו בית עסק.</p>
        </Card>
      )}

      <div class="grid-2">
        {active.length > 0 && (
          <Card title="מנויים וחשבונות">
            <ul class="rec-list">
              {active.map((r) => <RecRow r={r} cats={cats} onClick={() => setOpen(r)} />)}
            </ul>
          </Card>
        )}

        <div class="stack">
          {plans.length > 0 && (
            <Card title="עסקאות בתשלומים">
              <ul class="rec-list">
                {plans.map((p) => (
                  <li class="plan">
                    <div class="rec-top">
                      <span class="rec-name"><i class="dot" style={{ background: catColor(p.category, cats) }} /><Name>{p.name}</Name></span>
                      <Money value={p.amount} />
                    </div>
                    <div class="bar thin"><span class="fill" style={{ inlineSize: `${(p.paid / p.total) * 100}%` }} /></div>
                    <p class="muted small">
                      תשלום {p.paid} מתוך {p.total} · נשארו <Money value={p.remaining} /> · מסתיים ב{monthName(p.endMonth, true)}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {unknown.length > 0 && (
            <Card title="מחכים לקובץ בנק חדש">
              <p class="muted small">קובץ הבנק האחרון ישן, אז אי אפשר לדעת אם החיובים האלה ממשיכים. הם לא נספרים בסכום החודשי.</p>
              <ul class="rec-list">
                {unknown.map((r) => <RecRow r={r} cats={cats} onClick={() => setOpen(r)} muted />)}
              </ul>
            </Card>
          )}

          {stopped.length > 0 && (
            <Card title="הפסיקו לחייב?">
              <p class="muted small">חיובים שחזרו כל חודש ולא הופיעו ב-40 הימים האחרונים.</p>
              <ul class="rec-list">
                {stopped.map((r) => <RecRow r={r} cats={cats} onClick={() => setOpen(r)} muted />)}
              </ul>
            </Card>
          )}
        </div>
      </div>

      {hidden.length > 0 && (
        <details class="card hidden-rec">
          <summary ref={hiddenTitle}>הוסתרו ({hidden.length}) <Icon name="chevron" size={18} /></summary>
          <p class="muted small">סימנת שהם לא חיובים קבועים, אז הם לא נספרים כאן.</p>
          <ul class="rec-list">
            {hidden.map((h) => (
              <li key={h.merchant}>
                <span class="rec-main"><Name>{h.name}</Name></span>
                <button class="btn ghost" aria-label={`החזר לקבועים: ${h.name}`} onClick={() => restore(h.merchant)}>החזר</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''}>
        {open && (
          <>
            <p class="sheet-amount"><Money value={open.amount} /> <span class="muted small">לחודש</span></p>
            <dl class="details">
              <dt>יום חיוב</dt><dd>בסביבות ה-{open.day} לחודש</dd>
              <dt>החיוב הבא</dt><dd>{open.late ? `היה צפוי ב-${shortDate(open.next)}` : open.active ? shortDate(open.next) : open.unknown ? 'לא ידוע, קובץ הבנק ישן' : 'לא צפוי'}</dd>
              <dt>בשנה</dt><dd><Money value={open.amount * 12} /></dd>
              <dt>קטגוריה</dt><dd>{open.category}</dd>
            </dl>
            <h3 class="sub-title">היסטוריה</h3>
            <ul class="hist">
              {[...open.history].reverse().map((h) => (
                <li><span>{monthName(h.date.slice(0, 7), true)}</span><Money value={h.amount} /></li>
              ))}
            </ul>
            <div class="not-rec">
              <button class="btn link" onClick={() => hide(open.merchant)}>זה לא חיוב קבוע</button>
              <p class="muted small">לא ייספר בחיובים הקבועים. העסקאות וההוצאות לא משתנות.</p>
            </div>
          </>
        )}
      </Sheet>
    </div>
  )
}

function RecRow({ r, cats, onClick, muted = false }: { r: Rec; cats: string[]; onClick: () => void; muted?: boolean }) {
  const change = r.previous ? (r.amount - r.previous) / r.previous : 0
  return (
    <li>
      <button class={`rec-row ${muted ? 'muted-row' : ''}`} onClick={onClick}>
        <span class="rec-main">
          <span class="rec-name"><i class="dot" style={{ background: catColor(r.category, cats) }} /><Name>{r.name}</Name></span>
          <span class="tx-sub">
            {r.late ? `היה צפוי ב-${shortDate(r.next)}` : r.active ? `בערך ב-${r.day} לחודש` : `חויב לאחרונה ב-${shortDate(r.last)}`} · {r.months} חודשים
          </span>
        </span>
        <span class="rec-amount">
          <Money value={r.amount} />
          {change >= 0.05 && <span class="badge up">התייקר</span>}
          {change <= -0.05 && <span class="badge down">הוזל</span>}
        </span>
      </button>
    </li>
  )
}
