import { AnimatePresence, LayoutGroup, motion, useReducedMotion, type Variants } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { Kind } from '../engine'
import { Characters } from '../lobby'
import { Avatar } from './avatar'
import { after } from './browser'
import { Card, Named } from './card'
import { CardWidth, Edges, Face, Hold, Slam, SlamTiming, Spring, Time, tween } from './design'
import { useLang } from './i18n'

const StepsEn = [
  'Draw a card to end your turn',
  'If it’s an {exploding-kitten}, you lose',
  'Unless you have a {defuse}',
  'Play cards first to stay safe',
  'The last one left wins',
]

const StepsTh = [
  'จั่วการ์ด 1 ใบเพื่อจบเทิร์น',
  'ถ้าจั่วโดน {exploding-kitten} คุณแพ้',
  'เว้นแต่คุณจะมี {defuse}',
  'ลงการ์ดช่วยเอาตัวรอดก่อนจั่ว',
  'ผู้ที่เหลือรอดคนสุดท้ายชนะ',
]

const Width = CardWidth.sheet
const Stage = Width * 0.72
const Discard = Width * 1.44
const Hand = Width * 0.6
const Slap = Width * 0.29

const Leave = Time.fade
const Suspense = Leave + Hold.travel
const Reveal = Suspense + Hold.suspense
const Home = Reveal + 2 * Hold.reveal
const Lands = Reveal + Hold.resolve

const Busy: [number, number][] = [
  [Leave + Time.clear, Home + Time.fade],
  [Leave + Time.clear, Infinity],
  [0, Lands],
  [0, Lands],
  [0, Infinity],
]

const Deck: [number, number][] = [
  [Edges.most, Edges.most - 1],
  [Edges.most - 1, Edges.most - 2],
  [Edges.most - 2, Edges.most - 1],
  [Edges.most - 1, Edges.most - 1],
  [Edges.most - 1, Edges.most - 1],
]

const Swipe = { distance: 32, speed: 300 }
const Defusing = 2
const Skipping = 3

const Pile: [Kind, number, number][] = [
  ['attack', -2, 0],
  ['nope', 1, 0],
  ['defuse', 2, Defusing + 1],
  ['skip', -1, Skipping + 1],
]

const tilt = (kind: Kind) => Pile.find(([k]) => k === kind)![1]

const Scene: Variants = {
  enter: { opacity: 0 },
  shown: (to: number) => ({ opacity: 1, transition: tween(Time.fade, to === 0 ? Time.micro : 0) }),
  leave: (to: number) => ({ opacity: 0, transition: tween(Time.micro, to === Defusing ? Time.fade : 0) }),
}

const Wait = Time.ready + Time.enter
const Last = StepsEn.length - 1

export function Guide({ face }: { face: number }) {
  const lang = useLang()
  const Steps = lang === 'th' ? StepsTh : StepsEn
  const [{ step, n, chosen, auto }, setAt] = useState({ step: 0, n: -1, chosen: false, auto: true })
  const go = (to: number) => setAt({ step: (to + Steps.length) % Steps.length, n: n + 1, chosen: true, auto: false })
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (!auto || paused) return
    const next = n < 0 ? 0 : (step + 1) % Steps.length
    return after(n < 0 ? Wait : beat(step), () => setAt({ step: next, n: n + 1, chosen: false, auto: n < 0 || step < Last }))
  }, [auto, n, paused])
  const [from, to] = Busy[step]!
  const started = useAt(from, n)
  const done = useAt(to, n)
  const busy = n >= 0 && started && !done
  const edges = Deck[step]![n >= 0 && done ? 1 : 0]!
  const press = useRef<{ x: number; t: number } | null>(null)

  return (
    <LayoutGroup id="guide">
      <div
        className="guide"
        onPointerEnter={(e) => e.pointerType === 'mouse' && setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        onKeyDown={(e) => {
          const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
          if (!by) return
          e.preventDefault()
          go(step + by)
        }}
      >
        <div
          className="step"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            press.current = { x: e.clientX, t: e.timeStamp / 1000 }
          }}
          onPointerCancel={() => (press.current = null)}
          onPointerUp={(e) => {
            const p = press.current
            press.current = null
            if (!p) return
            const dx = e.clientX - p.x
            const fast = Math.abs(dx) / Math.max(0.001, e.timeStamp / 1000 - p.t) > Swipe.speed && Math.abs(dx) > Swipe.distance / 3
            if (Math.abs(dx) > Swipe.distance || fast) go(step - Math.sign(dx))
          }}
        >
          <motion.span
            className="felt"
            aria-hidden
            initial={false}
            animate={{ opacity: busy ? 0 : 1 }}
            transition={tween(Time.fade, busy ? 0 : Time.micro)}
          >
            <span className="pile">
              {Array.from({ length: edges }, (_, i) => (
                <span key={i} className="edge" style={{ translate: `0 ${(edges - i) * Edges.step * (Width / CardWidth.stage)}px` }} />
              ))}
              <Card kind={null} width={Width} />
            </span>
            {Pile.filter(([, , from]) => step >= from).map(([kind, rotate]) => (
              <span key={kind} style={{ translate: `${Discard}px 0`, rotate: `${rotate}deg` }}>
                <Card kind={kind} width={Width} />
              </span>
            ))}
          </motion.span>
          <AnimatePresence custom={step}>
            <motion.div key={n} className="stage" aria-hidden custom={step} variants={Scene} initial="enter" animate="shown" exit="leave">
              {n >= 0 && step === 0 && <Draw kind="tacocat" />}
              {step === 1 && <Draw kind="exploding-kitten" />}
              {step === Defusing && <Defuse />}
              {step === Skipping && <Play />}
              {step === Last && <Win face={face} />}
            </motion.div>
          </AnimatePresence>
          <p className="unseen" aria-live="polite">
            {chosen && <Named text={Steps[step]!} />}
          </p>
        </div>
        <ol className="rules">
          {Steps.map((text, i) => (
            <li key={i}>
              <button aria-current={i === step || undefined} onClick={() => go(i)}>
                <span className="n">{i + 1}</span>
                <span>
                  <Named text={text} />
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </LayoutGroup>
  )
}

function useAt(at: number, key?: number) {
  const [on, setOn] = useState({ key, on: at <= 0 })
  useEffect(() => {
    setOn({ key, on: at <= 0 })
    if (at > 0 && at !== Infinity) return after(at, () => setOn({ key, on: true }))
  }, [at, key])
  return on.key === key ? on.on : at <= 0
}

function Flip({ kind, up }: { kind: Kind; up: boolean }) {
  const reduce = useReducedMotion()
  return (
    <motion.span
      className="flip"
      data-fade={reduce || undefined}
      data-up={up || undefined}
      initial={false}
      animate={{ rotateY: up && !reduce ? 180 : 0 }}
      transition={Spring.move}
    >
      <Card kind={null} width={Width} className="side" />
      <Card kind={kind} width={Width} className="side front" />
    </motion.span>
  )
}

function Play() {
  const lands = useAt(Lands)
  return (
    <motion.span
      initial={{ x: Stage, y: Hand, rotate: 0, opacity: 0 }}
      animate={{ y: 0, opacity: 1, ...(lands && { x: Discard, rotate: tilt('skip') }) }}
      transition={{ ...Spring.move, delay: lands ? 0 : Leave, opacity: tween(Time.micro, Leave) }}
    >
      <Card kind="skip" width={Width} />
    </motion.span>
  )
}

function Draw({ kind }: { kind: Kind }) {
  const suspense = useAt(Suspense)
  const up = useAt(Reveal)
  const kitten = kind === 'exploding-kitten'
  const home = useAt(Home) && !kitten
  const slam = kitten && up
  return (
    <motion.span
      initial={{ x: 0, y: 0, opacity: 1 }}
      animate={{ x: Stage, ...(home && { y: Hand, opacity: 0 }) }}
      transition={{ ...Spring.move, delay: home ? 0 : Leave, opacity: tween(Time.fade) }}
    >
      <span className="tremble" data-on={(suspense && !up) || undefined}>
        <motion.span animate={slam ? { scale: [1, Slam.scale, 1] } : {}} transition={SlamTiming}>
          {home ? <Card kind={kind} width={Width} /> : <Flip kind={kind} up={up} />}
        </motion.span>
      </span>
    </motion.span>
  )
}

function Defuse() {
  const hidden = useAt(Reveal)
  const lands = useAt(Lands)
  return (
    <>
      <motion.span initial={{ x: Stage }} animate={hidden ? { x: 0 } : {}} transition={Spring.move}>
        <Flip kind="exploding-kitten" up={!hidden} />
      </motion.span>
      <motion.span
        initial={{ x: Stage, y: Hand, rotate: 0, opacity: 0 }}
        animate={{ opacity: 1, ...(lands ? { x: Discard, y: 0, rotate: tilt('defuse') } : { y: Slap, rotate: -4 }) }}
        transition={{ ...Spring.move, delay: lands ? 0 : Leave, opacity: tween(Time.micro, Leave) }}
      >
        <Card kind="defuse" width={Width} />
      </motion.span>
    </>
  )
}

const Seen = 2 * Time.fade + Hold.travel
const Out = [Seen, Seen + Hold.suspense]
const Won = Out[1]! + Hold.reveal

const Beats = [
  Home + Spring.move.visualDuration,
  Reveal + Slam.duration,
  Lands + Spring.move.visualDuration,
  Lands + Spring.move.visualDuration,
  Won + Spring.quick.visualDuration,
].map((settled) => settled + Hold.read)
const beat = (step: number) => Beats[step]!

function Win({ face }: { face: number }) {
  const first = useAt(Out[0]!)
  const second = useAt(Out[1]!)
  const won = useAt(Won)
  const [a, b] = [1, 2].map((i) => (face + i) % Characters.length) as [number, number]
  return (
    <motion.span className="faces" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={tween(Time.fade, Time.fade)}>
      <Avatar character={a} size={Face.seat} out={first} />
      <Avatar character={face} size={Face.seat} sun={won} />
      <Avatar character={b} size={Face.seat} out={second} />
    </motion.span>
  )
}
