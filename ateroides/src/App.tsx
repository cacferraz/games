import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Home,
  Keyboard,
  Maximize,
  Orbit,
  Pause,
  Play,
  Radar,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react'

/* ------------------------------------------------------------------ */
/*  ASTEROIDES — edição vetor                                          */
/*  Motor em canvas: deriva sem atrito, rochas que se partem,         */
/*  disco voador, hipersalto e som sintetizado na hora.                */
/* ------------------------------------------------------------------ */

type Phase = 'menu' | 'playing' | 'paused' | 'gameover'
type DifficultyId = 'casual' | 'classico' | 'insano'

interface Difficulty {
  id: DifficultyId
  label: string
  desc: string
  lives: number
  speed: number
  baseAsteroids: number
  ufoDelay: number
  scoreMult: number
}

const DIFFICULTIES: Record<DifficultyId, Difficulty> = {
  casual: {
    id: 'casual',
    label: 'Casual',
    desc: '5 vidas · ritmo leve',
    lives: 5,
    speed: 0.76,
    baseAsteroids: 3,
    ufoDelay: 1.35,
    scoreMult: 1,
  },
  classico: {
    id: 'classico',
    label: 'Clássico',
    desc: '3 vidas · como em 1979',
    lives: 3,
    speed: 1,
    baseAsteroids: 4,
    ufoDelay: 1,
    scoreMult: 1,
  },
  insano: {
    id: 'insano',
    label: 'Insano',
    desc: '2 vidas · pontos em dobro',
    lives: 2,
    speed: 1.3,
    baseAsteroids: 5,
    ufoDelay: 0.7,
    scoreMult: 2,
  },
}

const PHOS = '#C9FFD6'
const MINT = '#7DFFA8'
const AMBER = '#FFB32E'
const DANGER = '#FF5C39'
const TAU = Math.PI * 2
const SHIELD_BLUE = '#8FE3FF'
const MAX_LEVEL = 3
const SHIELD_MAX = 3

/* Tabela de upgrades: nível 0 é a nave de fábrica */
const FLIGHT = [
  { turn: 5.1, thrust: 430, brake: 2.5, drift: 0.16, maxSpeed: 540 },
  { turn: 6.0, thrust: 470, brake: 3.2, drift: 0.12, maxSpeed: 600 },
  { turn: 7.0, thrust: 520, brake: 4.2, drift: 0.08, maxSpeed: 660 },
  { turn: 8.2, thrust: 570, brake: 5.4, drift: 0.05, maxSpeed: 720 },
]

const WEAPON = [
  { cooldown: 0.16, spread: [0] },
  { cooldown: 0.14, spread: [-0.07, 0.07] },
  { cooldown: 0.13, spread: [-0.12, 0, 0.12] },
  { cooldown: 0.11, spread: [-0.16, -0.05, 0.05, 0.16] },
]

function UpgradeChip({ label, level, max, color }: { label: string; level: number; max: number; color: string }) {
  return (
    <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/50 px-2.5 py-1 font-mono text-[9px] tracking-[0.16em] text-white/70 backdrop-blur-sm">
      <span className="w-[62px] text-right font-semibold" style={{ color }}>
        {label}
      </span>
      <span className="flex gap-0.5">
        {Array.from({ length: max }).map((_, i) => (
          <span
            key={i}
            className="h-2 w-2 rounded-[2px] border"
            style={{ borderColor: color, background: i < level ? color : 'transparent' }}
          />
        ))}
      </span>
    </div>
  )
}

interface Ship {
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  active: boolean
  invuln: number
  thrusting: boolean
  braking: boolean
}

interface Asteroid {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  size: 1 | 2 | 3
  angle: number
  spin: number
  vertices: number[]
  craters: { x: number; y: number; r: number; amber: boolean }[]
}

interface Bullet {
  x: number
  y: number
  vx: number
  vy: number
  life: number
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  color: string
  size: number
  drag: number
  line: boolean
}

interface Ring {
  x: number
  y: number
  r: number
  life: number
  max: number
  color: string
}

interface Floater {
  x: number
  y: number
  life: number
  max: number
  text: string
  color: string
  size: number
}

interface Star {
  x: number
  y: number
  r: number
  phase: number
  speed: number
  warm: boolean
}

interface Ufo {
  x: number
  y: number
  vx: number
  vy: number
  shootTimer: number
  turnTimer: number
  beepTimer: number
  beepHigh: boolean
}

type PickupKind = 'control' | 'weapon' | 'shield'

interface Pickup {
  x: number
  y: number
  vx: number
  vy: number
  kind: PickupKind
  life: number
  max: number
}

interface Game {
  w: number
  h: number
  dpr: number
  time: number
  difficulty: DifficultyId
  ship: Ship
  asteroids: Asteroid[]
  bullets: Bullet[]
  enemyBullets: Bullet[]
  particles: Particle[]
  rings: Ring[]
  floaters: Floater[]
  stars: Star[]
  ufo: Ufo | null
  ufoTimer: number
  score: number
  lives: number
  wave: number
  combo: number
  comboTimer: number
  fireCooldown: number
  hyperspaceCooldown: number
  respawnTimer: number
  waveTransition: number
  gameOverTimer: number
  shake: number
  flash: number
  extraLifeAt: number
  recordAtStart: number
  elapsed: number
  destroyed: number
  ufos: number
  shots: number
  hits: number
  syncTimer: number
  upgrades: { control: number; weapon: number; shield: number }
  pickups: Pickup[]
}

interface ScoreEntry {
  name: string
  score: number
  wave: number
  mode: string
}

const rand = (min: number, max: number) => min + Math.random() * (max - min)
const multiplierFor = (combo: number) => (combo <= 0 ? 1 : Math.min(4, 1 + Math.floor((combo - 1) / 3)))
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by)

function createInitialGame(): Game {
  return {
    w: 0,
    h: 0,
    dpr: 1,
    time: 0,
    difficulty: 'classico',
    ship: { x: 0, y: 0, vx: 0, vy: 0, angle: -Math.PI / 2, active: false, invuln: 0, thrusting: false, braking: false },
    asteroids: [],
    bullets: [],
    enemyBullets: [],
    particles: [],
    rings: [],
    floaters: [],
    stars: [],
    ufo: null,
    ufoTimer: 16,
    score: 0,
    lives: 3,
    wave: 1,
    combo: 0,
    comboTimer: 0,
    fireCooldown: 0,
    hyperspaceCooldown: 0,
    respawnTimer: 0,
    waveTransition: 0,
    gameOverTimer: 0,
    shake: 0,
    flash: 0,
    extraLifeAt: 15000,
    recordAtStart: 0,
    elapsed: 0,
    destroyed: 0,
    ufos: 0,
    shots: 0,
    hits: 0,
    syncTimer: 0,
    upgrades: { control: 0, weapon: 0, shield: 0 },
    pickups: [],
  }
}

function speedForSize(size: 1 | 2 | 3) {
  if (size === 3) return rand(34, 64)
  if (size === 2) return rand(52, 92)
  return rand(78, 128)
}

function createAsteroid(
  x: number,
  y: number,
  size: 1 | 2 | 3,
  speedScale: number,
  velocity?: { vx: number; vy: number },
): Asteroid {
  const r = size === 3 ? rand(46, 58) : size === 2 ? rand(28, 35) : rand(15, 20)
  let vx = velocity?.vx ?? 0
  let vy = velocity?.vy ?? 0
  if (!velocity) {
    const a = rand(0, TAU)
    const s = speedForSize(size) * speedScale
    vx = Math.cos(a) * s
    vy = Math.sin(a) * s
  }
  const points = Math.floor(rand(10, 14))
  return {
    x,
    y,
    vx,
    vy,
    r,
    size,
    angle: rand(0, TAU),
    spin: rand(-0.7, 0.7) * (size === 1 ? 1.6 : 1),
    vertices: Array.from({ length: points }, () => rand(0.7, 1.14)),
    craters: Array.from({ length: size + 2 }, () => ({
      x: rand(-0.5, 0.5),
      y: rand(-0.5, 0.5),
      r: rand(0.1, 0.24),
      amber: Math.random() < 0.16,
    })),
  }
}

function createStars(w: number, h: number): Star[] {
  const count = Math.round((w * h) / 9000)
  return Array.from({ length: Math.max(50, count) }, () => ({
    x: rand(0, w),
    y: rand(0, h),
    r: Math.random() < 0.12 ? 1.6 : rand(0.5, 1.1),
    phase: rand(0, TAU),
    speed: rand(0.4, 2),
    warm: Math.random() < 0.14,
  }))
}

function wrapEntity(e: { x: number; y: number }, g: Game, margin: number) {
  if (e.x < -margin) e.x = g.w + margin
  else if (e.x > g.w + margin) e.x = -margin
  if (e.y < -margin) e.y = g.h + margin
  else if (e.y > g.h + margin) e.y = -margin
}

function loadScores(): ScoreEntry[] {
  try {
    const raw = localStorage.getItem('asteroides-placar-v1')
    return raw ? (JSON.parse(raw) as ScoreEntry[]) : []
  } catch {
    return []
  }
}

function loadHigh(): number {
  try {
    return Number(localStorage.getItem('asteroides-recorde-v1')) || 0
  } catch {
    return 0
  }
}

/* ------------------------------- UI miúda ------------------------------- */

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-[5px] border border-white/15 bg-white/[0.05] px-1.5 font-mono text-[10px] font-medium text-white/80 shadow-[0_2px_0_rgba(255,255,255,0.08)]">
      {children}
    </kbd>
  )
}

function ShipMark({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 2.5 19.5 20 12 16.2 4.5 20Z" />
      <path d="M12 8v5" strokeLinecap="round" />
    </svg>
  )
}

function TouchButton({
  label,
  onChange,
  className = '',
  children,
}: {
  label: string
  onChange: (down: boolean) => void
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`flex touch-none items-center justify-center rounded-full border border-phosphor/30 bg-black/45 text-phosphor backdrop-blur-sm select-none active:border-phosphor/80 active:bg-phosphor/15 ${className}`}
      onPointerDown={(e) => {
        e.preventDefault()
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          /* sem captura, tudo bem */
        }
        onChange(true)
      }}
      onPointerUp={() => onChange(false)}
      onPointerCancel={() => onChange(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  )
}

const fmtPoints = (n: number) => Math.floor(n).toLocaleString('pt-BR')
const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/* --------------------------------- App --------------------------------- */

export default function App() {
  const appRef = useRef<HTMLDivElement>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<Game>(createInitialGame())
  const inputRef = useRef({ left: false, right: false, thrust: false, brake: false, fire: false })
  const phaseRef = useRef<Phase>('menu')
  const difficultyRef = useRef<DifficultyId>('classico')
  const mutedRef = useRef(false)
  const highRef = useRef(loadHigh())
  const audioRef = useRef<{ ctx: AudioContext; master: GainNode; thrustGain: GainNode; noise: AudioBuffer } | null>(null)

  const [phase, setPhase] = useState<Phase>('menu')
  const [difficulty, setDifficulty] = useState<DifficultyId>('classico')
  const [muted, setMuted] = useState(false)
  const [banner, setBanner] = useState<{ id: number; title: string; sub: string } | null>(null)
  const [scores, setScores] = useState<ScoreEntry[]>(loadScores)
  const [initials, setInitials] = useState('')
  const [scoreSaved, setScoreSaved] = useState(false)
  const [isNewRecord, setIsNewRecord] = useState(false)
  const [hud, setHud] = useState({
    score: 0,
    high: highRef.current,
    lives: 3,
    wave: 1,
    rocks: 0,
    combo: 0,
    comboTimer: 0,
    multiplier: 1,
    hyperspace: 0,
    ufo: false,
    destroyed: 0,
    ufos: 0,
    shots: 0,
    hits: 0,
    elapsed: 0,
    upgrades: { control: 0, weapon: 0, shield: 0 },
  })

  function setPhaseBoth(p: Phase) {
    phaseRef.current = p
    setPhase(p)
  }

  function syncHud() {
    const g = gameRef.current
    setHud({
      score: g.score,
      high: Math.max(highRef.current, g.score),
      lives: Math.max(0, g.lives),
      wave: g.wave,
      rocks: g.asteroids.length,
      combo: g.combo,
      comboTimer: g.comboTimer,
      multiplier: multiplierFor(g.combo),
      hyperspace: g.hyperspaceCooldown,
      ufo: Boolean(g.ufo),
      destroyed: g.destroyed,
      ufos: g.ufos,
      shots: g.shots,
      hits: g.hits,
      elapsed: g.elapsed,
      upgrades: { ...g.upgrades },
    })
  }

  function showBanner(title: string, sub: string) {
    setBanner({ id: Date.now() + Math.random(), title, sub })
  }

  /* ------------------------------ som -------------------------------- */

  function ensureAudio() {
    if (audioRef.current) {
      void audioRef.current.ctx.resume()
      return
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const master = ctx.createGain()
    master.gain.value = mutedRef.current ? 0 : 0.9
    master.connect(ctx.destination)

    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

    // Ronco do propulsor: ruído em loop atrás de um passa-baixas
    const source = ctx.createBufferSource()
    source.buffer = noise
    source.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 200
    const thrustGain = ctx.createGain()
    thrustGain.gain.value = 0
    source.connect(filter).connect(thrustGain).connect(master)
    source.start()

    audioRef.current = { ctx, master, thrustGain, noise }
  }

  function tone(from: number, to: number, duration: number, type: OscillatorType = 'square', volume = 0.1, delay = 0) {
    const a = audioRef.current
    if (!a) return
    const t0 = a.ctx.currentTime + delay
    const osc = a.ctx.createOscillator()
    const gain = a.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, t0)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + duration)
    gain.gain.setValueAtTime(volume, t0)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
    osc.connect(gain).connect(a.master)
    osc.start(t0)
    osc.stop(t0 + duration + 0.02)
  }

  function noiseBurst(duration: number, volume: number, cutoff: number) {
    const a = audioRef.current
    if (!a) return
    const t0 = a.ctx.currentTime
    const source = a.ctx.createBufferSource()
    source.buffer = a.noise
    source.loop = true
    const filter = a.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(cutoff, t0)
    filter.frequency.exponentialRampToValueAtTime(70, t0 + duration)
    const gain = a.ctx.createGain()
    gain.gain.setValueAtTime(volume, t0)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
    source.connect(filter).connect(gain).connect(a.master)
    source.start(t0)
    source.stop(t0 + duration + 0.02)
  }

  const sfx = {
    shoot: () => tone(940, 170, 0.14, 'square', 0.055),
    enemyShoot: () => tone(300, 85, 0.2, 'sawtooth', 0.05),
    explosion: (size: number) => noiseBurst(size === 3 ? 0.5 : size === 2 ? 0.36 : 0.24, size === 3 ? 0.32 : 0.22, 900),
    shipDown: () => {
      noiseBurst(1, 0.42, 1400)
      tone(220, 38, 0.9, 'sawtooth', 0.12)
    },
    ufoBeep: (high: boolean) => tone(high ? 1180 : 790, high ? 1180 : 790, 0.09, 'sine', 0.045),
    hyperspace: () => {
      tone(160, 1500, 0.26, 'sine', 0.11)
      tone(1500, 240, 0.3, 'sine', 0.07, 0.18)
    },
    extraLife: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.16, 'square', 0.07, i * 0.09)),
    wave: () => {
      tone(392, 392, 0.14, 'square', 0.06)
      tone(587, 587, 0.2, 'square', 0.06, 0.13)
    },
    denied: () => tone(140, 110, 0.1, 'square', 0.05),
    pickup: () => [660, 880, 1320].forEach((f, i) => tone(f, f, 0.08, 'triangle', 0.08, i * 0.05)),
    shieldHit: () => {
      tone(1400, 300, 0.25, 'sine', 0.08)
      noiseBurst(0.2, 0.15, 2500)
    },
  }

  function toggleMute() {
    const next = !mutedRef.current
    mutedRef.current = next
    setMuted(next)
    const a = audioRef.current
    if (a) a.master.gain.setTargetAtTime(next ? 0 : 0.9, a.ctx.currentTime, 0.03)
  }

  /* --------------------------- fluxo do jogo ------------------------- */

  function resetState() {
    const g = gameRef.current
    const { w, h, dpr, stars, time } = g
    Object.assign(g, createInitialGame(), { w, h, dpr, stars, time })
    g.ship.x = w / 2
    g.ship.y = h / 2
    inputRef.current = { left: false, right: false, thrust: false, brake: false, fire: false }
  }

  function spawnAttract() {
    const g = gameRef.current
    const sizes: (1 | 2 | 3)[] = [3, 3, 3, 2, 2, 2, 1, 1]
    g.asteroids = sizes.map((s) => createAsteroid(rand(0, g.w), rand(0, g.h), s, 0.5))
  }

  function goMenu() {
    resetState()
    const g = gameRef.current
    g.lives = DIFFICULTIES[difficultyRef.current].lives
    spawnAttract()
    setBanner(null)
    setPhaseBoth('menu')
    syncHud()
  }

  function safePosition(minDist: number) {
    const g = gameRef.current
    let best = { x: rand(40, g.w - 40), y: rand(40, g.h - 40) }
    let bestD = -1
    for (let i = 0; i < 40; i++) {
      const p = { x: rand(40, Math.max(41, g.w - 40)), y: rand(40, Math.max(41, g.h - 40)) }
      const d = dist(p.x, p.y, g.ship.x, g.ship.y)
      if (d > bestD) {
        bestD = d
        best = p
      }
      if (d >= minDist) return p
    }
    return best
  }

  function spawnWave() {
    const g = gameRef.current
    const diff = DIFFICULTIES[g.difficulty]
    const count = Math.min(diff.baseAsteroids + g.wave - 1, 11)
    const waveScale = 1 + Math.min(0.55, (g.wave - 1) * 0.07)
    const minDist = Math.min(230, Math.max(140, Math.min(g.w, g.h) * 0.3))
    for (let i = 0; i < count; i++) {
      const p = safePosition(minDist)
      g.asteroids.push(createAsteroid(p.x, p.y, 3, diff.speed * waveScale))
    }
    if (!g.ufo) g.ufoTimer = rand(13, 19) * diff.ufoDelay
  }

  function startGame() {
    ensureAudio()
    resetState()
    const g = gameRef.current
    g.difficulty = difficultyRef.current
    const diff = DIFFICULTIES[g.difficulty]
    g.lives = diff.lives
    g.recordAtStart = highRef.current
    g.ship.active = true
    g.ship.invuln = 2
    setScoreSaved(false)
    setIsNewRecord(false)
    setInitials('')
    spawnWave()
    setPhaseBoth('playing')
    showBanner('ONDA 01', `${diff.label.toUpperCase()} · BOA SORTE, PILOTO`)
    sfx.wave()
    syncHud()
  }

  function togglePause() {
    if (phaseRef.current === 'playing') setPhaseBoth('paused')
    else if (phaseRef.current === 'paused') {
      ensureAudio()
      setPhaseBoth('playing')
    }
  }

  function endGame() {
    const g = gameRef.current
    if (g.score > highRef.current) {
      highRef.current = g.score
      try {
        localStorage.setItem('asteroides-recorde-v1', String(g.score))
      } catch {
        /* sem armazenamento, sem problema */
      }
    }
    setIsNewRecord(g.score > 0 && g.score > g.recordAtStart)
    setScoreSaved(false)
    setPhaseBoth('gameover')
    syncHud()
  }

  /* ------------------------------ ações ------------------------------ */

  function explode(x: number, y: number, color: string, count: number, speed: number, life = 0.8) {
    const g = gameRef.current
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU)
      const s = rand(speed * 0.15, speed)
      const max = rand(life * 0.35, life)
      g.particles.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: max,
        max,
        color: Math.random() < 0.22 ? AMBER : color,
        size: rand(1, 2.4),
        drag: 1.6,
        line: Math.random() < 0.55,
      })
    }
    g.rings.push({ x, y, r: 6, life: 0.45, max: 0.45, color })
  }

  function dropPickup(x: number, y: number) {
    const g = gameRef.current
    const roll = Math.random()
    const kind: PickupKind = roll < 0.34 ? 'control' : roll < 0.7 ? 'weapon' : 'shield'
    const a = rand(0, TAU)
    const sp = rand(20, 45)
    g.pickups.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, kind, life: 11, max: 11 })
  }

  function maybeDrop(x: number, y: number, chance: number) {
    if (Math.random() < chance) dropPickup(x, y)
  }

  function applyPickup(p: Pickup) {
    const g = gameRef.current
    let text: string
    let color: string
    if (p.kind === 'shield') {
      color = SHIELD_BLUE
      if (g.upgrades.shield < SHIELD_MAX) {
        g.upgrades.shield += 1
        text = `ESCUDO ${g.upgrades.shield}/${SHIELD_MAX}`
      } else {
        addScore(500)
        text = '+500'
      }
    } else {
      color = p.kind === 'control' ? MINT : AMBER
      if (g.upgrades[p.kind] < MAX_LEVEL) {
        g.upgrades[p.kind] += 1
        const lvl = g.upgrades[p.kind]
        text = p.kind === 'control' ? `CONTROLE NV${lvl}` : `ARMA NV${lvl}`
      } else {
        addScore(500)
        text = '+500'
      }
    }
    addFloater(p.x, p.y - 20, text, color, 13)
    g.rings.push({ x: p.x, y: p.y, r: 6, life: 0.5, max: 0.5, color })
    sfx.pickup()
    syncHud()
  }

  function addFloater(x: number, y: number, text: string, color = PHOS, size = 12) {
    gameRef.current.floaters.push({ x, y, life: 1, max: 1, text, color, size })
  }

  function addScore(points: number) {
    const g = gameRef.current
    g.score += points
    if (g.score > highRef.current) {
      highRef.current = g.score
      try {
        localStorage.setItem('asteroides-recorde-v1', String(g.score))
      } catch {
        /* idem */
      }
    }
    while (g.score >= g.extraLifeAt) {
      g.extraLifeAt += 15000
      g.lives += 1
      addFloater(g.ship.x, g.ship.y - 38, 'VIDA EXTRA', AMBER, 15)
      sfx.extraLife()
    }
  }

  function registerKill() {
    const g = gameRef.current
    g.combo = g.comboTimer > 0 ? g.combo + 1 : 1
    g.comboTimer = 3
    return multiplierFor(g.combo)
  }

  function shoot() {
    const g = gameRef.current
    const s = g.ship
    const weapon = WEAPON[g.upgrades.weapon]
    g.fireCooldown = weapon.cooldown
    g.shots += weapon.spread.length
    const dx = Math.cos(s.angle)
    const dy = Math.sin(s.angle)
    for (const off of weapon.spread) {
      const a = s.angle + off
      const cx = Math.cos(a)
      const cy = Math.sin(a)
      g.bullets.push({
        x: s.x + cx * 21,
        y: s.y + cy * 21,
        vx: cx * 650 + s.vx * 0.35,
        vy: cy * 650 + s.vy * 0.35,
        life: 0.9,
      })
    }
    s.vx -= dx * 3.5
    s.vy -= dy * 3.5
    sfx.shoot()
  }

  function hyperspace() {
    const g = gameRef.current
    if (phaseRef.current !== 'playing' || !g.ship.active || g.gameOverTimer > 0) return
    if (g.hyperspaceCooldown > 0) {
      sfx.denied()
      return
    }
    const s = g.ship
    explode(s.x, s.y, MINT, 22, 190, 0.5)
    let best = { x: g.w / 2, y: g.h / 2 }
    let bestD = -1
    for (let i = 0; i < 26; i++) {
      const p = { x: rand(50, Math.max(51, g.w - 50)), y: rand(50, Math.max(51, g.h - 50)) }
      let d = Infinity
      for (const a of g.asteroids) d = Math.min(d, dist(p.x, p.y, a.x, a.y) - a.r)
      if (g.ufo) d = Math.min(d, dist(p.x, p.y, g.ufo.x, g.ufo.y))
      if (d > bestD) {
        bestD = d
        best = p
      }
      if (d > 170) {
        best = p
        break
      }
    }
    s.x = best.x
    s.y = best.y
    s.vx = 0
    s.vy = 0
    s.invuln = Math.max(s.invuln, 1.2)
    g.hyperspaceCooldown = 3
    explode(s.x, s.y, MINT, 22, 190, 0.5)
    sfx.hyperspace()
    syncHud()
  }

  function destroyAsteroid(index: number) {
    const g = gameRef.current
    const [a] = g.asteroids.splice(index, 1)
    if (!a) return
    const diff = DIFFICULTIES[g.difficulty]
    const mult = registerKill()
    const base = a.size === 3 ? 50 : a.size === 2 ? 100 : 200
    const points = base * mult * diff.scoreMult
    addScore(points)
    g.destroyed += 1
    addFloater(a.x, a.y - a.r * 0.5, `+${points}`, mult > 1 ? AMBER : PHOS, mult > 1 ? 14 : 12)
    explode(a.x, a.y, PHOS, a.size === 3 ? 30 : a.size === 2 ? 22 : 15, a.size === 3 ? 210 : 260)
    g.shake = Math.min(11, g.shake + (a.size === 3 ? 5 : a.size === 2 ? 3 : 1.6))
    sfx.explosion(a.size)
    maybeDrop(a.x, a.y, a.size === 3 ? 0.1 : a.size === 2 ? 0.14 : 0.08)

    if (a.size > 1) {
      const childSize = (a.size - 1) as 1 | 2
      const waveScale = 1 + Math.min(0.55, (g.wave - 1) * 0.07)
      const parentAngle = Math.atan2(a.vy, a.vx)
      for (let k = 0; k < 2; k++) {
        const angle = parentAngle + (k === 0 ? -0.75 : 0.75) + rand(-0.35, 0.35)
        const speed = speedForSize(childSize) * diff.speed * waveScale * rand(0.85, 1.2)
        g.asteroids.push(
          createAsteroid(a.x + rand(-6, 6), a.y + rand(-6, 6), childSize, 1, {
            vx: Math.cos(angle) * speed + a.vx * 0.3,
            vy: Math.sin(angle) * speed + a.vy * 0.3,
          }),
        )
      }
    }
  }

  function killUfo(award = true) {
    const g = gameRef.current
    if (!g.ufo) return
    const { x, y } = g.ufo
    g.ufo = null
    g.ufoTimer = rand(16, 24) * DIFFICULTIES[g.difficulty].ufoDelay
    explode(x, y, AMBER, 42, 320, 1)
    g.shake = Math.min(13, g.shake + 7)
    sfx.explosion(3)
    dropPickup(x, y)
    if (award) {
      const mult = registerKill()
      const points = 1000 * mult * DIFFICULTIES[g.difficulty].scoreMult
      addScore(points)
      g.ufos += 1
      addFloater(x, y - 26, `DISCO +${fmtPoints(points)}`, AMBER, 15)
    }
  }

  function killShip() {
    const g = gameRef.current
    const s = g.ship
    if (g.upgrades.shield > 0) {
      g.upgrades.shield -= 1
      s.vx *= -0.6
      s.vy *= -0.6
      s.invuln = 1.5
      g.shake = Math.min(14, g.shake + 6)
      g.flash = 0.08
      explode(s.x, s.y, SHIELD_BLUE, 26, 260, 0.6)
      sfx.shieldHit()
      addFloater(s.x, s.y - 30, 'ESCUDO ABSORVEU', SHIELD_BLUE, 11)
      syncHud()
      return
    }
    explode(s.x, s.y, PHOS, 64, 360, 1.3)
    explode(s.x, s.y, AMBER, 30, 220, 1)
    g.shake = 16
    g.flash = 0.2
    s.active = false
    s.thrusting = false
    g.combo = 0
    g.comboTimer = 0
    // Morte custa upgrades: cada sistema perde um nível
    g.upgrades.control = Math.max(0, g.upgrades.control - 1)
    g.upgrades.weapon = Math.max(0, g.upgrades.weapon - 1)
    g.lives -= 1
    sfx.shipDown()
    if (g.lives <= 0) g.gameOverTimer = 1.5
    else g.respawnTimer = 1.25
    syncHud()
  }

  function spawnUfo() {
    const g = gameRef.current
    const fromLeft = Math.random() < 0.5
    const diff = DIFFICULTIES[g.difficulty]
    g.ufo = {
      x: fromLeft ? -44 : g.w + 44,
      y: rand(90, Math.max(91, g.h - 90)),
      vx: (92 + g.wave * 7) * (0.7 + diff.speed * 0.3) * (fromLeft ? 1 : -1),
      vy: rand(-50, 50),
      shootTimer: 1.1,
      turnTimer: rand(1.2, 2.2),
      beepTimer: 0,
      beepHigh: true,
    }
    syncHud()
  }

  /* ---------------------------- simulação ---------------------------- */

  function updateWorld(dt: number) {
    const g = gameRef.current
    for (const a of g.asteroids) {
      a.x += a.vx * dt
      a.y += a.vy * dt
      a.angle += a.spin * dt
      wrapEntity(a, g, a.r + 8)
    }
    g.bullets = g.bullets.filter((b) => {
      b.life -= dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      wrapEntity(b, g, 4)
      return b.life > 0
    })
    g.enemyBullets = g.enemyBullets.filter((b) => {
      b.life -= dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      wrapEntity(b, g, 4)
      return b.life > 0
    })
    g.particles = g.particles.filter((p) => {
      p.life -= dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      const d = Math.exp(-p.drag * dt)
      p.vx *= d
      p.vy *= d
      return p.life > 0
    })
    g.pickups = g.pickups.filter((p) => {
      p.life -= dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      const d = Math.exp(-0.5 * dt)
      p.vx *= d
      p.vy *= d
      wrapEntity(p, g, 10)
      return p.life > 0
    })
    g.rings = g.rings.filter((r) => (r.life -= dt) > 0)
    g.floaters = g.floaters.filter((f) => {
      f.life -= dt
      f.y -= 42 * dt
      return f.life > 0
    })
  }

  function updateUfo(dt: number) {
    const g = gameRef.current
    const u = g.ufo
    if (!u) return
    u.turnTimer -= dt
    if (u.turnTimer <= 0) {
      u.vy = rand(-78, 78)
      u.turnTimer = rand(1.1, 2.3)
    }
    u.x += u.vx * dt
    u.y += u.vy * dt
    if (u.y < 72) u.vy = Math.abs(u.vy)
    if (u.y > g.h - 72) u.vy = -Math.abs(u.vy)

    u.beepTimer -= dt
    if (u.beepTimer <= 0) {
      u.beepTimer = 0.46
      u.beepHigh = !u.beepHigh
      sfx.ufoBeep(u.beepHigh)
    }

    u.shootTimer -= dt
    if (u.shootTimer <= 0) {
      const diff = DIFFICULTIES[g.difficulty]
      u.shootTimer = Math.max(0.85, 1.55 - g.wave * 0.07) * diff.ufoDelay
      if (g.ship.active && g.gameOverTimer <= 0) {
        const inaccuracy = Math.max(0.05, 0.36 - g.wave * 0.032)
        const a = Math.atan2(g.ship.y - u.y, g.ship.x - u.x) + rand(-inaccuracy, inaccuracy)
        g.enemyBullets.push({ x: u.x, y: u.y + 8, vx: Math.cos(a) * 325, vy: Math.sin(a) * 325, life: 2.4 })
        sfx.enemyShoot()
      }
    }

    if (u.x < -80 || u.x > g.w + 80) {
      g.ufo = null
      g.ufoTimer = rand(15, 22) * DIFFICULTIES[g.difficulty].ufoDelay
      syncHud()
    }
  }

  function updatePlaying(dt: number) {
    const g = gameRef.current
    const s = g.ship
    const input = inputRef.current
    g.elapsed += dt

    if (g.gameOverTimer > 0) {
      g.gameOverTimer -= dt
      updateUfo(dt)
      updateWorld(dt)
      if (g.gameOverTimer <= 0) endGame()
      return
    }

    g.fireCooldown -= dt
    g.hyperspaceCooldown = Math.max(0, g.hyperspaceCooldown - dt)
    if (g.comboTimer > 0) {
      g.comboTimer -= dt
      if (g.comboTimer <= 0) g.combo = 0
    }

    if (g.waveTransition > 0) {
      g.waveTransition -= dt
      if (g.waveTransition <= 0) {
        spawnWave()
        syncHud()
      }
    }

    if (!g.ufo && g.waveTransition <= 0) {
      g.ufoTimer -= dt
      if (g.ufoTimer <= 0) spawnUfo()
    }

    if (g.respawnTimer > 0) {
      g.respawnTimer -= dt
      if (g.respawnTimer <= 0) {
        s.x = g.w / 2
        s.y = g.h / 2
        s.vx = 0
        s.vy = 0
        s.angle = -Math.PI / 2
        s.active = true
        s.invuln = 3
        g.rings.push({ x: s.x, y: s.y, r: 8, life: 0.55, max: 0.55, color: MINT })
      }
    }

    /* nave — o coração do jogo: quase nada de atrito */
    if (s.active) {
      s.invuln = Math.max(0, s.invuln - dt)
      const fl = FLIGHT[g.upgrades.control]
      if (input.left) s.angle -= fl.turn * dt
      if (input.right) s.angle += fl.turn * dt
      s.thrusting = input.thrust
      s.braking = input.brake && !input.thrust

      if (input.thrust) {
        s.vx += Math.cos(s.angle) * fl.thrust * dt
        s.vy += Math.sin(s.angle) * fl.thrust * dt
        for (let i = 0; i < 2; i++) {
          if (Math.random() < 0.25) continue
          const spread = s.angle + Math.PI + rand(-0.24, 0.24)
          const speed = rand(120, 260)
          const max = rand(0.22, 0.5)
          g.particles.push({
            x: s.x - Math.cos(s.angle) * 13,
            y: s.y - Math.sin(s.angle) * 13,
            vx: Math.cos(spread) * speed + s.vx * 0.35,
            vy: Math.sin(spread) * speed + s.vy * 0.35,
            life: max,
            max,
            color: Math.random() < 0.3 ? '#FFE1A8' : AMBER,
            size: rand(1, 2.2),
            drag: 2.4,
            line: true,
          })
        }
      }

      const damping = Math.exp(-(s.braking ? fl.brake : fl.drift) * dt)
      s.vx *= damping
      s.vy *= damping
      const speed = Math.hypot(s.vx, s.vy)
      if (speed > fl.maxSpeed) {
        s.vx = (s.vx / speed) * fl.maxSpeed
        s.vy = (s.vy / speed) * fl.maxSpeed
      }
      s.x += s.vx * dt
      s.y += s.vy * dt
      wrapEntity(s, g, 22)

      if (input.fire && g.fireCooldown <= 0) shoot()
    } else {
      s.thrusting = false
      s.braking = false
    }

    updateUfo(dt)
    updateWorld(dt)

    /* coleta de upgrades */
    if (s.active) {
      for (let i = g.pickups.length - 1; i >= 0; i--) {
        const p = g.pickups[i]
        if (dist(p.x, p.y, s.x, s.y) < 26) {
          g.pickups.splice(i, 1)
          applyPickup(p)
        }
      }
    }

    /* tiros nossos */
    for (let i = g.bullets.length - 1; i >= 0; i--) {
      const b = g.bullets[i]
      if (g.ufo && dist(b.x, b.y, g.ufo.x, g.ufo.y) < 24) {
        g.bullets.splice(i, 1)
        g.hits += 1
        killUfo(true)
        continue
      }
      for (let j = g.asteroids.length - 1; j >= 0; j--) {
        const a = g.asteroids[j]
        if (dist(b.x, b.y, a.x, a.y) < a.r * 0.95) {
          g.bullets.splice(i, 1)
          g.hits += 1
          destroyAsteroid(j)
          break
        }
      }
    }

    /* tiros do disco */
    if (s.active && s.invuln <= 0) {
      for (let i = g.enemyBullets.length - 1; i >= 0; i--) {
        const b = g.enemyBullets[i]
        if (dist(b.x, b.y, s.x, s.y) < 13) {
          g.enemyBullets.splice(i, 1)
          killShip()
          break
        }
      }
    }

    /* casco contra pedra (e contra disco) */
    if (s.active && s.invuln <= 0) {
      const rockIdx = g.asteroids.findIndex((a) => dist(s.x, s.y, a.x, a.y) < a.r * 0.86 + 10)
      if (rockIdx >= 0) {
        // Com escudo, a rocha é esmagada no impacto
        if (g.upgrades.shield > 0) destroyAsteroid(rockIdx)
        killShip()
      }
      else if (g.ufo && dist(s.x, s.y, g.ufo.x, g.ufo.y) < 34) {
        killUfo(false)
        killShip()
      }
    }

    /* setor limpo? próxima onda, com respiro */
    if (g.asteroids.length === 0 && g.waveTransition <= 0 && g.gameOverTimer <= 0) {
      const bonus = 250 * g.wave * DIFFICULTIES[g.difficulty].scoreMult
      addScore(bonus)
      g.enemyBullets = []
      g.wave += 1
      g.waveTransition = 1.95
      showBanner(`ONDA ${String(g.wave).padStart(2, '0')}`, `SETOR LIMPO · BÔNUS +${fmtPoints(bonus)}`)
      sfx.wave()
      syncHud()
    }
  }

  function step(dt: number) {
    const g = gameRef.current
    const current = phaseRef.current
    if (current !== 'paused') {
      g.time += dt
      g.shake *= Math.exp(-6 * dt)
      if (g.shake < 0.08) g.shake = 0
      g.flash = Math.max(0, g.flash - dt * 0.55)
      if (current === 'playing') {
        updatePlaying(dt)
        g.syncTimer -= dt
        if (g.syncTimer <= 0) {
          g.syncTimer = 0.08
          if (phaseRef.current === 'playing') syncHud()
        }
      } else {
        updateWorld(dt)
      }
    }
    const a = audioRef.current
    if (a) {
      const on = current === 'playing' && g.ship.active && g.ship.thrusting
      a.thrustGain.gain.setTargetAtTime(on ? 0.14 : 0, a.ctx.currentTime, 0.07)
    }
  }

  /* ------------------------------ desenho ---------------------------- */

  function draw() {
    const canvas = canvasRef.current
    const g = gameRef.current
    if (!canvas || g.w === 0) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0)
    ctx.globalAlpha = 1
    ctx.shadowBlur = 0
    ctx.fillStyle = '#020504'
    ctx.fillRect(0, 0, g.w, g.h)

    // estrelas e marcos da carta de navegação
    for (const star of g.stars) {
      const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(g.time * star.speed + star.phase))
      ctx.globalAlpha = twinkle * 0.75
      ctx.fillStyle = star.warm ? '#FFE1A8' : '#DFFFE8'
      ctx.beginPath()
      ctx.arc(star.x, star.y, star.r, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.strokeStyle = 'rgba(201,255,214,0.055)'
    ctx.lineWidth = 1
    for (let x = 72; x < g.w; x += 144) {
      for (let y = 72; y < g.h; y += 144) {
        ctx.beginPath()
        ctx.moveTo(x - 5, y)
        ctx.lineTo(x + 5, y)
        ctx.moveTo(x, y - 5)
        ctx.lineTo(x, y + 5)
        ctx.stroke()
      }
    }

    ctx.save()
    if (g.shake > 0) ctx.translate(rand(-g.shake, g.shake), rand(-g.shake, g.shake))

    // ondas de choque
    for (const r of g.rings) {
      const p = 1 - r.life / r.max
      ctx.globalAlpha = (1 - p) * 0.55
      ctx.strokeStyle = r.color
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.arc(r.x, r.y, r.r + p * 52, 0, TAU)
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // rochas
    for (const a of g.asteroids) {
      ctx.save()
      ctx.translate(a.x, a.y)
      ctx.rotate(a.angle)
      const path = (scale: number) => {
        ctx.beginPath()
        a.vertices.forEach((v, i) => {
          const ang = (i / a.vertices.length) * TAU
          const px = Math.cos(ang) * a.r * v * scale
          const py = Math.sin(ang) * a.r * v * scale
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        })
        ctx.closePath()
      }
      path(1)
      ctx.fillStyle = a.size === 3 ? '#081009' : '#0A120B'
      ctx.fill()
      ctx.strokeStyle = a.size === 1 ? '#E4FFEB' : PHOS
      ctx.lineWidth = 1.6
      ctx.lineJoin = 'round'
      ctx.stroke()
      path(0.68)
      ctx.strokeStyle = 'rgba(201,255,214,0.13)'
      ctx.lineWidth = 1
      ctx.stroke()
      for (const c of a.craters) {
        ctx.beginPath()
        ctx.ellipse(c.x * a.r, c.y * a.r, c.r * a.r, c.r * a.r * 0.72, c.x * 3, 0, TAU)
        ctx.strokeStyle = c.amber ? 'rgba(255,179,46,0.6)' : 'rgba(201,255,214,0.28)'
        ctx.stroke()
      }
      ctx.restore()
    }

    // disco voador
    if (g.ufo) {
      const u = g.ufo
      ctx.save()
      ctx.translate(u.x, u.y + Math.sin(g.time * 3.2) * 3)
      ctx.shadowColor = AMBER
      ctx.shadowBlur = 16
      ctx.strokeStyle = AMBER
      ctx.fillStyle = '#170F02'
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.arc(0, -3, 11, Math.PI, 0)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.ellipse(0, 2, 26, 7.5, 0, 0, TAU)
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.ellipse(0, 8, 13, 4, 0, 0, Math.PI)
      ctx.stroke()
      ctx.shadowBlur = 0
      ctx.fillStyle = AMBER
      ctx.beginPath()
      ctx.arc(0, -8, 3, 0, TAU)
      ctx.fill()
      for (let i = 0; i < 5; i++) {
        const on = Math.floor(g.time * 6 + i) % 2 === 0
        ctx.fillStyle = on ? DANGER : 'rgba(255,179,46,0.35)'
        ctx.beginPath()
        ctx.arc(-18 + i * 9, 2.5, 2, 0, TAU)
        ctx.fill()
      }
      ctx.restore()
    }

    // upgrades flutuando
    for (const p of g.pickups) {
      if (p.life < 2.5 && Math.floor(g.time * 10) % 2 === 0) continue
      const col = p.kind === 'control' ? MINT : p.kind === 'weapon' ? AMBER : SHIELD_BLUE
      const pulse = 1 + Math.sin(g.time * 5 + p.x) * 0.08
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.scale(pulse, pulse)
      // só o ícone, com brilho de neon, sem moldura
      ctx.shadowColor = col
      ctx.shadowBlur = 14
      ctx.lineJoin = 'round'
      ctx.lineWidth = 1.5
      ctx.strokeStyle = col
      ctx.fillStyle = col
      if (p.kind === 'shield') {
        // escudo heráldico
        ctx.beginPath()
        ctx.moveTo(0, -9)
        ctx.lineTo(8, -6)
        ctx.lineTo(8, 0.5)
        ctx.quadraticCurveTo(8, 7, 0, 10)
        ctx.quadraticCurveTo(-8, 7, -8, 0.5)
        ctx.lineTo(-8, -6)
        ctx.closePath()
        ctx.fillStyle = 'rgba(143,227,255,0.18)'
        ctx.fill()
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(0, -4)
        ctx.lineTo(0, 5)
        ctx.moveTo(-4, 0)
        ctx.lineTo(4, 0)
        ctx.stroke()
      } else if (p.kind === 'weapon') {
        // munição: cartucho com ponta
        ctx.beginPath()
        ctx.moveTo(-4, -1)
        ctx.quadraticCurveTo(-4, -10, 0, -11)
        ctx.quadraticCurveTo(4, -10, 4, -1)
        ctx.closePath()
        ctx.fillStyle = 'rgba(255,179,46,0.25)'
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = col
        ctx.fillRect(-4.5, -1, 9, 11)
        ctx.strokeRect(-4.5, -1, 9, 11)
        ctx.fillStyle = '#031008'
        ctx.fillRect(-4.5, 4, 9, 1.6)
      } else {
        // controle de videogame
        ctx.beginPath()
        ctx.roundRect(-11, -6.5, 22, 13, 6)
        ctx.fillStyle = 'rgba(125,255,168,0.18)'
        ctx.fill()
        ctx.stroke()
        // direcional
        ctx.fillRect(-8.5, -1, 5, 2)
        ctx.fillRect(-7, -2.5, 2, 5)
        // botões
        ctx.beginPath()
        ctx.arc(5, -1.5, 1.3, 0, TAU)
        ctx.arc(7.8, 1.2, 1.3, 0, TAU)
        ctx.fill()
      }
      ctx.restore()
    }
    ctx.textBaseline = 'alphabetic'

    // tiros
    for (const b of g.bullets) {
      ctx.strokeStyle = 'rgba(125,255,168,0.45)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(b.x - b.vx * 0.018, b.y - b.vy * 0.018)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
      ctx.fillStyle = '#EAFFF0'
      ctx.shadowColor = MINT
      ctx.shadowBlur = 10
      ctx.beginPath()
      ctx.arc(b.x, b.y, 2.2, 0, TAU)
      ctx.fill()
      ctx.shadowBlur = 0
    }
    for (const b of g.enemyBullets) {
      ctx.fillStyle = DANGER
      ctx.shadowColor = DANGER
      ctx.shadowBlur = 12
      ctx.beginPath()
      ctx.arc(b.x, b.y, 3, 0, TAU)
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = 'rgba(255,92,57,0.5)'
      ctx.beginPath()
      ctx.arc(b.x, b.y, 6.5, 0, TAU)
      ctx.stroke()
    }

    // nave
    const s = g.ship
    if (s.active) {
      const blinking = s.invuln > 0 && Math.floor(g.time * 9) % 2 === 0
      ctx.save()
      ctx.translate(s.x, s.y)

      if (s.invuln > 0) {
        ctx.save()
        ctx.rotate(g.time * 1.6)
        ctx.globalAlpha = Math.min(1, s.invuln) * 0.5
        ctx.strokeStyle = MINT
        ctx.lineWidth = 1.2
        ctx.setLineDash([4, 8])
        ctx.beginPath()
        ctx.arc(0, 0, 28, 0, TAU)
        ctx.stroke()
        ctx.restore()
      }

      if (g.upgrades.shield > 0) {
        const n = g.upgrades.shield
        const seg = TAU / SHIELD_MAX
        ctx.save()
        ctx.rotate(g.time * 0.6)
        ctx.strokeStyle = SHIELD_BLUE
        ctx.lineWidth = 2
        ctx.shadowColor = SHIELD_BLUE
        ctx.shadowBlur = 12
        for (let i = 0; i < n; i++) {
          ctx.beginPath()
          ctx.arc(0, 0, 30, i * seg + 0.14, (i + 1) * seg - 0.14)
          ctx.stroke()
        }
        ctx.restore()
      }

      ctx.rotate(s.angle)
      ctx.globalAlpha = blinking ? 0.3 : 1

      if (s.thrusting) {
        const len = 17 + Math.random() * 15
        ctx.fillStyle = 'rgba(255,140,40,0.9)'
        ctx.shadowColor = AMBER
        ctx.shadowBlur = 18
        ctx.beginPath()
        ctx.moveTo(-10, -5.5)
        ctx.lineTo(-10 - len, 0)
        ctx.lineTo(-10, 5.5)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = '#FFE9BC'
        ctx.beginPath()
        ctx.moveTo(-10, -2.6)
        ctx.lineTo(-10 - len * 0.58, 0)
        ctx.lineTo(-10, 2.6)
        ctx.closePath()
        ctx.fill()
        ctx.shadowBlur = 0
      }
      if (s.braking) {
        ctx.strokeStyle = 'rgba(125,255,168,0.8)'
        ctx.lineWidth = 1.6
        for (const off of [-9, 9]) {
          ctx.beginPath()
          ctx.moveTo(8, off)
          ctx.lineTo(17 + Math.random() * 5, off * 1.35)
          ctx.stroke()
        }
      }

      ctx.beginPath()
      ctx.moveTo(22, 0)
      ctx.lineTo(5, 6)
      ctx.lineTo(-14, 16)
      ctx.lineTo(-9, 6)
      ctx.lineTo(-11, 0)
      ctx.lineTo(-9, -6)
      ctx.lineTo(-14, -16)
      ctx.lineTo(5, -6)
      ctx.closePath()
      ctx.fillStyle = '#07130C'
      ctx.fill()
      ctx.strokeStyle = '#E4FFEB'
      ctx.lineWidth = 1.9
      ctx.lineJoin = 'round'
      ctx.shadowColor = MINT
      ctx.shadowBlur = 13
      ctx.stroke()
      ctx.shadowBlur = 0

      ctx.strokeStyle = 'rgba(201,255,214,0.5)'
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.moveTo(5, 6)
      ctx.lineTo(-8, 3)
      ctx.moveTo(5, -6)
      ctx.lineTo(-8, -3)
      ctx.stroke()

      ctx.strokeStyle = AMBER
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.ellipse(8, 0, 6.5, 2.9, 0, 0, TAU)
      ctx.stroke()
      ctx.restore()
      ctx.globalAlpha = 1
    }

    // detritos e fagulhas
    for (const p of g.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max)
      ctx.strokeStyle = p.color
      ctx.fillStyle = p.color
      if (p.line) {
        ctx.lineWidth = p.size * 0.8
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035)
        ctx.stroke()
      } else {
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size, 0, TAU)
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1

    // pontos flutuantes
    ctx.textAlign = 'center'
    for (const f of g.floaters) {
      ctx.globalAlpha = Math.min(1, (f.life / f.max) * 1.6)
      ctx.fillStyle = f.color
      ctx.font = `600 ${f.size}px "IBM Plex Mono", monospace`
      ctx.fillText(f.text, f.x, f.y)
    }
    ctx.globalAlpha = 1
    ctx.restore()

    if (g.flash > 0) {
      ctx.fillStyle = `rgba(255,170,80,${g.flash})`
      ctx.fillRect(0, 0, g.w, g.h)
    }
  }

  /* ------------------------------ efeitos ---------------------------- */

  useEffect(() => {
    const screen = screenRef.current
    const canvas = canvasRef.current
    if (!screen || !canvas) return
    const resize = () => {
      const rect = screen.getBoundingClientRect()
      const g = gameRef.current
      const first = g.w === 0
      g.w = rect.width
      g.h = rect.height
      g.dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(g.w * g.dpr)
      canvas.height = Math.round(g.h * g.dpr)
      canvas.style.width = `${g.w}px`
      canvas.style.height = `${g.h}px`
      g.stars = createStars(g.w, g.h)
      if (first) {
        g.ship.x = g.w / 2
        g.ship.y = g.h / 2
        spawnAttract()
        syncHud()
      } else {
        const clampIn = (e: { x: number; y: number }) => {
          e.x = Math.min(Math.max(e.x, 10), g.w - 10)
          e.y = Math.min(Math.max(e.y, 10), g.h - 10)
        }
        clampIn(g.ship)
        g.asteroids.forEach(clampIn)
      }
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(screen)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      step(dt)
      draw()
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const gameKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space']
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (gameKeys.includes(e.code)) e.preventDefault()
      const input = inputRef.current
      switch (e.code) {
        case 'ArrowLeft':
        case 'KeyA':
          input.left = true
          break
        case 'ArrowRight':
        case 'KeyD':
          input.right = true
          break
        case 'ArrowUp':
        case 'KeyW':
          input.thrust = true
          break
        case 'ArrowDown':
        case 'KeyS':
          input.brake = true
          break
        case 'Space':
          input.fire = true
          break
        case 'KeyH':
        case 'ShiftLeft':
        case 'ShiftRight':
          if (!e.repeat) hyperspace()
          break
        case 'Enter':
          if (phaseRef.current === 'menu' || phaseRef.current === 'gameover') startGame()
          break
        case 'KeyP':
        case 'Escape':
          togglePause()
          break
        case 'KeyM':
          toggleMute()
          break
        case 'KeyR':
          if (phaseRef.current === 'paused' || phaseRef.current === 'gameover') startGame()
          break
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      const input = inputRef.current
      switch (e.code) {
        case 'ArrowLeft':
        case 'KeyA':
          input.left = false
          break
        case 'ArrowRight':
        case 'KeyD':
          input.right = false
          break
        case 'ArrowUp':
        case 'KeyW':
          input.thrust = false
          break
        case 'ArrowDown':
        case 'KeyS':
          input.brake = false
          break
        case 'Space':
          input.fire = false
          break
      }
    }
    const onBlur = () => {
      inputRef.current = { left: false, right: false, thrust: false, brake: false, fire: false }
    }
    const onVisibility = () => {
      if (document.hidden && phaseRef.current === 'playing') setPhaseBoth('paused')
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibility)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!banner) return
    const t = window.setTimeout(() => setBanner(null), 1950)
    return () => window.clearTimeout(t)
  }, [banner])

  /* ------------------------------ placar ----------------------------- */

  function saveScore(e: FormEvent) {
    e.preventDefault()
    const name = (initials.trim() || 'ACE').toUpperCase().slice(0, 3)
    const entry: ScoreEntry = { name, score: hud.score, wave: hud.wave, mode: DIFFICULTIES[difficulty].label }
    const next = [...scores, entry].sort((a, b) => b.score - a.score).slice(0, 5)
    setScores(next)
    setScoreSaved(true)
    try {
      localStorage.setItem('asteroides-placar-v1', JSON.stringify(next))
    } catch {
      /* idem */
    }
  }

  function chooseDifficulty(id: DifficultyId) {
    difficultyRef.current = id
    setDifficulty(id)
    if (phaseRef.current === 'menu') {
      gameRef.current.lives = DIFFICULTIES[id].lives
      syncHud()
    }
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void appRef.current?.requestFullscreen?.()
  }

  const diff = DIFFICULTIES[difficulty]
  const accuracy = hud.shots ? Math.round((hud.hits / hud.shots) * 100) : 0
  const status =
    phase === 'menu'
      ? 'SETOR 7 · AGUARDANDO PILOTO'
      : phase === 'playing'
        ? 'SETOR 7 · EM COMBATE'
        : phase === 'paused'
          ? 'SETOR 7 · SUSPENSO'
          : 'SETOR 7 · SINAL PERDIDO'

  return (
    <div ref={appRef} className="flex h-[100dvh] flex-col overflow-hidden bg-void font-sans text-phosphor">
      {/* ------------------------------- topo ------------------------------- */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-screen text-signal">
            <Orbit className="h-4.5 w-4.5" />
          </span>
          <span className="leading-none">
            <span className="block text-[15px] font-bold tracking-[0.08em] text-white">
              VETOR<span className="text-signal">/</span>79
            </span>
            <span className="mt-1 block font-mono text-[8.5px] tracking-[0.24em] text-white/35">DEFESA ORBITAL</span>
          </span>
        </div>

        <p className="hidden items-center gap-2.5 font-mono text-[10px] tracking-[0.22em] text-white/40 md:flex">
          <span className={`h-1.5 w-1.5 rounded-full ${phase === 'gameover' ? 'bg-danger' : 'animate-pulse bg-mint'}`} />
          {status}
        </p>

        <div className="flex items-center gap-2">
          {(phase === 'playing' || phase === 'paused') && (
            <button
              type="button"
              onClick={togglePause}
              aria-label={phase === 'playing' ? 'Pausar' : 'Continuar'}
              title={phase === 'playing' ? 'Pausar (P)' : 'Continuar (P)'}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-white/70 transition hover:border-phosphor/40 hover:text-phosphor"
            >
              {phase === 'playing' ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              ensureAudio()
              toggleMute()
            }}
            aria-label={muted ? 'Ligar o som' : 'Silenciar'}
            title="Som (M)"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-white/70 transition hover:border-phosphor/40 hover:text-phosphor"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Tela cheia"
            title="Tela cheia"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-white/70 transition hover:border-phosphor/40 hover:text-phosphor"
          >
            <Maximize className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* ------------------------------ monitor ------------------------------ */}
      <main className="min-h-0 flex-1 px-3 sm:px-5">
        <div
          ref={screenRef}
          className="relative h-full overflow-hidden rounded-[20px] border border-line bg-screen shadow-[0_30px_80px_rgba(0,0,0,0.55),0_0_0_1px_rgba(201,255,214,0.03),0_0_90px_rgba(125,255,168,0.05)]"
        >
          <canvas ref={canvasRef} className="absolute inset-0 block touch-none" aria-label="Campo de asteroides" role="img" />

          {/* HUD */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-4 px-5 pt-4 sm:px-7 sm:pt-5">
            <div className="w-1/3">
              <p className="font-mono text-[9px] tracking-[0.3em] text-white/40">PLACAR</p>
              <p className="text-glow mt-1 font-mono text-xl font-semibold tracking-wider text-phosphor tabular-nums sm:text-2xl">
                {String(hud.score).padStart(6, '0')}
              </p>
              <div className="mt-1.5 flex h-4 items-center gap-1 text-phosphor/90" aria-label={`${hud.lives} vidas`}>
                {Array.from({ length: Math.min(hud.lives, 7) }).map((_, i) => (
                  <ShipMark key={i} className="h-3.5 w-3.5" />
                ))}
                {hud.lives > 7 && <span className="font-mono text-[10px] text-phosphor/70">+{hud.lives - 7}</span>}
              </div>
              {phase === 'playing' && hud.combo >= 2 && (
                <div className="mt-2.5 w-32">
                  <p className="font-mono text-[10px] font-semibold tracking-[0.14em] text-signal">
                    SEQUÊNCIA {hud.combo} · ×{hud.multiplier}
                  </p>
                  <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-signal transition-[width] duration-100" style={{ width: `${Math.max(0, (hud.comboTimer / 3) * 100)}%` }} />
                  </div>
                </div>
              )}
            </div>

            <div className="w-1/3 pt-0.5 text-center">
              <p className="font-mono text-[9px] tracking-[0.3em] text-white/40">RECORDE</p>
              <p className="mt-1 font-mono text-sm font-medium tracking-wider text-white/75 tabular-nums sm:text-base">
                {String(hud.high).padStart(6, '0')}
              </p>
              {hud.ufo && phase === 'playing' && (
                <p className="animate-blink-soft mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-signal/40 bg-black/50 px-2.5 py-1 font-mono text-[9px] font-semibold tracking-[0.18em] text-signal">
                  <Radar className="h-3 w-3" /> SINAL DESCONHECIDO
                </p>
              )}
            </div>

            <div className="w-1/3 text-right">
              <p className="font-mono text-[9px] tracking-[0.3em] text-white/40">ONDA</p>
              <p className="text-glow mt-1 font-mono text-xl font-semibold tracking-wider text-phosphor tabular-nums sm:text-2xl">
                {String(hud.wave).padStart(2, '0')}
              </p>
              <p className="mt-1.5 font-mono text-[9px] tracking-[0.22em] text-white/35 uppercase">{diff.label}</p>
            </div>
          </div>

          {/* rodapé do HUD */}
          {(phase === 'playing' || phase === 'paused') && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 hidden items-end justify-between px-7 pb-5 sm:flex [@media(pointer:coarse)]:hidden">
              <div className="w-44">
                <p className={`flex items-center gap-1.5 font-mono text-[9.5px] tracking-[0.18em] ${hud.hyperspace <= 0 ? 'text-mint' : 'text-white/35'}`}>
                  <Zap className="h-3 w-3" />
                  {hud.hyperspace <= 0 ? 'H · HIPERSALTO PRONTO' : 'HIPERSALTO RECARREGANDO'}
                </p>
                <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-mint transition-[width] duration-100"
                    style={{ width: `${(1 - hud.hyperspace / 3) * 100}%` }}
                  />
                </div>
              </div>
              <p className="font-mono text-[9.5px] tracking-[0.18em] text-white/35">
                {hud.rocks} {hud.rocks === 1 ? 'ROCHA' : 'ROCHAS'} NO SETOR
              </p>
            </div>
          )}

          {/* upgrades da nave */}
          {(phase === 'playing' || phase === 'paused') && (
            <div className="pointer-events-none absolute top-[104px] right-4 z-20 flex flex-col items-end gap-1.5 sm:right-7">
              <UpgradeChip label="CONTROLE" level={hud.upgrades.control} max={MAX_LEVEL} color={MINT} />
              <UpgradeChip label="ARMA" level={hud.upgrades.weapon} max={MAX_LEVEL} color={AMBER} />
              <UpgradeChip label="ESCUDO" level={hud.upgrades.shield} max={SHIELD_MAX} color={SHIELD_BLUE} />
            </div>
          )}

          {/* anúncio de onda */}
          {banner && phase === 'playing' && (
            <div key={banner.id} className="animate-wave-banner pointer-events-none absolute inset-x-0 top-[24%] z-30 flex flex-col items-center px-6 text-center">
              <span className="flex items-center gap-4">
                <span className="h-px w-10 bg-phosphor/40 sm:w-16" />
                <ShipMark className="h-4 w-4 text-signal" />
                <span className="h-px w-10 bg-phosphor/40 sm:w-16" />
              </span>
              <p className="text-glow mt-3 text-5xl font-bold tracking-[-0.03em] text-white sm:text-7xl">{banner.title}</p>
              <p className="mt-2.5 font-mono text-[10px] font-semibold tracking-[0.3em] text-signal sm:text-[11px]">{banner.sub}</p>
            </div>
          )}

          {/* ------------------------------- menu ------------------------------- */}
          {phase === 'menu' && (
            <div className="absolute inset-0 z-10 flex overflow-y-auto bg-[#020504]/45">
              <div className="animate-rise m-auto w-full max-w-3xl px-5 py-20 text-center sm:py-16">
                <p className="flex items-center justify-center gap-4 font-mono text-[9.5px] tracking-[0.34em] text-white/50 sm:text-[10.5px]">
                  <span className="h-px w-8 bg-white/25 sm:w-14" />
                  A ÚLTIMA NAVE DO SETOR 7
                  <span className="h-px w-8 bg-white/25 sm:w-14" />
                </p>
                <h1 className="text-glow mt-4 text-[clamp(2.75rem,8.5vw,7.25rem)] leading-[0.88] font-bold tracking-[-0.045em] text-white">
                  ASTER<span className="text-glow-amber text-signal">O</span>IDES
                </h1>
                <p className="mx-auto mt-5 max-w-xl text-sm leading-relaxed text-white/65 sm:text-[15px]">
                  Quebre as rochas antes que elas quebrem você. A nave desliza sem atrito, o disco voador mira de
                  verdade — e ficar parado nunca foi um plano. Rochas e discos derrubados podem deixar upgrades: controle, arma e escudo.
                </p>

                <div className="mx-auto mt-7 grid max-w-2xl grid-cols-3 gap-1.5 rounded-2xl border border-white/10 bg-black/55 p-1.5 backdrop-blur-sm" role="group" aria-label="Dificuldade">
                  {Object.values(DIFFICULTIES).map((d) => {
                    const selected = d.id === difficulty
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => chooseDifficulty(d.id)}
                        aria-pressed={selected}
                        className={`rounded-[11px] px-3 py-3 text-left transition sm:px-4 ${selected ? 'bg-phosphor text-black shadow-[0_0_24px_rgba(125,255,168,0.25)]' : 'text-white hover:bg-white/[0.06]'}`}
                      >
                        <span className="flex items-center justify-between gap-2 text-sm font-semibold sm:text-[15px]">
                          {d.label}
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${selected ? 'bg-black' : 'bg-white/20'}`} />
                        </span>
                        <span className={`mt-1 hidden font-mono text-[9.5px] leading-tight tracking-wide sm:block ${selected ? 'text-black/60' : 'text-white/40'}`}>
                          {d.desc}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <button
                  type="button"
                  onClick={startGame}
                  className="group mt-6 inline-flex items-center gap-3 rounded-full bg-signal py-3.5 pr-5 pl-7 text-base font-bold text-black shadow-[0_10px_36px_rgba(255,179,46,0.28)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_44px_rgba(255,179,46,0.4)] active:translate-y-0"
                >
                  <Play className="h-5 w-5 fill-current" />
                  Entrar em órbita
                  <span className="hidden rounded-md border border-black/25 px-2 py-1 font-mono text-[9px] font-semibold tracking-[0.14em] sm:block">ENTER</span>
                </button>

                {scores.length > 0 ? (
                  <p className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 font-mono text-[10px] tracking-[0.14em] text-white/45">
                    <span className="inline-flex items-center gap-1.5 text-signal">
                      <Trophy className="h-3.5 w-3.5" /> PLACAR
                    </span>
                    {scores.slice(0, 3).map((s, i) => (
                      <span key={`${s.name}-${s.score}-${i}`}>
                        {i + 1}. <span className="text-phosphor">{s.name}</span> {fmtPoints(s.score)}
                      </span>
                    ))}
                  </p>
                ) : (
                  <p className="mt-6 font-mono text-[10px] tracking-[0.14em] text-white/35">
                    NENHUM RECORDE AINDA — O SETOR ESTÁ ESPERANDO
                  </p>
                )}
              </div>

              <p className="pointer-events-none absolute bottom-5 left-7 hidden font-mono text-[9px] tracking-[0.22em] text-white/30 sm:block">
                VETOR/79 · EDIÇÃO VETOR
              </p>
              <p className="pointer-events-none absolute right-7 bottom-5 hidden font-mono text-[9px] tracking-[0.22em] text-white/30 sm:block">
                1 PILOTO · SEM MOEDAS
              </p>
            </div>
          )}

          {/* ------------------------------- pausa ------------------------------ */}
          {phase === 'paused' && (
            <div className="absolute inset-0 z-40 flex bg-black/65 backdrop-blur-[2px]">
              <div className="animate-rise m-auto px-6 py-12 text-center">
                <p className="font-mono text-[10px] tracking-[0.34em] text-signal">COMBATE SUSPENSO</p>
                <h2 className="text-glow mt-3 text-6xl font-bold tracking-[-0.04em] text-white sm:text-7xl">PAUSA</h2>
                <p className="mt-3 text-sm text-white/55">Respire. As rochas são pacientes.</p>
                <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={togglePause}
                    className="inline-flex items-center gap-2.5 rounded-full bg-signal px-6 py-3 text-sm font-bold text-black transition hover:-translate-y-0.5"
                  >
                    <Play className="h-4 w-4 fill-current" /> Continuar
                  </button>
                  <button
                    type="button"
                    onClick={startGame}
                    className="inline-flex items-center gap-2.5 rounded-full border border-white/20 px-5 py-3 text-sm font-semibold text-white transition hover:border-phosphor/50 hover:text-phosphor"
                  >
                    <RotateCcw className="h-4 w-4" /> Reiniciar
                  </button>
                  <button
                    type="button"
                    onClick={goMenu}
                    className="inline-flex items-center gap-2.5 rounded-full border border-white/20 px-5 py-3 text-sm font-semibold text-white transition hover:border-phosphor/50 hover:text-phosphor"
                  >
                    <Home className="h-4 w-4" /> Menu
                  </button>
                </div>
                <p className="mt-7 hidden items-center justify-center gap-2 font-mono text-[10px] tracking-[0.14em] text-white/35 sm:flex">
                  <Kbd>P</Kbd> CONTINUAR <span className="text-white/15">/</span> <Kbd>R</Kbd> REINICIAR
                </p>
              </div>
            </div>
          )}

          {/* ----------------------------- fim de jogo ----------------------------- */}
          {phase === 'gameover' && (
            <div className="absolute inset-0 z-40 flex overflow-y-auto bg-black/70 backdrop-blur-[2px]">
              <div className="animate-rise m-auto w-full max-w-2xl px-5 py-10 text-center">
                <p className="font-mono text-[10px] tracking-[0.34em] text-danger">SINAL PERDIDO // SETOR 7</p>
                <h2 className="mt-3 text-[clamp(2.6rem,7vw,5rem)] leading-[0.9] font-bold tracking-[-0.04em] text-white">
                  NAVE PERDIDA
                </h2>

                {isNewRecord && (
                  <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-signal/50 bg-signal/10 px-3.5 py-1.5 font-mono text-[10px] font-semibold tracking-[0.2em] text-signal">
                    <Trophy className="h-3.5 w-3.5" /> NOVO RECORDE DO SETOR
                  </p>
                )}

                <p className="text-glow mt-4 font-mono text-5xl font-semibold tracking-tight text-phosphor tabular-nums sm:text-6xl">
                  {fmtPoints(hud.score)}
                </p>
                <p className="mt-1 font-mono text-[9px] tracking-[0.3em] text-white/40">PONTOS · {diff.label.toUpperCase()}</p>

                <dl className="mx-auto mt-7 grid max-w-lg grid-cols-4 divide-x divide-white/10 border-y border-white/10 py-4">
                  {[
                    ['ONDA', String(hud.wave).padStart(2, '0')],
                    ['ROCHAS', String(hud.destroyed)],
                    ['PRECISÃO', `${accuracy}%`],
                    ['TEMPO', fmtTime(hud.elapsed)],
                  ].map(([label, value]) => (
                    <div key={label} className="px-2">
                      <dd className="font-mono text-lg font-semibold text-white tabular-nums sm:text-xl">{value}</dd>
                      <dt className="mt-1 font-mono text-[8.5px] tracking-[0.22em] text-white/35">{label}</dt>
                    </div>
                  ))}
                </dl>
                {hud.ufos > 0 && (
                  <p className="mt-3 font-mono text-[10px] tracking-[0.16em] text-signal/90">
                    + {hud.ufos} {hud.ufos === 1 ? 'DISCO VOADOR DERRUBADO' : 'DISCOS VOADORES DERRUBADOS'}
                  </p>
                )}

                {!scoreSaved && hud.score > 0 ? (
                  <form onSubmit={saveScore} className="mt-7 flex items-center justify-center gap-2.5">
                    <label htmlFor="initials" className="sr-only">
                      Suas iniciais, três letras
                    </label>
                    <input
                      id="initials"
                      value={initials}
                      onChange={(e) => setInitials(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 3))}
                      placeholder="ACE"
                      autoComplete="off"
                      className="h-12 w-28 rounded-xl border border-phosphor/30 bg-black/70 text-center font-mono text-lg font-semibold tracking-[0.45em] text-phosphor uppercase caret-signal outline-none placeholder:text-white/20 focus:border-phosphor/70"
                    />
                    <button
                      type="submit"
                      className="h-12 rounded-xl border border-white/20 px-5 text-sm font-semibold text-white transition hover:border-phosphor/60 hover:text-phosphor"
                    >
                      Assinar o placar
                    </button>
                  </form>
                ) : (
                  scores.length > 0 && (
                    <ol className="mx-auto mt-7 w-full max-w-sm space-y-1 text-left">
                      {scores.map((s, i) => (
                        <li
                          key={`${s.name}-${s.score}-${i}`}
                          className="flex items-center gap-3 rounded-lg border border-white/[0.07] bg-black/45 px-3.5 py-2 font-mono text-xs"
                        >
                          <span className={i === 0 ? 'text-signal' : 'text-white/30'}>{i + 1}.</span>
                          <span className="font-semibold tracking-[0.25em] text-phosphor">{s.name}</span>
                          <span className="text-[9.5px] tracking-[0.12em] text-white/35 uppercase">
                            onda {s.wave} · {s.mode}
                          </span>
                          <span className="ml-auto font-semibold text-white tabular-nums">{fmtPoints(s.score)}</span>
                        </li>
                      ))}
                    </ol>
                  )
                )}

                <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={startGame}
                    className="inline-flex items-center gap-2.5 rounded-full bg-signal px-7 py-3.5 text-[15px] font-bold text-black shadow-[0_10px_36px_rgba(255,179,46,0.25)] transition hover:-translate-y-0.5"
                  >
                    <RotateCcw className="h-4.5 w-4.5" /> Voar de novo
                  </button>
                  <button
                    type="button"
                    onClick={goMenu}
                    className="inline-flex items-center gap-2.5 rounded-full border border-white/20 px-6 py-3.5 text-[15px] font-semibold text-white transition hover:border-phosphor/50 hover:text-phosphor"
                  >
                    <Home className="h-4.5 w-4.5" /> Menu
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* --------------------------- controles toque --------------------------- */}
          {phase === 'playing' && (
            <div className="absolute inset-x-0 bottom-0 z-30 hidden items-end justify-between px-4 pb-5 max-lg:flex [@media(pointer:coarse)]:flex">
              <div className="flex gap-3">
                <TouchButton label="Girar para a esquerda" className="h-16 w-16" onChange={(v) => (inputRef.current.left = v)}>
                  <ChevronLeft className="h-7 w-7" />
                </TouchButton>
                <TouchButton label="Girar para a direita" className="h-16 w-16" onChange={(v) => (inputRef.current.right = v)}>
                  <ChevronRight className="h-7 w-7" />
                </TouchButton>
              </div>
              <div className="flex items-end gap-3">
                <TouchButton
                  label="Hipersalto"
                  className={`mb-1 h-12 w-12 ${hud.hyperspace > 0 ? 'opacity-35' : ''}`}
                  onChange={(v) => v && hyperspace()}
                >
                  <Zap className="h-5 w-5 text-mint" />
                </TouchButton>
                <TouchButton label="Propulsor" className="h-16 w-16" onChange={(v) => (inputRef.current.thrust = v)}>
                  <ChevronUp className="h-7 w-7" />
                </TouchButton>
                <TouchButton
                  label="Atirar"
                  className="h-[72px] w-[72px] border-signal/60 bg-signal/15 text-signal active:bg-signal/30"
                  onChange={(v) => (inputRef.current.fire = v)}
                >
                  <Crosshair className="h-8 w-8" />
                </TouchButton>
              </div>
            </div>
          )}

          {/* vidro do monitor */}
          <div className="scanlines screen-vignette pointer-events-none absolute inset-0 z-50 rounded-[20px] opacity-70" />
          {['top-2.5 left-2.5', 'top-2.5 right-2.5', 'bottom-2.5 left-2.5', 'bottom-2.5 right-2.5'].map((pos) => (
            <span key={pos} className={`pointer-events-none absolute z-50 h-1.5 w-1.5 rounded-full border border-white/20 bg-black ${pos}`} />
          ))}
        </div>
      </main>

      {/* ------------------------------- rodapé ------------------------------- */}
      <footer className="hidden h-12 shrink-0 items-center justify-between gap-6 px-6 font-mono text-[9.5px] tracking-[0.14em] text-white/40 md:flex">
        <div className="flex items-center gap-5">
          <span className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-white/30" />
            <Kbd>←</Kbd>
            <Kbd>→</Kbd> GIRAR
          </span>
          <span className="flex items-center gap-2">
            <Kbd>↑</Kbd> PROPULSOR
          </span>
          <span className="hidden items-center gap-2 lg:flex">
            <Kbd>↓</Kbd> FREIO
          </span>
          <span className="flex items-center gap-2">
            <Kbd>ESPAÇO</Kbd> ATIRAR
          </span>
          <span className="hidden items-center gap-2 lg:flex">
            <Kbd>H</Kbd> HIPERSALTO
          </span>
        </div>
        <div className="flex items-center gap-5">
          <span className="hidden xl:block">WASD TAMBÉM FUNCIONA</span>
          <span className="flex items-center gap-2">
            <Kbd>P</Kbd> PAUSA
          </span>
          <span className="flex items-center gap-2">
            <Kbd>M</Kbd> SOM
          </span>
          <span className="hidden text-signal/80 lg:block">VIDA EXTRA A CADA 15.000</span>
        </div>
      </footer>
      <div className="h-3 shrink-0 md:hidden" />
    </div>
  )
}
