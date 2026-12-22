// Turn an Otsar Hahayal "תנועות בחשבון" Excel export into rows for the _moneyman sheet.
import { normalizeMerchant } from './model.ts'

export type BankRow = {
  date: string // YYYY-MM-DD
  amount: number
  description: string
  reference: string
  hash: string
}

function toIsoDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) {
    // Excel dates come back as UTC midnight of the local date.
    return v.toISOString().slice(0, 10)
  }
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  return null
}

const num = (v: unknown) => {
  if (v === null || v === undefined || v === '') return 0
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,₪\s]/g, ''))
  return isFinite(n) ? n : 0
}

export function parseBankSheet(rows: unknown[][]): BankRow[] {
  const headerIdx = rows.findIndex(
    (r) => r.some((c) => String(c ?? '').trim() === 'חובה') && r.some((c) => String(c ?? '').trim() === 'תיאור'),
  )
  if (headerIdx < 0) throw new Error('לא מצאתי בקובץ את עמודות "חובה" ו"תיאור". האם זה ייצוא "תנועות בחשבון" מאוצר החייל?')
  const header = rows[headerIdx].map((c) => String(c ?? '').trim())
  const col = (n: string) => header.indexOf(n)
  const c = { date: col('תאריך'), credit: col('זכות'), debit: col('חובה'), desc: col('תיאור'), ref: col('אסמכתא') }
  if (c.date < 0) throw new Error('לא מצאתי בקובץ עמודת "תאריך".')
  const out: BankRow[] = []
  const seen = new Map<string, number>()
  for (const r of rows.slice(headerIdx + 1)) {
    const date = toIsoDate(r[c.date])
    if (!date) continue
    const amount = Math.round((num(r[c.credit]) - num(r[c.debit])) * 100) / 100
    if (amount === 0) continue
    const description = String(r[c.desc] ?? '').trim().replace(/\s+/g, ' ')
    const reference = c.ref >= 0 ? String(r[c.ref] ?? '').trim() : ''
    // Identical rows in one file are separate transactions (two equal withdrawals on one day): number the 2nd and on.
    // The first keeps the plain hash, so files that were already uploaded still match.
    const base = `bank|${date}|${amount}|${reference}|${normalizeMerchant(description)}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    out.push({ date, amount, description, reference, hash: n > 1 ? `${base}#${n}` : base })
  }
  return out
}

/** Rows in the _moneyman column order. */
export function toSheetRows(rows: BankRow[], scrapedAt: string): (string | number)[][] {
  return rows.map((r) => {
    const [y, m, d] = r.date.split('-')
    return [`${d}/${m}/${y}`, r.amount, r.description, r.reference ? `אסמכתא ${r.reference}` : '', '', 'בנק', r.hash, '', scrapedAt, 'bank-upload', r.reference, 'ILS', '']
  })
}
