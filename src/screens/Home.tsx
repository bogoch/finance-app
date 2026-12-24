import { useMemo, useState } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { CARD_PAYMENT, addMonths, byCategory, count, cumulative, daysInMonth, explainChange, findAlerts, forecast, insights, lastMonthSummary, merchantKey, monthKey, monthToDate, upTo, type Driver, type Tx, quietAccounts, quietLines, bankFreshness, categoryLines } from '../lib/model.ts'
import { expectedCharges, findRecurring } from '../lib/recurring.ts'
import { PaceChart } from './PaceChart.tsx'
import { dismiss } from '../lib/store.ts'
import { Card, Icon, Money, Name, Total, catColor, monthName, shortDate, since, todayIso, scrollToSection } from '../ui.tsx'
import { TxRow, TxSheet, merchantQuery } from './Transactions.tsx'
import { ForwardFact } from './Forward.tsx'
import { CityCard } from './City.tsx'
import { AskEntry } from './Ask.tsx'
import { UpdateNow } from './UpdateNow.tsx'
import { WhatsNew } from './WhatsNew.tsx'

export function Home({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const today = todayIso()
  const { settings, dismissed, lastRun } = ctx.data
  const mtd = useMemo(() => monthToDate(txs, today), [txs, today])
  const { budgeted, rest: cats } = useMemo(() => categoryLines(mtd.thisMonth, settings.categoryBudgets), [mtd, settings.categoryBudgets])
  const alerts = useMemo(
    () => findAlerts(txs, today, settings.alertThreshold).filter((a) => !dismissed.includes(a.id)),
    [txs, today, settings.alertThreshold, dismissed],
  )
  const cur = monthKey(today)
  const prevKey = addMonths(cur, -1)
  const day = Number(today.slice(8, 10))
  const days = daysInMonth(cur)
  const pace = useMemo(
    () => ({ now: cumulative(txs, cur, day), prev: cumulative(txs, prevKey, daysInMonth(prevKey)) }),
    [txs, cur, day, prevKey],
  )
  const recurring = useMemo(() => findRecurring(txs, today), [txs, today])
  const upcoming = useMemo(() => expectedCharges(recurring, today), [recurring, today])
  const projected = useMemo(() => forecast(txs, today, [...upcoming, ...recurring.filter((r) => r.assumed)]), [txs, today, upcoming, recurring])
  const prevCats = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of byCategory(txs.filter((t) => monthKey(t.date) === prevKey && Number(t.date.slice(8, 10)) <= day))) m.set(c.category, c.total)
    return m
  }, [txs, prevKey, day])
  const drivers = useMemo(
    () => explainChange(txs, today, new Set(recurring.filter((r) => r.active).map((r) => r.merchant))),
    [txs, today, recurring],
  )
  const nextCharge = upcoming.find((r) => r.next >= today)
  const late = upcoming.filter((r) => r.late)
  const upcomingTotal = upcoming.reduce((s, r) => s + r.amount, 0)
  const wrap = useMemo(() => lastMonthSummary(txs, today), [txs, today])
  const facts = useMemo(() => insights(txs, today), [txs, today])
  const [open, setOpen] = useState<Tx | null>(null)
  const [allAlerts, setAllAlerts] = useState(false)
  const moreAlerts = alerts.length - 2
  const updated = since(lastRun)
  const quiet = updated.stale ? [] : quietLines(quietAccounts(txs, today, lastRun))
  const bank = bankFreshness(txs, today)
  // Spending looks lower only because the bank file doesn't reach this far: not good news yet.
  const bankMissing = (mtd.change ?? 0) < 0 && drivers.some((d) => d.kind === 'nodata')
  const showInSettings = (id: string) => (e: Event) => {
    e.preventDefault()
    ctx.go('settings')
    scrollToSection(id)
  }
  const max = Math.max(...cats.map((c) => c.total), 1)
  const budget = settings.budget
  const pct = budget ? Math.max(0, Math.min(mtd.now / budget, 1)) : 0

  return (
    <div class="stack">
      {alerts.length > 0 && (
        <section class="alerts" aria-label="התראות">
          {(allAlerts ? alerts : alerts.slice(0, 2)).map((a) => (
            <div class="alert-item" key={a.id}>
              <Icon name="alert" size={20} />
              <button class="alert-text" onClick={() => setOpen(txs.find((t) => t.id === a.txId) ?? null)}><span>{a.text}</span></button>
              <button class="btn small ghost" onClick={() => ctx.run(async () => ctx.setData(await dismiss(ctx.sheetId, ctx.data, a.id)))}>ראיתי</button>
            </div>
          ))}
          {moreAlerts > 0 && (
            <button class="btn link alerts-more" aria-expanded={allAlerts} onClick={() => setAllAlerts(!allAlerts)}>
              {allAlerts ? 'פחות התראות' : moreAlerts === 1 ? 'עוד התראה אחת' : `עוד ${moreAlerts} התראות`}
            </button>
          )}
        </section>
      )}

      {wrap && !dismissed.includes(`wrap:${wrap.month}`) && (
        <section class="card wrap">
          <div class="card-head">
            <h2>סיכום {monthName(wrap.month)}</h2>
            <button class="btn small ghost" onClick={() => ctx.run(async () => ctx.setData(await dismiss(ctx.sheetId, ctx.data, `wrap:${wrap.month}`)))}>סגירה</button>
          </div>
          <p class="wrap-total">הוצאת <b><Money value={Math.round(wrap.total)} /></b>
            {wrap.change !== null && <span class={`badge ${wrap.change > 0 ? 'up' : 'down'}`}>{wrap.change > 3 ? `פי ${Math.round(1 + wrap.change)}` : <bdi dir="ltr">{wrap.change > 0 ? '+' : '-'}{Math.round(Math.abs(wrap.change) * 100)}%</bdi>} מהחודש שלפניו</span>}
          </p>
          {wrap.top && <p class="muted">הכי הרבה על {wrap.top.category}: <Money value={Math.round(wrap.top.total)} /></p>}
          {wrap.saved !== null && <p class={wrap.saved >= 0 ? 'pos' : 'neg'}>{wrap.saved >= 0 ? 'נשאר לך' : 'יצא יותר ממה שנכנס ב-'} <Money value={Math.round(Math.abs(wrap.saved))} /></p>}
          <a class="btn link" href="#/months">לפירוק המלא</a>
        </section>
      )}

      <section class="card hero">
        <p class="eyebrow">הוצאתי ב{monthName(today.slice(0, 7))} עד היום</p>
        <p class="hero-amount"><Total value={mtd.now} /></p>
        {mtd.now < 0 ? (
          <p class="delta down">
            הזיכויים החודש גדולים מההוצאות
            <span class="delta-sub">בחודש שעבר עד אותו יום: <Total value={mtd.before} /></span>
          </p>
        ) : mtd.change !== null ? (
          <p class={`delta ${mtd.change > 0 ? 'up' : bankMissing ? 'muted' : 'down'}`}>
            {mtd.change > 3 ? `פי ${Math.round(1 + mtd.change)}` : <><bdi dir="ltr">{Math.abs(Math.round(mtd.change * 100))}%</bdi> {mtd.change > 0 ? 'יותר' : 'פחות'}</>} מבאותו זמן בחודש שעבר
            <span class="delta-sub">בחודש שעבר עד אותו יום: <Money value={mtd.before} /></span>
            {bankMissing && <span class="delta-sub">{bank ? `חסרים חיובים מהבנק מאז ${shortDate(bank.last)}` : 'חסרים חיובים מהבנק'}</span>}
          </p>
        ) : pace.prev.some((v) => v > 0) ? (
          <p class="delta muted">בחודש שעבר עד אותו יום עוד לא היו הוצאות</p>
        ) : (
          <p class="delta muted">אין נתונים להשוואה מהחודש שעבר</p>
        )}
        {drivers.length > 0 && (
          <details class="why">
            <summary>
              <span class="why-title">למה {drivers[0].diff > 0 ? 'יותר' : 'פחות'}?</span>
              <span class="why-top">{drivers[0].diff / (mtd.now - mtd.before) >= 0.5 ? 'בעיקר' : 'בין השאר'} <Name>{drivers[0].name}</Name></span>
              <Icon name="chevron" size={18} />
            </summary>
            <ul>
              {drivers.map((d) => (
                <li>
                  <button class="why-row" onClick={() => ctx.go('tx', merchantQuery(d.merchant))}>
                    <span class="why-main">
                      <span class="why-name"><Name>{d.name}</Name></span>
                      {whyNote(d) && <span class="why-note">{whyNote(d)}</span>}
                    </span>
                    <span class="why-diff">
                      {d.diff > 0 ? <Money value={Math.round(d.diff)} signed /> : <Money value={Math.round(-d.diff)} />}
                      {d.diff < 0 && d.kind !== 'pending' && d.kind !== 'nodata' && ' פחות'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {projected !== null && projected > 0 && (
          <p class="forecast">
            צפי לסוף {monthName(cur)}: <b><Money value={Math.round(projected)} /></b>
            {budget ? (projected > budget ? <span class="badge up">מעל התקציב</span> : <span class="badge down">בתוך התקציב</span>) : null}
          </p>
        )}
        {budget && (
          <div class="budget">
            <div class="bar"><div class={`fill ${mtd.now > budget ? 'over' : ''}`} style={{ inlineSize: `${pct * 100}%` }} /></div>
            <p class="muted small">
              <Total value={mtd.now} /> מתוך תקציב של <Money value={budget} />
              {mtd.now <= budget ? <> · נשארו <Money value={budget - mtd.now} /></> : <> · חריגה של <Money value={mtd.now - budget} /></>}
            </p>
          </div>
        )}
      </section>

      {txs.length > 0 && <AskEntry />}

      {quiet.length > 0 && (
        <p class="quiet-note">
          <a href="#/settings" onClick={showInSettings('accounts')}>
            {quiet.map((q) => (
              <span key={q.name}>
                {q.whole ? 'כל כרטיסי' : 'כרטיס'} <bdi>{q.name}</bdi>: אין עסקאות כבר {q.days} יום. אולי הסריקה {q.whole ? 'שלהם' : 'שלו'} נתקעה.
              </span>
            ))}
          </a>
        </p>
      )}
      {bank?.stale && (
        <p class="quiet-note bank-note">
          <a href="#/settings" onClick={showInSettings('bank-upload')}>קובץ הבנק האחרון עד {shortDate(bank.last)}. להעלות חדש</a>
        </p>
      )}
      <WhatsNew txs={txs} loadedAt={ctx.data.loadedAt} today={today} cats={settings.categories} onOpen={setOpen} />
      <CityCard txs={txs} today={today} />

      <div class="grid-2 home-grid">
        {txs.length === 0 && (
          <Card title="עוד אין נתונים">
            <p class="muted">הגיליון עדיין ריק. הסריקה האוטומטית רצה פעמיים ביום וממלאת אותו בעסקאות מהכרטיסים. אפשר גם להעלות קובץ מהבנק בהגדרות.</p>
          </Card>
        )}
        {txs.length > 0 && <Card title="קצב ההוצאות">
          <PaceChart now={pace.now} prev={pace.prev} days={Math.max(days, pace.prev.length)} budget={budget} />
          {upcoming.length > 0 && (
            <p class="muted small upcoming-note">
              {upcoming.length === 1 ? 'עוד צפוי' : 'עוד צפויים'} החודש {count(upcoming.length, 'חיוב קבוע אחד', 'חיובים קבועים')}, <Money value={Math.round(upcomingTotal)} />{upcoming.length > 1 && ' בסך הכל'}
              {nextCharge && <> (הבא: <Name>{nextCharge.name}</Name> ב-{shortDate(nextCharge.next)})</>}.{' '}
              {late.map((r) => <><Name>{r.name}</Name> היה צפוי ב-{shortDate(r.next)}.{' '}</>)}
              <a href="#/recurring">לכל הקבועים</a>
            </p>
          )}
        </Card>}

        <Card title="לפי קטגוריה" class="area-cats" action={txs.length > 0 && <a class="pill" href="#/settings" onClick={showInSettings('categories')}>{budgeted.length ? 'תקציבים' : 'הגדרת תקציב'}</a>}>
          {cats.length + budgeted.length === 0 && <p class="muted">אין עדיין הוצאות החודש.</p>}
          {budgeted.length > 0 && (
            <>
              {/* Two groups, because the bars mean different things: share of the budget here, size next to the biggest category below. */}
              <div class="cat-group"><h3>מול התקציב</h3><span class="mark-key"><i />היום בחודש</span></div>
              <ul class="cat-bars">
                {budgeted.map((c) => (
                  <li>
                    <button class="cat-row budgeted" onClick={() => ctx.go('tx', c.category)}>
                      <span class="cat-name"><i class="dot" style={{ background: catColor(c.category, settings.categories) }} />{c.category}</span>
                      <span class="budget-val"><Total value={Math.round(c.spent)} /> מתוך <Money value={c.budget} /></span>
                      <span class="bar">
                        <span class={`fill ${c.over ? 'over' : ''}`} style={{ inlineSize: `${Math.max(0, Math.min(c.spent / c.budget, 1)) * 100}%`, background: c.over ? undefined : catColor(c.category, settings.categories) }} />
                        <span class="month-mark" style={{ insetInlineStart: `min(${(day / days) * 100}%, 100% - 6px)` }} />
                      </span>
                      {c.over > 0 && <span class="over-note small"><Money value={c.over} /> מעל התקציב</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {cats.length > 0 && <div class="cat-group"><h3>בלי תקציב</h3></div>}
            </>
          )}
          {prevCats.size > 0 && cats.length > 0 && <p class="muted small">הפלוס והמינוס: לעומת אותו זמן בחודש שעבר.</p>}
          <ul class="cat-bars">
            {cats.map((c) => (
              <li>
                <button class="cat-row" onClick={() => ctx.go('tx', c.category)}>
                  <span class="cat-name"><i class="dot" style={{ background: catColor(c.category, settings.categories) }} />{c.category}</span>
                  <span class="cat-val">
                    {prevCats.size > 0 && <CatDelta now={c.total} before={prevCats.get(c.category) ?? 0} muted={bankMissing} />}
                    <Money value={Math.round(c.total)} />
                  </span>
                  <span class="bar thin"><span class="fill" style={{ inlineSize: `${(c.total / max) * 100}%`, background: catColor(c.category, settings.categories) }} /></span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        {facts.length > 0 && (
          <Card title="שווה לדעת">
            <ul class="insights">
              {facts.map((f) => (
                <li><span class="ins-icon"><Icon name={f.icon} size={18} /></span><span>{f.text}</span></li>
              ))}
              <ForwardFact txs={txs} today={today} />
            </ul>
          </Card>
        )}

        <Card title="עסקאות אחרונות" action={<a class="pill" href="#/tx">הכל</a>}>
          {txs.length === 0 && <p class="muted">אין עסקאות עדיין.</p>}
          <ul class="tx-list">
            {upTo(txs, today).filter((t) => t.category !== CARD_PAYMENT).slice(0, 5).map((t) => <TxRow tx={t} cats={settings.categories} onClick={() => setOpen(t)} />)}
          </ul>
        </Card>
      </div>

      <TxSheet tx={open} txs={txs} ctx={ctx} onClose={() => setOpen(null)} onShowAll={(t) => ctx.go('tx', merchantQuery(merchantKey(t)))} />

      <p class={`updated ${updated.stale ? 'stale' : ''}`}>
        {updated.stale && <Icon name="alert" size={16} />} עודכן לאחרונה: {updated.text}
        {updated.stale && ' · ייתכן שהסריקה האוטומטית תקועה'}
      </p>
      <UpdateNow ctx={ctx} />
    </div>
  )
}

function whyNote({ kind, diff }: Driver): string {
  switch (kind) {
    case 'new': return 'לא היה בחודש שעבר'
    case 'gone': return 'לא היה החודש'
    case 'later': return 'בחודש שעבר היה מאוחר יותר'
    case 'pending': return 'עוד לא ירד החודש'
    case 'nodata': return diff > 0 ? 'אין נתוני בנק מהחודש שעבר' : 'קובץ הבנק עוד לא מעודכן'
    case 'refund': return diff > 0 ? 'בחודש שעבר היה זיכוי' : 'היה זיכוי החודש'
    default: return ''
  }
}

function CatDelta({ now, before, muted }: { now: number; before: number; muted: boolean }) {
  const d = Math.round(now - before)
  if (Math.abs(d) < 20 || (before > 0 && Math.abs(d) / before < 0.15)) return null
  return <span class={`cat-delta ${d > 0 ? 'up' : muted ? '' : 'down'}`}><bdi dir="ltr">{d > 0 ? '+' : '-'}₪{Math.abs(d).toLocaleString('he-IL')}</bdi></span>
}
