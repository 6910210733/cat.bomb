import { DurableObject } from "cloudflare:workers";
// src/engine.ts
/** Copies of each kind in the base deck (56 cards). Hands sort in this order. */
var Counts = {
	"exploding-kitten": 4,
	defuse: 6,
	nope: 5,
	attack: 4,
	skip: 4,
	favor: 4,
	shuffle: 4,
	"see-the-future": 5,
	tacocat: 4,
	cattermelon: 4,
	"hairy-potato-cat": 4,
	"beard-cat": 4,
	"rainbow-ralphing-cat": 4
};
var Kinds = Object.keys(Counts);
/** The kinds a triple may name. */
var Nameable = Kinds.filter((k) => k !== "exploding-kitten");
var Cats = [
	"tacocat",
	"cattermelon",
	"hairy-potato-cat",
	"beard-cat",
	"rainbow-ralphing-cat"
];
var isCat = (kind) => Cats.includes(kind);
/** The cards played on their own, on your turn. */
var Singles = [
	"attack",
	"skip",
	"favor",
	"shuffle",
	"see-the-future"
];
var isSingle = (kind) => Singles.includes(kind);
/** A generator's state from one number (splitmix32), for tests and for games seeded by hand. */
function seeded(n) {
	const next = () => {
		n = n + 2654435769 | 0;
		let z = n;
		z = Math.imul(z ^ z >>> 16, 569420461);
		z = Math.imul(z ^ z >>> 15, 1935289751);
		return (z ^ z >>> 15) >>> 0;
	};
	return [
		next(),
		next(),
		next(),
		next()
	];
}
function random(state) {
	let [a, b, c, d] = state.rng;
	const t = (a + b | 0) + d | 0;
	d = d + 1 | 0;
	a = b ^ b >>> 9;
	b = c + (c << 3) | 0;
	c = c << 21 | c >>> 11;
	c = c + t | 0;
	state.rng = [
		a,
		b,
		c,
		d
	];
	return (t >>> 0) / 4294967296;
}
/** Fisher–Yates, in place. */
function shuffle(state, items) {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(random(state) * (i + 1));
		[items[i], items[j]] = [items[j], items[i]];
	}
	return items;
}
function setup(players, seed) {
	if (players < 2 || players > 5) throw new Error(`setup: 2 to 5 players, not ${players}`);
	const rng = { rng: typeof seed === "number" ? seeded(seed) : seed };
	const all = shuffle(rng, Kinds.flatMap((kind) => Array(Counts[kind]).fill(kind))).map((kind, id) => ({
		id,
		kind
	}));
	const kittens = all.filter((c) => c.kind === "exploding-kitten");
	const defuses = shuffle(rng, all.filter((c) => c.kind === "defuse"));
	const deck = shuffle(rng, all.filter((c) => c.kind !== "exploding-kitten" && c.kind !== "defuse"));
	const table = Array.from({ length: players }, (_, i) => ({
		id: i,
		hand: [...deck.splice(0, 7), defuses[i]],
		alive: true,
		kitten: null
	}));
	deck.push(...defuses.slice(players, players === 2 ? 4 : void 0), ...kittens.slice(0, players - 1));
	shuffle(rng, deck);
	return {
		players: table,
		deck,
		discard: [],
		current: 0,
		turns: 1,
		attacked: false,
		phase: { t: "turn" },
		windows: 0,
		rng: rng.rng,
		box: []
	};
}
var alive = (s) => s.players.filter((p) => p.alive);
function nextAlive(s, from) {
	const n = s.players.length;
	let id = (from + 1) % n;
	while (!s.players[id].alive) id = (id + 1) % n;
	return id;
}
var targets = (s, player) => s.players.filter((p) => p.alive && p.id !== player && p.hand.length > 0).map((p) => p.id);
/** Who the play in a Nope window is aimed at; an Attack, at the next player. Takes a View too. */
function targetOf(s) {
	if (s.phase.t !== "window") return null;
	const { pending } = s.phase;
	return pending.target ?? (pending.effect === "attack" ? nextAlive(s, pending.player) : null);
}
/** A card a Favor, pair or triple can take from `hand`, if any: of the named kind for a triple, else any. */
var found = (hand, named) => named ? hand.find((c) => c.kind === named) : hand[0];
var noped = (w) => w.nopes.length % 2 === 1;
/** Who acted last in a Nope window. */
var lastIn = (w) => w.nopes.at(-1)?.player ?? w.pending.player;
var attackTurns = (s) => (s.attacked ? s.turns : 0) + 2;
/** Null during a Nope window, where anyone may act, and once the game is over. Takes a View too. */
function waitingOn(s) {
	switch (s.phase.t) {
		case "turn":
		case "kitten":
		case "place": return s.current;
		case "favor": return s.phase.from;
		case "steal": return s.phase.thief;
		case "window":
		case "over": return null;
	}
}
function view(s, me) {
	const held = s.phase.t === "kitten" || s.phase.t === "place" ? 1 : 0;
	return structuredClone({
		me,
		hand: me === null ? [] : s.players[me].hand,
		players: s.players.map((p) => ({
			id: p.id,
			alive: p.alive,
			cards: p.hand.length,
			kitten: p.kitten
		})),
		deck: s.deck.length,
		kittens: alive(s).length - 1 - held,
		discard: s.discard,
		current: s.current,
		turns: s.turns,
		attacked: s.attacked,
		phase: s.phase
	});
}
/** What `me` may learn from an event: other players' secrets are redacted. */
function eventFor(e, me) {
	switch (e.t) {
		case "drew": return e.player === me || e.card?.kind === "exploding-kitten" ? e : {
			...e,
			card: null
		};
		case "moved": return e.from === me || e.to === me || e.via === "triple" ? e : {
			...e,
			card: null
		};
		case "saw": return e.player === me ? e : {
			...e,
			cards: []
		};
		case "placed": return e.player === me ? e : {
			...e,
			index: null
		};
		default: return e;
	}
}
/** Why `a` is illegal, or null if it's legal. */
function check(s, a) {
	const ph = s.phase;
	if (a.t === "expire") return ph.t === "window" && ph.id === a.id ? null : "no such window";
	const p = s.players[a.player];
	if (!p) return "no such player";
	if (a.t === "out") return ph.t === "over" ? "game over" : p.alive ? null : "already out";
	const has = (id) => p.hand.find((c) => c.id === id);
	switch (a.t) {
		case "play": {
			if (ph.t !== "turn") return "not now";
			if (a.player !== s.current) return "not your turn";
			if (new Set(a.cards).size !== a.cards.length) return "duplicate cards";
			const cards = a.cards.map(has);
			if (cards.length === 0 || cards.some((c) => !c)) return "card not in hand";
			const kind = cards[0].kind;
			if (cards.some((c) => c.kind !== kind)) return "cards must match";
			const effect = effectOf(kind, cards.length);
			if (!effect) return "not playable";
			if (effect === "favor" || isCat(kind)) {
				if (a.target === void 0 || !targets(s, a.player).includes(a.target)) return "invalid target";
			} else if (a.target !== void 0) return "no target needed";
			if (effect === "triple") {
				if (!a.named || !Nameable.includes(a.named)) return "name a card";
			} else if (a.named !== void 0) return "nothing to name";
			return null;
		}
		case "nope":
			if (ph.t !== "window") return "nothing to nope";
			if (ph.id !== a.id) return "no such window";
			return has(a.card)?.kind === "nope" ? null : "no such nope";
		case "draw":
			if (ph.t !== "turn") return "not now";
			return a.player === s.current ? null : "not your turn";
		case "defuse":
			if (ph.t !== "kitten") return "nothing to defuse";
			if (a.player !== s.current) return "not your kitten";
			return has(a.card)?.kind === "defuse" ? null : "no such defuse";
		case "place":
			if (ph.t !== "place") return "nothing to place";
			if (a.player !== s.current) return "not your kitten";
			return Number.isInteger(a.index) && a.index >= 0 && a.index <= s.deck.length ? null : "invalid position";
		case "give":
			if (ph.t !== "favor") return "no favor asked";
			if (a.player !== ph.from) return "not asked";
			return has(a.card) ? null : "card not in hand";
		case "pick": {
			if (ph.t !== "steal") return "nothing to steal";
			if (a.player !== ph.thief) return "not your steal";
			const n = s.players[ph.victim].hand.length;
			return Number.isInteger(a.index) && a.index >= 0 && a.index < n ? null : "invalid pick";
		}
	}
}
function effectOf(kind, count) {
	if (isCat(kind)) return count === 2 ? "pair" : count === 3 ? "triple" : null;
	return count === 1 && isSingle(kind) ? kind : null;
}
function apply(state, action) {
	const reason = check(state, action);
	if (reason) throw new Error(`${action.t}: ${reason}`);
	const s = structuredClone(state);
	const events = [];
	const ph = s.phase;
	switch (action.t) {
		case "play": {
			const p = s.players[action.player];
			const cards = action.cards.map((id) => take(p, id));
			const pending = {
				player: p.id,
				cards,
				effect: effectOf(cards[0].kind, cards.length),
				target: action.target ?? null,
				named: action.named ?? null
			};
			s.phase = {
				t: "window",
				id: s.windows++,
				pending,
				nopes: []
			};
			events.push({
				t: "played",
				pending,
				at: targetOf(s)
			});
			break;
		}
		case "nope": {
			if (ph.t !== "window") break;
			const card = take(s.players[action.player], action.card);
			const last = ph.nopes.at(-1);
			const stops = last ? {
				player: last.player,
				cards: [last.card]
			} : {
				player: ph.pending.player,
				cards: ph.pending.cards
			};
			ph.nopes.push({
				player: action.player,
				card
			});
			ph.id = s.windows++;
			events.push({
				t: "noped",
				player: action.player,
				card,
				stops
			});
			break;
		}
		case "expire": {
			if (ph.t !== "window") break;
			const stopped = noped(ph);
			s.discard.push(...ph.pending.cards, ...ph.nopes.map((n) => n.card));
			s.phase = { t: "turn" };
			events.push({
				t: "resolved",
				pending: ph.pending,
				noped: stopped
			});
			if (!stopped) resolve(s, ph.pending, events);
			break;
		}
		case "draw": {
			const p = s.players[action.player];
			const card = s.deck.shift();
			events.push({
				t: "drew",
				player: p.id,
				card
			});
			if (card.kind !== "exploding-kitten") {
				p.hand.push(card);
				endTurn(s);
			} else if (p.hand.some((c) => c.kind === "defuse")) s.phase = {
				t: "kitten",
				card
			};
			else explode(s, p, card, events);
			break;
		}
		case "defuse": {
			if (ph.t !== "kitten") break;
			const card = take(s.players[action.player], action.card);
			s.discard.push(card);
			s.phase = {
				t: "place",
				card: ph.card,
				defuse: card
			};
			events.push({
				t: "defused",
				player: action.player,
				card
			});
			break;
		}
		case "place": {
			if (ph.t !== "place") break;
			s.deck.splice(action.index, 0, ph.card);
			const kittens = s.deck.filter((c) => c.kind === "exploding-kitten");
			const other = kittens[Math.floor(random(s) * kittens.length)];
			[ph.card.id, other.id] = [other.id, ph.card.id];
			events.push({
				t: "placed",
				player: action.player,
				index: action.index
			});
			endTurn(s);
			break;
		}
		case "give":
			if (ph.t !== "favor") break;
			s.phase = { t: "turn" };
			move(s, ph.from, ph.to, action.card, "favor", events);
			break;
		case "pick":
			if (ph.t !== "steal") break;
			s.phase = { t: "turn" };
			move(s, ph.victim, ph.thief, s.players[ph.victim].hand[action.index].id, "pair", events);
			break;
		case "out": goOut(s, s.players[action.player], action.why, events);
	}
	return {
		state: s,
		events: structuredClone(events)
	};
}
function resolve(s, pending, events) {
	const { player, effect, target, named } = pending;
	switch (effect) {
		case "attack": {
			const turns = attackTurns(s);
			s.current = nextAlive(s, s.current);
			s.turns = turns;
			s.attacked = true;
			return;
		}
		case "skip": return endTurn(s);
		case "shuffle":
			shuffle(s, s.deck);
			events.push({ t: "shuffled" });
			return;
		case "see-the-future":
			events.push({
				t: "saw",
				player,
				cards: s.deck.slice(0, 3)
			});
			return;
	}
	const victim = s.players[target];
	const card = found(victim.hand, named);
	if (!card) events.push({
		t: "missed",
		player,
		target: victim.id,
		named
	});
	else if (effect === "triple") move(s, victim.id, player, card.id, "triple", events);
	else if (effect === "favor") s.phase = {
		t: "favor",
		from: victim.id,
		to: player
	};
	else {
		shuffle(s, victim.hand);
		s.phase = {
			t: "steal",
			thief: player,
			victim: victim.id
		};
	}
}
var take = (p, id) => p.hand.splice(p.hand.findIndex((c) => c.id === id), 1)[0];
function move(s, from, to, id, via, events) {
	const card = take(s.players[from], id);
	s.players[to].hand.push(card);
	events.push({
		t: "moved",
		from,
		to,
		card,
		via
	});
}
/** Ends one of the current player's turns. */
function endTurn(s) {
	s.phase = { t: "turn" };
	s.turns -= 1;
	if (s.turns > 0) return;
	s.current = nextAlive(s, s.current);
	s.turns = 1;
	s.attacked = false;
}
function explode(s, p, kitten, events) {
	events.push({
		t: "exploded",
		player: p.id,
		hand: remove(s, p, kitten)
	});
	carryOn(s);
}
/** Out without drawing a kitten: whatever they were doing, or owed, no longer stands. */
function goOut(s, p, why, events) {
	const ph = s.phase;
	const theirs = s.current === p.id;
	const ends = alive(s).length === 2;
	if (ph.t === "window" && (theirs || ends)) s.discard.push(...ph.pending.cards, ...ph.nopes.map((n) => n.card));
	if (ph.t === "favor" && ph.from === p.id || ph.t === "steal" && ph.victim === p.id) s.phase = { t: "turn" };
	const held = ph.t === "kitten" || ph.t === "place" ? ph.card : null;
	const kitten = theirs ? held : null;
	const hand = remove(s, p, kitten);
	if (!kitten) {
		const i = s.deck.findLastIndex((c) => c.kind === "exploding-kitten");
		s.box.push(i >= 0 ? s.deck.splice(i, 1)[0] : held);
	}
	events.push({
		t: "out",
		player: p.id,
		why,
		hand,
		kitten
	});
	carryOn(s);
}
/** Takes `p` out of the game, with the kitten that went off in their hands; their hand goes to the discard pile. */
function remove(s, p, kitten) {
	const hand = p.hand;
	p.alive = false;
	p.kitten = kitten;
	p.hand = [];
	s.discard.push(...hand);
	return hand;
}
/** After someone goes out: the last one left wins, or the next one alive takes over if it was their turn. */
function carryOn(s) {
	const left = alive(s);
	if (left.length === 1) s.phase = {
		t: "over",
		winner: left[0].id
	};
	else if (!s.players[s.current].alive) {
		s.turns = 1;
		endTurn(s);
	}
}
// src/lobby.ts
/** Each `key` is a face drawn by scripts/avatars.mjs, as public/avatars/{key}.svg: rename both together. */
var Characters = [
	{
		key: "dude",
		name: "Leo"
	},
	{
		key: "blob",
		name: "Bob"
	},
	{
		key: "corndog",
		name: "Frank"
	},
	{
		key: "granny",
		name: "Rose"
	},
	{
		key: "alien",
		name: "Gary"
	}
];
var Faces = Characters.map((_, face) => face);
/** The code a room closes a screen of another release with. */
var Outdated = 4010;
var Code = new RegExp(`^[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$`);
/** A code as typed, as it's written, or null if it isn't one: any case, an O read as 0, an I or L as 1. */
var asCode = (typed) => {
	const code = typed.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
	return Code.test(code) ? code : null;
};
/** What a name may not hold: controls, what turns text around, and what shows nothing at all. */
var Hostile = /[\0-\x08\x0E-\x1F\x7F-\x9F\u00AD\u061C\u115F\u1160\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u3164\uFEFF\uFFA0]/g;
/** The most marks one character may stack: real writing stacks up to five (Burmese), and more scrawls over the line. */
var Marks = 6;
/** A name's characters as you see them (an emoji, an accented letter), with nothing hostile and none over-marked. */
var characters = (name) => Array.from(new Intl.Segmenter().segment(name.normalize("NFC").replace(Hostile, "")), ({ segment }) => {
	let marks = 0;
	return [...segment].filter((c) => !/\p{M}/u.test(c) || ++marks <= Marks).join("");
});
/** A name as it's typed: never more than `NameLength`, and never cut inside a character. */
var clip = (name) => characters(name).slice(0, 12).join("");
/** A name on one line, without braces (in the game's lines they mark a card); with none, the face's own. */
var nameFor = (name, face) => clip(name.replace(Hostile, "").replace(/[{}]/g, "").replace(/\s+/g, " ").trim()).trim() || Characters[face].name;
/** The faces nobody at the table wears, person or bot. */
var freeFaces = ({ people, bots }) => Faces.filter((f) => !people.some((p) => p.face === f) && !bots.includes(f));
/** The face one coming in sits at: their own if nobody wears it, else a free one, else the last bot's. None:
*  five people are here. */
function faceAt(table, face) {
	const free = freeFaces(table);
	return free.includes(face) ? face : free[0] ?? table.bots.at(-1);
}
/** A person comes in, at the face `faceAt` gives them, taking a bot's place if it's a bot's. Past five, nobody
*  new does. One already here (a second tab) just keeps their seat. */
function arrive(lobby, key, name, face) {
	if (lobby.people.some((p) => p.key === key)) return lobby;
	const pick = faceAt(lobby, face);
	if (pick === void 0) return lobby;
	return {
		people: [...lobby.people, {
			key,
			name: nameFor(name, pick),
			face: pick
		}],
		bots: lobby.bots.filter((f) => f !== pick)
	};
}
var leave = (lobby, key) => ({
	...lobby,
	people: lobby.people.filter((p) => p.key !== key)
});
/** Bots wear only faces no person does, in the order asked. */
var pickBots = (lobby, faces) => ({
	...lobby,
	bots: faces.filter((f, i) => isFace(f) && faces.indexOf(f) === i && !lobby.people.some((p) => p.face === f))
});
/** At least two at the table, people and bots: enough for a game. */
var canPlay = (lobby) => lobby.people.length + lobby.bots.length >= 2;
/** A screen's message, if it holds together; anything else is dropped before the room sees it. */
function parse(text) {
	let m;
	try {
		m = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isRecord(m)) return null;
	switch (m.t) {
		case "hello": return typeof m.key === "string" && m.key.length >= 16 && m.key.length <= 64 && typeof m.name === "string" && isFace(m.face) ? {
			t: "hello",
			key: m.key,
			name: m.name,
			face: m.face,
			release: release(m),
			...isInt(m.deal) && { deal: m.deal }
		} : null;
		case "bots": return Array.isArray(m.faces) && m.faces.every(isFace) ? {
			t: "bots",
			faces: m.faces
		} : null;
		case "look": return {
			t: "look",
			release: release(m)
		};
		case "play": return { t: m.t };
		case "done": return isInt(m.deal) && isInt(m.seen) ? {
			t: "done",
			deal: m.deal,
			seen: m.seen
		} : null;
		case "act": return isInt(m.deal) && isAction(m.action) ? {
			t: "act",
			deal: m.deal,
			action: m.action
		} : null;
		default: return null;
	}
}
var release = (m) => typeof m.release === "string" ? m.release : "";
var isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isFace = (v) => Faces.includes(v);
var isInt = (v) => Number.isInteger(v);
/** Shaped like a move, so the rules can judge it without tripping: whether it's legal is theirs to say. */
function isAction(a) {
	if (!isRecord(a) || !isInt(a.player)) return false;
	switch (a.t) {
		case "play": return Array.isArray(a.cards) && a.cards.length <= 3 && a.cards.every(isInt) && (a.target === void 0 || isInt(a.target)) && (a.named === void 0 || Kinds.includes(a.named));
		case "nope": return isInt(a.card) && isInt(a.id);
		case "draw": return true;
		case "defuse":
		case "give": return isInt(a.card);
		case "place":
		case "pick": return isInt(a.index);
		case "out": return a.why === "left";
		default: return false;
	}
}
// src/bot.ts
function remember(top, e, me) {
	switch (e.t) {
		case "saw": return e.player === me ? e.cards.map((c) => c.kind) : top;
		case "drew": return top.slice(1);
		case "shuffled": return [];
		case "out": return e.kitten || !top.includes("exploding-kitten") ? top : [];
		case "placed":
			if (e.player !== me) return [];
			return e.index <= top.length ? top.toSpliced(e.index, 0, "exploding-kitten") : top;
		default: return top;
	}
}
var find = (hand, kind) => hand.find((c) => c.kind === kind);
/** Only when the game waits on the bot: never during a Nope window, nor once it's over. */
function act(v, top, rand) {
	const me = v.me;
	const ph = v.phase;
	switch (ph.t) {
		case "kitten": return {
			t: "defuse",
			player: me,
			card: find(v.hand, "defuse").id
		};
		case "place": {
			const n = v.deck;
			if (v.turns > 1) return {
				t: "place",
				player: me,
				index: n - Math.floor(rand() * Math.ceil(n / 2))
			};
			const r = rand();
			return {
				t: "place",
				player: me,
				index: r < .5 ? 0 : r < .75 ? Math.min(1, n) : Math.floor(rand() * (n + 1))
			};
		}
		case "favor": return {
			t: "give",
			player: me,
			card: cheapest(v.hand).id
		};
		case "steal": return {
			t: "pick",
			player: me,
			index: Math.floor(rand() * v.players[ph.victim].cards)
		};
		case "turn": return turn(v, top, rand);
		case "window":
		case "over": throw new Error(`nothing to do in a ${ph.t}`);
	}
}
function turn(v, top, rand) {
	const me = v.me;
	const play = (cards, extra = {}) => ({
		t: "play",
		player: me,
		cards: cards.map((c) => c.id),
		...extra
	});
	const draw = {
		t: "draw",
		player: me
	};
	const escape = find(v.hand, "attack") ?? find(v.hand, "skip");
	const hasDefuse = !!find(v.hand, "defuse");
	const danger = v.kittens / v.deck;
	const doomed = top[0] === "exploding-kitten";
	if (doomed) {
		const out = escape ?? find(v.hand, "shuffle");
		if (out) return play([out]);
	}
	const victim = v.players.filter((p) => p.alive && p.id !== me && p.cards > 0).sort((a, b) => b.cards - a.cards)[0]?.id;
	if (victim !== void 0) {
		const cats = v.hand.filter((c) => isCat(c.kind)).map((c) => v.hand.filter((x) => x.kind === c.kind));
		const triple = cats.find((g) => g.length >= 3);
		if (triple) return play(triple.slice(0, 3), {
			target: victim,
			named: hasDefuse ? "nope" : "defuse"
		});
		const pair = cats.find((g) => g.length === 2);
		if (pair && (doomed || !hasDefuse || rand() < .5)) return play(pair, { target: victim });
		const favor = find(v.hand, "favor");
		if (favor && (doomed || rand() < .5)) return play([favor], { target: victim });
	}
	if (top.length > 0) return draw;
	const future = find(v.hand, "see-the-future");
	if (future && danger >= .2) return play([future]);
	if (escape && (danger >= .35 || !hasDefuse && danger > .1)) return play([escape]);
	return draw;
}
/** During a Nope window: a Nope, or null to let it be. */
function react(v, rand) {
	const ph = v.phase;
	if (ph.t !== "window") return null;
	const nope = find(v.hand, "nope");
	if (!nope || lastIn(ph) === v.me) return null;
	const nopeIt = {
		t: "nope",
		player: v.me,
		card: nope.id,
		id: ph.id
	};
	if (noped(ph)) return ph.pending.player === v.me && rand() < .6 ? nopeIt : null;
	const { effect, named } = ph.pending;
	if (targetOf(v) !== v.me || effect !== "attack" && !found(v.hand, named)) return null;
	if (effect === "favor" && worth(cheapest(v.hand), v.hand) < 3) return null;
	return rand() < (effect === "attack" ? .75 : .5) ? nopeIt : null;
}
var Value = {
	defuse: 9,
	nope: 7,
	attack: 6,
	skip: 5,
	favor: 5,
	"see-the-future": 4,
	shuffle: 3
};
/** The card we'd miss least: a lone cat, then a paired one, then the weakest action. */
function cheapest(hand) {
	return hand.toSorted((a, b) => worth(a, hand) - worth(b, hand))[0];
}
/** How much we'd miss `c`: a lone cat least, then a paired one, then each action by its `Value`. */
var worth = (c, hand) => Value[c.kind] ?? (hand.filter((x) => x.kind === c.kind).length === 1 ? 0 : 1);
// src/room.ts
/** In seconds. */
var Clock = {
	/** How long anyone may Nope a play. */
	window: 5,
	/** The longest the table waits for a screen to finish showing a move. */
	pace: 6,
	/** How long a person has for each move while someone else waits on them: then they're out. */
	move: 30
};
var Room = class Room {
	saved;
	host;
	deadline;
	screens = /* @__PURE__ */ new Set();
	/** The seats whose screens still show the last move. */
	showing = /* @__PURE__ */ new Set();
	/** Each running timer's cancel, by key. */
	timers = /* @__PURE__ */ new Map();
	constructor(saved, host, deadline) {
		this.saved = saved;
		this.host = host;
		this.deadline = deadline;
	}
	/** Each game deals the seats anew, people and bots alike; the first seat starts. */
	static start(players, host) {
		const rng = { rng: [
			0,
			0,
			0,
			0
		].map(() => host.random() * 2 ** 32 >>> 0) };
		const cast = shuffle(rng, [...players]);
		const state = setup(cast.length, rng.rng);
		const deal = host.random() * 2 ** 32 >>> 0;
		const room = new Room({
			v: 7,
			deal,
			state,
			cast,
			memory: cast.map(() => []),
			events: []
		}, host);
		host.save(room.saved);
		return room;
	}
	get state() {
		return this.saved.state;
	}
	get cast() {
		return this.saved.cast;
	}
	/** Where things stand for `seat`, and everything it saw happen. */
	table(seat) {
		const { deal, cast, state, events } = this.saved;
		return {
			t: "table",
			deal,
			cast,
			view: view(state, seat),
			events: events.map((e) => eventFor(e, seat))
		};
	}
	/** A screen joins; it's told where things stand, and the table waits for it to catch up. Returns its leave. */
	join(screen) {
		this.expireDue();
		const leave = this.attach(screen);
		const person = this.isPerson(screen.seat) ? screen.seat : null;
		if (person !== null) this.await([person]);
		screen.tell(this.table(screen.seat));
		if (this.deadline) this.tellDeadline(screen, this.deadline);
		else if (person === null && this.showing.size === 0) this.next();
		return leave;
	}
	/** A screen that already knows where things stand, as after the room woke from sleep. Returns its leave. */
	attach(screen) {
		this.screens.add(screen);
		return () => {
			this.screens.delete(screen);
			if (screen.seat !== null) this.done(screen.seat);
		};
	}
	/** The server restores the deadline before any new move can arrive. */
	resume() {
		if (this.deadline) this.runDeadline(this.deadline);
		else this.next();
	}
	/** A move from a screen, for its own seat only. A Nope counts once its window's clock runs. */
	act(seat, action) {
		if (action.t === "expire" || action.player !== seat || !this.isPerson(seat)) return;
		if (this.expireDue()) return;
		if (action.t === "nope" && (this.deadline?.t !== "window" || action.id !== this.deadline.id)) return;
		if (check(this.state, action) === null) this.move(action);
	}
	/** A screen has shown every move up to its `seen`th event: all of them, unless a move came since. */
	done(seat, seen = this.saved.events.length) {
		if (seen < this.saved.events.length || !this.showing.delete(seat) || this.showing.size > 0) return;
		this.cancel("pace");
		this.next();
	}
	dispose() {
		this.stopTimers();
		this.screens.clear();
	}
	stopTimers() {
		this.timers.forEach((stop) => stop());
		this.timers.clear();
	}
	isPerson = (seat) => seat !== null && this.cast[seat]?.bot === false;
	move(action) {
		const { state, events } = apply(this.state, action);
		const { saved } = this;
		saved.state = state;
		saved.events.push(...events);
		saved.memory = saved.memory.map((m, id) => events.reduce((top, e) => remember(top, eventFor(e, id), id), m));
		this.stopTimers();
		this.deadline = void 0;
		this.host.save(saved);
		const seats = [...this.screens].map((s) => s.seat).filter(this.isPerson);
		this.await(seats);
		for (const s of this.screens) s.tell({
			t: "moved",
			view: view(state, s.seat),
			events: events.map((e) => eventFor(e, s.seat))
		});
		if (seats.length === 0) this.next();
	}
	/** The table waits for these seats' screens to show what they're told, but never longer than the pace: a
	*  screen joining again and again never puts it off. */
	await(seats) {
		if (seats.length === 0) return;
		seats.forEach((seat) => this.showing.add(seat));
		if (this.timers.has("pace")) return;
		this.schedule("pace", Clock.pace, () => {
			this.showing.clear();
			this.next();
		});
	}
	/** Every screen is up to date: the window's clock starts, or a bot takes its move. */
	next() {
		const { state, cast } = this;
		if (state.phase.t === "over" || !cast.some((seat, id) => !seat.bot && state.players[id].alive)) return;
		if (this.deadline || this.timers.has("think")) return;
		const ph = state.phase;
		if (ph.t === "window") return this.startDeadline({
			t: "window",
			id: ph.id,
			ends: this.host.now() + Clock.window
		});
		const who = waitingOn(state);
		if (who === null) return;
		if (!cast[who].bot) return this.wait(who);
		const a = act(view(state, who), this.saved.memory[who], this.host.random);
		this.schedule("think", this.between(1, 2), () => this.bot(a));
	}
	/** A person's move, with someone else at the table, playing or watching: their clock runs. Alone with bots,
	*  they take their time. */
	wait(seat) {
		if (![...this.screens].some((s) => s.seat !== seat)) return;
		this.startDeadline({
			t: "clock",
			seat,
			ends: this.host.now() + Clock.move
		});
	}
	startDeadline(deadline) {
		this.deadline = deadline;
		this.host.save(this.saved, deadline);
		this.runDeadline(deadline);
	}
	runDeadline(deadline) {
		if (this.expireDue()) return;
		const left = deadline.ends - this.host.now();
		this.schedule(deadline.t, left, () => this.expire(deadline));
		const ph = this.state.phase;
		if (ph.t === "window") for (const p of this.state.players) {
			if (!this.cast[p.id].bot || !p.alive || p.id === lastIn(ph)) continue;
			this.schedule(`react${p.id}`, this.between(1.5, 2.5), () => {
				const a = react(view(this.state, p.id), this.host.random);
				if (a) this.bot(a);
			});
		}
		this.screens.forEach((s) => this.tellDeadline(s, deadline));
	}
	tellDeadline(screen, deadline) {
		const left = Math.max(0, deadline.ends - this.host.now());
		screen.tell(deadline.t === "window" ? {
			t: "window",
			left
		} : {
			t: "clock",
			seat: deadline.seat,
			left
		});
	}
	/** A late message may arrive before the timeout callback runs. */
	expireDue() {
		const deadline = this.deadline;
		if (!deadline || deadline.ends > this.host.now()) return false;
		this.expire(deadline);
		return true;
	}
	expire(deadline) {
		this.move(deadline.t === "window" ? {
			t: "expire",
			id: deadline.id
		} : {
			t: "out",
			player: deadline.seat,
			why: "time"
		});
	}
	/** A bot only makes legal moves (its tests play many games to show it). One that doesn't is a bug: it's told,
	*  and the bot goes out instead (a Nope just isn't made), so a game never stops. */
	bot(action) {
		if (this.expireDue()) return;
		const reason = check(this.state, action);
		if (reason === null) return this.move(action);
		console.error(`illegal bot move (${reason}): ${JSON.stringify(action)}`);
		if (action.t !== "nope" && action.t !== "expire") this.move({
			t: "out",
			player: action.player,
			why: "time"
		});
	}
	/** Runs `fn` in `s` seconds, replacing any timer under the same key. */
	schedule(key, s, fn) {
		this.cancel(key);
		this.timers.set(key, this.host.after(s, () => {
			this.timers.delete(key);
			fn();
		}));
	}
	cancel(key) {
		this.timers.get(key)?.();
		this.timers.delete(key);
	}
	/** A human pause: anywhere from `lo` to `hi` seconds. */
	between = (lo, hi) => lo + this.host.random() * (hi - lo);
};
// src/server.ts
/** An empty room is forgotten after a day. A screen silent this long has gone without a word (a phone off the
*  network): it's let go. A hidden tab's heartbeat may slow to once a minute. One whose line closed without
*  leaving (a reload, a drop) keeps their place this long, to come back to. */
var Forget = 86400;
var Silent = 90;
var Grace = 5;
/** In characters. A screen's longest message is its hello, under 400 even with twelve of the longest emoji for a
*  name: a screen sends its name clipped, and the room cleans it again. */
var MessageLength = 512;
/** In seconds, as everywhere; the runtime's own clock, alarms and timers count in ms. */
var now = () => Date.now() / 1e3;
/** Runs `fn` in `s` seconds; returns what cancels it. */
var after = (s, fn) => {
	const t = setTimeout(fn, Math.ceil(s * 1e3));
	return () => clearTimeout(t);
};
var RoomServer = class extends DurableObject {
	/** Null: no such room. */
	lobby = null;
	game = null;
	keys = [];
	/** Whether a game was on when the screens last heard: its end makes the room a lobby again. */
	on = false;
	leaves = /* @__PURE__ */ new WeakMap();
	/** Sockets this room closed: gone for it, though the runtime may list them a moment longer. */
	closed = /* @__PURE__ */ new WeakSet();
	/** Those within their `Grace`, by key: each one's cancel. */
	parting = /* @__PURE__ */ new Map();
	constructor(ctx, env) {
		super(ctx, env);
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
		ctx.blockConcurrencyWhile(async () => {
			const lobby = await ctx.storage.get("lobby");
			if (!lobby) return;
			for (const ws of this.sockets()) {
				const tag = this.tag(ws);
				if ((tag.key || tag.looking) && tag.release !== "mxr832ig") this.disconnect(ws, Outdated);
			}
			this.lobby = lobby;
			const kept = await ctx.storage.get("game");
			if (!kept || kept.saved.v !== 7) await ctx.storage.delete("game");
			else {
				this.keys = kept.keys;
				this.game = new Room(kept.saved, this.host(), kept.deadline);
				this.on = this.playing();
			}
			lobby.people.forEach((p) => this.part(p.key));
			const game = this.game;
			if (!game) return;
			for (const ws of this.sockets()) {
				const tag = this.tag(ws);
				if (tag.key || tag.looking) this.leaves.set(ws, game.attach(this.screen(ws, tag.key)));
			}
			game.resume();
		});
	}
	/** Opens a room for the screen of `key`, its seats empty; false if the code is someone else's. Asked again by
	*  the same screen (its answer lost on the way), it's open. */
	async create(key) {
		if (this.lobby) return await this.ctx.storage.get("opener") === key;
		this.lobby = {
			people: [],
			bots: []
		};
		await this.ctx.storage.put({
			lobby: this.lobby,
			opener: key
		});
		await this.forgetLater();
		return true;
	}
	async fetch() {
		const [client, server] = Object.values(new WebSocketPair());
		this.ctx.acceptWebSocket(server);
		server.serializeAttachment({
			at: now(),
			key: null
		});
		if (!this.lobby) {
			this.send(server, { t: "gone" });
			server.close(4004, "gone");
		}
		return new Response(null, {
			status: 101,
			webSocket: client
		});
	}
	async webSocketMessage(ws, text) {
		if (this.closed.has(ws)) return;
		if (typeof text !== "string" || text.length > MessageLength) return this.drop(ws, 1009);
		await this.prune(ws);
		const m = parse(text);
		const tag = this.tag(ws);
		const { key } = tag;
		if (!m || !this.lobby || m.t !== "hello" && m.t !== "look" && !key) return;
		if (m.t === "hello" || m.t === "look") {
			if (key || m.t === "look" && tag.looking) return;
			if (m.release !== "mxr832ig") return this.drop(ws, Outdated);
		}
		const seat = key ? this.keys.indexOf(key) : -1;
		switch (m.t) {
			case "look": return this.look(ws, {
				...tag,
				release: m.release
			});
			case "hello": {
				const lobby = arrive(this.lobby, m.key, m.name, m.face);
				if (!lobby.people.some((p) => p.key === m.key)) return this.look(ws, {
					...tag,
					release: m.release
				});
				ws.serializeAttachment({
					...tag,
					key: m.key,
					looking: false,
					release: m.release
				});
				this.watch(ws, m.key, m.deal);
				await this.setLobby(lobby);
				return;
			}
			case "bots": return this.seated(key) ? this.setLobby(pickBots(this.lobby, m.faces)) : void 0;
			case "play": return this.seated(key) ? this.play() : void 0;
			case "act":
				if (seat >= 0 && this.game?.saved.deal === m.deal) this.game.act(seat, m.action);
				return;
			case "done":
				if (seat >= 0 && this.game?.saved.deal === m.deal) this.game.done(seat, m.seen);
				return;
		}
	}
	async webSocketClose(ws, code) {
		const stop = this.leaves.get(ws);
		this.leaves.delete(ws);
		stop?.();
		const open = this.sockets().filter((s) => s !== ws);
		const { key } = this.tag(ws);
		if (key && code === 4001) {
			this.parting.get(key)?.();
			this.parting.delete(key);
			await this.tidy(ws);
		} else if (key) this.part(key);
		if (open.length === 0 && this.lobby) await this.forgetLater();
	}
	/** A socket that failed is let go as one that closed. */
	async webSocketError(ws) {
		if (!this.closed.has(ws)) await this.drop(ws, 1011);
	}
	async alarm() {
		await this.prune();
		if (this.sockets().length > 0) return this.forgetLater();
		this.game?.dispose();
		this.game = null;
		this.lobby = null;
		await this.ctx.storage.deleteAll();
	}
	/** The room is forgotten a day from now, unless someone is here then. */
	forgetLater() {
		return this.ctx.storage.setAlarm((now() + Forget) * 1e3);
	}
	/** Lets go of every screen silent past `Silent` but `talking`: a ping answered, or its connecting, is the
	*  last word heard. */
	async prune(talking) {
		for (const ws of this.sockets()) {
			if (ws === talking) continue;
			const ping = this.ctx.getWebSocketAutoResponseTimestamp(ws);
			if (now() - (ping ? ping.getTime() / 1e3 : this.tag(ws).at) > Silent) await this.drop(ws, 4e3);
		}
	}
	/** Closes a socket from this end, and the room lets it go as if it had closed itself. */
	async drop(ws, code) {
		this.disconnect(ws, code);
		await this.webSocketClose(ws);
	}
	disconnect(ws, code) {
		this.closed.add(ws);
		try {
			ws.close(code);
		} catch {}
	}
	/** A screen at the link without a seat: it hears who's here, and watches the game on, if one is. */
	look(ws, tag) {
		ws.serializeAttachment({
			...tag,
			looking: true
		});
		this.send(ws, this.told(null));
		this.watch(ws, null);
	}
	/** A screen sees the game on, if one is, from the seat of `key` or (null) from the link; and the last one too, if
	*  that is the `deal` it still shows. */
	watch(ws, key, deal) {
		this.leaves.get(ws)?.();
		this.leaves.delete(ws);
		if (this.game && (this.playing() || deal === this.game.saved.deal)) this.leaves.set(ws, this.game.join(this.screen(ws, key)));
	}
	/** The lobby without those gone: no tab of theirs here (but `closing`), none within its `Grace`, and no seat
	*  still in a game that's on, kept for them to come back to. With nobody gone, the same lobby. */
	present(lobby, closing) {
		const here = /* @__PURE__ */ new Set([...this.sockets().flatMap((ws) => ws === closing ? [] : [this.tag(ws).key]), ...this.parting.keys()]);
		const players = this.playing() ? this.game.state.players : [];
		const kept = this.keys.filter((_, seat) => players[seat]?.alive);
		return lobby.people.filter((p) => !here.has(p.key) && !kept.includes(p.key)).reduce((l, p) => leave(l, p.key), lobby);
	}
	/** Keeps the place of `key`, whose line closed, for `Grace`: then they're let go, unless back. */
	part(key) {
		this.parting.get(key)?.();
		this.parting.set(key, after(Grace, () => {
			this.parting.delete(key);
			this.tidy();
		}));
	}
	/** Lets go of those gone, if anyone is. */
	async tidy(closing) {
		const lobby = this.lobby && this.present(this.lobby, closing);
		if (lobby && lobby !== this.lobby) await this.setLobby(lobby);
	}
	seated = (key) => !!key && !!this.lobby?.people.some((p) => p.key === key);
	/** Everyone here and at least two at the table: a new game, seats dealt anew. */
	async play() {
		const lobby = this.lobby;
		if (this.playing() || !canPlay(lobby)) return;
		const people = new Map(lobby.people.map((p) => [p.face, p]));
		const cast = [...lobby.people.map((p) => ({
			face: p.face,
			name: p.name,
			bot: false
		})), ...lobby.bots.map((face) => ({
			face,
			name: Characters[face].name,
			bot: true
		}))];
		this.game?.dispose();
		this.keys = [];
		const game = Room.start(cast, this.host());
		this.game = game;
		this.keys = game.cast.map((s) => s.bot ? null : people.get(s.face).key);
		this.on = true;
		await this.keep(game.saved);
		for (const ws of this.sockets()) {
			const tag = this.tag(ws);
			if (tag.key || tag.looking) this.leaves.set(ws, game.join(this.screen(ws, tag.key)));
		}
		this.tellLobby();
	}
	/** A game is on while it isn't over and someone is still in it. */
	playing() {
		const game = this.game;
		if (!game || game.state.phase.t === "over") return false;
		return game.state.players.some((p, seat) => p.alive && this.keys[seat] !== null);
	}
	host() {
		return {
			after,
			now,
			random: Math.random,
			save: (saved, deadline) => {
				this.keep(saved, deadline);
				if (this.on && !this.playing()) {
					this.on = false;
					queueMicrotask(() => void this.setLobby(this.present(this.lobby)));
				}
			}
		};
	}
	/** Kept with the seats' keys; while a new game deals, those are still to come (play keeps it again). */
	keep(saved, deadline) {
		return this.ctx.storage.put("game", {
			saved,
			keys: this.keys,
			...deadline && { deadline }
		});
	}
	/** A screen at its seat, or (no seat) watching. */
	screen(ws, key) {
		const seat = key ? this.keys.indexOf(key) : -1;
		return {
			seat: seat >= 0 ? seat : null,
			tell: (told) => this.send(ws, told)
		};
	}
	async setLobby(lobby) {
		this.lobby = lobby;
		await this.ctx.storage.put("lobby", lobby);
		this.tellLobby();
	}
	/** Each screen that has spoken hears who's here, itself marked: one only just connected hears it once it
	*  has said who it is, never a lobby without itself in it. */
	tellLobby() {
		if (!this.lobby) return;
		for (const ws of this.sockets()) {
			const { key, looking } = this.tag(ws);
			if (key || looking) this.send(ws, this.told(key));
		}
	}
	/** The lobby as the screen of `key` hears it: never anyone's key. */
	told(key) {
		const { people, bots } = this.lobby;
		return {
			t: "lobby",
			people: people.map((p) => ({
				name: p.name,
				face: p.face,
				you: p.key === key
			})),
			bots,
			playing: this.playing()
		};
	}
	sockets = () => this.ctx.getWebSockets().filter((ws) => !this.closed.has(ws));
	tag = (ws) => ws.deserializeAttachment() ?? {
		at: 0,
		key: null
	};
	send(ws, message) {
		try {
			ws.send(JSON.stringify(message));
		} catch {}
	}
};
// \0virtual:cloudflare/worker-entry
var worker_entry_default = { async fetch(request, env) {
	const code = asCode(/^\/api\/rooms\/(\w+)$/.exec(new URL(request.url).pathname)?.[1] ?? "");
	if (!code) return new Response("not found", { status: 404 });
	const room = env.ROOMS.getByName(code);
	if (request.method === "POST") {
		if (Number(request.headers.get("Content-Length")) > 64) return new Response("no key", { status: 400 });
		const key = await request.text();
		if (key.length < 16 || key.length > 64) return new Response("no key", { status: 400 });
		return await room.create(key) ? new Response(null, { status: 201 }) : new Response("taken", { status: 409 });
	}
	return request.headers.get("Upgrade") === "websocket" ? room.fetch(request) : new Response("not found", { status: 404 });
} };
export { RoomServer, worker_entry_default as default };

//# sourceMappingURL=index.js.map