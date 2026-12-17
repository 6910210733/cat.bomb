import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { waitingOn } from '../engine'
import { Characters, arrive, asCode, clip, facesAfter, nameFor, newCode, type Table } from '../lobby'
import { after, joinedRoom, listen, load, save } from './browser'
import { Flush, Slam, Time, tween } from './design'
import { Game, stopAll } from './game'
import { t, useLang } from './i18n'
import { IconButton, MenuIcon } from './kit'
import { Layer } from './layer'
import { place, type Drag } from './layout'
import { Lobby } from './lobby'
import { NoGame } from './failed'
import { Start } from './start'
import { Online, type Heard, type Line } from './online'
import { Piles } from './piles'
import { Seats } from './seats'
import { Sheets, type Look } from './sheets'
import { sfx } from './sound'
import { ended, isMe, sheet, threat } from './table'
import { Tip } from './tip'
import { Spoken, Voice } from './voice'

function myCharacter(): number {
  const saved = load('character')
  if (typeof saved === 'number' && Characters[saved]) return saved
  const me = Math.floor(Math.random() * Characters.length)
  save('character', me)
  return me
}

const myName = () => {
  const saved = load('name')
  return typeof saved === 'string' ? clip(saved).trim() : ''
}

const Nick = /^Player[1-9]\d\d$/
function myNick(): string {
  const saved = load('nick')
  if (typeof saved === 'string' && Nick.test(saved)) return saved
  let n: number
  do n = 100 + Math.floor(Math.random() * 900)
  while (n === 420 || n === 666 || String(n).includes('69'))
  const nick = `Player${n}`
  save('nick', nick)
  return nick
}

const goBy = () => myName() || myNick()
const botsFor = (me: number) => facesAfter(me).slice(0, 3)

function myKey(): string {
  const saved = load('key')
  if (typeof saved === 'string' && saved.length >= 16) return saved
  const key = crypto.randomUUID()
  save('key', key)
  return key
}

const roomAt = (path: string) => asCode(path.replace(/%[0-9a-f]{2}|[^0-9a-z]/gi, ''))

/** Resumes an active game (or legacy room URL) while keeping the address bar at `/` to avoid host 404s. */
function firstCode(): string | null {
  const saved = load('playing')
  const fromUrl = location.pathname === '/' ? null : roomAt(location.pathname)
  const room = fromUrl ?? (typeof saved === 'string' ? asCode(saved) : null)
  if (location.pathname !== '/') history.replaceState(null, '', '/')
  return room
}

export function App() {
  const [code, setCode] = useState<string | null>(firstCode)
  const [face, setFace] = useState(myCharacter)
  const turn = (next: number) => {
    setFace(next)
    save('character', next)
  }
  const [name, setName] = useState(myName)
  const [nick] = useState(myNick)
  const rename = (next: string) => {
    setName(next)
    save('name', next)
  }
  const [opening, setOpening] = useState<Opening | null>(null)
  const [gone, setGone] = useState(false)

  const open = () => {
    const next = newCode()
    setGone(false)
    setOpening({
      code: next,
      lobby: { t: 'lobby', people: [{ name: nameFor(goBy(), face), face, you: true }], bots: [], playing: false },
    })
    setCode(next)
  }

  const joinByCode = (next: string) => {
    setGone(false)
    setOpening(null)
    setCode(next)
  }

  const leave = (isGone: boolean) => {
    setGone(isGone)
    setOpening(null)
    setCode(null)
  }

  useEffect(() => {
    if (code) stopAll()
  }, [code])

  if (code)
    return (
      <Room
        key={code}
        code={code}
        face={face}
        onFace={turn}
        name={name}
        nick={nick}
        onName={rename}
        opening={opening?.code === code ? opening : undefined}
        onTaken={open}
        onLeave={(isGone) => leave(!!isGone)}
      />
    )
  return (
    <>
      <div className="board" inert={gone}>
        <Solo
          face={face}
          onFace={turn}
          name={name}
          nick={nick}
          onName={rename}
          onFriends={open}
          onJoinCode={joinByCode}
        />
      </div>
      <NoGame show={gone} onClose={() => setGone(false)} />
    </>
  )
}

interface Opening {
  code: string
  lobby: Heard
}

function Solo({
  face,
  onFace,
  name,
  nick,
  onName,
  onFriends,
  onJoinCode,
}: {
  face: number
  onFace: (face: number) => void
  name: string
  nick: string
  onName: (name: string) => void
  onFriends: () => void
  onJoinCode: (code: string) => void
}) {
  const [game, setGame] = useState<Game | null>(() => Game.resume())

  const start = (faces: number[]) => {
    game?.dispose()
    setGame(Game.start(face, faces))
  }
  const leave = () => {
    game?.abandon()
    setGame(null)
  }

  return game ? (
    <Play
      key={game.id}
      game={game}
      face={face}
      onAgain={() => {
        const bots = game.snap.cast.filter((_, id) => id !== game.me).map((s) => s.face)
        start(bots.includes(face) ? botsFor(face) : bots)
      }}
      onLeave={leave}
    />
  ) : (
    <Start
      face={face}
      onFace={onFace}
      name={name}
      nick={nick}
      onName={onName}
      ways={{ onPlay: () => start(botsFor(face)), onFriends, onJoinCode }}
    />
  )
}

interface RoomProps {
  code: string
  face: number
  onFace: (face: number) => void
  name: string
  nick: string
  onName: (name: string) => void
  opening?: Opening
  onTaken: () => void
  onLeave: (gone?: boolean) => void
}

const hello = () => ({ key: myKey(), name: goBy(), face: myCharacter() })

function Room(props: RoomProps) {
  const { code, opening, onLeave } = props
  const [joined, setJoined] = useState(() => !!opening || joinedRoom(code))
  const [heard, setHeard] = useState<Heard | null>(opening?.lobby ?? null)
  const [online, setOnline] = useState<Online | null>(null)
  useEffect(() => {
    const line = new Online(code, joined ? hello() : null, !!opening)
    setOnline(line)
    return () => line.close()
  }, [code])
  const line: Line = useSyncExternalStore(online?.subscribe ?? quiet, () => online?.line ?? Unheard)
  useEffect(() => {
    if (line.status === 'gone') onLeave(true)
    if (line.status === 'taken') props.onTaken()
  }, [line.status])

  const inside = joined && (!line.lobby || line.lobby.people.some((p) => p.you))
  const join = () => {
    const you = hello()
    setHeard(line.lobby && guess(line.lobby, you.face, you.name))
    online?.join(you)
    setJoined(true)
  }
  const [seen, setSeen] = useState<number | null>(null)
  const watched = !inside && line.game && line.game.deal !== seen ? line.game : null
  useEffect(() => {
    if (watched && line.lobby && !line.lobby.playing && watched.snap.view.phase.t !== 'over') setSeen(watched.deal)
  }, [line.lobby])
  if (watched)
    return (
      <Play
        key={watched.id}
        game={watched}
        face={props.face}
        onAgain={() => setSeen(watched.deal)}
        onJoin={line.lobby && line.lobby.people.length < Characters.length ? join : undefined}
        onLeave={() => {
          online?.leave()
          onLeave()
        }}
        code={code}
        spectator
      />
    )
  if (!inside)
    return (
      <Start
        face={props.face}
        onFace={props.onFace}
        name={props.name}
        nick={props.nick}
        onName={props.onName}
        ways={{ table: line.lobby, onJoin: join, onLeave: () => onLeave() }}
      />
    )
  return (
    <Here
      online={online}
      line={line}
      code={code}
      face={props.face}
      heard={heard}
      onBots={(bots) => setHeard((h) => h && { ...h, bots })}
      onLeave={onLeave}
    />
  )
}

function guess(table: Table, face: number, name: string): Heard {
  const seen = { people: table.people.map((p, i) => ({ ...p, key: `${i}` })), bots: table.bots }
  const { people, bots } = arrive(seen, '', name, face)
  const told = people.map((p) => ({ name: p.name, face: p.face, you: p.key === '' }))
  return { t: 'lobby', people: told, bots, playing: table.playing }
}

const Unheard: Line = { status: 'connecting', lobby: null, game: null }
const quiet = () => () => {}

type HereProps = Pick<RoomProps, 'code' | 'face' | 'onLeave'> & {
  online: Online | null
  line: Line
  heard: Heard | null
  onBots: (faces: number[]) => void
}

function Here({ online, line, code, face, heard, onBots, onLeave }: HereProps) {
  const lang = useLang()
  const { status, game } = line
  const lobby = line.lobby ?? heard
  useDoorbell(line.lobby)
  const [closed, setClosed] = useState<number | null>(null)
  useEffect(() => {
    const told = line.lobby
    if (!told || told.playing || !game || game.snap.view.phase.t === 'over') return
    if (game.snap.view.me === null) setClosed(game.id)
    else game.watch(false)
  }, [game, line.lobby])
  const leave = () => {
    online?.leave()
    onLeave()
  }

  if (game && (lobby?.playing || game.id !== closed))
    return (
      <Play
        key={game.id}
        game={game}
        face={face}
        onAgain={() => {
          online?.acknowledge(game.deal)
          setClosed(game.id)
        }}
        onLeave={leave}
        code={code}
        watchable={!!lobby?.playing}
      />
    )
  return (
    <Lobby
      people={lobby?.people ?? []}
      bots={lobby?.bots ?? []}
      onBots={
        lobby
          ? (faces) => {
              online?.bots(faces)
              if (!line.lobby) onBots(faces)
            }
          : undefined
      }
      onPlay={() => online?.play()}
      code={code}
      wait={
        status === 'open'
          ? undefined
          : line.lobby
            ? t(lang, 'กำลังเชื่อมต่อใหม่…', 'Reconnecting…')
            : t(lang, 'กำลังเชื่อมต่อ…', 'Connecting…')
      }
      onLeave={leave}
    />
  )
}

function useDoorbell(told: Heard | null) {
  const seen = useRef<Heard['people'] | null>(null)
  const called = useRef(false)
  useEffect(() => {
    const others = told && !told.playing ? told.people.filter((p) => !p.you) : null
    const before = seen.current
    seen.current = others
    const came = before && others?.find((p) => !before.some((b) => b.face === p.face && b.name === p.name))
    if (!came) return
    sfx('join')
    if (!document.hidden) return
    document.title = `${came.name} joined · Exploding Kittens`
    called.current = true
  }, [told])
  useEffect(() => {
    const back = () => {
      if (!called.current) return
      called.current = false
      document.title = 'Exploding Kittens'
    }
    const off = listen(document, 'visibilitychange', () => !document.hidden && back())
    return () => {
      off()
      back()
    }
  }, [])
}

interface PlayProps {
  game: Game
  face: number
  onAgain: () => void
  onLeave: () => void
  code?: string
  watchable?: boolean
  spectator?: boolean
  onJoin?: () => void
}

function Play({ game, face, onAgain, onJoin, onLeave, code, watchable, spectator }: PlayProps) {
  const snap = useSyncExternalStore(game.subscribe, () => game.snap)
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  const [drag, setDrag] = useState<Drag | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [look, setLook] = useState<Look>(null)
  const [flinch, setFlinch] = useState(false)

  const [hoverIn, setHoverIn] = useState(snap.view)
  if (hoverIn !== snap.view) {
    setHoverIn(snap.view)
    setHover(null)
  }

  useEffect(() => listen(window, 'resize', () => setSize({ w: window.innerWidth, h: window.innerHeight })), [])

  const yours = isMe(snap.view, waitingOn(snap.view))
  useEffect(() => {
    document.title = yours ? 'Your move · Exploding Kittens' : 'Exploding Kittens'
    return () => void (document.title = 'Exploding Kittens')
  }, [yours])

  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { game })
  }, [game])

  const threatened = threat(snap)
  const asked = sheet(snap)
  if (asked === 'end' && look) setLook(null)
  const which = asked === 'end' ? asked : (look ?? asked)

  const menuable = !look && (asked === null || asked === 'give' || asked === 'pick' || asked === 'place')
  useEffect(() => {
    if (menuable) return listen(window, 'keydown', (e) => e.key === 'Escape' && !e.repeat && setLook('menu'))
  }, [menuable])

  useEffect(() => {
    if (threatened === null) return
    setFlinch(true)
    const stop = after(Time.flinch, () => setFlinch(false))
    return () => {
      stop()
      setFlinch(false)
    }
  }, [threatened])

  const layout = place(snap, { ...size, drag, hover, flinch })
  const flush = snap.beat?.t === 'boom' ? 'boom' : layout.cards.some((p) => p.slam) ? 'kitten' : null

  return (
    <main
      className="table"
      onPointerDown={(e) => e.pointerType !== 'mouse' && !(e.target as Element).closest('.slotted') && setHover(null)}
      onContextMenu={(e) => !(e.target instanceof HTMLInputElement) && e.preventDefault()}
      data-dragging={!!drag || undefined}
      data-spotlight={layout.spotlight || undefined}
      data-compact={layout.compact || undefined}
      style={{ '--s': layout.s } as CSSProperties}
    >
      <AnimatePresence>{flush && <Lights key={flush} kind={flush} />}</AnimatePresence>
      <div className="board" inert={!!which}>
        <div className="corner">
          <IconButton label="Menu" aria-keyshortcuts="Escape" onClick={() => setLook('menu')}>
            <MenuIcon />
          </IconButton>
        </div>
        <Piles snap={snap} layout={layout} drag={drag} />
        <Layer
          game={game}
          snap={snap}
          layout={layout}
          drag={drag}
          setDrag={setDrag}
          hover={hover}
          setHover={setHover}
          onLog={() => setLook('log')}
        />
        <Seats snap={snap} layout={layout} />
        <Voice snap={snap} layout={layout} asking={!!which} />
        {(snap.view.me === null || snap.watching) && !ended(snap) && (
          <p className="aside">{spectator ? 'You’re watching.' : 'You’ll play the next game.'}</p>
        )}
        {!which && <Tip snap={snap} tip={layout.tip} />}
      </div>
      <Spoken snap={snap} asking={!!which} />
      <Sheets
        which={which}
        game={game}
        snap={snap}
        face={face}
        setLook={setLook}
        onLeave={onLeave}
        onAgain={onAgain}
        onJoin={onJoin}
        code={code}
        watchable={watchable}
      />
    </main>
  )
}

function Lights({ kind }: { kind: keyof typeof Flush }) {
  const { depth, duration } = Flush[kind]
  return (
    <motion.div
      className="flush"
      initial={{ opacity: 0 }}
      animate={{ opacity: [0, depth, 0], transition: { duration, times: [0, Slam.peak / duration, 1] } }}
      exit={{ opacity: 0, transition: tween(Time.micro) }}
    />
  )
}
