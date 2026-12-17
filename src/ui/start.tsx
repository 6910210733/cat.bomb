import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Characters, NameLength, asCode, characters, clip, faceAt, facesAfter, freeFaces, type Table } from '../lobby'
import { Seated } from './avatar'
import { after } from './browser'
import { Time } from './design'
import { Guide } from './guide'
import { t, useLang } from './i18n'
import { Logo } from './logo'
import { FriendsIcon, JoinIcon, LeaveIcon, Option, PlayIcon, Tag, TurnIcon } from './kit'
import { SeatsRow } from './seats-row'

interface Props {
  face: number
  onFace: (face: number) => void
  name: string
  nick: string
  onName: (name: string) => void
  ways: Solo | Join
}

interface Join {
  table: Table | null
  onJoin: () => void
  onLeave: () => void
}

interface Solo {
  onPlay: () => void
  onFriends: () => void
  onJoinCode: (code: string) => void
}

export function Start({ face: yours, onFace, name, nick, onName, ways }: Props) {
  const lang = useLang()
  const [friendsOpen, setFriendsOpen] = useState(false)
  const typed = (fn: () => void) => () => {
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    fn()
  }
  const table = 'onJoin' in ways ? ways.table : null
  const full = table?.people.length === Characters.length
  const face = (table && faceAt(table, yours)) ?? yours
  const free = freeFaces(table ?? { people: [], bots: [] })
  const turn = free.length > 1 ? () => onFace(facesAfter(face).find((f) => free.includes(f))!) : undefined
  return (
    <Screen face={face}>
      {'onJoin' in ways ? (
        <>
          <SeatsRow people={ways.table?.people ?? []} bots={ways.table?.bots ?? []} />
          <div className="actions joining">
            <You face={face} name={name} nick={nick} onFace={turn} onName={onName} />
            <div className="row">
              <Option square aria-label={t(lang, 'กลับหน้าแรก', 'Back home')} onClick={ways.onLeave}>
                <LeaveIcon />
              </Option>
              <Option primary aria-disabled={full || undefined} onClick={full ? undefined : typed(ways.onJoin)}>
                <JoinIcon />
                {full ? t(lang, 'โต๊ะเต็มแล้ว', 'The table’s full') : t(lang, 'เข้าร่วมเกม', 'Join the game')}
              </Option>
            </div>
          </div>
        </>
      ) : friendsOpen ? (
        <>
          <You face={face} name={name} nick={nick} onFace={turn} onName={onName} />
          <FriendsMenu
            onCreate={typed(ways.onFriends)}
            onJoinCode={ways.onJoinCode}
            onBack={() => setFriendsOpen(false)}
          />
        </>
      ) : (
        <>
          <You face={face} name={name} nick={nick} onFace={turn} onName={onName} />
          <div className="actions">
            <Option primary onClick={typed(ways.onPlay)}>
              <PlayIcon />
              {t(lang, 'เล่นกับบอท', 'Play against bots')}
            </Option>
            <Option onClick={() => setFriendsOpen(true)}>
              <FriendsIcon />
              {t(lang, 'เล่นกับเพื่อน', 'Play with friends')}
            </Option>
          </div>
        </>
      )}
    </Screen>
  )
}

function FriendsMenu({
  onCreate,
  onJoinCode,
  onBack,
}: {
  onCreate: () => void
  onJoinCode: (code: string) => void
  onBack: () => void
}) {
  const lang = useLang()
  const [draftCode, setDraftCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    const clean = asCode(draftCode.replace(/[^0-9a-z]/gi, ''))
    if (!clean) {
      setError(t(lang, 'กรุณากรอกรหัสห้องให้ถูกต้อง', 'Enter a valid room code'))
      return
    }
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    onJoinCode(clean)
  }
  return (
    <div className="actions">
      <Option primary onClick={onCreate}>
        <FriendsIcon />
        {t(lang, 'สร้างห้องใหม่', 'Create a room')}
      </Option>
      <input
        className="field well"
        style={{ width: '100%', textAlign: 'center', letterSpacing: '0.18em', textTransform: 'uppercase' }}
        value={draftCode}
        placeholder={t(lang, 'กรอกรหัสห้อง', 'Enter room code')}
        enterKeyHint="go"
        autoCapitalize="characters"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        aria-label={t(lang, 'รหัสห้อง', 'Room code')}
        onChange={(e) => {
          setDraftCode(e.target.value.toUpperCase())
          if (error) setError(null)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') submit()
          if (e.key === 'Escape') onBack()
        }}
      />
      {error && (
        <p role="alert" style={{ margin: 0, textAlign: 'center', fontSize: '0.875rem', color: '#ff8a8a' }}>
          {error}
        </p>
      )}
      <div className="row">
        <Option square aria-label={t(lang, 'กลับ', 'Back')} onClick={onBack}>
          <LeaveIcon />
        </Option>
        <Option onClick={submit}>
          <JoinIcon />
          {t(lang, 'เข้าร่วมห้อง', 'Join room')}
        </Option>
      </div>
    </div>
  )
}

let entered = false

export function Screen({ face, children }: { face: number; children: ReactNode }) {
  const lang = useLang()
  const [enter, setEnter] = useState<'wait' | 'go' | null>(() => (entered ? null : 'wait'))
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    entered = true
    if (enter !== 'wait') return
    let gone = false
    const go = () => !gone && setEnter((e) => (e === 'wait' ? 'go' : e))
    void Promise.all([...main.current!.querySelectorAll('img')].map((img) => img.decode().catch(() => {}))).then(go)
    const late = after(Time.ready, go)
    return () => {
      gone = true
      late()
    }
  }, [])
  useEffect(() => (enter === 'go' ? after(Time.enter + 2 * Time.step, () => setEnter(null)) : undefined), [enter])
  return (
    <main ref={main} className="home" data-enter={enter ?? undefined}>
      <div className="panel">
        <div className="lead">
          <Logo />
          <div className="setup">{children}</div>
        </div>
        <section className="how" aria-label={t(lang, 'วิธีเล่น', 'How to play')}>
          <Guide face={face} />
        </section>
      </div>
    </main>
  )
}

function You({
  face,
  name,
  nick,
  onFace,
  onName,
}: {
  face: number
  name: string
  nick: string
  onFace?: () => void
  onName: (name: string) => void
}) {
  const lang = useLang()
  const seated = <Seated face={face} size="var(--face)" still />
  return (
    <section className="you" aria-label={t(lang, 'คุณ', 'You')}>
      {onFace ? (
        <button className="me" aria-label={t(lang, 'เปลี่ยนตัวละคร', 'Change your character')} onClick={onFace}>
          {seated}
          <Tag>
            <TurnIcon />
          </Tag>
        </button>
      ) : (
        <div className="me">{seated}</div>
      )}
      <NameField name={name} nick={nick} onName={onName} />
    </section>
  )
}

function NameField({ name, nick, onName }: { name: string; nick: string; onName: (name: string) => void }) {
  const lang = useLang()
  const [draft, setDraft] = useState(name)
  return (
    <input
      className="field well"
      value={draft}
      placeholder={nick}
      enterKeyHint="done"
      autoComplete="nickname"
      spellCheck={false}
      aria-label={t(lang, 'ชื่อของคุณ', 'Your name')}
      maxLength={characters(draft).length >= NameLength ? draft.length : undefined}
      onChange={(e) => setDraft(clip(e.target.value))}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim()
        setDraft(next)
        if (next !== name) onName(next)
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = name
          setDraft(name)
          e.currentTarget.blur()
        }
      }}
    />
  )
}
