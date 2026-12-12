// The CPU wizard. Plain heuristics: play a land, cast the biggest things it
// can, attack when blocks can't punish it, block when the trade is good,
// hold instants for the opponent's turn, and burn the face for the win.
import { CARDS } from './cards.js';

const KW_VALUE = { flying: 1.5, firstStrike: 0.8, deathtouch: 2, lifelink: 0.8, trample: 0.5, reach: 0.5, cantBlock: -0.5, haste: 0.2 };

export function value(g, p) {
  const d = CARDS[p.code];
  let v = g.power(p) * 1.1 + g.toughness(p) * 0.8;
  for (const k of d.kw) v += KW_VALUE[k] || 0;
  if (d.ability) v += 1.5;
  return v;
}
const ref = (p) => ({ t: 'perm', id: p.id });
const playerRef = (pl) => ({ t: 'player', p: pl });

// Who dies if a blocks b (or b blocks a)? Handles first strike and deathtouch.
export function fight(g, a, b, extraA = 0) {
  const pa = g.power(a) + extraA, pb = g.power(b);
  const aKills = pa > 0 && (g.has(a, 'deathtouch') || pa >= g.toughness(b) - b.damage);
  const bKills = pb > 0 && (g.has(b, 'deathtouch') || pb >= g.toughness(a) - a.damage);
  const fa = g.has(a, 'firstStrike'), fb = g.has(b, 'firstStrike');
  if (fa && !fb) return { aDies: bKills && !aKills, bDies: aKills };
  if (fb && !fa) return { aDies: bKills, bDies: aKills && !bKills };
  return { aDies: bKills, bDies: aKills };
}

export function decide(g, d) {
  switch (d.type) {
    case 'mulligan': return mulligan(g, d);
    case 'bottom': return bottom(g, d);
    case 'priority': return priority(g, d);
    case 'targets': return targets(g, d);
    case 'attackers': return attackers(g, d);
    case 'blockers': return blockers(g, d);
    case 'discard': return discard(g, d);
  }
  return null;
}

// ---------- opening hand ----------
function mulligan(g, d) {
  const hand = g.players[d.player].hand;
  const lands = hand.filter((c) => CARDS[c.code].type === 'land').length;
  if (d.mulligans >= 2) return 'keep';
  if (d.mulligans === 1) return lands >= 1 && lands <= 5 ? 'keep' : 'mulligan';
  return lands >= 2 && lands <= 5 ? 'keep' : 'mulligan';
}
function bottom(g, d) {
  const hand = g.players[d.player].hand.slice();
  const lands = hand.filter((c) => CARDS[c.code].type === 'land');
  const spells = hand.filter((c) => CARDS[c.code].type !== 'land').sort((a, b) => CARDS[b.code].mv - CARDS[a.code].mv);
  const out = [];
  for (let i = 0; i < d.count; i++) {
    const keepLands = hand.length - out.length - d.count + i;
    if (lands.length > 3 || (lands.length > 2 && lands.length > keepLands / 2)) out.push(lands.pop().id);
    else if (spells.length) out.push(spells.shift().id);
    else out.push(lands.pop().id);
  }
  return out;
}
function discard(g, d) {
  const P = g.players[d.player];
  const landsOut = g.lands(d.player).length;
  const order = P.hand.slice().sort((a, b) => score(b) - score(a));
  function score(c) { const x = CARDS[c.code]; return x.type === 'land' ? (landsOut >= 6 ? 10 : -1) : x.mv; }
  return order.slice(0, d.count).map((c) => c.id);
}

// ---------- helpers ----------
function burnDamage(code) { return CARDS[code].effect === 'zap2' ? 2 : CARDS[code].effect === 'zap3' ? 3 : 0; }
function lethalTo(g, p) { return Math.max(0, g.toughness(p) - p.damage); }
function oppCreatures(g, me) { return g.creatures(g.opp(me)); }
function best(list, fn) { let b = null, bv = -Infinity; for (const x of list) { const v = fn(x); if (v > bv) { bv = v; b = x; } } return b; }
function cast(a, plan) { return { kind: a.kind, id: a.id, plan }; }

function inCombat(g, p) { return g.combat && (g.combat.attackers.includes(p.id) || g.combat.blockerOf[p.id] !== undefined); }

// What happens to my creature x in the coming combat damage? (rough)
function combatOutcome(g, x, extraP = 0, extraT = 0) {
  const c = g.combat;
  if (!c) return null;
  const tmp = { ...x, pumpP: x.pumpP + extraP, pumpT: x.pumpT + extraT };
  if (c.attackers.includes(x.id)) {
    const bl = (c.blockers[x.id] || []).map((id) => g.perm(id)).filter(Boolean);
    if (!bl.length) return { blocked: false, dies: false, kills: 0 };
    let dmgIn = 0, killed = 0, left = g.power(tmp);
    for (const b of bl) { dmgIn += g.power(b) > 0 && g.has(b, 'deathtouch') ? 99 : g.power(b); const need = g.has(tmp, 'deathtouch') ? 1 : lethalTo(g, b); if (left >= need) { left -= need; killed++; } }
    const fsOnly = g.has(tmp, 'firstStrike') && bl.every((b) => !g.has(b, 'firstStrike'));
    const survivorsDmg = fsOnly ? bl.filter((b, i) => i >= killed).reduce((s, b) => s + (g.has(b, 'deathtouch') ? 99 : g.power(b)), 0) : dmgIn;
    return { blocked: true, dies: survivorsDmg >= g.toughness(tmp) - tmp.damage, kills: killed };
  }
  const aid = c.blockerOf[x.id];
  const A = g.perm(aid);
  if (!A) return null;
  const f = fight(g, tmp, A);
  return { blocked: true, dies: f.aDies, kills: f.bDies ? 1 : 0, vs: A };
}

// ---------- priority ----------
function priority(g, d) {
  const me = d.player, them = g.opp(me);
  const acts = d.actions;
  if (!acts.length) return { kind: 'pass' };
  const myTurn = g.active === me;
  const step = g.step;
  const byEffect = (eff) => acts.filter((a) => a.kind === 'cast' && CARDS[a.code].effect === eff);
  const life = g.players[them].life;

  // 1. Burn to the face when it wins the game right now.
  const burns = acts.filter((a) => a.kind === 'cast' && burnDamage(a.code)).sort((x, y) => burnDamage(y.code) - burnDamage(x.code));
  if (burns.length) {
    let mana = Object.values(g.untappedMana(me)).reduce((s, n) => s + n, 0), total = 0;
    for (const b of burns) { if (mana >= CARDS[b.code].mv) { mana -= CARDS[b.code].mv; total += burnDamage(b.code); } }
    if (total >= life) return cast(burns[0], [[playerRef(them)]]);
  }

  // 2. Respond to the opponent's spell or ability on the stack.
  const top = g.stack[g.stack.length - 1];
  if (top) {
    if (top.controller === me) return { kind: 'pass' };
    const r = respond(g, d, top);
    return r || { kind: 'pass' };
  }

  // 3. My main phase: land first, then creatures and sorceries.
  if (myTurn && (step === 'main1' || step === 'main2')) {
    const land = acts.find((a) => a.kind === 'land');
    if (land) return land;
    if (step === 'main1') {
      const bite = byEffect('bite')[0];
      if (bite) { const plan = bitePlan(g, me); if (plan) return cast(bite, plan); }
      const haste = acts.find((a) => a.kind === 'cast' && CARDS[a.code].kw.includes('haste'));
      if (haste) return haste;
      const kill = removal(g, d, 4.5);
      if (kill) return kill;
      // creatures that can't attack this turn anyway go down before combat only if nobody of mine can attack
      if (!g.creatures(me).some((p) => g.canAttackNow(p))) { const c = bestCreature(g, acts, me); if (c) return c; }
      return { kind: 'pass' };
    }
    const c = bestCreature(g, acts, me);
    if (c) return c;
    const bite = byEffect('bite')[0];
    if (bite) { const plan = bitePlan(g, me); if (plan) return cast(bite, plan); }
    return { kind: 'pass' };
  }

  // 4. My beginning of combat: freeze the two best blockers if that lets me attack.
  if (myTurn && step === 'begin_combat') {
    const fb = byEffect('freeze')[0];
    const mine = g.creatures(me).filter((p) => g.canAttackNow(p));
    const blockers = oppCreatures(g, me).filter((p) => !p.tapped && !g.has(p, 'cantBlock')).sort((a, b) => value(g, b) - value(g, a));
    if (fb && mine.length >= 2 && blockers.length && blockers.length <= 2) return cast(fb, [blockers.slice(0, 2).map(ref)]);
    return { kind: 'pass' };
  }

  // 5. After blocks: tricks and fire breath.
  if (step === 'blockers' && g.combat) {
    const t = trick(g, d);
    if (t) return t;
    return { kind: 'pass' };
  }

  // 6. Opponent's attack: kill or bounce an attacker, or make Helpers to block.
  if (!myTurn && step === 'attackers' && g.combat) {
    const attackers = g.combat.attackers.map((id) => g.perm(id)).filter(Boolean).sort((a, b) => value(g, b) - value(g, a));
    for (const A of attackers) {
      const k = killSpellFor(g, d, A, 2.5);
      if (k) return k;
    }
    const bounce = byEffect('bounce')[0];
    const bigOrToken = attackers.find((A) => A.token || value(g, A) >= 5);
    if (bounce && bigOrToken) return cast(bounce, [[ref(bigOrToken)]]);
    const alarm = byEffect('tokens2')[0];
    const incoming = attackers.reduce((s, A) => s + g.power(A), 0);
    if (alarm && attackers.some((A) => !g.has(A, 'flying') && (g.toughness(A) <= 2 || incoming >= g.players[me].life))) return alarm;
    return { kind: 'pass' };
  }

  // 7. Opponent's end step: use leftover instants (mana comes back next turn).
  if (!myTurn && step === 'end') {
    const kill = removal(g, d, 2.5);
    if (kill) return kill;
    const fb = byEffect('freeze')[0];
    const theirs = oppCreatures(g, me).filter((p) => g.power(p) >= 2).sort((a, b) => value(g, b) - value(g, a));
    if (fb && theirs.length) return cast(fb, [theirs.slice(0, 2).map(ref)]);
    const alarm = byEffect('tokens2')[0];
    if (alarm) return alarm;
    const bounceTok = byEffect('bounce')[0];
    const tok = oppCreatures(g, me).find((p) => p.token);
    if (bounceTok && tok && g.players[me].hand.length > 2) return cast(bounceTok, [[ref(tok)]]);
    return { kind: 'pass' };
  }
  return { kind: 'pass' };
}

function bestCreature(g, acts, me) {
  const cs = acts.filter((a) => a.kind === 'cast' && CARDS[a.code].type === 'creature' && worthCasting(g, a, me));
  return best(cs, (a) => CARDS[a.code].mv * 10 + CARDS[a.code].p);
}

// Send-Back Raven must bounce something: only cast it when there's a good target.
function worthCasting(g, a, me) {
  if (CARDS[a.code].etb?.effect !== 'bounce') return true;
  return g.creatures(g.opp(me)).some((p) => p.token || CARDS[p.code].mv >= 2);
}

function bitePlan(g, me) {
  const mine = g.creatures(me).sort((a, b) => g.power(b) - g.power(a));
  if (!mine.length) return null;
  const biter = mine[0];
  const prey = oppCreatures(g, me).filter((p) => g.power(biter) >= lethalTo(g, p));
  const t = best(prey, (p) => value(g, p));
  return t && value(g, t) >= 2.5 ? [[ref(biter)], [ref(t)]] : null;
}

// A spell that removes creature A (destroy, or burn that is enough).
function killSpellFor(g, d, A, minValue) {
  if (value(g, A) < minValue && !A.token) return null;
  for (const a of d.actions) {
    if (a.kind !== 'cast') continue;
    const e = CARDS[a.code].effect;
    if (e === 'destroy' && !A.token) return cast(a, [[ref(A)]]);
    const dmg = burnDamage(a.code);
    if (dmg && dmg >= lethalTo(g, A)) return cast(a, [[ref(A)]]);
  }
  return null;
}
function removal(g, d, minValue) {
  const theirs = oppCreatures(g, d.player).sort((a, b) => value(g, b) - value(g, a));
  for (const A of theirs) { const k = killSpellFor(g, d, A, minValue); if (k) return k; }
  return null;
}

function respond(g, d, top) {
  const me = d.player;
  const mine = top.targets.flat().filter((r) => r.t === 'perm').map((r) => g.perm(r.id)).filter((p) => p && p.controller === me);
  const grow = d.actions.find((a) => a.kind === 'cast' && CARDS[a.code].effect === 'grow3');
  const bounce = d.actions.find((a) => a.kind === 'cast' && CARDS[a.code].effect === 'bounce');
  for (const p of mine) {
    if (top.effect === 'zap2' || top.effect === 'zap3' || top.effect === 'bite') {
      const dmg = top.effect === 'zap2' ? 2 : top.effect === 'zap3' ? 3 : 0;
      const biteDmg = top.effect === 'bite' ? (() => { const s = g.perm(top.targets[0][0]?.id); return s ? g.power(s) : 0; })() : dmg;
      if (biteDmg >= lethalTo(g, p) && biteDmg < lethalTo(g, p) + 3 && grow && value(g, p) >= 2) return cast(grow, [[ref(p)]]);
    }
    if ((top.effect === 'destroy' || top.effect === 'zap2' || top.effect === 'zap3') && bounce && !p.token && value(g, p) >= 4) return cast(bounce, [[ref(p)]]);
  }
  return null;
}

function trick(g, d) {
  const me = d.player;
  const grow = d.actions.find((a) => a.kind === 'cast' && CARDS[a.code].effect === 'grow3');
  const mineIn = g.creatures(me).filter((p) => inCombat(g, p)).sort((a, b) => value(g, b) - value(g, a));
  if (grow) {
    for (const p of mineIn) {
      const now = combatOutcome(g, p), after = combatOutcome(g, p, 3, 3);
      if (!now || !now.blocked) continue;
      if ((now.dies && !after.dies) || (!now.kills && after.kills && !after.dies)) return cast(grow, [[ref(p)]]);
    }
    // an unblocked attacker that turns lethal
    if (g.active === me) {
      const unblocked = g.combat.attackers.map((id) => g.perm(id)).filter((p) => p && !g.combat.blocked.has(p.id));
      const dmg = unblocked.reduce((s, p) => s + g.power(p), 0);
      if (unblocked.length && dmg + 3 >= g.players[g.opp(me)].life) return cast(grow, [[ref(unblocked[0])]]);
    }
  }
  // kill the creature fighting mine before damage, if mine would die
  for (const p of mineIn) {
    const o = combatOutcome(g, p);
    if (!o || !o.dies) continue;
    const foes = g.active === me ? (g.combat.blockers[p.id] || []).map((id) => g.perm(id)).filter(Boolean) : [g.perm(g.combat.blockerOf[p.id])].filter(Boolean);
    if (foes.length === 1) { const k = killSpellFor(g, d, foes[0], 0); if (k) return k; }
  }
  // fire breath
  const fire = d.actions.filter((a) => a.kind === 'activate');
  for (const a of fire) {
    const p = g.perm(a.id);
    if (!inCombat(g, p)) continue;
    const reserve = g.players[me].hand.filter((c) => burnDamage(c.code)).reduce((s, c) => s + CARDS[c.code].mv, 0);
    const mana = Object.values(g.untappedMana(me)).reduce((s, n) => s + n, 0);
    if (g.active === me && !g.combat.blocked.has(p.id)) { if (mana > Math.min(reserve, 1)) return a; continue; }
    const now = combatOutcome(g, p), after = combatOutcome(g, p, 1, 0);
    if (now && !now.kills && after && after.kills) return a;
    if (now && now.blocked && !now.kills && mana >= 2) {
      const need = (now.vs ? lethalTo(g, now.vs) : 99) - g.power(p);
      if (need > 0 && need <= mana) return a;
    }
  }
  return null;
}

// ---------- targets for triggers (and fallback for spells) ----------
// Picks targets for any spell or ability: the CPU's own triggers, and the
// hint the screen shows you (same brain, so the hint is the bot's move).
function targets(g, d) {
  const me = d.player;
  if (d.plan && d.plan.length >= d.min && d.plan.every((r) => d.options.some((o) => g.sameRef(o, r)))) return d.plan;
  const opts = d.options;
  const perms = opts.filter((o) => o.t === 'perm').map((o) => g.perm(o.id)).filter(Boolean);
  const theirs = perms.filter((p) => p.controller !== me);
  const mine = perms.filter((p) => p.controller === me);
  const oppPlayer = opts.find((o) => o.t === 'player' && o.p !== me);
  const eff = d.source.kind === 'spell' ? CARDS[d.source.code].effect : CARDS[d.source.code].etb?.effect;
  const byValue = (p) => value(g, p) + (inCombat(g, p) ? 1 : 0);
  switch (eff) {
    case 'bounce': {
      const t = best(theirs, (p) => value(g, p) + (p.token ? 2 : 0) + CARDS[p.code].mv * 0.5);
      if (t) return [ref(t)];
      const reuse = best(mine, (p) => (CARDS[p.code].etb ? 3 : 0) - value(g, p) - (p.token ? 5 : 0));
      return reuse ? [ref(reuse)] : opts.slice(0, d.min);
    }
    case 'regrow': {
      const cards = opts.map((o) => g.players[me].graveyard.find((c) => c.id === o.id)).filter(Boolean);
      const t = best(cards, (c) => CARDS[c.code].mv + CARDS[c.code].p);
      return t ? [{ t: 'card', id: t.id }] : opts.slice(0, d.min);
    }
    case 'destroy': {
      const t = best(theirs, byValue);
      if (t) return [ref(t)];
      break;
    }
    case 'zap2': case 'zap3': {
      const dmg = eff === 'zap2' ? 2 : 3;
      if (oppPlayer && g.players[g.opp(me)].life <= dmg) return [oppPlayer];
      const t = best(theirs.filter((p) => dmg >= lethalTo(g, p)), byValue);
      if (t) return [ref(t)];
      if (oppPlayer) return [oppPlayer];
      break;
    }
    case 'freeze': {
      const list = theirs.slice().sort((a, b) => byValue(b) - byValue(a)).slice(0, d.max);
      if (list.length) return list.map(ref);
      return [];
    }
    case 'grow3': {
      const fighting = mine.filter((p) => inCombat(g, p));
      const t = best(fighting.length ? fighting : mine, byValue);
      if (t) return [ref(t)];
      break;
    }
    case 'bite': {
      if (d.spec === 'ownCreature') { const t = best(mine, (p) => g.power(p)); if (t) return [ref(t)]; break; }
      const biter = g.perm(d.picked?.[0]?.[0]?.id);
      const pw = biter ? g.power(biter) : 0;
      const killable = theirs.filter((p) => pw >= lethalTo(g, p));
      const t = best(killable.length ? killable : theirs, byValue);
      if (t) return [ref(t)];
      break;
    }
  }
  if (oppPlayer) return [oppPlayer];
  // never point at your own things when the other side is an option
  if (theirs.length) return [ref(best(theirs, byValue))].slice(0, Math.max(d.min, 1));
  return opts.slice(0, d.min);
}

// ---------- attacking ----------
function attackers(g, d) {
  const me = d.player, them = g.opp(me);
  const mine = d.options.map((id) => g.perm(id));
  const blockers = g.creatures(them).filter((b) => !b.tapped && !g.has(b, 'cantBlock'));
  const oppLife = g.players[them].life;

  // Lethal check: assume each blocker stops the biggest attacker it can.
  if (unblockedDamage(g, mine, blockers) >= oppLife) return mine.map((p) => p.id);

  let chosen = [];
  for (const A of mine) {
    const can = blockers.filter((b) => g.canBlock(b, A));
    if (!can.length) { chosen.push(A); continue; }
    let bad = false;
    for (const b of can) {
      const f = fight(g, A, b);
      if (f.aDies && !f.bDies) { bad = true; break; }
      if (f.aDies && f.bDies && value(g, b) < value(g, A) - 0.5) { bad = true; break; }
    }
    // a double block that kills it for one blocker
    if (!bad && can.length >= 2) {
      const two = can.slice().sort((x, y) => g.power(y) - g.power(x)).slice(0, 2);
      if (g.power(two[0]) + g.power(two[1]) >= g.toughness(A) && g.power(A) < Math.min(...two.map((b) => g.toughness(b))) + Math.max(...two.map((b) => g.toughness(b)))) {
        if (value(g, A) > Math.min(value(g, two[0]), value(g, two[1])) + 1.5 && !g.has(A, 'trample')) bad = g.players[me].life < oppLife;
      }
    }
    if (!bad) chosen.push(A);
  }

  // Keep enough defenders home that the counter-attack isn't lethal.
  const myLife = g.players[me].life;
  const theirAttack = g.creatures(them).filter((p) => !p.frozen).sort((a, b) => g.power(b) - g.power(a));
  for (;;) {
    const home = g.creatures(me).filter((p) => !chosen.includes(p) && !g.has(p, 'cantBlock'));
    if (unblockedDamage(g, theirAttack, home) < myLife || !chosen.length) break;
    // keep home the best blocker among those attacking
    const keep = best(chosen.filter((p) => !g.has(p, 'cantBlock')), (p) => g.toughness(p) + g.power(p) * 0.5);
    if (!keep) break;
    chosen = chosen.filter((p) => p !== keep);
  }
  return chosen.map((p) => p.id);
}

function unblockedDamage(g, attackers, blockers) {
  const att = attackers.slice().sort((a, b) => g.power(b) - g.power(a));
  const used = new Set();
  let dmg = 0;
  for (const A of att) {
    const b = blockers.find((x) => !used.has(x) && g.canBlock({ ...x, tapped: false }, A));
    if (b) { used.add(b); if (g.has(A, 'trample')) dmg += Math.max(0, g.power(A) - g.toughness(b)); }
    else dmg += g.power(A);
  }
  return dmg;
}

// ---------- blocking ----------
function blockers(g, d) {
  const me = d.player;
  let life = g.players[me].life;
  const attackers = d.attackers.map((id) => g.perm(id)).filter(Boolean).sort((a, b) => g.power(b) - g.power(a));
  const free = new Set(Object.keys(d.options).map(Number));
  const canBlock = (bid, A) => free.has(bid) && d.options[bid].includes(A.id);
  const assign = {};
  const blocked = new Set();
  const pick = (list, fn) => best(list, fn);

  for (const A of attackers) {
    const cands = [...free].filter((bid) => canBlock(bid, A)).map((id) => g.perm(id));
    if (!cands.length) continue;
    const good = cands.filter((b) => { const f = fight(g, A, b); return f.aDies && !f.bDies; });
    let choice = pick(good, (b) => -value(g, b));
    if (!choice) {
      const wall = cands.filter((b) => !fight(g, A, b).bDies);
      choice = pick(wall, (b) => -value(g, b));
    }
    if (!choice) {
      const trade = cands.filter((b) => { const f = fight(g, A, b); return f.aDies && f.bDies && value(g, A) >= value(g, b) - 0.3; });
      choice = pick(trade, (b) => -value(g, b));
    }
    if (!choice && cands.length >= 2 && !g.has(A, 'trample')) {
      // double block: together they kill it and it can only kill one
      const two = cands.sort((x, y) => g.power(y) - g.power(x)).slice(0, 2);
      if (g.power(two[0]) + g.power(two[1]) >= lethalTo(g, A) && value(g, A) >= Math.min(value(g, two[0]), value(g, two[1])) + 2 && !g.has(A, 'firstStrike')) {
        for (const b of two) { assign[b.id] = A.id; free.delete(b.id); }
        blocked.add(A.id);
        continue;
      }
    }
    if (choice) { assign[choice.id] = A.id; free.delete(choice.id); blocked.add(A.id); }
  }

  // Chump block when the rest would kill me.
  const incoming = () => attackers.reduce((s, A) => {
    if (!blocked.has(A.id)) return s + g.power(A);
    if (!g.has(A, 'trample')) return s;
    const bl = Object.entries(assign).filter(([, a]) => a === A.id).map(([b]) => g.perm(+b));
    return s + Math.max(0, g.power(A) - bl.reduce((t, b) => t + lethalTo(g, b), 0));
  }, 0);
  for (const A of attackers) {
    if (incoming() < life) break;
    if (blocked.has(A.id)) continue;
    const cands = [...free].filter((bid) => canBlock(bid, A)).map((id) => g.perm(id));
    const chump = pick(cands, (b) => -value(g, b));
    if (chump) { assign[chump.id] = A.id; free.delete(chump.id); blocked.add(A.id); }
  }
  return assign;
}
