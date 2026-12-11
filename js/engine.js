// Tiny Wizards rules engine. Plays by the real Magic rules for the cards in
// the set: turn steps, priority and the stack, combat with first strike,
// trample, deathtouch and lifelink, state-based actions, London mulligan.
//
// The game runs as a generator: `game.play()` yields a decision object
// whenever a player must choose something, and takes the answer back through
// `next(answer)`. Both the CPU and the screen answer the same decisions.

import { CARDS, deckList } from './cards.js';

export class GameOver extends Error {}

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MANA = ['W', 'U', 'B', 'R', 'G'];
export const STEPS = [
  ['upkeep', 'Upkeep'], ['draw', 'Draw'], ['main1', 'Main 1'], ['begin_combat', 'Combat'],
  ['attackers', 'Attack'], ['blockers', 'Block'], ['first_damage', 'First strike'], ['damage', 'Damage'],
  ['end_combat', 'End combat'], ['main2', 'Main 2'], ['end', 'End'], ['cleanup', 'Cleanup'],
];

export class Game {
  // freeMulligans (Tiny Wizards house rule): a mulligan is a fresh 7 cards
  // with nothing put on the bottom. Off = the London mulligan.
  constructor({ colors, names = ['You', 'CPU'], seed = Date.now(), first = null, maxTurns = 80, freeMulligans = true }) {
    this.freeMulligans = freeMulligans;
    this.rand = rng(seed);
    this.uid = 1;
    this.players = [0, 1].map((i) => ({
      idx: i, name: names[i], color: colors[i], life: 20,
      library: deckList(colors[i]).map((code) => this.newCard(code, i)),
      hand: [], graveyard: [], drewFromEmpty: false, mulligans: 0,
    }));
    this.battlefield = [];
    this.stack = [];
    this.turn = 0;
    this.active = first ?? (this.rand() < 0.5 ? 0 : 1);
    this.firstPlayer = this.active;
    this.step = 'setup';
    this.landPlayed = false;
    this.combat = null;
    this.pendingTriggers = [];
    this.log = [];
    this.fx = []; // short-lived visual events for the screen
    this.over = false;
    this.winner = undefined; // player index, or null for a draw
    this.maxTurns = maxTurns;
  }

  // ---------- small helpers ----------
  newCard(code, owner) { return { id: this.uid++, code, owner }; }
  def(x) { return CARDS[x.code]; }
  perm(id) { return this.battlefield.find((p) => p.id === id); }
  opp(p) { return 1 - p; }
  isCreature(p) { return CARDS[p.code].type === 'creature'; }
  creatures(pl) { return this.battlefield.filter((p) => this.isCreature(p) && (pl === undefined || p.controller === pl)); }
  lands(pl) { return this.battlefield.filter((p) => CARDS[p.code].type === 'land' && p.controller === pl); }
  has(p, kw) { return CARDS[p.code].kw.includes(kw); }
  power(p) { return CARDS[p.code].p + p.pumpP; }
  toughness(p) { return CARDS[p.code].t + p.pumpT; }
  canAttackNow(p) { return this.isCreature(p) && !p.tapped && (!p.sick || this.has(p, 'haste')); }
  canBlock(b, a) {
    if (b.tapped || this.has(b, 'cantBlock')) return false;
    if (this.has(a, 'flying') && !this.has(b, 'flying') && !this.has(b, 'reach')) return false;
    return true;
  }
  name(x) { return CARDS[x.code].name; }
  verb(pl, v) {
    if (pl === 0 && this.players[0].name === 'You') return v;
    if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + 'ies';
    if (/(s|sh|ch|x|o)$/.test(v)) return v + 'es';
    return v + 's';
  }
  say(text, kind = 'info', who = null) { this.log.push({ text, kind, who, turn: this.turn }); }
  refLabel(ref) {
    if (ref.t === 'player') return ref.p === 0 && this.players[0].name === 'You' ? 'you' : this.players[ref.p].name;
    if (ref.t === 'perm') { const p = this.perm(ref.id); return p ? this.name(p) : 'a creature'; }
    const card = this.players.flatMap((x) => x.graveyard).find((c) => c.id === ref.id);
    return card ? this.name(card) : 'a card';
  }

  // ---------- mana ----------
  untappedMana(pl) {
    const m = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    for (const l of this.lands(pl)) if (!l.tapped) m[CARDS[l.code].color]++;
    return m;
  }
  canPay(pl, cost) {
    const m = this.untappedMana(pl);
    let left = 0;
    for (const k of MANA) {
      if ((cost[k] || 0) > m[k]) return false;
      left += m[k] - (cost[k] || 0);
    }
    return left >= cost.generic;
  }
  pay(pl, cost) {
    const lands = this.lands(pl).filter((l) => !l.tapped);
    for (const k of MANA) {
      for (let i = 0; i < (cost[k] || 0); i++) lands.find((l) => !l.tapped && CARDS[l.code].color === k).tapped = true;
    }
    // generic: tap the colour we have most of first, so coloured mana stays open
    for (let i = 0; i < cost.generic; i++) {
      const m = this.untappedMana(pl);
      const best = MANA.filter((k) => m[k] > 0).sort((a, b) => m[b] - m[a])[0];
      lands.find((l) => !l.tapped && CARDS[l.code].color === best).tapped = true;
    }
  }

  // ---------- zones ----------
  draw(pl, n = 1) {
    const P = this.players[pl];
    for (let i = 0; i < n; i++) {
      if (!P.library.length) { P.drewFromEmpty = true; this.say(`${P.name} ${this.verb(pl, 'try')} to draw from an empty deck!`, 'bad'); continue; }
      P.hand.push(P.library.shift());
      if (this.step !== 'setup') this.fx.push({ kind: 'draw', player: pl });
    }
  }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }
  enter(code, controller, owner = controller, token = false) {
    const p = {
      id: this.uid++, code, owner, controller, token, tapped: false, sick: true,
      damage: 0, deathtouched: false, pumpP: 0, pumpT: 0, frozen: false,
    };
    this.battlefield.push(p);
    if (CARDS[code].type === 'creature') this.fx.push({ kind: 'enter', id: p.id, code, player: controller });
    if (CARDS[code].etb) this.pendingTriggers.push({ sourceId: p.id, code, controller });
    return p;
  }
  leave(p, zone) {
    // A permanent that leaves becomes a new object (its id is gone for good).
    this.battlefield = this.battlefield.filter((x) => x !== p);
    if (this.combat) this.removeFromCombat(p.id);
    if (p.token) return; // tokens cease to exist anywhere but the battlefield
    const card = this.newCard(p.code, p.owner);
    this.players[p.owner][zone].push(card);
  }
  removeFromCombat(id) {
    const c = this.combat;
    c.attackers = c.attackers.filter((x) => x !== id);
    for (const a of Object.keys(c.blockers)) c.blockers[a] = c.blockers[a].filter((x) => x !== id);
    delete c.blockerOf[id];
  }
  destroy(p) { this.leave(p, 'graveyard'); }

  // ---------- damage and life ----------
  // source: { controller, kw: [...] }  (last known information)
  damage(source, ref, n) {
    if (n <= 0) return;
    if (ref.t === 'player') {
      this.players[ref.p].life -= n;
      this.fx.push({ kind: 'hurt', ref, n });
    } else {
      const p = this.perm(ref.id);
      if (!p) return;
      p.damage += n;
      if (source.kw.includes('deathtouch')) p.deathtouched = true;
      this.fx.push({ kind: 'hurt', ref, n });
    }
    if (source.kw.includes('lifelink')) this.gain(source.controller, n);
  }
  gain(pl, n) {
    this.players[pl].life += n;
    this.fx.push({ kind: 'heal', ref: { t: 'player', p: pl }, n });
  }

  // ---------- state-based actions ----------
  checkSBA() {
    for (;;) {
      const losers = this.players.filter((P) => P.life <= 0 || P.drewFromEmpty);
      if (losers.length) {
        this.over = true;
        this.winner = losers.length === 2 ? null : this.opp(losers[0].idx);
        for (const P of losers) this.say(P.drewFromEmpty && P.life > 0 ? `${P.name} ran out of cards.` : `${P.name} ${P.idx === 0 && P.name === 'You' ? 'are' : 'is'} out of life.`, 'big');
        throw new GameOver();
      }
      const dead = this.creatures().filter((p) => this.toughness(p) <= 0 || (p.damage > 0 && (p.damage >= this.toughness(p) || p.deathtouched)));
      if (!dead.length) return;
      for (const p of dead) { this.say(`${this.name(p)} is destroyed.`, 'death'); this.fx.push({ kind: 'die', code: p.code, id: p.id }); this.destroy(p); }
    }
  }

  // ---------- targets ----------
  targetOptions(pl, spec) {
    const cr = this.creatures();
    switch (spec) {
      case 'creature': case 'upToTwoCreatures': return cr.map((p) => ({ t: 'perm', id: p.id }));
      case 'ownCreature': return cr.filter((p) => p.controller === pl).map((p) => ({ t: 'perm', id: p.id }));
      case 'oppCreature': return cr.filter((p) => p.controller !== pl).map((p) => ({ t: 'perm', id: p.id }));
      case 'any': return [...cr.map((p) => ({ t: 'perm', id: p.id })), { t: 'player', p: this.opp(pl) }, { t: 'player', p: pl }];
      case 'player': return [{ t: 'player', p: this.opp(pl) }, { t: 'player', p: pl }];
      case 'opponent': return [{ t: 'player', p: this.opp(pl) }];
      case 'graveCreature': return this.players[pl].graveyard.filter((c) => CARDS[c.code].type === 'creature').map((c) => ({ t: 'card', id: c.id }));
    }
    return [];
  }
  specRange(spec) { return spec === 'upToTwoCreatures' ? [0, 2] : [1, 1]; }
  sameRef(a, b) { return a.t === b.t && (a.t === 'player' ? a.p === b.p : a.id === b.id); }
  stillLegal(pl, spec, ref) { return this.targetOptions(pl, spec).some((o) => this.sameRef(o, ref)); }
  hasTargets(pl, specs = []) { return specs.every((s) => this.targetOptions(pl, s).length >= this.specRange(s)[0]); }

  // ---------- what a player may do with priority ----------
  legalActions(pl) {
    const out = [];
    const sorcerySpeed = pl === this.active && (this.step === 'main1' || this.step === 'main2') && !this.stack.length;
    for (const card of this.players[pl].hand) {
      const d = CARDS[card.code];
      if (d.type === 'land') { if (sorcerySpeed && !this.landPlayed) out.push({ kind: 'land', id: card.id, code: card.code }); continue; }
      const timing = d.type === 'instant' || sorcerySpeed;
      if (timing && this.canPay(pl, d.cost) && this.hasTargets(pl, d.targets)) out.push({ kind: 'cast', id: card.id, code: card.code });
    }
    for (const p of this.battlefield) {
      const ab = CARDS[p.code].ability;
      if (p.controller === pl && ab && this.canPay(pl, ab.cost)) out.push({ kind: 'activate', id: p.id, code: p.code });
    }
    return out;
  }

  // ================= the game =================
  *play() {
    try {
      yield* this.setup();
      for (;;) yield* this.takeTurn();
    } catch (e) {
      if (!(e instanceof GameOver)) throw e;
    }
  }

  *setup() {
    const order = [this.active, this.opp(this.active)];
    this.say(`${this.players[this.active].name} ${this.verb(this.active, 'go')} first.`, 'big');
    for (const P of this.players) this.shuffle(P.library);
    for (const pl of order) {
      const P = this.players[pl];
      for (;;) {
        this.draw(pl, 7);
        if (P.mulligans >= 6) break;
        const ans = yield { type: 'mulligan', player: pl, mulligans: P.mulligans };
        if (ans !== 'mulligan') break;
        P.mulligans++;
        this.say(`${P.name} ${this.verb(pl, 'take')} a ${this.freeMulligans ? 'free ' : ''}mulligan.`);
        P.library.push(...P.hand.splice(0));
        this.shuffle(P.library);
      }
      if (P.mulligans && !this.freeMulligans) {
        let ids = yield { type: 'bottom', player: pl, count: P.mulligans };
        ids = this.pickIds(P.hand, ids, P.mulligans);
        for (const id of ids) P.library.push(P.hand.splice(P.hand.findIndex((c) => c.id === id), 1)[0]);
      }
    }
  }
  pickIds(cards, ids, n) {
    const valid = [...new Set((ids || []).filter((id) => cards.some((c) => c.id === id)))].slice(0, n);
    for (const c of cards) if (valid.length < n && !valid.includes(c.id)) valid.push(c.id);
    return valid;
  }

  *takeTurn() {
    const a = this.active;
    this.turn++;
    if (this.turn > this.maxTurns) { this.over = true; this.winner = null; this.say('The game is a draw (turn limit).', 'big'); throw new GameOver(); }
    this.landPlayed = false;
    this.say(`Turn ${this.turn}: ${this.players[a].name}`, 'turn', a);
    // untap
    this.step = 'untap';
    for (const p of this.battlefield) {
      if (p.controller !== a) continue;
      p.sick = false;
      if (p.frozen) { p.frozen = false; if (p.tapped) { this.say(`${this.name(p)} stays frozen.`); continue; } }
      p.tapped = false;
    }
    yield* this.stepWithPriority('upkeep');
    this.step = 'draw';
    if (this.turn > 1) this.draw(a, 1);
    yield* this.priority();
    yield* this.stepWithPriority('main1');
    yield* this.combatPhase();
    yield* this.stepWithPriority('main2');
    yield* this.stepWithPriority('end');
    // cleanup
    this.step = 'cleanup';
    const P = this.players[a];
    if (P.hand.length > 7) {
      const n = P.hand.length - 7;
      const ids = this.pickIds(P.hand, yield { type: 'discard', player: a, count: n }, n);
      for (const id of ids) {
        const card = P.hand.splice(P.hand.findIndex((c) => c.id === id), 1)[0];
        P.graveyard.push(card);
        this.say(`${P.name} ${this.verb(a, 'discard')} ${this.name(card)}.`);
      }
    }
    for (const p of this.battlefield) { p.damage = 0; p.deathtouched = false; p.pumpP = 0; p.pumpT = 0; }
    this.active = this.opp(a);
  }

  *stepWithPriority(step) { this.step = step; yield* this.priority(); }

  // Priority: the active player first. Both passing in a row resolves the top
  // of the stack (then the active player gets priority again) or, with an
  // empty stack, ends the step. Casting a spell passes priority for you.
  *priority() {
    let pl = this.active;
    let passes = 0;
    for (;;) {
      this.checkSBA();
      yield* this.putTriggersOnStack();
      this.checkSBA();
      const actions = this.legalActions(pl);
      const ans = yield { type: 'priority', player: pl, actions };
      const act = ans && ans.kind !== 'pass' ? actions.find((x) => x.kind === ans.kind && x.id === ans.id) : null;
      if (act && (yield* this.perform(pl, act, ans.plan))) {
        if (act.kind === 'land') { passes = 0; continue; }
        passes = 1; pl = this.opp(pl);
        continue;
      }
      passes++;
      if (passes >= 2) {
        if (!this.stack.length) return;
        this.resolveTop();
        pl = this.active; passes = 0;
        continue;
      }
      pl = this.opp(pl);
    }
  }

  *chooseTargets(pl, specs, source, plan, cancellable) {
    const chosen = [];
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const options = this.targetOptions(pl, spec);
      const [min, max] = this.specRange(spec);
      const ans = yield { type: 'targets', player: pl, source, spec, index: i, options, min, max, cancellable, plan: plan?.[i], picked: chosen.slice() };
      if (ans == null) { if (cancellable) return null; }
      let refs = (ans || []).filter((r) => options.some((o) => this.sameRef(o, r)));
      refs = refs.filter((r, k) => refs.findIndex((x) => this.sameRef(x, r)) === k).slice(0, max);
      if (refs.length < min) {
        if (cancellable) return null;
        refs = options.slice(0, min); // a trigger must pick something
      }
      chosen.push(refs);
    }
    return chosen;
  }

  *perform(pl, act, plan) {
    const P = this.players[pl];
    if (act.kind === 'land') {
      const card = P.hand.find((c) => c.id === act.id);
      P.hand = P.hand.filter((c) => c !== card);
      const land = this.enter(card.code, pl, card.owner);
      land.sick = false;
      this.fx.push({ kind: 'land', player: pl, code: card.code });
      this.landPlayed = true;
      this.say(`${P.name} ${this.verb(pl, 'play')} ${this.name(card)}.`, 'land', pl);
      return true;
    }
    if (act.kind === 'cast') {
      const card = P.hand.find((c) => c.id === act.id);
      const d = CARDS[card.code];
      const targets = yield* this.chooseTargets(pl, d.targets || [], { code: card.code, kind: 'spell' }, plan, true);
      if (!targets || !this.canPay(pl, d.cost)) return false;
      this.pay(pl, d.cost);
      P.hand = P.hand.filter((c) => c !== card);
      const obj = { sid: this.uid++, kind: 'spell', card, code: card.code, controller: pl, specs: d.targets || [], targets, effect: d.effect };
      this.stack.push(obj);
      this.fx.push({ kind: 'cast', code: card.code, player: pl });
      this.say(`${P.name} ${this.verb(pl, 'cast')} ${d.name}${this.targetText(targets)}.`, 'cast', pl);
      return true;
    }
    if (act.kind === 'activate') {
      const src = this.perm(act.id);
      const ab = CARDS[src.code].ability;
      if (!this.canPay(pl, ab.cost)) return false;
      this.pay(pl, ab.cost);
      this.stack.push({ sid: this.uid++, kind: 'ability', code: src.code, sourceId: src.id, controller: pl, specs: [], targets: [], effect: ab.effect, label: ab.label });
      this.fx.push({ kind: 'breath', id: src.id, player: pl });
      this.say(`${P.name} ${this.verb(pl, 'use')} ${this.name(src)}'s Fire Breath.`, 'cast', pl);
      return true;
    }
    return false;
  }

  targetText(targets) {
    const refs = targets.flat();
    return refs.length ? ' → ' + refs.map((r) => this.refLabel(r)).join(' and ') : '';
  }

  // Enters-the-battlefield triggers go on the stack before anyone gets
  // priority: the active player's first, so the other player's resolve first.
  *putTriggersOnStack() {
    while (this.pendingTriggers.length) {
      const list = this.pendingTriggers.splice(0);
      list.sort((x, y) => (x.controller === this.active ? 0 : 1) - (y.controller === this.active ? 0 : 1));
      for (const tr of list) {
        const d = CARDS[tr.code];
        const specs = d.etb.targets || [];
        if (!this.hasTargets(tr.controller, specs)) { this.say(`${d.name}'s ability has nothing to target.`); continue; }
        const targets = yield* this.chooseTargets(tr.controller, specs, { code: tr.code, kind: 'trigger' }, null, false);
        this.stack.push({ sid: this.uid++, kind: 'trigger', code: tr.code, sourceId: tr.sourceId, controller: tr.controller, specs, targets, effect: d.etb.effect });
        this.say(`${d.name}'s ability${this.targetText(targets)}.`, 'trigger', tr.controller);
      }
    }
  }

  resolveTop() {
    const obj = this.stack.pop();
    const d = CARDS[obj.code];
    const legal = obj.targets.map((refs, i) => refs.filter((r) => this.stillLegal(obj.controller, obj.specs[i], r)));
    const had = obj.targets.flat().length;
    const fizzle = had > 0 && legal.flat().length === 0;
    if (fizzle) {
      this.say(`${d.name} fizzles: its target is gone.`, 'info', obj.controller);
    } else if (obj.kind === 'spell' && d.type === 'creature') {
      this.enter(obj.code, obj.controller, obj.card.owner);
      this.say(`${d.name} enters.`, 'enter', obj.controller);
    } else {
      this.applyEffect(obj, legal);
    }
    if (obj.kind === 'spell' && d.type !== 'creature') this.players[obj.card.owner].graveyard.push(obj.card);
  }

  applyEffect(obj, legal) {
    const pl = obj.controller;
    const P = this.players[pl];
    const t = legal[0] || [];
    const src = this.perm(obj.sourceId);
    const sourceInfo = { controller: pl, kw: obj.kind === 'spell' ? [] : CARDS[obj.code].kw };
    switch (obj.effect) {
      case 'tokens2': case 'token1': {
        const n = obj.effect === 'tokens2' ? 2 : 1;
        for (let i = 0; i < n; i++) this.enter('WT', pl, pl, true);
        this.say(`${P.name} ${this.verb(pl, 'get')} ${n === 2 ? 'two Helpers' : 'a Helper'}.`, 'enter', pl);
        break;
      }
      case 'gain3': this.gain(pl, 3); this.say(`${P.name} ${this.verb(pl, 'gain')} 3 life.`, 'heal', pl); break;
      case 'draw1': this.draw(pl, 1); this.say(`${P.name} ${this.verb(pl, 'draw')} a card.`, 'info', pl); break;
      case 'bounce':
        for (const r of t) { const p = this.perm(r.id); this.say(`${this.name(p)} goes back to ${p.token ? 'nowhere (Helpers vanish)' : 'its owner\'s hand'}.`, 'info'); this.fx.push({ kind: 'bounce', id: p.id }); this.leave(p, 'hand'); }
        break;
      case 'freeze':
        for (const r of t) { const p = this.perm(r.id); p.tapped = true; p.frozen = true; this.fx.push({ kind: 'freeze', id: p.id }); this.say(`${this.name(p)} is frozen.`, 'info'); }
        break;
      case 'destroy':
        for (const r of t) { const p = this.perm(r.id); this.say(`${this.name(p)} is destroyed.`, 'death'); this.fx.push({ kind: 'die', code: p.code, id: p.id }); this.destroy(p); }
        break;
      case 'regrow':
        for (const r of t) {
          const G = P.graveyard; const k = G.findIndex((c) => c.id === r.id);
          const card = G.splice(k, 1)[0]; P.hand.push(card);
          this.say(`${P.name} ${this.verb(pl, 'take')} ${this.name(card)} back from the graveyard.`, 'info', pl);
        }
        break;
      case 'drain3':
        for (const r of t) { this.players[r.p].life -= 3; this.fx.push({ kind: 'hurt', ref: r, n: 3 }); this.say(`${this.players[r.p].name} ${this.verb(r.p, 'lose')} 3 life.`, 'hurt', r.p); }
        this.gain(pl, 3);
        break;
      case 'zap2': case 'zap3': {
        const n = obj.effect === 'zap2' ? 2 : 3;
        for (const r of t) { this.say(`${CARDS[obj.code].name} zaps ${this.refLabel(r)} for ${n}.`, 'hurt'); this.damage(sourceInfo, r, n); }
        break;
      }
      case 'grow3':
        for (const r of t) { const p = this.perm(r.id); p.pumpP += 3; p.pumpT += 3; this.say(`${this.name(p)} grows to ${this.power(p)}/${this.toughness(p)}.`, 'info'); }
        break;
      case 'bite': {
        const [mine, theirs] = legal;
        if (mine.length && theirs.length) {
          const a = this.perm(mine[0].id), b = this.perm(theirs[0].id);
          this.say(`${this.name(a)} bites ${this.name(b)} for ${this.power(a)}.`, 'hurt');
          this.damage({ controller: pl, kw: CARDS[a.code].kw }, theirs[0], this.power(a));
        } else this.say('Bite! does nothing: a target is gone.');
        break;
      }
      case 'firebreath':
        if (src) { src.pumpP += 1; this.say(`${this.name(src)} is now ${this.power(src)}/${this.toughness(src)}.`, 'info'); }
        break;
    }
  }

  // ---------- combat ----------
  *combatPhase() {
    const a = this.active, d = this.opp(a);
    yield* this.stepWithPriority('begin_combat');
    this.step = 'attackers';
    const options = this.creatures(a).filter((p) => this.canAttackNow(p)).map((p) => p.id);
    let chosen = [];
    if (options.length) {
      const ans = yield { type: 'attackers', player: a, options };
      chosen = [...new Set((ans || []).filter((id) => options.includes(id)))];
    }
    if (!chosen.length) { this.combat = null; return; }
    this.combat = { attackers: chosen, blockers: {}, blockerOf: {}, blocked: new Set(), firstStrikeDone: false };
    for (const id of chosen) { this.perm(id).tapped = true; this.combat.blockers[id] = []; }
    this.fx.push({ kind: 'attack', player: a, ids: chosen.slice() });
    this.say(`${this.players[a].name} ${this.verb(a, 'attack')} with ${chosen.map((id) => this.name(this.perm(id))).join(', ')}.`, 'attack', a);
    yield* this.priority();

    this.step = 'blockers';
    const attackers = this.combat.attackers.slice();
    const opts = {};
    for (const b of this.creatures(d)) {
      const can = attackers.filter((id) => this.canBlock(b, this.perm(id)));
      if (can.length) opts[b.id] = can;
    }
    if (attackers.length && Object.keys(opts).length) {
      const ans = (yield { type: 'blockers', player: d, attackers, options: opts }) || {};
      for (const [bid, aid] of Object.entries(ans)) {
        const b = +bid;
        if (!opts[b] || !opts[b].includes(aid) || !this.combat.attackers.includes(aid)) continue;
        this.combat.blockers[aid].push(b);
        this.combat.blockerOf[b] = aid;
        this.combat.blocked.add(aid);
      }
      this.fx.push({ kind: 'block', player: d, pairs: Object.entries(this.combat.blockerOf).map(([b, aid]) => [+b, aid]) });
      const lines = Object.entries(this.combat.blockerOf).map(([b, aid]) => `${this.name(this.perm(+b))} blocks ${this.name(this.perm(aid))}`);
      if (lines.length) this.say(lines.join('; ') + '.', 'block', d);
      else this.say(`${this.players[d].name} ${this.verb(d, 'do')}n't block.`, 'block', d);
    }
    yield* this.priority();

    const inCombat = () => [...this.combat.attackers, ...Object.keys(this.combat.blockerOf).map(Number)].map((id) => this.perm(id)).filter(Boolean);
    if (inCombat().some((p) => this.has(p, 'firstStrike'))) {
      this.step = 'first_damage';
      this.combatDamage('first');
      this.combat.firstStrikeDone = true;
      yield* this.priority();
    }
    this.step = 'damage';
    this.combatDamage(this.combat.firstStrikeDone ? 'regular' : 'all');
    yield* this.priority();
    this.step = 'end_combat';
    yield* this.priority();
    this.combat = null;
  }

  // The attacker's damage goes to its blockers in the order that kills the
  // most valuable ones first: lethal damage to each, then the rest to the
  // player (trample) or the first blocker.
  orderBlockers(att, blockers) {
    return blockers.slice().sort((x, y) => (this.power(y) + this.toughness(y) * 0.5) - (this.power(x) + this.toughness(x) * 0.5));
  }

  combatDamage(kind) {
    const c = this.combat;
    const a = this.active, d = this.opp(a);
    const deals = (p) => kind === 'all' || (kind === 'first' ? this.has(p, 'firstStrike') : !this.has(p, 'firstStrike'));
    const hits = []; // { source, ref, n }
    const strikes = []; // who swings at whom, for the screen
    for (const aid of c.attackers) {
      const A = this.perm(aid);
      if (!A || !deals(A)) continue;
      let pw = this.power(A);
      if (pw <= 0) continue;
      const src = { controller: a, kw: CARDS[A.code].kw, name: this.name(A) };
      if (!c.blocked.has(aid)) { hits.push({ source: src, ref: { t: 'player', p: d }, n: pw }); strikes.push({ from: aid, to: { t: 'player', p: d } }); continue; }
      const blockers = this.orderBlockers(A, c.blockers[aid].map((id) => this.perm(id)).filter(Boolean));
      if (!blockers.length) { if (this.has(A, 'trample')) { hits.push({ source: src, ref: { t: 'player', p: d }, n: pw }); strikes.push({ from: aid, to: { t: 'player', p: d } }); } continue; }
      strikes.push({ from: aid, to: { t: 'perm', id: blockers[0].id } });
      const dt = this.has(A, 'deathtouch');
      const assigned = blockers.map(() => 0);
      blockers.forEach((B, i) => {
        const lethal = dt ? (B.damage > 0 && B.deathtouched ? 0 : 1) : Math.max(0, this.toughness(B) - B.damage);
        const n = Math.min(pw, lethal);
        assigned[i] += n; pw -= n;
      });
      if (pw > 0) { if (this.has(A, 'trample')) hits.push({ source: src, ref: { t: 'player', p: d }, n: pw }); else assigned[0] += pw; }
      blockers.forEach((B, i) => assigned[i] && hits.push({ source: src, ref: { t: 'perm', id: B.id }, n: assigned[i] }));
    }
    for (const [bid, aid] of Object.entries(c.blockerOf)) {
      const B = this.perm(+bid), A = this.perm(aid);
      if (!B || !A || !deals(B)) continue;
      const pw = this.power(B);
      if (pw > 0) { hits.push({ source: { controller: d, kw: CARDS[B.code].kw, name: this.name(B) }, ref: { t: 'perm', id: A.id }, n: pw }); strikes.push({ from: B.id, to: { t: 'perm', id: A.id }, back: true }); }
    }
    if (hits.length) this.fx.push({ kind: 'combat', first: kind === 'first', strikes });
    const toPlayers = [0, 0];
    for (const h of hits) { this.damage(h.source, h.ref, h.n); if (h.ref.t === 'player') toPlayers[h.ref.p] += h.n; }
    for (const pl of [0, 1]) if (toPlayers[pl]) this.say(`${this.players[pl].name} ${this.verb(pl, 'take')} ${toPlayers[pl]} damage.`, 'hurt', pl);
  }
}
