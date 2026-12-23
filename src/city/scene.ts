// The 3D city. Loaded only when its screen opens: three.js is most of its size.
// It draws whatever day it is told; the screen (src/screens/City.tsx) owns the clock and the texts.
import {
  ACESFilmicToneMapping, AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, ConeGeometry, CylinderGeometry,
  DirectionalLight, Fog, HemisphereLight, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Quaternion, Raycaster, RingGeometry, SRGBColorSpace, Scene,
  SphereGeometry, TorusGeometry, Vector2, Vector3, WebGLRenderer, type BufferGeometry as Geometry, type Material,
} from 'three'
import { BLOCK, LIT_DAYS, MAX_TREES, at, layout, quietDays, treesOn, type At, type City } from '../lib/city.ts'
import type { Kind } from '../lib/kinds.ts'
import { GLASS, kit, type Part, type Shape } from './kits.ts'

export type CityScene = {
  setDay: (day: number, playing: boolean) => void
  setNight: (night: boolean) => void
  setKinds: (kinds: Kind[]) => void // one per building
  select: (building: number) => void
  destroy: () => void
}
type Options = {
  canvas: HTMLCanvasElement
  labels: HTMLElement[] // one per neighbourhood, moved here to follow the camera
  tag: HTMLElement // the name over the chosen building
  colors: string[] // one per neighbourhood
  kinds: Kind[] // one per building
  night: boolean
  still: boolean // reduced motion
  onPick: (building: number) => void
  onLost: () => void
}

const PITCH = 58 // block + road
const HALF = 1.5 * PITCH
// The park is in the middle; the biggest neighbourhoods are next to it.
const SPOTS = [[0, -1], [1, 0], [-1, 0], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]
const CARS = 46
const SLEEP_AFTER = 60 // seconds without a touch until drawing stops, to spare the battery

const DAY = { bg: new Color(0xc4dcdc), sky: new Color(0xffffff), ground: new Color(0xa08f78), sun: new Color(0xfff0d2), land: new Color(0xb9c6a4) }
const NIGHT = { bg: new Color(0x16283a), sky: new Color(0x9fb0c8), ground: new Color(0x4a4250), sun: new Color(0xb4c8e6), land: new Color(0x3b5566) }

const PLASTER = new Color(0xe2d3b8)
const LIT = new Color(GLASS), UNLIT = new Color(0x33434d)

/** Always the same city for the same data. */
function seeded(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

export function createCity(city: City, o: Options): CityScene {
  const rnd = seeded(11)
  const gl = new WebGLRenderer({ canvas: o.canvas, antialias: true, powerPreference: 'high-performance' })
  let ratio = Math.min(devicePixelRatio, 2)
  gl.setPixelRatio(ratio)
  gl.shadowMap.enabled = true
  gl.shadowMap.type = PCFShadowMap
  gl.toneMapping = ACESFilmicToneMapping
  const scene = new Scene()
  const cam = new PerspectiveCamera(32, 1, 5, 1600)
  const bg = new Color()
  const fog = new Fog(0, 260, 900)
  scene.background = bg
  scene.fog = fog
  const hemi = new HemisphereLight(0xffffff, 0x8a7a66, 1)
  const sun = new DirectionalLight(0xffffff, 1)
  sun.position.set(-90, 130, 70)
  sun.castShadow = true
  sun.shadow.autoUpdate = false
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0008
  sun.shadow.normalBias = 0.3
  Object.assign(sun.shadow.camera, { left: -125, right: 125, top: 125, bottom: -125, near: 10, far: 330 })
  scene.add(hemi, sun)

  const lambert = (color: number, more = {}) => new MeshLambertMaterial({ color, ...more })
  const add = (g: Geometry, m: Material, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(g, m)
    mesh.position.set(x, y, z)
    mesh.receiveShadow = true
    scene.add(mesh)
    return mesh
  }
  const many = (g: Geometry, m: Material, n: number, cast = true) => {
    const mesh = new InstancedMesh(g, m, n)
    mesh.castShadow = cast
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  const mat = new Matrix4(), pos = new Vector3(), quat = new Quaternion(), scl = new Vector3()
  const put = (im: InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
    im.setMatrixAt(i, mat.compose(pos.set(x, y, z), quat, scl.set(sx, sy, sz)))

  // Ground, roads and blocks
  const land = lambert(0xb9c6a4)
  add(new CircleGeometry(900, 48).rotateX(-Math.PI / 2), land, 0, -0.6)
  add(new BoxGeometry(3 * PITCH + 12, 0.6, 3 * PITCH + 12), lambert(0x4b5258), 0, -0.35)
  const curb = new BoxGeometry(BLOCK, 0.7, BLOCK), yard = new BoxGeometry(BLOCK - 4, 0.1, BLOCK - 4)
  const stone = lambert(0xc9c0b0), bare = new Color(0xb3aa9a)
  // The app's chart colours, faded like painted walls. The ground of a neighbourhood carries its colour.
  const tints = o.colors.map((color) => new Color(color).lerp(PLASTER, 0.35))
  SPOTS.forEach(([x, z], d) => {
    add(curb, stone, x * PITCH, 0.1, z * PITCH)
    add(yard, lambert(tints[d] ? bare.clone().lerp(tints[d], 0.45).getHex() : bare.getHex()), x * PITCH, 0.46, z * PITCH)
  })
  add(curb, stone, 0, 0.1)
  add(new BoxGeometry(BLOCK - 3, 0.3, BLOCK - 3), lambert(0x7ea55c), 0, 0.4)
  add(new CylinderGeometry(8, 8, 0.1, 40), lambert(0xd9cdb4), 0, 0.58)
  add(new CylinderGeometry(7, 7, 0.1, 40), lambert(0x4f9fb5, { emissive: 0x0d3440 }), 0, 0.64)
  const lanes = [-HALF, -PITCH / 2, PITCH / 2, HALF]
  const dashes = many(new BoxGeometry(1, 0.06, 1), lambert(0xe9e2cf), 4 * 2 * 22, false)
  lanes.forEach((l, n) => {
    for (let k = 0; k < 22; k++) {
      const a = -HALF + ((k + 0.5) * 2 * HALF) / 22
      put(dashes, (n * 22 + k) * 2, l, 0, a, 0.35, 1, 3)
      put(dashes, (n * 22 + k) * 2 + 1, a, 0, l, 3, 1, 0.35)
    }
  })

  // Buildings: every merchant gets the kit that fits it. All parts of one shape are drawn together.
  const none: At = { total: 0, count: 0, last: -1 }
  type Piece = Part & { b: number; i: number; shown: number; lit: number } // its building, its place in the pool
  const blds = city.buildings.map((b) => ({
    b, name: b.name, x: 0, z: 0, side: 1, top: 1, parts: [] as Piece[], seed: Math.floor(rnd() * 90), s: -1, goal: 0, lit: 0, wantLit: 0, pulse: 0, drawn: -1, now: none,
  }))
  const monthly = blds.flatMap((b, i) => (b.b.monthly ? [i] : []))
  const shapes: Record<Shape, Geometry> = {
    box: new BoxGeometry(1, 1, 1), tow: new BoxGeometry(1, 1, 1), cyl: new CylinderGeometry(0.5, 0.5, 1, 16), tub: new CylinderGeometry(0.5, 0.36, 1, 18), cone: new ConeGeometry(0.5, 1, 14),
    dome: new SphereGeometry(0.5, 16, 7, 0, 2 * Math.PI, 0, Math.PI / 2), ball: new SphereGeometry(0.5, 10, 8), hoop: new TorusGeometry(0.5, 0.03, 5, 22), tyre: new TorusGeometry(0.4, 0.1, 7, 20),
    gable: gableGeometry(), text: new PlaneGeometry(1, 1),
  }
  const uNight = { value: o.night ? 1 : 0 }, uGlow = { value: 1 }
  // aG: how much a part glows at night, and the flash of a new charge
  const solid = lambert(0xffffff)
  solid.onBeforeCompile = (s) => {
    s.uniforms.uK = uGlow
    s.vertexShader = 'attribute vec2 aG;varying vec2 vG;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=aG;')
    s.fragmentShader = 'uniform float uK;varying vec2 vG;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*vG.x*uK+vec3(1.,.78,.42)*vG.y*.35;')
  }
  const facade = lambert(0xffffff)
  // The windows of towers are drawn by the shader from the real size of each one, so floors appear as it grows.
  facade.onBeforeCompile = (s) => {
    s.uniforms.uN = uNight
    s.vertexShader = 'attribute vec2 aG;attribute float aS;varying vec3 vI,vP,vS,vO;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vI=vec3(aG,aS);vS=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));vP=(position+vec3(0.,.5,0.))*vS;vO=normal;`)
    s.fragmentShader = 'uniform float uN;varying vec3 vI,vP,vS,vO;float hh(vec2 p){return fract(sin(dot(p,vec2(12.99,78.23)))*43758.55);}\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `
      if(abs(vO.y)<.5){
        bool side=abs(vO.x)>.5;float w=side?vS.z:vS.x,u=(side?vP.z:vP.x)/w+.5,n=max(2.,floor(w/1.35)),fl=vS.y/max(3.,floor(vS.y/1.75)),b=min(3.2,vS.y*.12);
        vec2 g=vec2(u*n,(vP.y-b)/fl),f=fract(g),q=floor(g);
        float px=max(max(fwidth(g.x),fwidth(g.y)),.001);
        float win=smoothstep(.2,.2+px,f.x)*smoothstep(.2,.2+px,1.-f.x)*smoothstep(.25,.25+px,f.y)*smoothstep(.17,.17+px,1.-f.y);
        win=mix(win,.33,smoothstep(.35,1.1,px))*step(0.,g.y)*step(g.y,(vS.y-b)/fl-.15);
        float r=hh(q+floor(vI.z+.5)+(side?17.:0.)+floor(vO.x*3.+vO.z*5.+.5)),on=step(r,vI.x);
        diffuseColor.rgb*=mix(.78,1.,smoothstep(0.,9.,vP.y));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.2,.24)+.12*hh(q),win*.82);
        totalEmissiveRadiance+=mix(vec3(1.,.62,.26),vec3(1.,.86,.6),hh(q+3.))*win*on*uN*(.75+.8*hh(q+9.));
      }
      totalEmissiveRadiance+=vec3(1.,.78,.42)*vI.y*.35;`)
  }
  // All signs share one picture, with a cell for each text
  const CW = 256, CH = 64, COLS = 8, ROWS = 32
  const sheet = document.createElement('canvas')
  sheet.width = CW * COLS
  sheet.height = CH * ROWS
  const ink = sheet.getContext('2d')!
  const signs = new CanvasTexture(sheet)
  signs.colorSpace = SRGBColorSpace
  signs.anisotropy = 4
  const cells = new Map<string, number[]>()
  const font = getComputedStyle(o.canvas).fontFamily
  const cell = ([text, back]: [string, number]) => {
    const key = `${back} ${text}`, known = cells.get(key)
    if (known) return known
    const n = cells.size % (COLS * ROWS), single = text.length < 2, w = single ? CH : CW, x = (n % COLS) * CW, y = Math.floor(n / COLS) * CH
    ink.fillStyle = `#${new Color(back).getHexString()}`
    ink.fillRect(x, y, CW, CH)
    ink.fillStyle = '#fff'
    ink.textAlign = 'center'
    ink.textBaseline = 'middle'
    ink.direction = /[א-ת]/.test(text) ? 'rtl' : 'ltr'
    let px = single ? 56 : 46, shown = text
    const fit = () => { ink.font = `600 ${px}px ${font}`; return ink.measureText(shown).width <= w - 14 }
    while (!fit() && px > 24) px -= 2
    while (!fit() && shown.length > 3) shown = `${shown.replace(/…$/, '').slice(0, -1).trimEnd()}…`
    ink.fillText(shown, x + w / 2, y + CH / 2 + 3)
    const place = [(x + 1) / sheet.width, 1 - (y + CH - 1) / sheet.height, (w - 2) / sheet.width, (CH - 2) / sheet.height]
    cells.set(key, place)
    return place
  }
  const paper = lambert(0xffffff, { map: signs })
  paper.onBeforeCompile = (s) => {
    s.uniforms.uK = uGlow
    s.vertexShader = 'attribute vec4 aU;attribute vec2 aG;varying vec2 vG;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv=aU.xy+uv*aU.zw;vG=aG;')
    s.fragmentShader = 'uniform float uK;varying vec2 vG;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*vG.x*uK;')
  }

  type Pool = { mesh: InstancedMesh; glow: InstancedBufferAttribute; list: Piece[] }
  let pools = new Map<Shape, Pool>()
  let sizeOf = (_i: number, _now: At) => 0
  const gone = new Matrix4().makeScale(0, 0, 0), world = new Matrix4(), tone = new Color()
  const dropPools = () => { for (const p of pools.values()) { scene.remove(p.mesh); p.mesh.dispose(); p.mesh.geometry.dispose() } }
  function build(kinds: Kind[]) {
    const { plots, size } = layout(city, kinds)
    sizeOf = size
    dropPools()
    pools = new Map()
    cells.clear()
    const lists = new Map<Shape, Piece[]>()
    blds.forEach((b, i) => {
      const [bx, bz] = SPOTS[b.b.district]
      Object.assign(b, { x: bx * PITCH + plots[i].x, z: bz * PITCH + plots[i].z, side: plots[i].side, s: -1, drawn: -1, top: 0 })
      b.goal = size(i, b.now)
      b.parts = kit(kinds[i], b.name, tints[b.b.district].getHex()).map((part) => {
        const list = lists.get(part.shape) ?? []
        const piece = { ...part, b: i, i: list.length, shown: -1, lit: -1 }
        list.push(piece)
        lists.set(part.shape, list)
        const e = part.m.elements
        b.top = Math.max(b.top, e[13] + (Math.abs(e[1]) + Math.abs(e[5]) + Math.abs(e[9])) / 2)
        return piece
      })
    })
    for (const [shape, list] of lists) {
      const g = shapes[shape].clone(), glow = new InstancedBufferAttribute(new Float32Array(list.length * 2), 2)
      g.setAttribute('aG', glow)
      if (shape === 'tow') g.setAttribute('aS', new InstancedBufferAttribute(new Float32Array(list.map((p) => blds[p.b].seed)), 1))
      if (shape === 'text') g.setAttribute('aU', new InstancedBufferAttribute(new Float32Array(list.flatMap((p) => cell(p.text!))), 4))
      const mesh = many(g, shape === 'tow' ? facade : shape === 'text' ? paper : solid, list.length, shape !== 'text')
      if (shape === 'text') mesh.receiveShadow = false
      for (const p of list) { mesh.setColorAt(p.i, tone.set(p.color)); mesh.setMatrixAt(p.i, gone) }
      pools.set(shape, { mesh, glow, list })
    }
    signs.needsUpdate = true
    settle = 3
  }

  // Street lamps, roof lights and cars at night are soft points of light
  const spot = glowTexture()
  const glow = (n: number, size: number) => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3), 3))
    const p = new Points(g, new PointsMaterial({ size, map: spot, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false }))
    p.frustumCulled = false
    scene.add(p)
    const at = g.getAttribute('position'), color = g.getAttribute('color')
    return {
      light: p.material,
      set: (i: number, x: number, y: number, z: number, r: number, gr: number, b: number) => { at.setXYZ(i, x, y, z); color.setXYZ(i, r, gr, b) },
      done: () => { at.needsUpdate = color.needsUpdate = true },
    }
  }
  const lamps = glow(4 * 2 * 9, 22), beacons = glow(monthly.length, 5), carLights = glow(CARS * 2, 4.2)
  lanes.forEach((l, n) => {
    for (let k = 0; k < 9; k++) {
      const a = -HALF + ((k + 0.5) * 2 * HALF) / 9
      lamps.set((n * 9 + k) * 2, l + 5, 1.6, a, 0.9, 0.42, 0.13)
      lamps.set((n * 9 + k) * 2 + 1, a, 1.6, l + 5, 0.9, 0.42, 0.13)
    }
  })
  lamps.done()
  const cars = many(new BoxGeometry(1, 1, 1), lambert(0xffffff), CARS, false)
  const paint = [0xf5f2ea, 0xd9dcdc, 0x3a4750, 0xb5473a, 0x2f6d8c, 0xe2b33c]
  const fleet = Array.from({ length: CARS }, (_, i) => {
    cars.setColorAt(i, new Color(paint[i % 6]))
    return { lane: lanes[i % 4], alongX: i % 8 < 4, dir: rnd() < 0.5 ? 1 : -1, speed: 9 + rnd() * 9, a: rnd() * 2 * HALF }
  })

  // The park
  const trees: { x: number; z: number; size: number; grown: number }[] = []
  for (let tries = 0; trees.length < MAX_TREES && tries < 20000; tries++) {
    const x = (rnd() - 0.5) * (BLOCK - 7), z = (rnd() - 0.5) * (BLOCK - 7)
    if (Math.hypot(x, z) > 10 && trees.every((t) => Math.hypot(t.x - x, t.z - z) > 2.7)) trees.push({ x, z, size: 0.8 + rnd() * 0.6, grown: 0 })
  }
  const trunks = many(new CylinderGeometry(0.22, 0.3, 1.6, 6).translate(0, 0.8, 0), lambert(0x7a5a3c), trees.length)
  const crowns = many(new IcosahedronGeometry(1.5, 1).translate(0, 2.7, 0), lambert(0xffffff, { flatShading: true }), trees.length)
  trees.forEach((_, i) => crowns.setColorAt(i, new Color([0x4f8a45, 0x6a9f4c, 0x3f7a4c, 0x86ad54][i % 4])))
  const ring = add(new RingGeometry(0.8, 0.92, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xffd38a }), 0, 0.75)
  ring.visible = false

  // State
  let day = 0, playing = false, night = o.night, chosen = -1, wantTrees = 0
  let W = 1, H = 1, fit = 300, tall = false
  let time = 0, idle = 0, last = 0, raf = 0, settle = 3
  const view = { az: 0.62, el: 0.62, d: 1, x: 0, y: 6, z: 0 }
  const goal = { ...view }

  const size = () => {
    W = o.canvas.clientWidth || 1
    H = o.canvas.clientHeight || 1
    gl.setSize(W, H, false)
    cam.aspect = W / H
    tall = W / H < 0.8
    fit = tall ? (175 / Math.tan((16 * Math.PI) / 180) / Math.max(0.46, W / H)) * 0.46 : 350
    cam.setViewOffset(W, H, 0, H * (tall ? 0.045 : 0.03), W, H)
    cam.updateProjectionMatrix()
    wake()
  }
  const clamp = () => {
    goal.el = Math.max(0.12, Math.min(1.35, goal.el))
    goal.d = Math.max(0.16, Math.min(1.5, goal.d))
  }

  // One finger turns, two fingers zoom, a tap picks
  const touches = new Map<number, [number, number]>()
  const ray = new Raycaster(), ndc = new Vector2()
  let moved = 0, pinch = 0
  const c = o.canvas
  const down = (e: PointerEvent) => {
    try { c.setPointerCapture(e.pointerId) } catch { /* the finger is already up */ }
    touches.set(e.pointerId, [e.clientX, e.clientY])
    if (touches.size === 1) moved = 0
    pinch = 0
    wake()
  }
  const move = (e: PointerEvent) => {
    const p = touches.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p[0], dy = e.clientY - p[1]
    p[0] = e.clientX
    p[1] = e.clientY
    moved += Math.abs(dx) + Math.abs(dy)
    if (touches.size === 1) {
      goal.az -= dx * 0.006
      goal.el += dy * 0.005
    } else {
      const [a, b] = [...touches.values()]
      const gap = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]))
      if (pinch) goal.d *= pinch / gap
      pinch = gap
      moved = 99
    }
    clamp()
    wake()
  }
  const cancel = (e: PointerEvent) => { touches.delete(e.pointerId); pinch = 0 }
  const up = (e: PointerEvent) => {
    if (!touches.has(e.pointerId)) return
    cancel(e)
    if (moved > 9 || touches.size) return
    const r = c.getBoundingClientRect()
    ndc.set(((e.clientX - r.left) / W) * 2 - 1, 1 - ((e.clientY - r.top) / H) * 2)
    ray.setFromCamera(ndc, cam)
    const all = [...pools.values()]
    for (const p of all) p.mesh.computeBoundingSphere()
    const hit = ray.intersectObjects(all.map((p) => p.mesh))[0]
    if (hit?.instanceId !== undefined) return o.onPick(all.find((p) => p.mesh === hit.object)!.list[hit.instanceId].b)
    // Small buildings are easy to miss with a finger: the nearest one within reach counts.
    let best = -1, near = 30
    blds.forEach((b, i) => {
      if (b.s < 0.05) return
      const [x, y] = screen(b.x, b.s * b.top * 0.5, b.z), far = Math.hypot(x - e.clientX + r.left, y - e.clientY + r.top)
      if (far < near) { near = far; best = i }
    })
    if (best >= 0 || chosen >= 0) o.onPick(best)
  }
  const wheel = (e: WheelEvent) => { e.preventDefault(); goal.d *= Math.exp(e.deltaY * 0.001); clamp(); wake() }
  const KEYS: Record<string, ['az' | 'el' | 'd', number]> = { ArrowLeft: ['az', -0.2], ArrowRight: ['az', 0.2], ArrowUp: ['el', 0.1], ArrowDown: ['el', -0.1], '+': ['d', -0.12], '=': ['d', -0.12], '-': ['d', 0.12] }
  const key = (e: KeyboardEvent) => {
    const k = KEYS[e.key]
    if (!k) return
    goal[k[0]] += k[1]
    clamp()
    wake()
    e.preventDefault()
  }
  const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; dead = true; o.onLost() }
  let dead = false
  c.addEventListener('pointerdown', down)
  c.addEventListener('pointermove', move)
  c.addEventListener('pointerup', up)
  c.addEventListener('pointercancel', cancel)
  c.addEventListener('wheel', wheel, { passive: false })
  c.addEventListener('keydown', key)
  c.addEventListener('webglcontextlost', lost)
  const resize = new ResizeObserver(size)

  // A slow phone gets fewer pixels, then no shadows. Measured, not guessed from the model.
  let frames = 0, slowTime = 0
  const measure = (dt: number) => {
    frames++
    slowTime += dt
    if (frames < 45) return
    const average = slowTime / frames
    frames = slowTime = 0
    if (average < 0.03) return
    if (ratio > 1) gl.setPixelRatio((ratio = Math.max(1, ratio - 0.5)))
    else if (sun.castShadow) sun.castShadow = false
    else return
    gl.setSize(W, H, false)
  }

  const v = new Vector3()
  const screen = (x: number, y: number, z: number) => {
    v.set(x, y, z).project(cam)
    return [(v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H]
  }

  function frame(ms: number) {
    raf = requestAnimationFrame(frame)
    const real = last ? (ms - last) / 1000 : 0.016
    last = ms
    const dt = Math.min(0.05, real)
    if (real < 0.5) measure(real)
    time += dt
    idle += dt
    const fast = o.still ? 1 : 1 - Math.exp(-dt * 7)
    const slow = o.still ? 1 : 1 - Math.exp(-dt * 3.2)

    uNight.value += ((night ? 1 : 0) - uNight.value) * slow
    const n = uNight.value
    bg.lerpColors(DAY.bg, NIGHT.bg, n)
    fog.color.copy(bg)
    land.color.lerpColors(DAY.land, NIGHT.land, n)
    hemi.color.lerpColors(DAY.sky, NIGHT.sky, n)
    hemi.groundColor.lerpColors(DAY.ground, NIGHT.ground, n)
    hemi.intensity = 1.9 - 0.8 * n
    sun.color.lerpColors(DAY.sun, NIGHT.sun, n)
    sun.intensity = 3.1 - 2.1 * n
    lamps.light.opacity = 0.8 * n
    carLights.light.opacity = n
    beacons.light.opacity = 0.35 + 0.65 * n
    uGlow.value = 0.06 + n

    let changed = false
    for (const b of blds) {
      const before = b.s
      if (b.s < 0) b.s = b.goal
      b.s += (b.goal - b.s) * fast
      if (Math.abs(b.goal - b.s) < 0.004) b.s = b.goal
      if (playing && b.s > before + 0.004) b.pulse = Math.min(1, b.pulse + (b.s - before) * 1.2)
      b.pulse = b.pulse < 0.01 ? 0 : b.pulse * Math.exp(-dt * 3)
      b.lit += (b.wantLit - b.lit) * fast
      if (Math.abs(b.wantLit - b.lit) < 0.01) b.lit = b.wantLit
      const look = b.lit + b.pulse * 9
      for (const p of b.parts) {
        const { mesh, glow } = pools.get(p.shape)!
        const show = b.now.count && (!p.from || b.now.total > p.from) ? 1 : 0, had = p.shown
        if (had < 0) p.shown = show
        else if (had !== show) { p.shown += (show - had) * fast; if (Math.abs(show - p.shown) < 0.01) p.shown = show }
        if (b.s !== before || had !== p.shown) {
          changed = true
          if (b.s < 0.05 || p.shown < 0.02) mesh.setMatrixAt(p.i, gone)
          else {
            world.compose(pos.set(b.x, 0.52, b.z), quat, scl.setScalar(b.s)).multiply(p.m)
            if (p.shown < 1) for (let k = 0; k < 12; k++) world.elements[k] *= p.shown
            mesh.setMatrixAt(p.i, world)
          }
          mesh.instanceMatrix.needsUpdate = true
        }
        if (b.drawn === look) continue
        glow.setXY(p.i, p.shape === 'tow' ? b.lit * 0.62 : p.glow * b.lit, b.pulse)
        glow.needsUpdate = true
        if (p.color !== GLASS || p.lit === b.lit) continue
        p.lit = b.lit
        mesh.setColorAt(p.i, tone.copy(UNLIT).lerp(LIT, b.lit))
        mesh.instanceColor!.needsUpdate = true
      }
      b.drawn = look
    }
    if (changed) settle = 3
    else if (settle > 0) settle--
    monthly.forEach((i, k) => {
      const b = blds[i]
      const on = b.s > 1 && b.lit > 0.1 ? (o.still ? 1 : 0.35 + 0.65 * Math.max(0, Math.sin(time * 2.2 + k))) : 0
      beacons.set(k, b.x, b.s * b.top + 1.4, b.z, on, on * 0.16, on * 0.1)
    })
    beacons.done()

    let growing = settle > 0
    trees.forEach((t, i) => {
      const want = i < wantTrees ? 1 : 0
      if (t.grown !== want) {
        growing = true
        t.grown += (want - t.grown) * fast
        if (Math.abs(want - t.grown) < 0.003) t.grown = want
      }
      const s = t.size * t.grown + 0.0001
      put(trunks, i, t.x, 0.55, t.z, s, s, s)
      put(crowns, i, t.x, 0.55, t.z, s, s * 1.15, s)
    })
    sun.shadow.needsUpdate = growing // nothing else that casts a shadow moves
    if (growing) trunks.instanceMatrix.needsUpdate = crowns.instanceMatrix.needsUpdate = true

    fleet.forEach((f, i) => {
      if (!o.still) f.a = (f.a + f.speed * dt) % (2 * HALF)
      const p = f.dir * (f.a - HALF), l = f.lane + f.dir * (f.alongX ? 2.2 : -2.2), nose = f.dir * 1.6
      if (f.alongX) {
        put(cars, i, p, 0.7, l, 3, 1.1, 1.5)
        carLights.set(i * 2, p + nose, 0.8, l, 1, 0.9, 0.7)
        carLights.set(i * 2 + 1, p - nose, 0.8, l, 0.9, 0.1, 0.05)
      } else {
        put(cars, i, l, 0.7, p, 1.5, 1.1, 3)
        carLights.set(i * 2, l, 0.8, p + nose, 1, 0.9, 0.7)
        carLights.set(i * 2 + 1, l, 0.8, p - nose, 0.9, 0.1, 0.05)
      }
    })
    cars.instanceMatrix.needsUpdate = true
    carLights.done()

    if (!o.still && (playing || idle > 4)) goal.az += dt * (playing ? 0.11 : 0.05)
    for (const k of Object.keys(view) as (keyof typeof view)[]) view[k] += (goal[k] - view[k]) * slow
    const r = fit * view.d
    cam.position.set(view.x + r * Math.sin(view.az) * Math.cos(view.el), view.y + r * Math.sin(view.el), view.z + r * Math.cos(view.az) * Math.cos(view.el))
    cam.lookAt(view.x, view.y, view.z)
    fog.near = r * 1.1
    fog.far = r * 1.1 + 620
    cam.updateMatrixWorld()
    gl.render(scene, cam)
    moveLabels()
    if (!playing && idle > SLEEP_AFTER) { cancelAnimationFrame(raf); raf = 0 }
  }

  // Where two names would overlap, the bigger neighbourhood (they are sorted by size) keeps its name.
  function moveLabels() {
    const taken: [number, number, number][] = []
    const top = tall ? 150 : 110, bottom = H - (tall ? 190 : 40)
    o.labels.forEach((el, d) => {
      const w = el.offsetWidth
      const [x, y] = screen(SPOTS[d][0] * PITCH * 1.32, 1, SPOTS[d][1] * PITCH * 1.32)
      const left = Math.max(8, Math.min(W - w - 8, x - w / 2))
      const clear = !taken.some(([l, t, wide]) => left < l + wide + 6 && left + w + 6 > l && Math.abs(t - y) < 30)
      const show = chosen < 0 && !el.dataset.empty && view.d > 0.5 && clear && y > top && y < bottom && Math.abs(x - W / 2) < W * 0.55
      if (show) taken.push([left, y, w])
      el.style.opacity = show ? '1' : '0'
      el.style.transform = `translate(${left}px,${y - 14}px)`
    })
    if (chosen < 0) return
    const b = blds[chosen], w = o.tag.offsetWidth
    const [x, y] = screen(b.x, b.s * b.top + 1, b.z)
    o.tag.style.transform = `translate(${Math.max(8, Math.min(W - w - 8, x - w / 2))}px,${Math.max(16, y - 30)}px)`
  }

  function wake() {
    idle = 0
    if (!raf && !dead) { last = 0; raf = requestAnimationFrame(frame) }
  }

  build(o.kinds)
  resize.observe(c)
  size()
  return {
    setDay(d, isPlaying) {
      day = d
      playing = isPlaying
      blds.forEach((b, i) => {
        b.now = at(b.b, day)
        b.goal = sizeOf(i, b.now)
        b.wantLit = b.now.count && quietDays(city, b.b, day, b.now) <= LIT_DAYS ? 1 : 0.04
      })
      wantTrees = treesOn(city, day)
      wake()
    },
    setNight(on) { night = on; wake() },
    setKinds(kinds) { build(kinds); wake() },
    select(i) {
      chosen = i
      ring.visible = i >= 0
      if (i < 0) Object.assign(goal, { x: 0, y: 6, z: 0, d: 1, el: 0.62 })
      else {
        const b = blds[i]
        const tallness = b.side * b.top, near = 0.1 + Math.max(b.side, tallness * 0.8) / 72
        // Look at its front, a little from the side, turning the short way
        const az = 0.5 + Math.round((view.az - 0.5) / (2 * Math.PI)) * 2 * Math.PI
        Object.assign(goal, { x: b.x, z: b.z, y: tallness * 0.5 - fit * near * (tall ? 0.09 : 0.02), d: near, el: 0.42, az })
        const r = (b.side + 1) * 0.8
        ring.position.set(b.x, 0.75, b.z)
        ring.scale.set(r, 1, r)
      }
      wake()
    },
    destroy() {
      dead = true
      cancelAnimationFrame(raf)
      resize.disconnect()
      c.removeEventListener('pointerdown', down)
      c.removeEventListener('pointermove', move)
      c.removeEventListener('pointerup', up)
      c.removeEventListener('pointercancel', cancel)
      c.removeEventListener('wheel', wheel)
      c.removeEventListener('keydown', key)
      c.removeEventListener('webglcontextlost', lost)
      scene.traverse((x) => {
        if (x instanceof InstancedMesh) x.dispose()
        if (x instanceof Mesh || x instanceof Points) { x.geometry.dispose(); (x.material as Material).dispose() }
      })
      for (const g of Object.values(shapes)) g.dispose()
      signs.dispose()
      spot.dispose()
      gl.dispose()
      gl.forceContextLoss()
    },
  }
}

/** A pitched roof: 1 wide, 1 deep, 1 high, around its middle. */
function gableGeometry() {
  const v = [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0, 1, 0.5], [-0.5, 0, -0.5], [0.5, 0, -0.5], [0, 1, -0.5]]
  const faces = [0, 1, 2, 4, 3, 5, 1, 4, 5, 1, 5, 2, 3, 0, 2, 3, 2, 5, 0, 3, 4, 0, 4, 1]
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(faces.flatMap((i) => [v[i][0], v[i][1] - 0.5, v[i][2]])), 3))
  g.computeVertexNormals()
  return g
}

function glowTexture() {
  const el = document.createElement('canvas')
  el.width = el.height = 64
  const x = el.getContext('2d')!
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  for (const [at, color] of [[0, '#fff'], [0.18, '#fffc'], [0.45, '#fff3'], [1, '#fff0']] as const) g.addColorStop(at, color)
  x.fillStyle = g
  x.fillRect(0, 0, 64, 64)
  return new CanvasTexture(el)
}
