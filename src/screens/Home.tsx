import { useMemo } from 'preact/hooks'
import type { Ctx } from '../App.tsx'
import { byCategory, findAlerts, monthToDate, type Tx } from '../lib/model.ts'
import { dismiss } from '../lib/store.ts'
import { Card, Icon, Money, catColor, monthName, since, todayIso } from '../ui.tsx'
import { TxRow } from './Transactions.tsx'

export function Home({ ctx, txs }: { ctx: Ctx; txs: Tx[] }) {
  const today = todayIso()
  const { settings, dismissed, lastRun } = ctx.data
  const mtd = useMemo(() => monthToDate(txs, today), [txs, today])
  const cats = useMemo(() => byCategory(mtd.thisMonth), [mtd])
  const alerts = useMemo(
    () => findAlerts(txs, today, settings.alertThreshold).filter((a) => !dismissed.includes(a.id)),
    [txs, today, settings.alertThreshold, dismissed],
  )
  const updated = since(lastRun)
  const max = Math.max(...cats.map((c) => c.total), 1)
  const budget = settings.budget
  const pct = budget ? Math.min(mtd.now / budget, 1) : 0

  return (
    <div class="stack">
      {alerts.length > 0 && (
        <section class="alerts" aria-label="התראות">
          {alerts.slice(0, 4).map((a) => (
            <div class="alert-item">
              <Icon name="alert" size={20} />
              <span>{a.text}</span>
              <button class="btn small ghost" onClick={() => ctx.run(async () => ctx.setData(await dismiss(ctx.sheetId, ctx.data, a.id)))}>ראיתי</button>
            </div>
          ))}
        </section>
      )}

      <section class="card hero">
        <p class="eyebrow">הוצאתי ב{monthName(today.slice(0, 7))} עד היום</p>
        <p class="hero-amount"><Money value={mtd.now} /></p>
        {mtd.change !== null ? (
          <p class={`delta ${mtd.change > 0 ? 'up' : 'down'}`}>
            <bdi dir="ltr">{Math.abs(Math.round(mtd.change * 100))}%</bdi> {mtd.change > 0 ? 'יותר' : 'פחות'} מבאותו זמן בחודש שעבר
            <span class="delta-sub">בחודש שעבר עד אותו יום: <Money value={mtd.before} /></span>
          </p>
        ) : (
          <p class="delta muted">אין נתונים להשוואה מהחודש שעבר</p>
        )}
        {budget && (
          <div class="budget">
            <div class="bar"><div class={`fill ${mtd.now > budget ? 'over' : ''}`} style={{ inlineSize: `${pct * 100}%` }} /></div>
            <p class="muted small">
              <Money value={mtd.now} /> מתוך תקציב של <Money value={budget} />
              {mtd.now <= budget ? <> · נשארו <Money value={budget - mtd.now} /></> : <> · חריגה של <Money value={mtd.now - budget} /></>}
            </p>
          </div>
        )}
      </section>

      <div class="grid-2">
        <Card title="לפי קטגוריה">
          {cats.length === 0 && <p class="muted">אין עדיין הוצאות החודש.</p>}
          <ul class="cat-bars">
            {cats.map((c) => (
              <li>
                <button class="cat-row" onClick={() => ctx.go('tx', c.category)}>
                  <span class="cat-name"><i class="dot" style={{ background: catColor(c.category, settings.categories) }} />{c.category}</span>
                  <Money value={c.total} />
                  <span class="bar thin"><span class="fill" style={{ inlineSize: `${(c.total / max) * 100}%`, background: catColor(c.category, settings.categories) }} /></span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="עסקאות אחרונות" action={<a class="pill" href="#/tx">הכל</a>}>
          <ul class="tx-list">
            {txs.slice(0, 5).map((t) => <TxRow tx={t} cats={settings.categories} />)}
          </ul>
        </Card>
      </div>

      <p class={`updated ${updated.stale ? 'stale' : ''}`}>
        {updated.stale && <Icon name="alert" size={16} />} עודכן לאחרונה: {updated.text}
        {updated.stale && ' · ייתכן שהסריקה האוטומטית תקועה'}
      </p>
    </div>
  )
}
