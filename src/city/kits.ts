// What each building of the city is made of (see src/lib/kinds.ts for which one a merchant gets).
// A kit is a list of simple parts in a 1x1 plot: x and z from -0.5 to 0.5, front towards +z. The scene scales it by the money.
import { Color, Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { Kind } from '../lib/kinds.ts'

export type Shape = 'box' | 'tow' | 'cyl' | 'tub' | 'cone' | 'dome' | 'ball' | 'hoop' | 'tyre' | 'gable' | 'text'
type Turn = [number, number, number]
type Extra = { r?: Turn; g?: number; text?: [string, number] } // rotation, glow at night, text and its background
export type Part = { shape: Shape; m: Matrix4; color: number; glow: number; from: number; text?: [string, number] }

export const GLASS = 0xffd9a0 // lit windows; the scene darkens them when there is no recent charge
const UNIT = 1000 // shekels per added detail
const W = 0xf6f1e6, DARK = 0x35414a, STEEL = 0xaab4ba, WOOD = 0xb98552, RED = 0xd2452f, GREEN = 0x3f9a5a, YEL = 0xf3bf35, BLUE = 0x2f74b5

/** Everything one building is made of. The first UNIT of money shows it, more of it adds pumps, tables, trucks. */
export function kit(kind: Kind, name: string, tint: number): Part[] {
  const parts: Part[] = []
  let M = new Matrix4(), from = 0
  const e = new Euler(), q = new Quaternion(), p = new Vector3(), s = new Vector3()
  const mat = (x: number, y: number, z: number, sx: number, sy: number, sz: number, r?: Turn) => new Matrix4().compose(p.set(x, y, z), q.setFromEuler(e.set(...(r ?? [0, 0, 0]))), s.set(sx, sy, sz))
  // y is the bottom of a part, or its centre when it is rotated. o: r = rotation, g = how much it glows at night
  const add = (shape: Shape, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, o: Extra = {}) => { parts.push({ shape, m: M.clone().multiply(mat(x, o.r ? y : y + sy / 2, z, sx, sy, sz, o.r)), color, glow: o.g ?? 0, from, text: o.text }) }
  const b = (x: number, y: number, z: number, w: number, h: number, d: number, c: number, o?: Extra) => add('box', x, y, z, w, h, d, c, o)
  const c = (x: number, y: number, z: number, r: number, h: number, col: number, o?: Extra) => add('cyl', x, y, z, r * 2, h, r * 2, col, o)
  const tub = (x: number, y: number, z: number, r: number, h: number, col: number, o?: Extra) => add('tub', x, y, z, r * 2, h, r * 2, col, o)
  const cone = (x: number, y: number, z: number, r: number, h: number, col: number, o?: Extra) => add('cone', x, y, z, r * 2, h, r * 2, col, o)
  const dome = (x: number, y: number, z: number, r: number, h: number, col: number, o?: Extra) => add('dome', x, y, z, r * 2, h * 2, r * 2, col, { ...o, r: o?.r ?? [0, 0, 0] })
  const ball = (x: number, y: number, z: number, r: number, col: number, o?: Extra) => add('ball', x, y, z, r * 2, r * 2, r * 2, col, { r: [0, 0, 0], ...o })
  const hoop = (x: number, y: number, z: number, r: number, col: number, o?: Extra) => add('hoop', x, y, z, r * 2, r * 2, r * 2, col, { r: [0, 0, 0], ...o })
  const tyre = (x: number, y: number, z: number, r: number, col: number, o?: Extra) => add('tyre', x, y, z, r * 2, r * 2, r * 2, col, { r: [0, 0, 0], ...o })
  const gable = (x: number, y: number, z: number, w: number, h: number, d: number, col: number, o?: Extra) => add('gable', x, y, z, w, h, d, col, o)
  const at = (x: number, y: number, z: number, k: number, r: Turn, fn: () => void) => { const keep = M; M = M.clone().multiply(mat(x, y, z, k, k, k, r)); fn(); M = keep }
  const after = (n: number, fn: () => void) => { const keep = from; from = n * UNIT; fn(); from = keep } // appears once that much was spent
  const sign = (x: number, y: number, z: number, w: number, text = name, bg = DARK) => {
    const h = w * (text.length < 2 ? 1 : .25)
    b(x, y, z - .012, w + .03, h + .03, .02, bg)
    add('text', x, y + h / 2 + .015, z + .002, w, h, 1, 0xffffff, { r: [0, 0, 0], g: .8, text: [text, bg] })
  }
  const car = (x: number, z: number, col: number, ry = 0, k = 1) => at(x, 0, z, k, [0, ry, 0], () => { b(0, .02, 0, .1, .045, .2, col); b(0, .065, -.01, .085, .04, .11, 0x2b3a44); b(0, .03, .1, .08, .02, .006, GLASS, { g: 1 }) })
  const truck = (x: number, z: number, col: number) => { b(x, .03, z - .04, .11, .14, .2, W); b(x, .03, z + .1, .1, .1, .07, col); b(x, .04, z - .04, .114, .03, .16, col) }
  const seat = (x: number, z: number, col: number) => { c(x, 0, z, .045, .05, W); c(x, .05, z, .008, .1, DARK); cone(x, .13, z, .085, .05, col) }
  const seats = (col: number) => [[-.38, .36], [.38, .36], [-.14, .42], [.14, .42], [-.44, .14], [.44, .14]].forEach(([x, z], i) => after(i, () => seat(x, z, i % 2 ? W : col)))
  /** A street shop: glass front, striped awning, name over the door. Returns the height of its roof. */
  const shop = (wall: number, awn: number, { w = .84, floors = 1, table = true, board = DARK } = {}) => {
    const f = .16, d = .54, z = -.16, h = .3 + (floors - 1) * .2
    b(0, 0, z, w, h, d, wall)
    b(0, h, z, w + .04, .03, d + .04, W)
    b(-w * .2, .03, z + d / 2, w * .5, f, .012, GLASS, { g: .9 }); b(w * .3, 0, z + d / 2, w * .2, f + .02, .014, 0x6b4a33); b(w * .3, .04, z + d / 2 + .004, w * .13, f * .75, .014, GLASS, { g: .7 })
    for (const side of [-1, 1]) for (const zz of [-.12, .12]) b(side * w / 2, .06, z + zz, .012, .12, .14, GLASS, { g: .7 })
    for (let n = 1; n < floors; n++) for (let k = -1.5; k < 2; k++) { b(k * w * .22, .16 + n * .2, z + d / 2, w * .13, .1, .012, GLASS, { g: .8 }); b(k * w * .22, .16 + n * .2, z - d / 2, w * .13, .1, .012, GLASS, { g: .6 }) }
    for (let k = 0; k < 6; k++) b((k - 2.5) * w / 6, f + .035, z + d / 2 + .055, w / 6, .015, .13, k % 2 ? W : awn, { r: [.45, 0, 0] })
    sign(0, h - .09, z + d / 2 + .03, Math.min(.5, w * .6), name, board)
    if (table) seats(awn)
    return h + .03
  }
  const top = (y: number, k: number, fn: () => void, r: Turn = [0, 0, 0], z = -.16) => at(0, y, z, k, r, fn)
  const cross = (col: number, k = 1) => { b(0, 0, 0, .3 * k, .9 * k, .2, col, { g: 1 }); b(0, .3 * k, 0, .9 * k, .3 * k, .19, col, { g: 1 }) }
  const palm = (x: number, z: number, k = 1) => at(x, 0, z, k, [0, 0, 0], () => { c(0, 0, 0, .012, .2, 0x8a6a45); for (let i = 0; i < 6; i++) b(Math.cos(i) * .05, .2, Math.sin(i) * .05, .12, .01, .03, GREEN, { r: [0, -i, -.35] }) })
  const tree = (x: number, z: number, k = 1) => { c(x, 0, z, .015 * k, .08 * k, 0x7a5a3c); ball(x, .13 * k, z, .075 * k, 0x5d9550) }

  const K: Record<Kind, () => void> = {
    tower() {
      add('tow', 0, 0, 0, .78, 1.9, .78, tint); b(0, 0, 0, .86, .2, .86, new Color(tint).multiplyScalar(.7).getHex()); b(0, .04, 0, .87, .09, .87, GLASS, { g: .8 })
      b(-.2, 1.9, .15, .2, .1, .2, STEEL); c(.18, 1.9, -.15, .1, .16, W)
    },
    home() {
      add('tow', 0, 0, 0, .74, 3.7, .74, 0xe9dcc3)
      for (let i = 0; i < 12; i++) for (const s of [-1, 1]) { b(s * .2, .36 + i * .27, .4, .26, .05, .1, W); b(s * .4, .36 + i * .27, s * .12, .1, .05, .26, W) }
      b(0, 0, 0, .82, .2, .82, 0xb79a74); b(0, 0, .42, .2, .15, .02, GLASS, { g: 1 }); b(0, .17, .44, .3, .02, .12, DARK)
      b(0, 3.7, 0, .8, .05, .8, W); for (const s of [-1, 1]) { c(s * .2, 3.86, 0, .06, .2, W, { r: [0, 0, 1.57] }); b(s * .2, 3.8, .14, .2, .015, .16, 0x24394a, { r: [.6, 0, 0] }) }
      tree(-.42, .44); tree(.42, .44)
    },
    house() {
      b(0, 0, -.05, .66, .34, .54, 0xf0dfc0); gable(0, .34, -.05, .78, .3, .64, 0xb9553c); b(.2, .42, -.18, .09, .28, .09, 0x9c5a44)
      b(0, 0, .225, .13, .2, .012, 0x7a5236); for (const s of [-1, 1]) { b(s * .21, .11, .225, .13, .12, .012, GLASS, { g: 1 }); b(s * .335, .11, -.05, .012, .12, .2, GLASS, { g: .8 }) }
      ball(0, .47, .275, .045, GLASS, { g: 1 }); for (let i = -4; i < 5; i++) if (i) b(i * .1, 0, .42, .03, .09, .015, W); tree(-.38, .3, 1.2); tree(.4, -.35, 1.4)
    },
    hall() {
      b(0, 0, 0, .96, .06, .8, 0xd9cdb4); b(0, .06, -.05, .88, .36, .56, 0xefe3cb); b(0, .42, -.05, .92, .04, .6, 0xc9b48c)
      for (let i = -3; i < 4; i++) if (i) { b(i * .12, .12, .235, .06, .2, .012, GLASS, { g: .9 }) } b(0, .06, .235, .11, .22, .014, 0x6b4a33)
      b(0, .42, -.05, .26, .5, .26, 0xefe3cb); c(0, .78, .085, .09, .02, W, { r: [1.57, 0, 0], g: .8 }); b(0, .8, .1, .012, .06, .005, DARK); b(.02, .775, .1, .045, .012, .005, DARK)
      dome(0, .92, -.05, .15, .16, 0x4d8f86); c(0, 1.08, -.05, .008, .22, DARK); b(.07, 1.22, -.05, .13, .08, .006, BLUE); sign(0, .3, .25, .46)
    },
    power() {
      b(-.25, 0, .2, .4, .22, .36, 0xd8d2c4); b(-.25, .06, .385, .28, .08, .012, GLASS, { g: 1 }); sign(-.25, .24, .3, .4)
      for (const [x, z, h] of [[.2, -.2, 1.5], [-.28, -.32, 1.1]]) at(x, 0, z, h, [0, .3, 0], () => {
        for (const a of [-1, 1]) for (const d of [-1, 1]) b(a * .07, .43, d * .07, .018, .88, .018, STEEL, { r: [d * -.13, 0, a * .13] })
        for (const [y, w] of [[.18, .24], [.4, .17], [.6, .11]]) { b(0, y, 0, w, .015, w, STEEL) }
        for (const y of [.66, .8]) { b(0, y, 0, .5, .022, .025, STEEL); for (const a of [-1, 1]) c(a * .22, y - .08, 0, .016, .08, 0x6b4a33) } cone(0, .86, 0, .04, .12, STEEL)
      })
      at(.26, .1, .3, .42, [0, .2, 0], () => { b(.06, .62, 0, .16, .62, .08, YEL, { r: [0, 0, -.42], g: 1 }); b(0, .42, 0, .5, .12, .08, YEL, { r: [0, 0, .12], g: 1 }); b(-.06, .2, 0, .15, .55, .08, YEL, { r: [0, 0, -.42], g: 1 }) })
    },
    water() {
      for (let i = 0; i < 6; i++) c(Math.cos(i * 1.047) * .26, .3, Math.sin(i * 1.047) * .26, .022, .62, W, { r: [0, 0, 0] }); c(0, 0, 0, .05, .6, STEEL)
      c(0, .6, 0, .38, .34, 0x4b9fc4); c(0, .72, 0, .385, .07, W); cone(0, .94, 0, .4, .18, 0x35708c); hoop(0, .62, 0, .41, W, { r: [1.57, 0, 0] }); b(0, 0, .3, .3, .16, .2, 0xd8d2c4); b(0, .05, .405, .16, .07, .01, GLASS, { g: 1 })
      sign(0, .74, .4, .44, name, BLUE)
    },
    gas() {
      for (const x of [-.27, .27]) { ball(x, .34, -.1, .24, W); hoop(x, .34, -.1, .245, 0xd58a2b, { r: [1.57, 0, 0] }); for (const s of [-1, 1]) c(x + s * .14, 0, -.1, .02, .24, STEEL) }
      b(0, .56, -.1, .5, .025, .06, STEEL); b(0, 0, .3, .5, .2, .2, 0xd8d2c4); b(-.1, .05, .402, .2, .08, .01, GLASS, { g: 1 }); sign(0, .21, .32, .44, name, 0xb5642a)
    },
    bank() {
      for (let i = 0; i < 3; i++) b(0, i * .035, .02, 1 - i * .06, .035, .86 - i * .06, 0xd9d2c2)
      b(0, .1, -.08, .78, .46, .5, 0xe8e0cf); b(0, .1, .175, .16, .26, .012, 0x5b4632); for (const s of [-1, 1]) b(s * .24, .18, .175, .13, .2, .012, GLASS, { g: 1 })
      for (let i = 0; i < 6; i++) { const x = -.36 + i * .144; c(x, .1, .27, .034, .44, W); b(x, .53, .27, .09, .03, .09, W) }
      b(0, .56, .04, .92, .07, .66, W); gable(0, .63, .04, .94, .22, .68, 0xd9cdb4); c(0, .7, .385, .06, .02, YEL, { r: [1.57, 0, 0], g: .8 }); sign(0, .565, .378, .5, name, 0x23435c)
      top(.8, .42, () => { c(0, .42, 0, .42, .1, 0xf0b52e, { r: [1.57, 0, 0], g: .4 }); add('text', 0, .42, .056, .56, .56, 1, 0xffffff, { r: [0, 0, 0], g: .5, text: ['₪', 0xf0b52e] }); add('text', 0, .42, -.056, .56, .56, 1, 0xffffff, { r: [0, 3.1416, 0], g: .5, text: ['₪', 0xf0b52e] }) }, [0, 0, 0], 0)
    },
    super() {
      b(0, 0, -.14, .98, .28, .62, 0xf0eadc); b(0, .28, -.14, 1, .035, .64, tint); b(0, .19, .175, .98, .055, .02, tint)
      for (let i = 0; i < 6; i++) b(-.4 + i * .16, .03, .175, .13, .13, .012, GLASS, { g: 1 }); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) b(s * .49, .1, -.32 + i * .18, .012, .09, .12, GLASS, { g: .7 })
      sign(-.2, .33, .15, .5, name, new Color(tint).multiplyScalar(.55).getHex())
      top(.31, .6, () => cartTop(), [0, .5, 0], -.2)
      for (let i = 0; i < 5; i++) after(i * 2, () => car(-.4 + i * .2, .36, [RED, W, BLUE, DARK, YEL][i], 0, .8))
    },
    grocery() {
      const y = shop(0xe9d3a4, GREEN, { w: .8, table: false }); [[RED, -.3], [0xf08c2b, -.17], [0x7fb043, -.04], [YEL, .09]].forEach(([col, x], i) => after(i * .6, () => { b(x, .03, .22, .11, .05, .13, WOOD, { r: [.3, 0, 0] }); for (const a of [-1, 1]) for (const d of [-1, 0, 1]) ball(x + a * .025, .075 - d * .012, .22 + d * .036, .025, col) }))
      top(y, .55, () => { b(0, 0, 0, .7, .4, .5, WOOD); for (const [x, z, col] of [[-.2, .1, RED], [.05, .12, 0xf08c2b], [.22, -.05, 0x7fb043], [-.05, -.1, YEL], [-.25, -.12, 0x7fb043]]) ball(x, .45, z, .14, col); cone(.02, .5, 0, .06, .4, 0xf08c2b, {}) })
    },
    food() { const y = shop(0xc9785a, RED, { floors: 2 }); top(y, .62, () => { c(0, 0, 0, .56, .05, W); dome(0, .05, 0, .44, .42, 0xd7dde0); ball(0, .5, 0, .06, YEL); }) },
    burger() {
      const y = shop(0xe4c9a0, 0x2fa3c7, { floors: 2 })
      top(y, .66, () => { c(0, 0, 0, .46, .15, 0xd9964a); c(0, .15, 0, .54, .05, 0x6fae44); c(0, .2, 0, .49, .13, 0x6a3c26); b(0, .33, 0, .78, .03, .78, YEL); c(0, .36, 0, .47, .05, RED); dome(0, .41, 0, .5, .34, 0xdf9d4e); for (let i = 0; i < 9; i++) ball(Math.cos(i * 2.4) * .06 * i * .55, .73 - i * i * .0016, Math.sin(i * 2.4) * .06 * i * .55, .022, W) })
    },
    cafe() { const y = shop(0xd8b890, 0x7a4b30); top(y, .68, () => { c(0, 0, 0, .54, .05, W); tub(0, .05, 0, .36, .55, W, { g: .12 }); c(0, .57, 0, .32, .04, 0x5a3420); c(0, .605, 0, .12, .012, 0xe9cfa8); add('tyre', .42, .36, 0, .34, .34, .3, W, { r: [0, 0, 0] }); c(0, .22, 0, .325, .12, 0x7a4b30) }) },
    pizza() {
      const y = shop(0xe6d2ae, GREEN); top(y, .8, () => { at(0, .46, 0, 1, [1.05, 0, 0], () => { c(0, 0, 0, .5, .08, 0xd9964a); c(0, .05, 0, .43, .05, 0xf6c74a, { g: .25 }); for (const [x, z] of [[0, 0], [.22, .1], [-.2, .16], [.08, -.26], [-.24, -.14], [.05, .28], [.28, -.14]]) c(x, .095, z, .07, .02, 0xc23b28); for (let i = 0; i < 3; i++) b(0, .1, 0, .88, .01, .014, 0xb8752f, { r: [0, i * 1.047, 0] }) }); c(0, 0, -.12, .03, .4, DARK) })
    },
    sushi() {
      const y = shop(0x3b3f45, RED); const roll = (x: number, z: number, col: number) => { c(x, 0, z, .24, .32, 0x1d2b28); c(x, 0, z, .205, .335, W); c(x, 0, z, .1, .35, col) }
      top(y, .75, () => { b(0, 0, 0, 1, .07, .62, WOOD); at(0, .07, 0, 1, [0, 0, 0], () => { roll(-.27, .02, 0xf2875a); roll(.27, .02, 0x7fb043) }); for (const s of [0, .07]) b(0, .46, -.02 + s, 1.05, .025, .025, 0xc9482f, { r: [0, .1, .12] }) })
    },
    falafel() { const y = shop(0xe9d6b2, 0xd58a2b); top(y, .72, () => { tub(0, 0, 0, .5, .32, 0x3f7f9b); c(0, .28, 0, .45, .05, 0xecd9a6); for (let i = 0; i < 6; i++) ball(Math.cos(i * 1.05) * .22, .38, Math.sin(i * 1.05) * .22, .12, 0xa8672f); ball(0, .46, 0, .13, 0xa8672f); b(.1, .5, -.2, .4, .05, .3, 0xe7c48b, { r: [0, .4, .7] }) }) },
    ice() { const y = shop(0xf6cdd3, 0xe58ba0); top(y, .72, () => { cone(0, .4, 0, .27, .8, 0xd99a55, { r: [Math.PI, 0, 0] }); ball(-.13, .9, 0, .2, 0xf3a7b8); ball(.14, .9, .02, .2, 0xf8ebcf); ball(0, 1.13, 0, .2, 0x8a5236); ball(0, 1.35, 0, .06, RED) }) },
    bar() { const y = shop(0x5d3b33, 0xe2a93b, { floors: 1 }); top(y, .75, () => { c(0, 0, 0, .33, .72, 0xf0a92c, { g: .6 }); c(0, .02, 0, .34, .06, W); for (let i = 0; i < 6; i++) ball(Math.cos(i * 1.05) * .2, .78, Math.sin(i * 1.05) * .2, .15, W); ball(0, .84, 0, .17, W); add('tyre', .4, .38, 0, .42, .42, .32, 0xf3dfb0, { r: [0, 0, 0] }) }) },
    fuel() {
      b(0, .56, .1, 1, .09, .66, W); b(0, .575, .1, 1.015, .035, .675, tint, { g: .5 }); b(0, .545, .1, .86, .015, .5, GLASS, { g: 1 }); for (const x of [-.36, .36]) for (const z of [-.1, .3]) c(x, 0, z, .025, .56, STEEL)
      const pump = (x: number, z: number) => { b(x, 0, z, .1, .02, .2, 0xd9d2c2); b(x, .02, z, .065, .2, .1, RED); b(x, .14, z, .07, .055, .075, 0xdff3ff, { g: .8 }); b(x, .22, z, .075, .02, .11, W); c(x + .045, .08, z, .006, .1, DARK) }
      ;[[-.18, .3], [.18, .3], [-.18, .02], [.18, .02], [0, .3], [0, .02]].forEach(([x, z], i) => after(i * 1.2, () => pump(x, z)))
      after(1, () => car(-.29, .3, BLUE)); after(3, () => car(.29, .04, W)); after(5, () => car(.29, .31, YEL))
      b(0, 0, -.36, .8, .3, .26, 0xf0eadc); b(0, .05, -.225, .6, .15, .012, GLASS, { g: 1 }); b(0, .3, -.36, .84, .03, .3, tint); b(.46, 0, .47, .05, .85, .05, STEEL); at(.46, .62, .47, 1, [0, 0, 0], () => { sign(0, .06, .03, .24); b(0, -.12, 0, .24, .16, .03, DARK); for (const y of [-.1, -.04]) b(0, y, .018, .16, .03, .005, YEL, { g: 1 }) })
    },
    parking() {
      for (let n = 0; n < 4; n++) after(n * .35, () => { b(0, n * .2, 0, .94, .035, .8, 0xc8c4ba); b(0, n * .2 + .035, .39, .94, .05, .015, W); b(.465, n * .2 + .035, 0, .015, .05, .8, W); for (let i = 0; i < 4; i++) if ((i + n) % 4) at(-.33 + i * .21, n * .2 + .035, .24, .8, [0, 0, 0], () => car(0, 0, [RED, W, BLUE, YEL][(i + n * 2) % 4])); if (n) for (const x of [-.42, 0, .42]) for (const z of [-.34, .34]) b(x, (n - 1) * .2, z, .04, .2, .04, STEEL) })
      b(-.34, 0, -.3, .2, 1, .2, 0xc8c4ba); top(1, .5, () => { b(0, 0, 0, .74, .74, .1, BLUE); add('text', 0, .37, .056, .66, .66, 1, 0xffffff, { r: [0, 0, 0], g: 1, text: ['P', BLUE] }); add('text', 0, .37, -.056, .66, .66, 1, 0xffffff, { r: [0, Math.PI, 0], g: 1, text: ['P', BLUE] }) }, [0, 0, 0], -.3)
    },
    garage() {
      b(0, 0, -.14, .94, .36, .6, 0x9aa7ae); b(0, .36, -.14, .98, .035, .64, 0x3f5a68); for (const x of [-.24, .24]) { b(x, 0, .165, .36, .25, .012, 0x2a3238); b(x, .2, .172, .36, .07, .012, W); b(x, .16, .17, .3, .02, .012, GLASS, { g: 1 }) } car(-.24, .22, RED); after(1, () => car(.24, .34, BLUE))
      sign(0, .3, .19, .4, name, 0x3f5a68); top(.4, .72, () => { tyre(0, .45, 0, .42, 0x22282c); c(0, .45, 0, .22, .1, STEEL, { r: [1.57, 0, 0] }); for (let i = 0; i < 5; i++) c(Math.cos(i * 1.257) * .13, .45 + Math.sin(i * 1.257) * .13, 0, .03, .13, DARK, { r: [1.57, 0, 0] }) }, [0, .35, 0])
    },
    train() {
      b(0, 0, -.22, 1, .07, .36, 0xd2cab8); for (const x of [-.38, 0, .38]) c(x, .07, -.3, .02, .32, STEEL); b(0, .39, -.26, 1, .03, .42, 0x3f7f9b); sign(0, .42, -.08, .4, name, BLUE)
      b(0, 0, .16, 1, .015, .3, 0x6f675c); for (const z of [.09, .23]) b(0, .015, z, 1, .012, .015, STEEL)
      for (const x of [-.25, .25]) { b(x, .05, .16, .47, .2, .2, W); b(x, .06, .16, .475, .05, .21, RED); b(x, .14, .16, .4, .06, .212, GLASS, { g: 1 }); c(x, .25, .16, .03, .02, DARK) } b(.49, .05, .16, .04, .15, .18, 0x2b3a44)
    },
    taxi() {
      b(0, 0, -.28, .8, .26, .34, 0xf0eadc); b(0, .05, -.105, .6, .12, .012, GLASS, { g: 1 }); b(0, .26, -.28, .84, .03, .38, DARK); for (const [x, i] of [[-.32, 0], [0, 1], [.32, 2]]) after(i * .4, () => { car(x, .2, YEL, 0, 1.3); b(x, .13, .19, .06, .03, .03, W, { g: 1 }) })
      top(.29, 2.6, () => { car(0, 0, YEL, 1.57); b(0, .105, 0, .06, .035, .035, W, { g: 1 }); for (const x of [-.06, .06]) for (const z of [-.05, .05]) c(x, .02, z, .022, .015, 0x22282c, { r: [1.57, 0, 0] }) }, [0, 0, 0], -.28)
    },
    insure() { add('tow', 0, 0, -.1, .66, .7, .6, 0xb7c7d2); sign(0, .06, .22, .46); top(.7, .95, () => { c(0, 0, 0, .025, .75, WOOD); add('hoop', .08, .03, 0, .16, .16, .16, WOOD, { r: [0, 0, 0] }); add('dome', 0, .42, 0, 1.1, .84, 1.1, RED, { r: [0, 0, 0] }); hoop(0, .42, 0, .54, W, { r: [1.57, 0, 0] }); ball(0, .86, 0, .04, W) }, [0, 0, .12], -.1) },
    screen() {
      for (const s of [-1, 1]) b(s * .3, 0, -.2, .05, .4, .05, STEEL); b(0, .3, -.2, 1, .62, .06, DARK); b(0, .335, -.165, .93, .55, .012, 0x9d1f26, { g: 1.1 }); at(0, .61, -.152, 1, [0, 0, 0], () => add('cone', .02, 0, 0, .3, .28, .03, W, { r: [0, 0, -1.57], g: 1.1 })); sign(0, .93, -.17, .5)
      ;[-.3, 0, .3, -.15, .15].forEach((x, i) => after(i * .12, () => car(x, i < 3 ? .1 : .36, [RED, W, BLUE, YEL, DARK][i], Math.PI, .9)))
    },
    music() {
      b(0, 0, 0, .6, 1.05, .5, 0x23292d); b(0, .02, .25, .54, 1.01, .012, 0x39434a); for (const [y, r] of [[.32, .22], [.77, .14]]) { c(0, y, .262, r, .03, 0x14181b, { r: [1.57, 0, 0] }); hoop(0, y, .27, r, GREEN, { g: 1 }); ball(0, y, .262, r * .4, STEEL) }
      sign(0, 1.06, .1, .5, name, 0x1f6f3f)
      at(.38, .02, .3, .5, [0, -.2, 0], () => { ball(0, .1, 0, .12, GREEN, { g: .8 }); b(.1, .1, 0, .04, .5, .04, GREEN, { g: .8 }); b(.19, .5, 0, .2, .08, .04, GREEN, { g: .8, r: [0, 0, -.5] }) })
    },
    gym() {
      b(0, 0, -.1, .9, .44, .66, 0x33424c); b(0, .05, .235, .82, .3, .012, 0xffe2b0, { g: 1 }); for (const s of [-1, 1]) b(s * .452, .08, -.1, .012, .28, .5, 0xffe2b0, { g: .9 }); for (let i = -2; i < 3; i++) b(i * .17, .05, .242, .015, .3, .012, 0x33424c); b(0, .44, -.1, .94, .03, .7, tint); sign(0, .37, .25, .44)
      top(.47, .95, () => { c(0, .3, 0, .035, .8, STEEL, { r: [0, 0, 1.57] }); for (const s of [-1, 1]) { c(s * .33, .3, 0, .28, .09, 0x22282c, { r: [0, 0, 1.57] }); c(s * .42, .3, 0, .2, .08, RED, { r: [0, 0, 1.57] }) } }, [0, .3, 0], -.1)
    },
    antenna() {
      b(-.1, 0, .1, .56, .24, .44, 0xd8d2c4); b(-.1, .06, .325, .4, .1, .012, GLASS, { g: 1 }); sign(-.1, .25, .24, .42); for (let i = 0; i < 6; i++) add('cyl', .2, i * .24, -.22, .12 - i * .014, .24, .12 - i * .014, i % 2 ? W : RED); c(.2, 1.44, -.22, .008, .24, DARK)
      for (const [y, a] of [[.9, .3], [1.12, -.7], [1.28, 1.2]]) at(.2, y, -.22, 1, [0, a, 0], () => { add('dome', 0, 0, .15, .24, .12, .24, W, { r: [-1.57, 0, 0] }); c(0, 0, .16, .01, .1, DARK, { r: [1.57, 0, 0] }) }); for (const r of [.1, .17]) hoop(.2, 1.68, -.22, r, tint, { g: .7, r: [1.57, 0, 0] })
    },
    cloud() {
      for (let i = 0; i < 4; i++) { const x = -.36 + i * .24; b(x, 0, 0, .18, .55, .7, 0x2b3740); for (let k = 0; k < 6; k++) { b(x, .06 + k * .08, .352, .14, .035, .01, 0x46555f); b(x + .045, .068 + k * .08, .358, .02, .016, .01, (i + k) % 3 ? 0x5fe08a : 0x64b8ff, { g: 1.4 }) } }
      at(0, .8, 0, 1, [0, 0, 0], () => { ball(0, .1, 0, .24, W, { g: .15 }); ball(-.25, .02, 0, .17, W, { g: .15 }); ball(.26, .03, 0, .18, W, { g: .15 }); ball(.1, .02, .12, .17, W, { g: .15 }); ball(-.1, 0, .1, .16, W, { g: .15 }) }); sign(0, .56, .33, .5)
    },
    parcel() {
      b(0, 0, -.16, .96, .34, .6, 0xc9d2d6); b(0, .34, -.16, .99, .03, .63, tint); for (const x of [-.3, 0, .3]) { b(x, .02, .145, .2, .2, .012, DARK); b(x, .16, .15, .2, .06, .012, GLASS, { g: 1 }) } sign(0, .25, .16, .4)
      ;[-.3, 0, .3].forEach((x, i) => after(i * 1.1, () => truck(x, .32, tint))); top(.37, .68, () => { b(0, 0, 0, .76, .58, .6, 0xc98f55); b(0, .001, 0, .13, .585, .605, 0xe9c793); b(.24, .32, .302, .2, .14, .01, W); b(-.25, .06, .302, .1, .16, .01, 0x8a5c33) }, [0, .35, 0])
    },
    tech() { const y = shop(0xb8c4cb, 0x2f5f8f, { table: false }); after(1, () => car(-.25, .36, RED)); after(3, () => car(.2, .36, W)); top(y, .8, () => { b(0, .04, .1, .9, .05, .56, STEEL); b(0, .09, .12, .76, .012, .3, DARK); at(0, .08, -.17, 1, [-.25, 0, 0], () => { b(0, 0, 0, .9, .6, .04, STEEL); b(0, .04, .022, .82, .52, .012, 0x4fb3e8, { g: 1.1 }); b(-.18, .3, .03, .3, .05, .01, W, { g: 1 }); b(-.1, .2, .03, .46, .04, .01, W, { g: 1 }) }) }, [0, .15, 0]) },
    chair() {
      b(0, 0, -.12, .98, .42, .7, 0x2460a8); sign(0, .17, .245, .62, name, 0xe3b01e); b(0, .02, .235, .24, .13, .012, GLASS, { g: 1 }); for (const s of [-1, 1]) b(s * .492, .18, -.12, .012, .08, .5, YEL, { g: .4 }); after(1, () => car(-.32, .38, W)); after(2, () => car(.32, .38, RED))
      top(.42, .85, () => { for (const x of [-.24, .24]) { b(x, 0, .22, .06, .36, .06, YEL); b(x, 0, -.22, .06, .92, .06, YEL) } b(0, .34, 0, .58, .07, .54, YEL); for (const y of [.55, .74]) b(0, y, -.22, .5, .1, .04, YEL) }, [0, .4, 0], -.12)
    },
    fashion() { const y = shop(0xf1dfe4, 0x2b2f36, { table: false }); top(y, .74, () => { b(0, 0, 0, .66, .7, .34, 0xe8698d, { g: .2 }); for (const z of [-.12, .12]) hoop(0, .7, z, .16, W); add('text', 0, .34, .176, .4, .4, 1, 0xffffff, { r: [0, 0, 0], g: .6, text: ['♥', 0xe8698d] }) }, [0, .3, 0]) },
    pharm() { const y = shop(W, GREEN, { floors: 1, table: false, board: 0x2c7a4b }); after(1, () => car(-.2, .36, W)); top(y, .72, () => cross(0x35b36a)) },
    clinic() {
      b(-.12, 0, -.12, .6, .8, .5, W); b(.28, 0, 0, .4, .42, .66, 0xe4ebec); for (let n = 0; n < 4; n++) for (let i = 0; i < 4; i++) b(-.33 + i * .14, .12 + n * .17, .135, .09, .08, .012, GLASS, { g: (n + i) % 3 ? 1 : .2 }); for (let i = 0; i < 3; i++) b(.16 + i * .12, .2, .335, .08, .1, .012, GLASS, { g: 1 })
      b(.28, 0, .336, .16, .14, .014, 0x3f7f9b, { g: .5 }); c(.28, .42, 0, .17, .02, 0x4d6470); add('text', .28, .445, 0, .22, .22, 1, 0xffffff, { r: [-1.57, 0, 0], g: .6, text: ['H', 0x4d6470] }); sign(-.12, .7, .15, .44, name, BLUE); top(.8, .5, () => cross(0x2f8fc7), [0, 0, 0], -.12); b(.36, .03, .43, .2, .1, .09, W); b(.36, .07, .43, .205, .025, .095, RED)
    },
    glasses() { const y = shop(0xdfe6e4, 0x2f6d8c, { table: false }); top(y, .8, () => { for (const s of [-1, 1]) { at(s * .29, .3, .1, 1, [0, 0, 0], () => { add('tyre', 0, 0, 0, .52, .52, .4, 0x1f2a30, { r: [0, 0, 0] }); c(0, 0, 0, .2, .03, 0x9fdcf0, { r: [1.57, 0, 0], g: .5 }) }); b(s * .54, .34, -.12, .045, .05, .5, 0x1f2a30) } b(0, .34, .1, .14, .05, .06, 0x1f2a30) }) },
    tooth() { const y = shop(0xe3eef0, 0x5fb3c4, { table: false }); top(y, .78, () => { add('ball', 0, .55, 0, .74, .56, .6, W, { r: [0, 0, 0], g: .25 }); for (const s of [-1, 1]) { ball(s * .17, .68, 0, .2, W, { g: .25 }); cone(s * .19, .26, 0, .16, .6, W, { r: [Math.PI, 0, s * -.12], g: .25 }) } }) },
    cinema() {
      b(0, 0, -.14, .94, .56, .66, 0x7d2f3a); b(0, .56, -.14, .97, .03, .69, 0x4a1c24); b(0, .19, .26, .9, .12, .16, W); for (let i = 0; i < 9; i++) for (const y of [.195, .295]) ball(-.4 + i * .1, y + .005, .342, .014, 0xffd27a, { g: 1.6 }); add('text', 0, .25, .343, .4, .1, 1, 0xffffff, { r: [0, 0, 0], g: 1, text: [name, 0x7d2f3a] })
      b(0, 0, .195, .6, .16, .012, GLASS, { g: 1 }); b(0, .33, .195, .66, .2, .012, 0xbfe0ff, { g: .9 }); top(.59, .72, () => { tub(0, 0, 0, .34, .6, RED); for (let i = 0; i < 8; i++) b(Math.cos(i * .785) * .285, .31, Math.sin(i * .785) * .285, .1, .59, .02, W, { r: [Math.sin(i * .785) * .16, 1.57 - i * .785, -Math.cos(i * .785) * .16] }); for (let i = 0; i < 9; i++) ball(Math.cos(i * .8) * (i ? .22 : 0), .66 + (i % 3) * .06, Math.sin(i * .8) * (i ? .22 : 0), .13, 0xfbeec2, { g: .2 }) })
    },
    court() {
      b(0, 0, 0, .98, .03, .64, 0x3c7a4c); b(0, .03, 0, .86, .008, .5, 0x2f74b5); for (const x of [-.43, 0, .43]) b(x, .038, 0, .012, .004, .5, W); b(0, .038, 0, .86, .004, .012, W); for (const z of [-.25, .25]) b(0, .038, z, .86, .004, .012, W); b(0, .038, 0, .02, .11, .52, W)
      for (const x of [-.46, .46]) { b(x, .03, 0, .015, .3, .56, 0xaee0ea, { g: .12 }); for (const z of [-.28, .28]) { b(x, .03, z, .02, .75, .02, STEEL); b(x, .76, z, .1, .05, .05, 0xfff3cf, { g: 1.6 }) } } for (const [x, z, col] of [[-.25, .08, RED], [.26, -.08, W], [-.3, -.12, YEL], [.2, .13, BLUE]]) { c(x, .04, z, .018, .09, col); ball(x, .15, z, .02, 0xd9a878) }
      at(.2, .1, .42, .55, [0, -.3, 0], () => { add('tyre', 0, .55, 0, .6, .72, .3, RED, { r: [0, 0, 0] }); c(0, .55, 0, .24, .04, 0xeef2f0, { r: [1.57, 0, 0] }); b(0, 0, 0, .07, .26, .05, DARK); ball(.34, .2, .06, .1, 0xd9f24b, { g: .7 }) }); sign(-.28, .02, .42, .36)
    },
    stage() {
      b(0, 0, -.05, .96, .12, .6, 0x2b2f36); b(0, .12, -.33, .9, .5, .03, 0x4a2f6e, { g: .8 }); for (const s of [-1, 1]) { b(s * .46, .12, .2, .04, .62, .04, STEEL); b(s * .46, .12, -.32, .04, .62, .04, STEEL); b(s * .37, .12, .1, .13, .34, .13, 0x14181b); ball(s * .37, .36, .17, .04, STEEL) } b(0, .72, -.05, 1, .05, .62, 0x1c2024)
      ;[RED, YEL, 0x4fd1ff, 0xff6fd0, 0x7cff9a].forEach((col, i) => { const x = -.32 + i * .16; c(x, .68, .2, .03, .05, DARK); ball(x, .67, .2, .028, col, { g: 2 }) }); c(0, .12, .05, .02, .15, WOOD); ball(0, .31, .05, .035, 0xd9a878); b(.17, .12, -.12, .12, .1, .1, RED); for (let i = 0; i < 14; i++) { const x = -.42 + (i % 7) * .14, z = .34 + (i > 6 ? .09 : 0); c(x, 0, z, .025, .08, [BLUE, YEL, W, GREEN][i % 4]); ball(x, .1, z, .023, 0xd9a878) } sign(0, .62, .275, .44, name, 0x5b3a8a)
    },
    hotel() {
      add('tow', -.12, 0, -.2, .6, 1.6, .46, 0xf2e6d2); b(-.12, 1.6, -.2, .64, .04, .5, W); for (let i = 0; i < 6; i++) b(-.12, .34 + i * .22, .05, .6, .02, .07, W); b(-.12, 0, .05, .5, .14, .1, GLASS, { g: 1 }); sign(-.12, 1.66, -.05, .56, name, 0x23435c)
      b(.22, 0, .32, .5, .02, .3, 0xe4d3ae); b(.22, .02, .32, .4, .012, .2, 0x46b7d9, { g: .5 }); palm(-.3, .36, 1.6); palm(.42, .02, 1.8); palm(-.08, .4, 1.3); for (const x of [.1, .3]) { c(x, .02, .45, .005, .1, W); cone(x, .11, .45, .05, .035, RED) }
    },
    stadium() {
      b(0, 0, 0, .98, .02, .84, 0xc9c0b0); b(0, .02, 0, .56, .012, .4, 0x55a848); for (let i = 0; i < 3; i++) b(-.187 + i * .187, .032, 0, .09, .002, .4, 0x6fbe5c); hoop(0, .035, 0, .06, W, { r: [1.57, 0, 0] }); b(0, .032, 0, .008, .004, .4, W); for (const s of [-1, 1]) b(s * .27, .03, 0, .01, .06, .1, W)
      const stand = (x: number, z: number, w: number, ry: number, col: number) => at(x, 0, z, 1, [0, ry, 0], () => { for (let i = 0; i < 4; i++) b(0, .02, -.02 - i * .04, w + i * .05, .07 + i * .06, .045, i % 2 ? W : col); b(0, .33, -.1, w + .16, .02, .17, 0xe8ecee) }); stand(0, -.24, .6, 0, YEL); for (let i = 0; i < 2; i++) b(0, .02, .24 + i * .04, .6 + i * .05, .05 + i * .04, .045, i ? W : YEL); stand(-.32, 0, .42, 1.57, DARK); stand(.32, 0, .42, -1.57, DARK)
      for (const x of [-.45, .45]) for (const z of [-.38, .38]) { c(x, 0, z, .014, .6, STEEL); b(x, .6, z, .13, .09, .03, 0xfff6da, { g: 1.8 }) } at(0, .34, -.34, .34, [0, 0, 0], () => { ball(0, .4, 0, .4, W, { g: .2 }); for (const [a, h] of [[0, .4], [1.3, .55], [-1.3, .55], [.6, .12], [-.6, .12], [0, .78]]) { const q = Math.sqrt(Math.max(0, .16 - (h - .4) ** 2)); ball(Math.sin(a) * q * .85, h, Math.cos(a) * q * .85, .1, 0x22282c) } })
    },
    lock() { b(0, 0, -.1, .84, .3, .6, 0x4c4a5e); for (const x of [-.25, .25]) b(x, .08, .205, .16, .12, .012, GLASS, { g: .8 }); b(0, 0, .205, .14, .2, .014, 0x7a5236); sign(0, .225, .22, .5); top(.3, .86, () => { b(0, 0, 0, .62, .5, .26, 0xe2a93b); add('tyre', 0, .56, 0, .5, .62, .34, STEEL, { r: [0, 0, 0] }); c(0, .29, .135, .07, .02, DARK, { r: [1.57, 0, 0] }); b(0, .11, .137, .05, .17, .012, DARK) }, [0, .25, 0], -.1) },
    heart() { K.house(); at(0, .62, -.05, .75, [0, .3, 0], () => { b(0, .36, 0, .42, .42, .2, 0xe2475f, { r: [0, 0, .785], g: .5 }); for (const s of [-1, 1]) c(s * .149, .51, 0, .21, .2, 0xe2475f, { r: [1.57, 0, 0], g: .5 }) }) },
  }
  function cartTop() {
    const w = RED; b(0, .3, 0, .72, .03, .46, w); for (const z of [-.23, .23]) for (let i = 0; i < 3; i++) b(0, .38 + i * .11, z, .8 + i * .03, .028, .022, w); for (const x of [-.4, .4]) for (let i = 0; i < 3; i++) b(x, .38 + i * .11, 0, .022, .028, .46, w)
    for (const x of [-.4, -.14, .13, .4]) for (const z of [-.23, .23]) b(x, .3, z, .022, .32, .022, w); b(.5, .66, 0, .22, .035, .04, w, { r: [0, 0, .4] }); b(.58, .7, 0, .05, .05, .5, DARK); b(-.02, .14, 0, .66, .025, .4, STEEL); for (const x of [-.3, .3]) for (const z of [-.2, .2]) { b(x, .08, z, .025, .24, .025, STEEL); c(x, .07, z, .07, .05, DARK, { r: [1.57, 0, 0] }) }
    b(-.2, .33, .05, .2, .36, .2, YEL); b(.08, .33, -.06, .22, .28, .2, GREEN); ball(.22, .5, .1, .12, 0xf08c2b); c(-.02, .33, .13, .06, .42, 0x8bc4e8)
  }
  K[kind]()
  return parts
}
