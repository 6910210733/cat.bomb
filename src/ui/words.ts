import {
  attackTurns,
  found,
  lastIn,
  noped,
  targetOf,
  waitingOn,
  type Event,
  type Kind,
  type Pending,
  type PlayerId,
  type View,
} from '../engine'
import { Clock } from '../room'
import type { Input } from './browser'
import { getLang, t } from './i18n'
import { aimedAtMe, hitsMe, isMe, told, type Drain, type Entry, type Snapshot, type TipOn } from './table'

// Card names and rules, and every line told from the game's state.

/** `{kind}` names a card; `{kind|word}` puts its emblem on any word about it (`{defuse|defusing}`). */
export const Mention = /\{([a-z-]+)(?:\|([^}]+))?\}/g

/** A line in plain words, each card by its name or word: what a screen reader says. */
export const toPlain = (text: string) => text.replace(Mention, (_, kind: Kind, word?: string) => word ?? Meta[kind].name)

const CatRuleEn = 'Play two to steal a random card, or three to name one.'
const CatRuleTh = 'ลง 2 ใบเพื่อสุ่มขโมยการ์ด หรือลง 3 ใบเพื่อระบุชื่อการ์ดที่ต้องการ'

const getStopped = () => t(getLang(), 'ถูกหยุดด้วย {nope}', 'Stopped by a {nope}')

const MetaEn: Record<Kind, { name: string; rule: string }> = {
  'exploding-kitten': { name: 'Ekitten', rule: 'Draw this and you lose, unless you {defuse|defuse} it.' },
  defuse: { name: 'Defuse', rule: 'Stop an {exploding-kitten}, then hide it in the deck.' },
  nope: { name: 'Nope', rule: 'Stop any play, even another {nope}.' },
  attack: {
    name: 'Attack',
    rule: 'End your turn without drawing. The next player takes two turns, plus the rest of yours if you were attacked.',
  },
  skip: { name: 'Skip', rule: 'End your turn without drawing.' },
  favor: { name: 'Favor', rule: 'Pick a player. They pick a card to give you.' },
  shuffle: { name: 'Shuffle', rule: 'Shuffle the deck.' },
  'see-the-future': { name: 'Peek', rule: 'See the top three cards of the deck.' },
  tacocat: { name: 'Tacocat', rule: CatRuleEn },
  cattermelon: { name: 'Melon', rule: CatRuleEn },
  'hairy-potato-cat': { name: 'Potato', rule: CatRuleEn },
  'beard-cat': { name: 'Beard', rule: CatRuleEn },
  'rainbow-ralphing-cat': { name: 'Rainbow', rule: CatRuleEn },
}

const MetaTh: Record<Kind, { name: string; rule: string }> = {
  'exploding-kitten': { name: 'แมวระเบิด', rule: 'จั่วโดนใบนี้จะแพ้ทันที เว้นแต่คุณจะ {defuse|ปลดชนวน} ได้' },
  defuse: { name: 'ปลดชนวน', rule: 'หยุด {exploding-kitten} แล้วนำไปซ่อนกลับในกองไพ่' },
  nope: { name: 'ไม่ให้!', rule: 'ขัดขวางการเล่นใดๆ ก็ได้ แม้แต่ {nope} ด้วยกันเอง' },
  attack: {
    name: 'โจมตี',
    rule: 'จบเทิร์นโดยไม่ต้องจั่ว ผู้เล่นคนถัดไปต้องเล่น 2 เทิร์น (บวกเทิร์นที่เหลือของคุณถ้าถูกโจมตีมา)',
  },
  skip: { name: 'ข้ามเทิร์น', rule: 'จบเทิร์นของคุณทันทีโดยไม่ต้องจั่วการ์ด' },
  favor: { name: 'ขอร้อง', rule: 'เลือกผู้เล่น 1 คน เพื่อให้เขาเลือกการ์ด 1 ใบมอบให้คุณ' },
  shuffle: { name: 'สับกอง', rule: 'สับกองไพ่ทั้งหมดใหม่' },
  'see-the-future': { name: 'แอบดูอนาคต', rule: 'ดูการ์ด 3 ใบบนสุดของกองไพ่' },
  tacocat: { name: 'แมวทาโก้', rule: CatRuleTh },
  cattermelon: { name: 'แมวแตงโม', rule: CatRuleTh },
  'hairy-potato-cat': { name: 'แมวมันฝรั่ง', rule: CatRuleTh },
  'beard-cat': { name: 'แมวหนวดเครา', rule: CatRuleTh },
  'rainbow-ralphing-cat': { name: 'แมวอ้วกรุ้ง', rule: CatRuleTh },
}

/** Dynamic Proxy so existing imports of `Meta[kind]` always return the active language without changing call sites. */
export const Meta: Record<Kind, { name: string; rule: string }> = new Proxy(MetaEn, {
  get(_, prop: Kind) {
    return getLang() === 'th' ? MetaTh[prop] : MetaEn[prop]
  },
})

/** The deck's tip, written like a card's. */
export const Deck = {
  get name() {
    return t(getLang(), 'กองไพ่', 'Deck')
  },
  get rule() {
    return t(getLang(), 'จั่วการ์ด 1 ใบเพื่อจบเทิร์นของคุณ', 'Draw a card to end your turn.')
  },
}

/** What the deck's badge counts, told: "17 cards left, three of them Ekittens." */
export function left(count: number, kittens: number) {
  if (getLang() === 'th') {
    const cards = `เหลือการ์ด ${count} ใบ`
    if (!kittens) return `${cards}`
    if (kittens === count) return `${cards} (เป็น {exploding-kitten|แมวระเบิด} ทั้งหมด)`
    return `${cards} มี {exploding-kitten|แมวระเบิด} ${kittens} ใบ`
  }
  const n = inWords(count)
  const cards = `${n[0]!.toUpperCase()}${n.slice(1)} ${count === 1 ? 'card' : 'cards'} left`
  const them = '{exploding-kitten|Ekittens}'
  if (!kittens) return `${cards}.`
  if (kittens === count) return `${cards}, ${count === 1 ? one('exploding-kitten') : `${count === 2 ? 'both' : 'all'} ${them}`}.`
  return `${cards}, ${inWords(kittens)} of them ${kittens === 1 ? one('exploding-kitten') : them}.`
}

/** Who sits at the table, and which seat is yours. */
type Table = Pick<Snapshot, 'view' | 'cast'>

export const nameOf = ({ view, cast }: Table, id: PlayerId) => (isMe(view, id) ? t(getLang(), 'คุณ', 'You') : cast[id]!.name)
const whom = (table: Table, id: PlayerId) => (isMe(table.view, id) ? t(getLang(), 'คุณ', 'you') : nameOf(table, id))
export const whose = (table: Table, id: PlayerId) =>
  isMe(table.view, id) ? t(getLang(), 'ของคุณ', 'your') : t(getLang(), `ของ ${nameOf(table, id)}`, `${nameOf(table, id)}’s`)

export const one = (kind: Kind) =>
  getLang() === 'th' ? `{${kind}}` : `${/^[aeiou]/i.test(Meta[kind].name) ? 'an' : 'a'} {${kind}}`

/** A card's name in the plural: "Tacocats", "Potatoes". */
const plural = (kind: Kind) =>
  getLang() === 'th' ? Meta[kind].name : Meta[kind].name + (Meta[kind].name.endsWith('o') ? 'es' : 's')

/** A number as a sentence says it: words up to ten, digits beyond. Chips and badges keep digits. */
const inWords = (n: number) =>
  getLang() === 'th'
    ? `${n}`
    : (['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? `${n}`)

/** "a", "a and b", "a, b and c". */
const inOrder = (items: string[]) => {
  if (items.length < 2) return items.join('')
  const conj = t(getLang(), ' และ ', ' and ')
  return `${items.slice(0, -1).join(', ')}${conj}${items.at(-1)}`
}

/** Several of a card: "two {tacocat|Tacocats}". */
export const many = (n: number, kind: Kind) =>
  getLang() === 'th' ? `{${kind}} ${n} ใบ` : `${inWords(n)} {${kind}|${plural(kind)}}`

/** 1st, 2nd, 3rd, 4th… 11th, 12th, 13th… 21st. */
export function ordinal(n: number) {
  if (getLang() === 'th') return `ใบที่ ${n}`
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
  return `${n}${suffix}`
}

/** `e` comes redacted for you (see eventFor). */
export function logEntry(e: Event, table: Table): Entry | null {
  const lang = getLang()
  const name = (id: PlayerId) => nameOf(table, id)
  switch (e.t) {
    case 'played': {
      const { player, cards, named } = e.pending
      const kind = cards[0]!.kind
      const what = cards.length > 1 ? many(cards.length, kind) : one(kind)
      if (lang === 'th') {
        const at = e.at === null ? '' : ` ใส่ ${whom(table, e.at)}`
        const forCard = named ? ` เพื่อขอ {${named}}` : ''
        return { who: player, text: `${name(player)} เล่น ${what}${at}${forCard}` }
      }
      const at = e.at === null ? '' : ` on ${whom(table, e.at)}`
      return { who: player, text: `${name(player)} played ${what}${at}${named ? ` for ${one(named)}` : ''}` }
    }
    case 'noped': {
      const { player, cards } = e.stops
      const kind = cards[0]!.kind
      const what = cards.length > 1 ? `{${kind}|${plural(kind)}}` : `{${kind}}`
      if (lang === 'th') {
        return { who: e.player, text: `${name(e.player)} ใช้ {nope|ขัดขวาง} ${what} ${whose(table, player)}` }
      }
      return { who: e.player, text: `${name(e.player)} {nope|noped} ${whose(table, player)} ${what}` }
    }
    case 'drew':
      return {
        who: e.player,
        text:
          lang === 'th'
            ? `${name(e.player)} จั่ว ${e.card ? one(e.card.kind) : 'การ์ด 1 ใบ'}`
            : `${name(e.player)} drew ${e.card ? one(e.card.kind) : 'a card'}`,
      }
    case 'defused':
      return {
        who: e.player,
        text:
          lang === 'th'
            ? `${name(e.player)} {defuse|ปลดชนวน} {exploding-kitten} ได้สำเร็จ`
            : `${name(e.player)} {defuse|defused} the {exploding-kitten}`,
      }
    case 'placed':
      return {
        who: e.player,
        text:
          lang === 'th'
            ? `${name(e.player)} ซ่อน {exploding-kitten} กลับเข้ากอง`
            : `${name(e.player)} hid the {exploding-kitten}`,
      }
    case 'exploded':
      return {
        who: e.player,
        text:
          lang === 'th'
            ? `${name(e.player)} {exploding-kitten|ระเบิด!}`
            : `${name(e.player)} {exploding-kitten|exploded}`,
      }
    case 'out':
      return {
        who: e.player,
        text:
          lang === 'th'
            ? `${name(e.player)} ${e.why === 'time' ? 'หมดเวลา' : 'ออกจากเกม'}`
            : `${name(e.player)} ${e.why === 'time' ? 'ran out of time' : 'left'}`,
      }
    case 'moved': {
      const kind = e.card?.kind
      if (e.via === 'favor') {
        return {
          who: e.from,
          text:
            lang === 'th'
              ? `${name(e.from)} มอบ ${kind ? one(kind) : 'การ์ด 1 ใบ'} ให้ ${whom(table, e.to)}`
              : `${name(e.from)} gave ${whom(table, e.to)} ${kind ? one(kind) : 'a card'}`,
        }
      }
      return {
        who: e.to,
        text:
          lang === 'th'
            ? kind
              ? `${name(e.to)} ขโมย {${kind}} ${whose(table, e.from)}`
              : `${name(e.to)} ขโมยการ์ดจาก ${name(e.from)}`
            : kind
              ? `${name(e.to)} took ${whose(table, e.from)} {${kind}}`
              : `${name(e.to)} took a card from ${name(e.from)}`,
      }
    }
    case 'missed':
      return {
        who: e.target,
        text:
          lang === 'th'
            ? `${name(e.target)} ไม่มีการ์ด ${e.named ? `{${e.named}}` : 'เหลืออยู่'}`
            : `${name(e.target)} had no ${e.named ? `{${e.named}}` : 'cards'}`,
      }
    case 'saw':
      return isMe(table.view, e.player)
        ? {
            who: e.player,
            text:
              lang === 'th'
                ? `คุณแอบเห็น ${inOrder(e.cards.map((c) => `{${c.kind}}`))} อยู่บนสุด`
                : `You saw ${inOrder(e.cards.map((c) => `{${c.kind}}`))} on top`,
          }
        : null
    default:
      return null
  }
}

/** Who played the card on stage (or its last Nope), and at whom; `hit` when it costs you. */
export function byline(snap: Snapshot): { from: PlayerId; to?: PlayerId; hit?: boolean } | null {
  const tSnap = told(snap)
  const { view, beat, draft } = tSnap
  const ph = view.phase
  if (draft) return null
  if (beat && beat.t !== 'resolve') return null
  switch (ph.t) {
    case 'window': {
      const last = ph.nopes.at(-1)
      if (last) return { from: last.player }
      const to = targetOf(view)
      return { from: ph.pending.player, ...(to !== null && { to }), hit: hitsMe(tSnap) }
    }
    case 'favor':
      return { from: ph.to, to: ph.from, hit: isMe(view, ph.from) }
    case 'steal':
      return { from: ph.thief, to: ph.victim, hit: isMe(view, ph.victim) }
    default:
      return null
  }
}

interface Line {
  text: string
  /** open: you can Nope. danger: it costs you. kitten: an Ekitten drawn, going off or being defused. */
  tone?: 'open' | 'danger' | 'kitten'
  /** How much of the Nope window remains. */
  clock?: Drain | null
  /** Turns left, this one too, when more than one: a chip, "2 turns". */
  turns?: number
}

/** The pill's line: only what the scene doesn't already show. */
export function pill(snap: Snapshot): Line | null {
  const lang = getLang()
  if (snap.offline) return { text: t(lang, 'กำลังเชื่อมต่อใหม่…', 'Reconnecting…') }
  const tSnap = told(snap)
  const { view, beat, draft } = tSnap
  const ph = view.phase
  const name = (id: PlayerId) => nameOf(tSnap, id)
  const windowClock = snap.windowAt === null ? null : { from: snap.windowAt, length: Clock.window }

  if (beat) {
    const said = beat.entry?.text ?? ''
    switch (beat.t) {
      case 'draw':
        if (beat.step === 'reveal' && beat.card.kind === 'exploding-kitten') return { text: said, tone: 'kitten' }
        return {
          text: isMe(view, beat.player)
            ? t(lang, 'กำลังจั่ว…', 'Drawing…')
            : t(lang, `${name(beat.player)} กำลังจั่ว…`, `${name(beat.player)} is drawing…`),
        }
      case 'boom':
        return isMe(view, beat.player) ? null : { text: said, tone: 'kitten' }
      case 'out':
        return isMe(view, beat.player) ? null : { text: said }
      case 'pass':
      case 'missed':
      case 'defuse':
      case 'place':
        return { text: said }
      case 'resolve':
        if (beat.noped) return { text: getStopped() }
        break
      default:
        return null
    }
  }
  if (draft) return null

  switch (ph.t) {
    case 'window': {
      if (noped(ph)) return { text: getStopped(), clock: windowClock }
      const open = view.hand.some((c) => c.kind === 'nope') && !isMe(view, lastIn(ph)) ? 'open' : undefined
      if (aimedAtMe(tSnap)) return { text: stakes(ph.pending, view), tone: hitsMe(tSnap) ? 'danger' : open, clock: windowClock }
      return { text: t(lang, 'ใครก็ได้ลง {nope}', 'Anyone can {nope}'), tone: open, clock: windowClock }
    }
    case 'favor':
    case 'steal': {
      const who = waitingOn(view)!
      return isMe(view, who) ? null : { text: t(lang, `${name(who)} กำลังเลือกการ์ด…`, `${name(who)} is picking a card…`) }
    }
    case 'kitten':
      return isMe(view, view.current)
        ? { text: t(lang, 'รีบลง {defuse} เลย!', 'Play your {defuse}'), tone: 'kitten' }
        : { text: t(lang, `${name(view.current)} กำลัง {defuse|ปลดชนวน}…`, `${name(view.current)} is {defuse|defusing}…`), tone: 'kitten' }
    case 'place':
      return isMe(view, view.current)
        ? null
        : { text: t(lang, `${name(view.current)} กำลังซ่อน {exploding-kitten}…`, `${name(view.current)} is hiding the {exploding-kitten}…`) }
    case 'turn':
      return {
        text: isMe(view, view.current)
          ? t(lang, 'ตาคุณแล้ว', 'Your turn')
          : t(lang, `${name(view.current)} กำลังคิด…`, `${name(view.current)} is thinking…`),
        turns: view.turns > 1 ? view.turns : undefined,
      }
    case 'over':
      return null
  }
}

/** What a play aimed at you will do to you, if nobody Nopes it (or that it can't). */
function stakes({ effect, named }: Pending, view: View): string {
  const lang = getLang()
  if (effect === 'attack') {
    return t(lang, `คุณต้องเล่น ${attackTurns(view)} เทิร์น`, `You’ll take ${inWords(attackTurns(view))} turns`)
  }
  if (!found(view.hand, named)) {
    return named ? t(lang, `คุณไม่มี {${named}}`, `You have no {${named}}`) : t(lang, 'คุณไม่มีการ์ดเหลือ', 'You have no cards')
  }
  if (named) return t(lang, `คุณจะเสีย {${named}}`, `You’ll lose ${one(named)}`)
  return effect === 'favor' ? t(lang, 'คุณต้องให้การ์ด 1 ใบ', 'You’ll give a card') : t(lang, 'คุณจะเสียการ์ด 1 ใบ', 'You’ll lose a card')
}

/** Some of a card, read aloud: "1 Ekitten", "3 Tacocats". */
export const counted = (n: number, kind: Kind) =>
  getLang() === 'th' ? `${Meta[kind].name} ${n} ใบ` : `${n} ${n === 1 ? Meta[kind].name : plural(kind)}`

/** A hand's or the deck's size, read aloud. */
export const cardCount = (n: number) => (getLang() === 'th' ? `${n} ใบ` : `${n} ${n === 1 ? 'card' : 'cards'}`)

/** A table card's accessible name: the card or its stack, the deck's size and Ekittens, a triple's ask. */
export function label(p: { card: { kind: Kind | null }; up: boolean; count?: number; kittens?: number; asks?: Kind }, pile: boolean) {
  const lang = getLang()
  const { kind } = p.card
  const face = kind && p.up && (p.count ? counted(p.count, kind) : Meta[kind].name)
  const name = face || (p.count ? `${Deck.name}, ${cardCount(p.count)}` : t(lang, 'การ์ดคว่ำหน้า', 'Face-down card'))
  const kittens = p.kittens ? `, ${counted(p.kittens, 'exploding-kitten')}` : ''
  const askText = p.asks ? t(lang, `, มี ${Meta[p.asks].name} ไหม?`, `, any ${Meta[p.asks].name}?`) : ''
  return `${pile ? t(lang, 'กองทิ้ง: ', 'Discard pile: ') : ''}${name}${kittens}${askText}`
}

/** A tip's last line, in the words of how you reach for the card. The deck's rule already says "draw", so a mouse needs no telling. */
export function hint(on: TipOn, input: Input): string | null {
  if (on === 'deck' && input === 'mouse') return null
  if (getLang() === 'th') {
    const how = { key: 'กด Enter', mouse: 'คลิก', touch: on === 'pile' ? 'แตะ' : 'แตะอีกครั้ง' }[input]
    return `${how} เพื่อ${{ hand: 'เล่น', deck: 'จั่ว', pile: 'ดูประวัติการเล่น' }[on]}`
  }
  const how = { key: 'Press Enter', mouse: 'Click', touch: on === 'pile' ? 'Tap' : 'Tap again' }[input]
  return `${how} to ${{ hand: 'play', deck: 'draw', pile: 'see what happened' }[on]}.`
}

/** Where the kitten goes, counted from the top. */
export const depth = (index: number, size: number) =>
  getLang() === 'th'
    ? index === 0
      ? 'บนสุดของกอง'
      : index === size
        ? 'ล่างสุดของกอง'
        : `ใบที่ ${index + 1} จากบนสุด`
    : index === 0
      ? 'On top'
      : index === size
        ? 'At the bottom'
        : `${ordinal(index + 1)} from the top`

export const topCards = (n: number) =>
  getLang() === 'th' ? (n === 1 ? 'การ์ดใบบนสุด' : `การ์ด ${n} ใบบนสุด`) : n === 1 ? 'The top card' : `The top ${inWords(n)} cards`

export const asks = (kind: Kind) => (getLang() === 'th' ? `มี {${kind}} ไหม?` : `Any {${kind}}?`)
