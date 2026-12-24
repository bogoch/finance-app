import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { fmt, nameDir } from './lib/model.ts'

const PATHS: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-4l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zm14 7h.01',
  alert: 'M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  close: 'M18 6 6 18M6 6l12 12',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2-4.3-4.3',
  chevron: 'm15 18-6-6 6-6',
  repeat: 'M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3',
  top: 'M12 19V5M5 12l7-7 7 7',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  pace: 'M3 17l5-5 4 4 8-8M15 8h5v5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeoff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  back: 'm9 6 6 6-6 6',
  play: 'M8 5l11 7-11 7z',
  pause: 'M8 5v14M16 5v14',
  sun: 'M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19',
  moon: 'M20 14A8.5 8.5 0 0 1 10 4a8.5 8.5 0 1 0 10 10z',
  download: 'M12 4v12m0 0-4-4m4 4 4-4M4 20h16',
  upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
}

export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg class={`icon icon-${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

export function Money({ value, signed = false }: { value: number; signed?: boolean }) {
  const neg = value < 0
  const s = signed && !neg && value > 0 ? '+' : neg && signed ? '-' : ''
  return <bdi class="money" dir="ltr">{s}₪{fmt(Math.abs(value))}</bdi>
}

/** A merchant name, isolated from the text around it. */
export const Name = ({ children }: { children: string }) => <bdi dir={nameDir(children)}>{children}</bdi>

/** A sum of spending: shows the minus when refunds are bigger than the spending. */
export const Total = ({ value }: { value: number }) => <Money value={value} signed={value < 0} />

export function Card({ children, title, action, class: cls = '' }: { children: ComponentChildren; title?: string; action?: ComponentChildren; class?: string }) {
  return (
    <section class={`card ${cls}`}>
      {(title || action) && (
        <div class="card-head">
          {title && <h2>{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

/** What to show the user when something failed. */
export const errorText = (e: unknown) => {
  const { message } = e as Error
  return message === 'Failed to fetch' ? 'אין חיבור לגיליון. בדוק את האינטרנט ונסה שוב.' : message
}

const CLAUDE_ERRORS: Record<string, string> = {
  app_daily_cap: 'הגענו לתקרת ההוצאה היומית. אפשר להמשיך מחר.',
  monthly_cap: 'הגענו לתקרת ההוצאה החודשית של Claude.',
  no_credits: 'נגמרו הקרדיטים של Claude.',
  not_allowed: 'החשבון המחובר לא מורשה להשתמש ב-Claude.',
}

/** Why a call to Claude failed, when there is something useful to say about it. */
export const claudeError = (code: string): string | undefined => CLAUDE_ERRORS[code]

/** Scrolls to a section once its screen has rendered, opening it first if it is collapsed. */
export const scrollToSection = (id: string) =>
  setTimeout(() => {
    const el = document.getElementById(id)
    el?.querySelector('details')?.setAttribute('open', '')
    el?.scrollIntoView({ behavior: 'smooth' })
  }, 100)

// An open sheet has its own history entry on the same address, so the back button closes it.
let leaving = false // our history.back() was called and has not landed yet

function leaveEntry() {
  leaving = true
  addEventListener('popstate', () => { leaving = false }, { once: true })
  history.back()
}

/** Steps over a sheet entry that has no open sheet (after a reload, the forward button, or leaving the screen). */
export function skipDeadSheetEntry() {
  if (history.state?.sheet && !leaving && !document.body.classList.contains('sheet-open')) leaveEntry()
}

const SLIDE_MS = 180 // same as the slide in index.css

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ComponentChildren }) {
  const [shown, setShown] = useState(open)
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  // The content stays as it was while the sheet slides out.
  const last = useRef({ title, children })
  if (open) last.current = { title, children }

  useEffect(() => {
    if (open) return setShown(true)
    const t = setTimeout(() => setShown(false), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : SLIDE_MS)
    return () => clearTimeout(t)
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    const el = panel.current!
    const opener = document.activeElement as HTMLElement | null
    const root = document.documentElement
    if (innerWidth > root.clientWidth) root.style.scrollbarGutter = 'stable' // no sideways jump on desktop
    document.body.classList.add('sheet-open')
    el.scrollTop = 0
    el.focus({ preventScroll: true })

    let own = !leaving
    const push = () => history.pushState({ ...history.state, sheet: true }, '') // keeps the screen's scroll key
    if (own) push()
    const onPop = () => {
      if (own) return close.current()
      own = true // the previous sheet's entry is gone only now
      push()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close.current()
      }
      if (e.key !== 'Tab') return
      // Tab goes around inside the sheet, and through a message shown above it.
      const stops = [...el.querySelectorAll<HTMLElement>('button, a[href], input, select'), ...document.querySelectorAll<HTMLElement>('.toast button')].filter((x) => !x.matches(':disabled'))
      const at = stops.indexOf(document.activeElement as HTMLElement)
      const next = at < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length
      e.preventDefault()
      stops[next]?.focus()
    }
    addEventListener('popstate', onPop)
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('popstate', onPop)
      removeEventListener('keydown', onKey)
      document.body.classList.remove('sheet-open')
      root.style.scrollbarGutter = ''
      if (own && history.state?.sheet) leaveEntry()
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [open])

  if (!open && !shown) return null
  return (
    // The second tap of a double tap (detail 2) lands here and must not close what the first one opened.
    <div class={`sheet-backdrop ${open ? '' : 'closing'}`} onClick={(e) => { if (e.detail < 2) onClose() }}>
      <div class="sheet" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={last.current.title} onClick={(e) => e.stopPropagation()}>
        <div class="sheet-head">
          <h2><Name>{last.current.title}</Name></h2>
          <button class="icon-btn" aria-label="סגירה" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div class="sheet-body">{last.current.children}</div>
      </div>
    </div>
  )
}

const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']
export const monthName = (key: string, withYear = false) => {
  const [y, m] = key.split('-').map(Number)
  return withYear ? `${HE_MONTHS[m - 1]} ${y}` : HE_MONTHS[m - 1]
}
export const shortDate = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`

export function dayLabel(iso: string, today: string): string {
  const diff = Math.round((Date.parse(today) - Date.parse(iso)) / 86400000)
  if (diff === 0) return 'היום'
  if (diff === 1) return 'אתמול'
  const days = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
  const d = new Date(iso + 'T12:00:00Z')
  return `יום ${days[d.getUTCDay()]}, ${shortDate(iso)}`
}

export function since(iso: string | null): { text: string; stale: boolean } {
  if (!iso) return { text: 'לא ידוע', stale: true }
  const t = iso.length <= 10 ? Date.parse(iso + 'T12:00:00') : Date.parse(iso)
  const h = (Date.now() - t) / 3600000
  const stale = h > 24
  if (iso.length <= 10) return { text: iso === todayIso() ? 'היום' : `ב-${shortDate(iso)}`, stale: h > 36 }
  if (h < 1) return { text: 'לפני פחות משעה', stale }
  if (h < 1.5) return { text: 'לפני שעה', stale }
  if (h < 2.5) return { text: 'לפני שעתיים', stale }
  if (h < 24) return { text: `לפני ${Math.round(h)} שעות`, stale }
  const d = Math.round(h / 24)
  return { text: d === 1 ? 'לפני יום' : d === 2 ? 'לפני יומיים' : `לפני ${d} ימים`, stale }
}

export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Validated categorical order (dataviz reference palette). Categories past 8 share a neutral slate;
// every category is always named in text next to its color, so identity never relies on color alone.
const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
export const catColor = (cat: string, cats: string[]) => {
  const i = cats.indexOf(cat)
  return i >= 0 && i < PALETTE.length ? PALETTE[i] : '#8a94a6'
}
