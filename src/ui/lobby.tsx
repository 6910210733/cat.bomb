import { canPlay } from '../lobby'
import { t, useLang } from './i18n'
import { Invite } from './invite'
import { LeaveIcon, Option, PlayIcon, useLate, useTell } from './kit'
import { SeatsRow } from './seats-row'
import { Screen } from './start'

interface Props {
  people: { name: string; face: number; you: boolean }[]
  bots: number[]
  onBots?: (faces: number[]) => void
  onPlay: () => void
  code: string
  wait?: string
  onLeave: () => void
}

export function Lobby({ people, bots, onBots, onPlay, code, wait, onLeave }: Props) {
  const lang = useLang()
  const said = useLate(wait)
  const why =
    people.length > 0 && !canPlay({ people, bots })
      ? t(lang, 'เชิญเพื่อนด้วยรหัสห้อง หรือเพิ่มบอท', 'Invite a friend with the code, or add a bot.')
      : null
  return (
    <Screen face={people.find((p) => p.you)?.face ?? 0}>
      <SeatsRow people={people} bots={bots} onBots={onBots} />
      <div className="actions">
        <Invite code={code} />
        <div className="row">
          <Option square aria-label={t(lang, 'ออกจากห้อง', 'Leave the room')} onClick={onLeave}>
            <LeaveIcon />
          </Option>
          <Play why={why} wait={said} onPlay={onPlay} />
        </div>
      </div>
    </Screen>
  )
}

function Play({ why, wait, onPlay }: { why: string | null; wait?: string; onPlay: () => void }) {
  const lang = useLang()
  const { shown, tell, bind } = useTell()
  const told = !wait && why !== null && shown
  return (
    <div className="play">
      <Option
        primary
        aria-disabled={!!wait || why !== null || undefined}
        aria-describedby={told ? 'why-not' : undefined}
        onClick={() => !wait && (why === null ? onPlay() : tell())}
        onPointerEnter={bind.onPointerEnter}
        onPointerLeave={bind.onPointerLeave}
      >
        <PlayIcon />
        {wait ?? t(lang, 'เริ่มเกม', 'Play')}
      </Option>
      <p className="unseen" role="status">
        {wait}
      </p>
      {told && (
        <div className="tip why" role="tooltip" id="why-not">
          <p className="cardtip">{why}</p>
        </div>
      )}
    </div>
  )
}
