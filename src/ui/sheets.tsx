import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { createContext, Fragment, use, useEffect, useRef, useState, type ReactNode } from 'react'
import { Nameable, type Kind } from '../engine'
import { Avatar } from './avatar'
import { after, input, listen, now } from './browser'
import { Card, Named } from './card'
import { Face, Ratio, Rays, Spring, Time, tween } from './design'
import type { Game } from './game'
import { Fan, Spread, room } from './hand'
import { Guide } from './guide'
import { t, toggleLang, useLang } from './i18n'
import {
  AgainIcon,
  BackIcon,
  CardsIcon,
  CheckIcon,
  CloseIcon,
  Draining,
  EyeIcon,
  Fade,
  Fit,
  HiddenIcon,
  HelpIcon,
  HistoryIcon,
  JoinIcon,
  LeaveIcon,
  Option,
  ShuffleIcon,
  SoundIcon,
  Swap,
  TimeLeft,
  Unbidden,
  useFresh,
} from './kit'
import { Invite } from './invite'
import { isMuted, setMuted } from './sound'
import { doneFor, groupHand, myClock, sheet, shownHand, targets, type Snapshot } from './table'
import { Meta, cardCount, depth, nameOf, ordinal, topCards, whose } from './words'

// Every choice is asked the same way: a sheet over the dimmed table. Cards still move by drag; picking is a tap.

/** A look over the running game, which never pauses it: the menu (or its Leave step), the log, or the rules. */
export type Look = 'menu' | 'leave' | 'log' | 'rules' | null

type Which = NonNullable<ReturnType<typeof sheet> | Look>

interface Props {
  game: Game
  snap: Snapshot
  /** Yours, for someone watching: they have no seat to take it from. */
  face: number
  setLook: (look: Look) => void
  onLeave: () => void
  onAgain: () => void
  /** Watching from the link, once the game ends: a seat's free, take it. */
  onJoin?: () => void
  /** With friends: the room’s code, which the menu copies. */
  code?: string
  /** With friends, while the game is on: out of it, you may watch to the end. */
  watchable?: boolean
}

/** A play not yet made can be backed out of, and a look closed; what the game asks can't be put off. */
const Drafts: Which[] = ['size', 'target', 'name']
const Looks: Which[] = ['menu', 'leave', 'log', 'rules']

export function Sheets({ which, ...props }: Props & { which: Which | null }) {
  const { game, snap, setLook } = props
  const clock = myClock(snap)
  const cancel =
    which === 'future'
      ? () => game.dismissFuture()
      : which && Drafts.includes(which)
        ? () => game.cancelDraft()
        : which && Looks.includes(which)
          ? () => setLook(null)
          : null
  const [shown, setShown] = useState({ which, rose: which })
  if (shown.which !== which) setShown({ which, rose: shown.which === null ? which : shown.rose })
  const reduce = useReducedMotion()
  const away = reduce ? { x: '-50%', opacity: 0 } : { x: '-50%', y: '110%' }

  useEffect(() => {
    if (cancel) return listen(window, 'keydown', (e) => e.key === 'Escape' && cancel())
  }, [which])

  useEffect(() => {
    if (!which) return
    return after(Time.mount, () => {
      const step = document.querySelector(`.sheet [data-step="${which}"]`)
      const first =
        which === 'give' ? null : (step?.querySelector<HTMLElement>('.option.primary') ?? step?.querySelector<HTMLElement>('button'))
      ;((input() === 'key' && first) || document.querySelector<HTMLElement>('.sheet'))?.focus({ preventScroll: true })
    })
  }, [which])

  const back = useRef<HTMLElement | null>(null)
  useEffect(
    () =>
      listen(document, 'focusin', (e) => {
        if (e.target instanceof HTMLElement && !e.target.closest('.sheet')) back.current = e.target
      }),
    [],
  )
  const open = which !== null
  useEffect(() => {
    const lost = document.activeElement === document.body || !!document.activeElement?.closest('.sheet')
    const el = back.current
    if (open || !lost || !el) return
    const reachable = el.isConnected && el.tabIndex >= 0
    ;(reachable ? el : document.querySelector<HTMLElement>('.corner button'))?.focus({ preventScroll: true })
  }, [open])

  const Step = which && Steps[which]
  return (
    <>
      <Scrim show={!!Step} onCancel={cancel} />
      <AnimatePresence>
        {Step && (
          <motion.section
            key="sheet"
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${which}-title`}
            tabIndex={-1}
            layout
            initial={away}
            animate={{ x: '-50%', y: 0, opacity: 1 }}
            exit={away}
            transition={reduce ? tween(Time.fade) : Spring.quick}
            onKeyDown={(e) => e.repeat && (e.key === 'Enter' || e.key === ' ') && e.preventDefault()}
          >
            {clock && (
              <Fragment key={clock.from}>
                <Draining {...clock} />
                <TimeLeft ends={clock.from + clock.length} />
              </Fragment>
            )}
            <Swap id={which} data-step={which} layout="position">
              <Title value={which}>
                <Unbidden value={!Looks.includes(which) && (!Drafts.includes(which) || shown.rose === which)}>
                  <Step {...props} />
                </Unbidden>
              </Title>
            </Swap>
          </motion.section>
        )}
      </AnimatePresence>
    </>
  )
}

function Scrim({ show, onCancel }: { show: boolean; onCancel: (() => void) | null }) {
  const pressed = useRef(false)
  const since = useRef(0)
  useEffect(() => {
    if (show) since.current = now()
  }, [show])
  useEffect(() => listen(window, 'pointerdown', () => (pressed.current = false), true), [])
  return (
    <Fade
      show={show}
      className="scrim"
      onPointerDown={() => (pressed.current = now() - since.current >= Time.fresh)}
      onClick={() => {
        if (pressed.current) onCancel?.()
        pressed.current = false
      }}
    />
  )
}

const Title = createContext<string>('')

function Head({ title, sub, lead }: { title: string; sub?: string; lead?: ReactNode }) {
  const step = use(Title)
  return (
    <div className="head">
      {lead}
      <div>
        <h2 id={`${step}-title`}>
          <Named text={title} />
        </h2>
        {sub && (
          <p className="sub">
            <Named text={sub} />
          </p>
        )}
      </div>
    </div>
  )
}

const Thumb = ({ kind }: { kind?: Kind }) => kind && <Card kind={kind} className="thumb" />

function Crowned({ character }: { character: number }) {
  const size = room() < 400 ? Face.seat : Face.crown
  return (
    <span className="crowned" style={{ margin: size * Rays }}>
      <Avatar character={character} size={size} sun />
    </span>
  )
}

function End({ game, snap, onLeave, onAgain, onJoin, code, watchable }: Props) {
  const lang = useLang()
  const { view, cast, watching } = snap
  const { me, phase } = view
  const kitten = me !== null && view.players[me]!.kitten
  const out = me !== null && !view.players[me]!.alive
  const won = phase.t === 'over' ? t(lang, ` ${nameOf(snap, phase.winner)} ชนะแล้ว`, ` ${nameOf(snap, phase.winner)} won.`) : ''
  const head =
    phase.t === 'over' && (!out || watching) ? (
      <Head
        title={t(lang, `${nameOf(snap, phase.winner)} ชนะ!`, `${nameOf(snap, phase.winner)} won`)}
        lead={<Crowned character={cast[phase.winner]!.face} />}
      />
    ) : kitten ? (
      <Head title={t(lang, 'ตูม!', 'Boom')} sub={t(lang, `โดน {exploding-kitten} เข้าให้แล้ว${won}`, `The {exploding-kitten} got you.${won}`)} />
    ) : (
      <Head title={t(lang, 'หมดเวลา', 'Time’s up')} sub={t(lang, `คุณตกรอบในเกมนี้แล้ว${won}`, `You’re out of this game.${won}`)} />
    )
  const watch = watchable && phase.t !== 'over'
  const back = !!code || me === null
  return (
    <>
      {head}
      <div className="row">
        <Option onClick={onLeave}>
          <LeaveIcon />
          {t(lang, 'ออก', 'Leave')}
        </Option>
        <Option primary onClick={watch ? () => game.watch(true) : (onJoin ?? onAgain)}>
          {watch ? <EyeIcon /> : onJoin ? <JoinIcon /> : back ? <BackIcon /> : <AgainIcon />}
          {watch
            ? t(lang, 'ดูต่อ', 'Watch')
            : onJoin
              ? t(lang, 'เข้าร่วมเกม', 'Join the game')
              : back
                ? t(lang, 'กลับไปที่ห้อง', 'Back to the room')
                : t(lang, 'เล่นอีกครั้ง', 'Play again')}
        </Option>
      </div>
    </>
  )
}

const PeekRest = 232

function Future({ game, snap }: Props) {
  const lang = useLang()
  if (snap.beat?.t !== 'future') return null
  const { cards } = snap.beat
  const width = Math.min(142, Math.floor((room() - 2 * 12 - 16) / 3), Math.floor((innerHeight - PeekRest) / Ratio))
  return (
    <>
      <Head title={lang === 'th' ? `การ์ด ${cards.length} ใบบนสุด` : topCards(cards.length)} />
      <div className="picks peek">
        {cards.map((c, i) => (
          <div key={c.id} className="pick">
            <span className="badge order">{i === 0 ? t(lang, 'บนสุด', 'Top') : lang === 'th' ? `ใบที่ ${i + 1}` : ordinal(i + 1)}</span>
            <Card kind={c.kind} width={width} />
          </div>
        ))}
      </div>
      <Option primary onClick={() => game.dismissFuture()}>
        <CheckIcon />
        {t(lang, 'เข้าใจแล้ว', 'Got it')}
      </Option>
    </>
  )
}

function Size({ game, snap }: Props) {
  const lang = useLang()
  return (
    <>
      <Head title={t(lang, 'จะลง 2 หรือ 3 ใบ?', 'Play 2 or 3?')} lead={<Thumb kind={snap.draft?.cards[0]?.kind} />} />
      <div className="options">
        <Option onClick={() => game.chooseSize(2)}>
          <span className="num">2</span> {t(lang, 'สุ่มขโมยการ์ด 1 ใบ', 'Steal a random card')}
        </Option>
        <Option onClick={() => game.chooseSize(3)}>
          <span className="num">3</span> {t(lang, 'ระบุชื่อการ์ดที่ต้องการ', 'Name the card you want')}
        </Option>
        <Cancel game={game} />
      </div>
    </>
  )
}

function Target({ game, snap }: Props) {
  const lang = useLang()
  const kind = snap.draft?.cards[0]?.kind
  return (
    <>
      <Head
        title={
          kind === 'favor'
            ? t(lang, 'จะขอการ์ด {favor} จากใคร?', 'Who do you ask for a {favor}?')
            : t(lang, 'จะขโมยการ์ดจากใคร?', 'Who do you steal from?')
        }
        lead={<Thumb kind={kind} />}
      />
      <div className="options">
        {targets(snap.view).map((id) => (
          <Option key={id} onClick={() => game.chooseTarget(id)}>
            <Avatar character={snap.cast[id]!.face} size={Face.option} />
            <Fit className="who">{nameOf(snap, id)}</Fit>
            <span className="note" role="img" aria-label={cardCount(shownHand(snap, id).length)}>
              <CardsIcon />
              {shownHand(snap, id).length}
            </span>
          </Option>
        ))}
        <Cancel game={game} />
      </div>
    </>
  )
}

function Name({ game, snap }: Props) {
  const lang = useLang()
  const { draft } = snap
  const fresh = useFresh()
  if (draft?.step !== 'name') return null
  return (
    <>
      <Head
        title={t(lang, 'ระบุชื่อการ์ดที่ต้องการ', 'Name the card you want')}
        sub={t(lang, `ถ้า ${nameOf(snap, draft.target)} มี การ์ดนั้นจะเป็นของคุณ`, `If ${nameOf(snap, draft.target)} has one, it’s yours.`)}
        lead={<Thumb kind={draft.cards[0]!.kind} />}
      />
      <div className="picks names">
        {Nameable.map((k) => (
          <button key={k} className="pick" onClick={fresh(() => game.chooseName(k))} aria-label={Meta[k].name}>
            <Card kind={k} />
          </button>
        ))}
      </div>
      <Cancel game={game} />
    </>
  )
}

function Pick({ game, snap }: Props) {
  const lang = useLang()
  const ph = snap.view.phase
  if (ph.t !== 'steal') return null
  return (
    <>
      <Head title={t(lang, 'เลือกการ์ด 1 ใบ', 'Pick a card')} sub={t(lang, `จากมือของ ${nameOf(snap, ph.victim)}`, `From ${whose(snap, ph.victim)} hand.`)} />
      <Spread count={snap.view.players[ph.victim]!.cards} onPick={(i) => game.pick(i)} />
    </>
  )
}

function Give({ game, snap }: Props) {
  const lang = useLang()
  const ph = snap.view.phase
  if (ph.t !== 'favor') return null
  return (
    <>
      <Head
        title={t(lang, `${nameOf(snap, ph.to)} ขอการ์ด {favor}`, `${nameOf(snap, ph.to)} asks for a {favor}`)}
        sub={t(lang, 'เลือกการ์ดที่จะมอบให้', 'Pick a card to give them.')}
      />
      <Fan groups={groupHand(snap.view.hand)} onPick={(g) => game.give(g[0]!)} />
    </>
  )
}

function Place({ game, snap }: Props) {
  const lang = useLang()
  const size = snap.view.deck
  const [picked, setIndex] = useState(size)
  const index = Math.min(picked, size)
  const label = lang === 'th' ? (index === 0 ? 'บนสุดของกอง' : index === size ? 'ล่างสุดของกอง' : `ใบที่ ${index + 1} จากบนสุด`) : depth(index, size)
  return (
    <>
      <Head title={t(lang, 'ซ่อน {exploding-kitten}', 'Hide the {exploding-kitten}')} sub={t(lang, 'มีแค่คุณเท่านั้นที่รู้ว่าอยู่ตรงไหน', 'Only you will know where.')} />
      <p className="place-label" aria-hidden>
        {label}
      </p>
      <input
        className="deck-slider"
        type="range"
        max={size}
        value={index}
        onChange={(e) => setIndex(Number(e.target.value))}
        aria-label={t(lang, 'ตำแหน่งในกองไพ่', 'Where in the deck')}
        aria-valuetext={label}
      />
      <div className="row">
        <Option onClick={() => game.hide()}>
          <ShuffleIcon />
          {t(lang, 'สุ่มตำแหน่ง', 'At random')}
        </Option>
        <Option primary onClick={() => game.hide(index)}>
          <HiddenIcon />
          {t(lang, 'ซ่อนเลย', 'Hide it')}
        </Option>
      </div>
    </>
  )
}

function Log({ snap, setLook }: Props) {
  const lang = useLang()
  return (
    <>
      <Head title={t(lang, 'ประวัติการเล่น', 'What happened')} />
      <ol className="log">
        {snap.log.length === 0 && <li className="none">{t(lang, 'ยังไม่มีอะไรเกิดขึ้น', 'Nothing yet')}</li>}
        {snap.log.toReversed().map((l) => (
          <li key={l.id}>
            <Avatar character={snap.cast[l.who]!.face} size={Face.line} />
            <span>
              <Named text={l.text} />
            </span>
          </li>
        ))}
      </ol>
      <Back setLook={setLook} />
    </>
  )
}

function Menu({ setLook, code }: Props) {
  const lang = useLang()
  const [sound, setSound] = useState(() => !isMuted())
  const toggle = () => {
    setMuted(sound)
    setSound(!sound)
  }
  return (
    <>
      <Head title={t(lang, 'เมนู', 'Menu')} />
      <div className="options menu">
        {code && <Invite code={code} />}
        <Option onClick={() => setLook('rules')}>
          <HelpIcon />
          {t(lang, 'วิธีเล่น', 'How to play')}
        </Option>
        <Option onClick={() => setLook('log')}>
          <HistoryIcon />
          {t(lang, 'ประวัติการเล่น', 'What happened')}
        </Option>
        <Option onClick={toggle}>
          <SoundIcon on={!sound} />
          {sound ? t(lang, 'ปิดเสียง', 'Turn sound off') : t(lang, 'เปิดเสียง', 'Turn sound on')}
        </Option>
        <Option onClick={toggleLang}>
          {lang === 'th' ? 'ภาษา: ไทย (TH)' : 'Language: English (EN)'}
        </Option>
        <Option onClick={() => setLook('leave')}>
          <LeaveIcon />
          {t(lang, 'ออกจากเกม', 'Leave the game')}
        </Option>
        <Back setLook={setLook} />
      </div>
    </>
  )
}

function Rules({ snap, face, setLook }: Props) {
  const lang = useLang()
  return (
    <>
      <Head title={t(lang, 'วิธีเล่น', 'How to play')} />
      <Guide face={snap.view.me === null ? face : snap.cast[snap.view.me]!.face} />
      <Back setLook={setLook} />
    </>
  )
}

function Leave({ snap, setLook, onLeave }: Props) {
  const lang = useLang()
  return (
    <>
      <Head
        title={t(lang, 'ต้องการออกจากเกม?', 'Leave the game?')}
        sub={
          doneFor(snap.view) || snap.view.me === null
            ? t(lang, 'คุณจะหยุดดูเกมนี้', 'You’ll stop watching.')
            : t(lang, 'คุณจะไม่สามารถกลับเข้ามาได้อีก', 'You can’t come back to it.')
        }
      />
      <div className="row">
        <Option onClick={onLeave}>
          <LeaveIcon />
          {t(lang, 'ออก', 'Leave')}
        </Option>
        <Option primary onClick={() => setLook(null)}>
          <BackIcon />
          {t(lang, 'อยู่ต่อ', 'Stay')}
        </Option>
      </div>
    </>
  )
}

function Cancel({ game }: Pick<Props, 'game'>) {
  const lang = useLang()
  return (
    <Option onClick={() => game.cancelDraft()}>
      <CloseIcon />
      {t(lang, 'ยกเลิก', 'Cancel')}
    </Option>
  )
}

function Back({ setLook }: Pick<Props, 'setLook'>) {
  const lang = useLang()
  return (
    <Option primary onClick={() => setLook(null)}>
      <BackIcon />
      {t(lang, 'กลับเข้าเกม', 'Back to the game')}
    </Option>
  )
}

const Steps = {
  end: End,
  future: Future,
  size: Size,
  target: Target,
  name: Name,
  pick: Pick,
  give: Give,
  place: Place,
  log: Log,
  menu: Menu,
  leave: Leave,
  rules: Rules,
}
