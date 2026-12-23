// The 3D city. Loaded only when its screen opens: three.js is most of its size.
// It draws whatever day it is told; the screen (src/screens/City.tsx) owns the clock and the texts.
import {
  ACESFilmicToneMapping, AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry,
  DirectionalLight, Fog, HemisphereLight, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PCFShadowMap, PerspectiveCamera, Points, PointsMaterial, Quaternion, Raycaster, RingGeometry, Scene, Vector2, Vector3,
  WebGLRenderer, type BufferGeometry as Geometry, type Material,
} from 'three'
import { BLOCK, LIT_DAYS, MAX_TREES, at, layout, quietDays, treesOn, type At, type City } from '../lib/city.ts'

export type CityScene = {
  setDay: (day: number, playing: boolean) => void
  setNight: (night: boolean) => void
  select: (building: number) => void
  destroy: () => void
}
type Options = {
  canvas: HTMLCanvasElement
  labels: HTMLElement[] // one per neighbourhood, moved here to follow the camera
  tag: HTMLElement // the name over the chosen building
  colors: string[] // one per neighbourhood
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
  const stone = lambert(0xc9c0b0), paving = lambert(0xb3aa9a)
  for (const [x, z] of SPOTS) {
    add(curb, stone, x * PITCH, 0.1, z * PITCH)
    add(yard, paving, x * PITCH, 0.46, z * PITCH)
  }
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

  // Buildings
  const { plots, height } = layout(city)
  const N = city.buildings.length
  const none: At = { total: 0, count: 0, last: -1 }
  const blds = city.buildings.map((b, i) => {
    const [bx, bz] = SPOTS[b.district]
    return { b, side: plots[i].side, x: bx * PITCH + plots[i].x, z: bz * PITCH + plots[i].z, bx: bx * PITCH, bz: bz * PITCH, seed: Math.floor(rnd() * 90), full: height(b, b.peak), h: 0, goal: 0, lit: 0, pulse: 0, now: none }
  })
  const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const info = new InstancedBufferAttribute(new Float32Array(N * 3), 3) // seed, lit windows, glow of a new charge
  const towerBox = box.clone()
  towerBox.setAttribute('aI', info)
  const uNight = { value: o.night ? 1 : 0 }
  const facade = lambert(0xffffff)
  // Windows are drawn by the shader from the real size of each building, so floors appear as it grows.
  facade.onBeforeCompile = (s) => {
    s.uniforms.uN = uNight
    s.vertexShader = 'attribute vec3 aI;varying vec3 vI,vP,vS,vO;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vI=aI;vS=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));vP=position*vS;vO=normal;`)
    s.fragmentShader = 'uniform float uN;varying vec3 vI,vP,vS,vO;float hh(vec2 p){return fract(sin(dot(p,vec2(12.99,78.23)))*43758.55);}\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `
      if(abs(vO.y)<.5){
        bool side=abs(vO.x)>.5;float w=side?vS.z:vS.x,u=(side?vP.z:vP.x)/w+.5,n=max(1.,floor(w/1.35+.01));
        vec2 g=vec2(u*n,(vP.y-3.2)/1.75),f=fract(g),q=floor(g);
        float px=max(max(fwidth(g.x),fwidth(g.y)),.001);
        float win=smoothstep(.2,.2+px,f.x)*smoothstep(.2,.2+px,1.-f.x)*smoothstep(.25,.25+px,f.y)*smoothstep(.17,.17+px,1.-f.y);
        win=mix(win,.33,smoothstep(.35,1.1,px))*step(0.,g.y)*step(g.y,(vS.y-3.2)/1.75-.15);
        float r=hh(q+floor(vI.x+.5)+(side?17.:0.)+floor(vO.x*3.+vO.z*5.+.5)),on=step(r,vI.y);
        diffuseColor.rgb*=mix(.72,1.,smoothstep(0.,9.,vP.y));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.2,.24)+.12*hh(q),win*.82);
        vec3 warm=mix(vec3(1.,.62,.26),vec3(1.,.86,.6),hh(q+3.));
        totalEmissiveRadiance+=warm*win*on*uN*(.75+.8*hh(q+9.));
      }
      totalEmissiveRadiance+=vec3(1.,.78,.42)*vI.z*smoothstep(vS.y-3.5,vS.y,vP.y)*1.3;`)
  }
  const towers = many(towerBox, facade, N)
  const bases = many(box, lambert(0xffffff), N)
  const shopLight = new MeshBasicMaterial({ color: 0xffd08a })
  const shops = many(box, shopLight, N, false)
  blds.forEach(({ b }, i) => {
    const c = new Color(o.colors[b.district]).lerp(PLASTER, 0.35) // the app's chart colours, faded like painted walls
    towers.setColorAt(i, c.clone().offsetHSL((rnd() - 0.5) * 0.03, 0, (rnd() - 0.5) * 0.08))
    bases.setColorAt(i, c.clone().multiplyScalar(0.72))
  })

  // Roofs: solar water heaters, and a mast with a red light on whatever charges every month
  const tanks: [number, number, number][] = []
  blds.forEach((b, i) => {
    const n = b.side > 6 ? 3 : b.side > 4 ? 1 : 0
    for (let k = 0; k < n; k++) tanks.push([i, (k % 2 ? 0.24 : -0.24) * b.side, (k > 1 ? 0.24 : -0.2) * b.side])
  })
  const monthly = blds.flatMap((b, i) => (b.b.monthly ? [i] : []))
  const tank = many(new CylinderGeometry(0.5, 0.5, 1.7, 10).rotateZ(Math.PI / 2), lambert(0xf4f1ea), tanks.length)
  const panel = many(new BoxGeometry(1.7, 0.12, 1.5).rotateX(0.6), lambert(0x24394a), tanks.length)
  const mast = many(new CylinderGeometry(0.09, 0.12, 1, 6).translate(0, 0.5, 0), lambert(0x5b5b5b), monthly.length)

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
  const cars = many(new BoxGeometry(1, 1, 1), lambert(0xffffff), CARS)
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
    towers.computeBoundingSphere()
    bases.computeBoundingSphere()
    const hit = ray.intersectObjects([towers, bases])[0]
    if (hit?.instanceId !== undefined) o.onPick(hit.instanceId)
    else if (chosen >= 0) o.onPick(-1)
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
    shopLight.color.setRGB(1, 0.72, 0.38).multiplyScalar(0.45 + 0.75 * n)

    let changed = false
    blds.forEach((b, i) => {
      const before = b.h
      b.h += (b.goal - b.h) * fast
      if (Math.abs(b.goal - b.h) < 0.01) b.h = b.goal
      if (playing && b.h > before + 0.02) b.pulse = Math.min(1, b.pulse + (b.h - before) * 0.5)
      b.pulse *= Math.exp(-dt * 3)
      info.setXYZ(i, b.seed, info.getY(i) + (b.lit - info.getY(i)) * fast, b.pulse)
      if (b.h !== before) changed = true
    })
    info.needsUpdate = true
    if (changed || settle > 0) {
      settle = changed ? 3 : settle - 1
      blds.forEach((b, i) => {
        const on = b.h > 0.05 ? 1 : 0
        put(towers, i, b.x, 0.5, b.z, on * b.side, Math.max(0.01, b.h), on * b.side)
        put(bases, i, b.x, 0.5, b.z, on * (b.side + 0.9), Math.min(b.h * 0.98, 3) + 0.001, on * (b.side + 0.9))
        put(shops, i, b.x, 0.9, b.z, on * (b.side + 1), Math.min(b.h * 0.5, 1.3) + 0.001, on * (b.side + 1))
      })
      tanks.forEach(([i, x, z], k) => {
        const b = blds[i], s = b.h > 5 ? 1 : 0
        put(tank, k, b.x + x, b.h + 1.5, b.z + z, s, s, s)
        put(panel, k, b.x + x, b.h + 1, b.z + z + 1.1, s, s, s)
      })
      monthly.forEach((i, k) => { const b = blds[i], s = b.h > 1 ? 1 : 0; put(mast, k, b.x, b.h + 0.5, b.z, s, 3 * s, s) })
      for (const m of [towers, bases, shops, tank, panel, mast]) m.instanceMatrix.needsUpdate = true
    }
    monthly.forEach((i, k) => {
      const b = blds[i]
      const on = b.h > 1 && b.lit > 0.1 ? (o.still ? 1 : 0.35 + 0.65 * Math.max(0, Math.sin(time * 2.2 + k))) : 0
      beacons.set(k, b.x, b.h + 3.8, b.z, on, on * 0.16, on * 0.1)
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
    const [x, y] = screen(b.x, b.h + 6, b.z)
    o.tag.style.transform = `translate(${Math.max(8, Math.min(W - w - 8, x - w / 2))}px,${Math.max(16, y - 30)}px)`
  }

  function wake() {
    idle = 0
    if (!raf && !dead) { last = 0; raf = requestAnimationFrame(frame) }
  }

  resize.observe(c)
  size()
  return {
    setDay(d, isPlaying) {
      day = d
      playing = isPlaying
      for (const b of blds) {
        b.now = at(b.b, day)
        b.goal = b.now.count ? height(b.b, b.now.total) : 0
        b.lit = b.now.count && quietDays(city, b.b, day, b.now) <= LIT_DAYS ? 0.62 : 0.03
      }
      wantTrees = treesOn(city, day)
      wake()
    },
    setNight(on) { night = on; wake() },
    select(i) {
      chosen = i
      ring.visible = i >= 0
      if (i < 0) Object.assign(goal, { x: 0, y: 6, z: 0, d: 1, el: 0.62 })
      else {
        const b = blds[i]
        // Look from the open side of its block, turning the short way
        const near = 0.3 + b.full / 240
        const az = Math.atan2(b.x - b.bx * 0.93, b.z - b.bz * 0.93)
        Object.assign(goal, { x: b.x, z: b.z, y: b.full * 0.5 - fit * near * (tall ? 0.09 : 0.02), d: near, el: 0.5, az: az + Math.round((view.az - az) / (2 * Math.PI)) * 2 * Math.PI })
        const r = (b.side + 2) * 0.85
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
      spot.dispose()
      gl.dispose()
      gl.forceContextLoss()
    },
  }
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
