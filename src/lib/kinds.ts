// Which building fits a merchant in the city. The name decides first, then the category; anything else is a regular building.
export const KINDS = {
  tower: 'בניין רגיל', home: 'בניין מגורים', house: 'בית קטן', hall: 'עירייה', power: 'חברת חשמל', water: 'מגדל מים', gas: 'מכלי גז', bank: 'סניף בנק',
  super: 'סופרמרקט', grocery: 'מכולת', food: 'מסעדה', burger: 'המבורגר', cafe: 'בית קפה', pizza: 'פיצרייה', sushi: 'סושי', falafel: 'חומוס ופלאפל', ice: 'גלידרייה', bar: 'בר',
  fuel: 'תחנת דלק', parking: 'חניון', garage: 'מוסך', train: 'תחנת רכבת', taxi: 'תחנת מוניות', insure: 'ביטוח',
  screen: 'מסך ענק', music: 'רמקול', gym: 'חדר כושר', antenna: 'אנטנה', cloud: 'חוות שרתים', parcel: 'מרכז משלוחים', tech: 'חנות מחשבים', chair: 'חנות רהיטים', fashion: 'חנות בגדים',
  pharm: 'בית מרקחת', clinic: 'מרפאה', glasses: 'אופטיקה', tooth: 'רופא שיניים', cinema: 'קולנוע', court: 'מגרש', stage: 'במת הופעות', hotel: 'מלון', stadium: 'אצטדיון', lock: 'חדר בריחה', heart: 'תרומה',
} as const
export type Kind = keyof typeof KINDS
export const isKind = (k: unknown): k is Kind => typeof k === 'string' && Object.hasOwn(KINDS, k)

// "=word" matches only a whole word. Other Latin words must start a word; other Hebrew ones match anywhere,
// since Hebrew names glue prefixes and suffixes to the word. The first line that matches wins.
const NAMES: [Kind, string[]][] = [
  ['pharm', ['סופר פארם', 'סופר-פארם', 'super-pharm', 'super pharm', 'בית מרקחת', 'פארם']],
  ['glasses', ['אופטיק']],
  ['tooth', ['שיניים', 'דנטל', 'dental']],
  ['insure', ['ביטוח']],
  ['pizza', ['פיצה', 'דומינו', 'pizza']],
  ['sushi', ['סושי', 'sushi']],
  ['falafel', ['חומוס', 'פלאפל', 'שווארמה', 'שאוורמה']],
  ['ice', ['גלידה', 'גלידרי', 'גולדה', 'gelato']],
  ['cafe', ['קפה', 'ארומה', 'aroma', 'קופיקס', 'cofix', 'לנדוור', 'רולדין', 'מאפיי', 'מאפיה', 'coffee', '=cafe']],
  ['burger', ['וולט', 'wolt', 'בורגר', 'burger', 'מקדונלד', 'mcdonald', 'kfc', 'תן ביס', '10bis', 'סיבוס', 'cibus', 'uber eats', 'uber *eats', 'uber* eats', 'ubereats']],
  ['bar', ['=פאב', '=pub', '=בירה']],
  ['grocery', ['מכולת', 'am:pm', 'am pm', '=ampm', 'yango deli', 'מינימרקט', 'מיני מרקט', 'קיוסק', 'פיצוצי']],
  ['gas', ['אמישראגז', 'פזגז', 'סופרגז', '=גז']],
  ['fuel', ['=דלק', 'תחנת דלק', '=פז', 'סונול', 'דור אלון', '=yellow']],
  ['parking', ['פנגו', '=pango', 'חניון', 'חניה', 'חנייה', 'סלופארק', 'cellopark', 'parking', 'אחוזות החוף']],
  ['garage', ['מוסך', 'צמיג']],
  ['train', ['רב קו', 'רב-קו', 'רכבת', 'מוביט', 'moovit', '=אגד', 'התחבורה']],
  ['taxi', ['=גט', '=gett', 'מונית', 'מוניות', 'טקסי', '=yango', '=uber']],
  ['home', ['שכר דירה', 'שכירות', 'משכנת']],
  ['house', ['ועד בית', 'ועד הבית']],
  ['hall', ['ארנונה', 'עיריית', 'עירית ', 'מועצה']],
  ['tech', ['קיי אס פי', '=ksp', '=ivory', 'אייבורי', '=באג', '=bug', 'מחשבים', 'מחסני חשמל', 'idigital']],
  ['power', ['חברת החשמל', 'חברת חשמל', 'חברת-חשמל']],
  ['water', ['תאגיד', 'מי אביבים', 'הגיחון']],
  ['screen', ['netflix', 'נטפליקס', 'disney', 'דיסני', 'youtube', 'יוטיוב', 'prime video', '=hbo']],
  ['music', ['spotify', 'ספוטיפיי', 'apple music']],
  ['gym', ['כושר', 'holmes', 'הולמס', '=gym', 'fitness', 'פיטנס']],
  ['antenna', ['פרטנר', 'בזק', 'סלקום', 'פלאפון', 'גולן טלקום', 'hot mobile', '=הוט', 'רמי לוי תקשורת', 'רמי לוי סלולר']],
  ['chair', ['ikea', 'איקאה', 'רהיט', 'הום סנטר', 'home center']],
  ['fashion', ['shein', 'שיין', 'zara', 'זארה', 'asos', 'h&m', 'terminal x', 'טרמינל איקס', 'קסטרו', 'castro', 'רנואר', 'אופנה', 'נעליים', 'kkstore', '=nike', 'adidas']],
  ['cloud', ['google', 'גוגל', 'icloud', 'apple.com', 'microsoft', 'dropbox', 'github', 'adobe', 'openai', 'chatgpt', 'claude', 'anthropic', 'cloudflare']],
  ['cinema', ['סינמה', 'קולנוע', 'יס פלאנט', 'cinema']],
  ['court', ['פאדל', 'padel', 'טניס', 'tennis']],
  ['stadium', ['כדורגל', 'אצטדיון', 'כדורסל']],
  ['stage', ['הופעה', 'תיאטרון', 'תאטרון', 'זאפה', 'eventim']],
  ['hotel', ['בית מלון', '=מלון', 'מלונות', 'hotel', 'booking', 'airbnb']],
  ['lock', ['אסקייפ', 'escape', 'חדר בריחה', 'חדרי בריחה']],
  ['heart', ['תרומה', 'עמותה', 'עמותת', 'האגודה למען']],
  ['bank', ['=ביט', '=bit', 'paybox', 'פייבוקס', 'העברה', 'עמלה', 'ריבית', 'דמי כרטיס', 'דמי ניהול']],
]
const RULES = NAMES.map(([kind, words]): [Kind, RegExp] => [kind, new RegExp(words.map((word) => {
  const whole = word.startsWith('=')
  const w = whole ? word.slice(1) : word
  const text = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (whole) return `(?<![a-zא-ת])${text}(?![a-zא-ת])`
  return /^[a-z0-9]/.test(w) ? `(?<![a-z])${text}` : text
}).join('|'))])

const BY_CATEGORY: Record<string, Kind> = {
  'סופר ומכולת': 'super', 'אוכל בחוץ': 'food', 'קניות אונליין': 'parcel', 'בריאות': 'clinic', 'העברות': 'bank', 'עמלות': 'bank', 'ביטוחים': 'insure', 'תרומות': 'heart',
}

/** The building the name itself points to, if any. */
export function kindByName(description: string): Kind | undefined {
  const text = description.toLowerCase()
  return RULES.find(([, re]) => re.test(text))?.[0]
}

/** `claude` is what Claude chose for the merchant. If the category turned out different, Claude misread the name and the category decides. */
export function kindOf(description: string, category: string, claude?: { category: string; kind: string }): Kind {
  const byCategory = Object.hasOwn(BY_CATEGORY, category) ? BY_CATEGORY[category] : undefined
  const guess = claude && isKind(claude.kind) && claude.kind !== 'tower' && (!byCategory || claude.category === category) ? claude.kind : undefined
  return kindByName(description) ?? guess ?? byCategory ?? 'tower'
}

// How much of its plot each building fills, so that the same money looks about the same size whatever the shape.
const VOLUME: Partial<Record<Kind, number>> = { tower: 1.5, home: 2.6, hotel: 1.6, super: 0.7, bank: 0.5, clinic: 0.55, hall: 0.6, insure: 0.9, fuel: 0.4 }
export const volumeOf = (kind: Kind) => VOLUME[kind] ?? 0.45
