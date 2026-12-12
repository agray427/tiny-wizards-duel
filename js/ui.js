// Screen, input, sound and pacing. The engine yields decisions; the CPU
// answers its own, and this file turns yours into taps and drags.
// Made for small kids: every phase announces itself with a big symbol and a
// sound, cards are dragged where they go, creatures are pushed up to attack,
// and a pointing hand shows what to do when nothing happens for a moment.
import { Game, STEPS } from './engine.js';
import { decide, fight } from './ai.js';
import { CARDS, COLORS, deckList } from './cards.js';
import { cardFace, cardMini, cardBack, iconStyle, CUSTOM_ICONS } from './card-view.js';
import * as sfx from './sfx.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOVER = matchMedia('(hover: hover) and (pointer: fine)').matches;
const ORDER = ['W', 'U', 'B', 'R', 'G'];
const COLOR_KEY = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
const DECK_INFO = {
  W: { hero: 'W06', blurb: 'Lots of little soldiers, Helpers and a Kind Angel.' },
  U: { hero: 'U05', blurb: 'Flyers that send blockers home and freeze attackers.' },
  B: { hero: 'B07', blurb: 'Vampires, a poison rat and Destroy!' },
  R: { hero: 'R07', blurb: 'Zap anything, then let the dragons breathe fire.' },
  G: { hero: 'G07', blurb: 'Huge beasts that stomp right over blockers.' },
};
const YOU = '#4fb4ff', CPU = '#ff7a5c';
// The path a turn walks along: draw, play, fight, play, sleep.
const PATH = [['draw', 'draw', 'Draw'], ['main1', 'sorcery', 'Play'], ['combat', 'first-strike', 'Fight'], ['main2', 'sorcery', 'Play'], ['end', 'moon', 'End']];
const COMBAT_STEPS = new Set(['begin_combat', 'attackers', 'blockers', 'first_damage', 'damage', 'end_combat']);
const HAND_SVG = '<svg viewBox="0 0 64 80" width="100%" height="100%"><path d="M24 4c4 0 7 3 7 7v25l3-1c3-1 7 1 7 4v1l3-1c3-1 7 1 7 5v1l2-.5c3-.5 6 2 6 6v12c0 14-10 24-24 24h-4c-9 0-15-4-19-12L4 52c-2-3-1-7 2-9 3-2 7-1 9 2l2 3V11c0-4 3-7 7-7z" fill="#fff" stroke="#2B1D14" stroke-width="3.5" stroke-linejoin="round"/><path d="M31 40v12M41 42v10M51 44v8" stroke="#2B1D14" stroke-width="2.5" stroke-linecap="round" opacity=".5"/></svg>';

const S = {
  game: null, it: null, runId: 0, pending: null, resolve: null, sel: null, myColor: null, picked: null,
  passUntilTurn: 0, lastTurn: 0, lastStepKey: null, beat: 0, logOpen: false, queued: [], pop: new Set(),
  hintTimer: 0, dragEndedAt: 0, askedBanner: '',
  gameOpts: null, r: null, answers: [], undoFloor: 0, noQuestions: false,
};
try { S.noQuestions = localStorage.getItem('tw-no-questions') === '1'; } catch { /* private mode */ }
const HINT_DELAY = 10000; // the hand only shows after 10 s of no input

function loadRecord() { try { return JSON.parse(localStorage.getItem('tw-record') || '{}'); } catch { return {}; } }
function saveRecord(r) { try { localStorage.setItem('tw-record', JSON.stringify(r)); } catch { /* private mode */ } }
document.addEventListener('pointerdown', () => sfx.unlock(), { capture: true });
document.documentElement.style.setProperty('--heart-mask', CUSTOM_ICONS.heart);

// =============== Menu ===============
function renderMenu() {
  const rec = loadRecord();
  $('#decks').innerHTML = ORDER.map((c) => {
    const r = rec[c] || { w: 0, l: 0 };
    return `<button class="deck${S.picked === c ? ' picked' : S.picked ? ' dim' : ''}" data-color="${c}" aria-pressed="${S.picked === c}">
      ${cardFace(DECK_INFO[c].hero, { bare: true })}
      <div class="deck-label c-${COLOR_KEY[c]}"><b>${COLORS[c].deck}</b><span>${DECK_INFO[c].blurb}</span>${r.w + r.l ? `<em>Your record: ${r.w} won, ${r.l} lost</em>` : ''}</div>
    </button>`;
  }).join('');
  const btn = $('#playBtn');
  btn.disabled = !S.picked;
  btn.innerHTML = S.picked ? `<i class="bi" style="${iconStyle('play')}"></i>Play ${COLORS[S.picked].deck}` : 'Pick a deck';
  $('#soundToggle').innerHTML = `<i class="bi" style="${iconStyle(sfx.isMuted() ? 'mute' : 'sound')}"></i>Sound: ${sfx.isMuted() ? 'off' : 'on'}`;
  $('#qToggle').innerHTML = `<i class="bi" style="${iconStyle('question')}"></i>Helper questions: ${S.noQuestions ? 'off' : 'on'}`;
  const tot = Object.values(rec).reduce((a, r) => [a[0] + r.w, a[1] + r.l], [0, 0]);
  $('#record').textContent = tot[0] + tot[1] ? `All games: ${tot[0]} won, ${tot[1]} lost` : '';
  const list = $('#deckList');
  if (S.picked) {
    const counts = {};
    for (const code of deckList(S.picked)) counts[code] = (counts[code] || 0) + 1;
    list.innerHTML = Object.entries(counts).map(([code, n]) => `<div><b>${n}×</b> ${CARDS[code].name} <small>(${CARDS[code].real})</small></div>`).join('');
    list.hidden = false;
  } else list.hidden = true;
}
$('#decks').addEventListener('click', (e) => {
  const b = e.target.closest('.deck');
  if (!b) return;
  S.picked = b.dataset.color;
  sfx.play('tap');
  renderMenu();
  $('#playBtn').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});
$('#soundToggle').addEventListener('click', () => { sfx.setMuted(!sfx.isMuted()); renderTools(); sfx.play('tap'); renderMenu(); });
$('#qToggle').addEventListener('click', () => { setQuestions(S.noQuestions); sfx.play('tap'); renderMenu(); });
$('#playBtn').addEventListener('click', () => { if (S.picked) { sfx.play('cast'); startGame(S.picked); } });

// =============== Game start ===============
async function startGame(myColor) {
  S.myColor = myColor;
  const others = ORDER.filter((c) => c !== myColor);
  const cpuColor = others[Math.floor(Math.random() * others.length)];
  S.gameOpts = { colors: [myColor, cpuColor], names: ['You', 'CPU'], seed: (Math.random() * 2 ** 31) | 0 };
  S.game = new Game(S.gameOpts);
  S.it = S.game.play();
  Object.assign(S, { pending: null, passUntilTurn: 0, lastTurn: 0, lastStepKey: null, sel: null, queued: [], askedBanner: '', r: null, answers: [], undoFloor: 0 });
  S.pop.clear();
  $('#menu').hidden = true; $('#table').hidden = false;
  for (const [pl, c] of [[0, myColor], [1, cpuColor]]) {
    $(`#av${pl} .hero`).style.backgroundImage = `url(art/${DECK_INFO[c].hero}.jpg)`;
    $(`#av${pl}`).style.setProperty('--ring', pl === 0 ? YOU : CPU);
  }
  $('#name0').textContent = `You · ${COLORS[myColor].deck}`;
  $('#name1').textContent = `CPU · ${COLORS[cpuColor].deck}`;
  render();
  const first = S.game.active === 0;
  await overlay(`<div class="sheet"><h2>Your opponent plays ${COLORS[cpuColor].deck}</h2>
    <div class="cards"><div>${cardFace(DECK_INFO[cpuColor].hero)}</div></div>
    <p>${DECK_INFO[cpuColor].blurb}<br>${first ? 'You go first.' : 'The CPU goes first.'}</p>
    <div class="row-btns"><button class="btn" data-a="go"><i class="bi" style="${iconStyle('play')}"></i>Shuffle up</button></div></div>`, { go: () => 'go' });
  sfx.play('draw');
  drive();
}

// =============== Driver ===============
async function drive() {
  const run = ++S.runId;
  const alive = () => run === S.runId;
  let r = S.r || S.it.next();
  S.r = r;
  while (!r.done) {
    if (!alive()) return;
    const g = S.game;
    const d = r.value;
    await stepCues(d);
    if (!alive()) return;
    await showFx();
    if (!alive()) return;
    render(d);
    if (S.beat) { await sleep(S.beat); S.beat = 0; if (!alive()) return; }
    let ans;
    let manual = false;
    if (d.player === 1) {
      ans = decide(g, d);
      S.beat = cpuBeat(d, ans);
      if (d.type === 'priority' && ans.kind !== 'pass') { await sleep(300); if (!alive()) return; }
    } else if (d.type === 'attackers' && S.passUntilTurn === g.turn) {
      ans = [];
    } else if (d.type === 'priority' && autoPass(d)) {
      ans = { kind: 'pass' };
      const top = g.stack[g.stack.length - 1];
      if (top && top.controller === 1) await sleep(top.targets.flat().length ? 1100 : 700);
      else await sleep(g.active === 1 ? 60 : 0);
      if (!alive()) return;
    } else if (d.type === 'targets' && queuedTarget(d)) {
      ans = [queuedTarget(d)];
      S.queued = [];
    } else {
      await askBanner(d);
      if (!alive()) return;
      ans = await ask(d);
      if (!alive()) return;
      manual = true;
    }
    if (d.type === 'priority' && d.player === 0) S.queued = ans.kind === 'cast' ? S.queued : [];
    // every answer is kept, so "Go back" can replay the game up to any choice
    S.answers.push({ ans: ans == null ? ans : structuredClone(ans), manual });
    r = S.r = S.it.next(ans);
  }
  await showFx();
  render(null);
  gameOver();
}

// ---------- Go back: rewind your last choice ----------
// The game is fully determined by its seed and the answers given, so going
// back means building a fresh game and replaying every answer before your
// last one. Only one step: after going back, the button waits for a new choice.
function lastManual() {
  for (let i = S.answers.length - 1; i >= S.undoFloor; i--) if (S.answers[i].manual) return i;
  return -1;
}
function canUndo() { return !!S.game && !S.game.over && lastManual() >= 0; }
async function undo() {
  const idx = lastManual();
  if (idx < 0) return;
  S.runId++; // stop the running loop
  clearHint(); closePopover();
  const o = $('#overlay'); o.hidden = true; o.innerHTML = ''; o.onclick = null;
  S.pending = null; S.resolve = null; S.sel = null; S.queued = []; S.beat = 0;
  const g = new Game(S.gameOpts);
  const it = g.play();
  let r = it.next();
  for (let k = 0; k < idx; k++) r = it.next(S.answers[k].ans);
  g.fx = [];
  S.answers = S.answers.slice(0, idx);
  S.undoFloor = idx;
  Object.assign(S, { game: g, it, r, passUntilTurn: 0, lastTurn: g.turn, lastStepKey: `${g.turn}:${g.step}`, askedBanner: `${g.turn}:${r.value?.type}` });
  render(null);
  await banner('undo', 'Go back!', '#9b7bff', 600, 'rewind');
  drive();
}

function queuedTarget(d) { return S.queued.find((q) => d.options.some((o) => S.game.sameRef(o, q))); }

function cpuBeat(d, ans) {
  if (d.type === 'priority') return ans.kind === 'land' ? 500 : ans.kind === 'pass' ? 0 : 150;
  if (d.type === 'attackers') return ans.length ? 500 : 0;
  if (d.type === 'blockers') return Object.keys(ans).length ? 700 : 300;
  if (d.type === 'targets') return 300;
  return 0;
}

// When to stop for you. Always at your first main phase; otherwise only when
// you could do something that matters right now.
function autoPass(d) {
  const g = S.game;
  const acts = d.actions;
  if (!acts.length) return true;
  const mine = g.active === 0;
  const st = g.step;
  const inCombatAbility = (a) => a.kind === 'activate' && g.combat && (g.combat.attackers.includes(a.id) || g.combat.blockerOf[a.id] !== undefined);
  const instants = acts.filter((a) => (a.kind === 'cast' && CARDS[a.code].type === 'instant') || inCombatAbility(a));
  const freeze = acts.some((a) => a.kind === 'cast' && CARDS[a.code].effect === 'freeze');
  if (g.stack.length) return !instants.length;
  if (mine && S.passUntilTurn === g.turn) return true;
  if (mine) {
    if (st === 'main1') return false;
    if (st === 'main2') return !acts.some((a) => a.kind === 'land' || a.kind === 'cast');
    if (st === 'begin_combat') return !(freeze && g.creatures(0).some((p) => g.canAttackNow(p)) && g.creatures(1).some((p) => !p.tapped));
    if (st === 'blockers') return !instants.length;
    return true;
  }
  if (st === 'begin_combat') return !(freeze && g.creatures(1).some((p) => g.canAttackNow(p)));
  if (st === 'attackers' || st === 'blockers' || st === 'end') return !instants.length;
  return true;
}

function ask(d) {
  return new Promise((resolve) => {
    S.pending = d;
    S.sel = { attackers: new Set(), blocks: {}, picked: null, targets: [] };
    S.resolve = (ans) => { S.pending = null; S.resolve = null; S.sel = null; closePopover(); clearHint(); resolve(ans); };
    if (d.type === 'mulligan') return mulliganSheet(d);
    if (d.type === 'bottom') return pickCardsSheet(d, 'bottom');
    if (d.type === 'discard') return pickCardsSheet(d, 'discard');
    if (d.type === 'targets' && d.spec === 'graveCreature') return graveTargetSheet(d);
    render(d);
    scheduleHint();
  });
}
function answer(ans) { if (S.resolve) S.resolve(ans); }

// =============== Big symbols for each phase ===============
async function banner(icon, word, color, ms = 700, sound = null, art = null) {
  const el = document.createElement('div');
  el.className = 'phase-banner';
  el.style.setProperty('--c', color);
  el.style.animationDuration = `${ms + 350}ms`;
  el.innerHTML = art
    ? `<div class="pb-icon art" style="background-image:url(${art})"></div><b>${word}</b>`
    : `<div class="pb-icon"><i class="mask-icon" style="${iconStyle(icon)}"></i></div><b>${word}</b>`;
  $('#table').appendChild(el);
  setTimeout(() => el.remove(), ms + 400);
  if (sound) sfx.play(sound);
  await sleep(ms);
}

async function stepCues(d) {
  const g = S.game;
  if (g.turn > 0 && g.turn !== S.lastTurn) {
    S.lastTurn = g.turn; S.lastStepKey = null;
    render(d);
    const mine = g.active === 0;
    await banner(null, mine ? 'Your turn!' : "CPU's turn", mine ? YOU : CPU, 950, mine ? 'turnYou' : 'turnCpu', `art/${DECK_INFO[g.players[g.active].color].hero}.jpg`);
  }
  const key = `${g.turn}:${g.step}`;
  if (key === S.lastStepKey) return;
  S.lastStepKey = key;
  const color = g.active === 0 ? YOU : CPU;
  if (g.step === 'main1' && g.active === 0 && S.passUntilTurn !== g.turn) await banner('sorcery', 'Play!', color, 600, 'phase');
  if (g.step === 'end') await banner('moon', 'Night night!', '#6c5ce7', 520, 'night');
}

// The first time you're asked to attack or block this turn, say so.
async function askBanner(d) {
  const g = S.game;
  const key = `${g.turn}:${d.type}`;
  if (S.askedBanner === key) return;
  if (d.type === 'attackers') { S.askedBanner = key; await banner('first-strike', 'Attack?', YOU, 650, 'phase'); }
  if (d.type === 'blockers') { S.askedBanner = key; await banner('toughness', 'Block!', YOU, 750, 'block'); }
}

// =============== Rendering ===============
function render(d = S.pending) {
  const g = S.game;
  if (!g) return;
  const table = $('#table');
  table.classList.toggle('turn-you', g.active === 0);
  table.classList.toggle('turn-cpu', g.active === 1);
  for (const pl of [0, 1]) {
    const P = g.players[pl];
    $(`#life${pl}`).textContent = P.life;
    $(`#info${pl}`).textContent = `Hand ${P.hand.length}`;
    $(`#decknum${pl}`).textContent = P.library.length;
    $(`#gy${pl}`).textContent = `Graveyard ${P.graveyard.length}`;
    $(`#av${pl}`).classList.toggle('active', g.active === pl);
    renderCreatures(pl);
    renderLands(pl);
  }
  $('#av1').classList.toggle('thinking', !g.over && (!d || d.player === 1) && !S.pending);
  $('#oppHand').innerHTML = g.players[1].hand.map(() => cardBack()).join('');
  renderPhases();
  renderStack();
  renderHand();
  renderAvatars();
  renderActions();
  S.pop.clear();
  requestAnimationFrame(drawArrows);
  if (S.logOpen) renderLog();
}

function renderCreatures(pl) {
  const g = S.game;
  const d = S.pending;
  const list = g.creatures(pl);
  const el = $(`#creatures${pl}`);
  el.style.setProperty('--n', Math.max(list.length, 1));
  el.innerHTML = list.map((p) => {
    const cls = ['slot'];
    if (S.pop.has(p.id)) cls.push('pop');
    if (p.tapped) cls.push('tapped');
    if (p.sick && !g.has(p, 'haste') && pl === g.active) cls.push('sick');
    if (p.frozen) cls.push('frozen');
    const c = g.combat;
    const atk = c && c.attackers.includes(p.id);
    const blk = c && c.blockerOf[p.id] !== undefined;
    if (atk) cls.push('attacking');
    if (blk) cls.push('blocking');
    if (d && d.player === 0) {
      if (d.type === 'attackers' && d.options.includes(p.id)) { cls.push('can'); if (S.sel.attackers.has(p.id)) cls.push('attacking', 'chosen'); }
      if (d.type === 'blockers') {
        if (d.options[p.id]) cls.push('can');
        if (S.sel.picked === p.id) cls.push('picked-blocker');
        if (S.sel.blocks[p.id] !== undefined) cls.push('blocking');
        if (S.sel.picked !== null && d.options[S.sel.picked]?.includes(p.id)) cls.push('target');
      }
      if (d.type === 'targets' && d.options.some((o) => o.t === 'perm' && o.id === p.id)) cls.push(S.sel.targets.some((r) => r.id === p.id) ? 'chosen' : 'target');
      if (d.type === 'priority' && d.actions.some((a) => a.kind === 'activate' && a.id === p.id)) cls.push('can');
    }
    if (p.damage) cls.push('dmg');
    const choosingAtk = d?.type === 'attackers' && S.sel.attackers.has(p.id);
    const choosingBlk = d?.type === 'blockers' && S.sel.blocks[p.id] !== undefined;
    const badge = atk || choosingAtk ? `<span class="badge-atk"><i class="mask-icon" style="${iconStyle('first-strike')}"></i></span>`
      : blk || choosingBlk ? `<span class="badge-atk blk"><i class="mask-icon" style="${iconStyle('toughness')}"></i></span>` : '';
    const frost = p.frozen ? `<span class="frost"><i class="mask-icon" style="${iconStyle('freeze')}"></i></span>` : '';
    return `<div class="${cls.join(' ')}" data-perm="${p.id}" data-code="${p.code}"${p.damage ? ` data-dmg="-${p.damage}"` : ''}>${badge}${frost}${cardMini(p.code, { p: g.power(p), t: g.toughness(p) - p.damage })}</div>`;
  }).join('');
}
function landMini(code) {
  const c = CARDS[code].color;
  return `<div class="card mini land-mini c-${COLOR_KEY[c]}" data-code="${code}"><div class="art" style="background-image:url(art/${code}.jpg)"></div><div class="edge"></div><i class="orb pip-${c}"></i></div>`;
}
function renderLands(pl) {
  const g = S.game;
  const lands = g.lands(pl);
  const groups = {};
  for (const l of lands) { const k = l.code + (l.tapped ? '-t' : ''); (groups[k] = groups[k] || []).push(l); }
  const keys = Object.keys(groups).sort();
  const piles = keys.map((k) => {
    const n = groups[k].length;
    const code = groups[k][0].code;
    const layers = Array.from({ length: Math.min(n, 3) }, (_, i) => `<div class="stackcard" style="transform:translate(${i * 4}px, ${-i * 3}px)">${landMini(code)}</div>`).join('');
    return `<div class="pile${k.endsWith('-t') ? ' tapped-pile' : ''}${S.popLand === pl && !k.endsWith('-t') ? ' pop' : ''}" data-code="${code}"><div style="visibility:hidden">${landMini(code)}</div>${layers}<span class="count">${n}</span></div>`;
  }).join('');
  // one glowing orb per land: bright = mana you can still use this turn
  const orbs = lands.map((l) => `<i class="pip-${CARDS[l.code].color}${l.tapped ? ' off' : ''}"></i>`).join('');
  $(`#lands${pl}`).innerHTML = `<div class="land-piles">${piles}</div>` + (lands.length ? `<span class="orbs" title="${lands.filter((l) => !l.tapped).length} mana left">${orbs}</span>` : '');
  if (S.popLand === pl) S.popLand = null;
}
function phaseIndex(step) {
  if (step === 'upkeep' || step === 'draw' || step === 'untap') return 0;
  if (step === 'main1') return 1;
  if (COMBAT_STEPS.has(step)) return 2;
  if (step === 'main2') return 3;
  return 4;
}
function renderPhases() {
  const g = S.game;
  const cur = phaseIndex(g.step);
  const el = $('#phases');
  el.style.setProperty('--turn', g.active === 0 ? YOU : CPU);
  const combatIcon = g.step === 'blockers' ? 'toughness' : g.step === 'damage' || g.step === 'first_damage' ? 'zap' : 'first-strike';
  el.innerHTML = PATH.map(([, icon, label], i) => {
    const ic = i === 2 && cur === 2 ? combatIcon : icon;
    return `${i ? '<span class="plink"></span>' : ''}<span class="pnode${i === cur ? ' on' : i < cur ? ' done' : ''}" title="${label}"><i class="mask-icon" style="${iconStyle(ic)}"></i></span>`;
  }).join('');
}
function renderStack() {
  const g = S.game;
  $('#stack').innerHTML = g.stack.map((o, i) => {
    const top = i === g.stack.length - 1;
    return `<div class="stack-item${top ? ' top' : ''}" data-sid="${o.sid}" data-code="${o.code}">${cardFace(o.code)}<div class="who-cast">${o.controller === 0 ? 'Yours' : 'CPU'}</div></div>`;
  }).join('');
}
function renderHand() {
  const g = S.game;
  const d = S.pending;
  const hand = g.players[0].hand;
  const legal = new Set(d?.type === 'priority' && d.player === 0 ? d.actions.filter((a) => a.kind !== 'activate').map((a) => a.id) : []);
  const myMain = g.active === 0 && (g.step === 'main1' || g.step === 'main2') && d?.type === 'priority';
  const cls = (id) => (legal.has(id) ? ' can' : myMain ? ' cant' : '');
  // lands on the left as one pile per kind, spells fanned out on the right
  const landGroups = {};
  for (const c of hand) if (CARDS[c.code].type === 'land') (landGroups[c.code] = landGroups[c.code] || []).push(c);
  const lands = Object.values(landGroups).map((group) => {
    const top = group.find((c) => legal.has(c.id)) || group[0];
    const layers = group.slice(0, 3).map((c, i) => `<div class="layer" style="transform:translate(${i * 5}px, ${-i * 5}px)">${cardFace(c.code)}</div>`).join('');
    return `<div class="hand-card land-pile${cls(top.id)}" data-card="${top.id}" data-code="${top.code}"><div class="sizer">${cardFace(top.code)}</div>${layers}${group.length > 1 ? `<span class="count">${group.length}</span>` : ''}</div>`;
  }).join('');
  const spells = hand.filter((c) => CARDS[c.code].type !== 'land');
  const n = spells.length;
  const overlap = n <= 4 ? -0.06 : n <= 6 ? -0.22 : -0.4;
  const fan = spells.map((c, i) => {
    const rot = (i - (n - 1) / 2) * (n > 1 ? Math.min(4, 22 / n) : 0);
    const lift = Math.abs(i - (n - 1) / 2) ** 2 * 1.2;
    return `<div class="hand-card${cls(c.id)}" data-card="${c.id}" data-code="${c.code}" style="--overlap:${overlap};--rot:${rot}deg;--lift:${lift}px;animation-delay:${i * 0.15}s">${cardFace(c.code)}</div>`;
  }).join('');
  $('#hand').innerHTML = `<div class="hand-lands">${lands || '<div class="hand-empty">No land</div>'}</div><div class="hand-spells">${fan}</div>`;
}
function renderAvatars() {
  const d = S.pending;
  for (const pl of [0, 1]) {
    const av = $(`#av${pl}`);
    av.classList.remove('target', 'chosen');
    if (d?.type === 'targets' && d.player === 0 && d.options.some((o) => o.t === 'player' && o.p === pl)) av.classList.add('target');
  }
}

// Short words + a symbol, for a grown-up to read out.
function promptInfo(d) {
  const g = S.game;
  if (g.over) return ['sorcery', g.winner === 0 ? 'You win!' : g.winner === 1 ? 'The CPU wins.' : 'Draw.'];
  if (!d || d.player === 1) return [null, g.active === 1 ? 'CPU is playing…' : '…'];
  const top = g.stack[g.stack.length - 1];
  switch (d.type) {
    case 'attackers': return ['first-strike', 'Push creatures up to attack!'];
    case 'blockers': return ['toughness', S.sel.picked !== null ? 'Now tap the attacker to block.' : 'Drag your creature onto an attacker to block.'];
    case 'targets': {
      const what = { ownCreature: 'your biter', oppCreature: 'who to bite', upToTwoCreatures: 'up to two creatures' }[d.spec] || 'a glowing target';
      return ['zap', `${CARDS[d.source.code].name}: tap ${what}.`];
    }
    case 'priority': {
      if (top) return ['instant', `CPU cast ${CARDS[top.code].name}${stackTargetText(top)}. Use a spell?`];
      if (g.active === 0 && (g.step === 'main1' || g.step === 'main2')) {
        const canPlay = d.actions.some((a) => a.kind !== 'activate');
        if (canPlay) return ['sorcery', 'Drag a glowing card up to play it!'];
        return g.step === 'main1' && g.creatures(0).some((p) => g.canAttackNow(p)) ? ['first-strike', 'Ready to attack!'] : ['moon', 'All done? Tap the moon to end your turn.'];
      }
      if (g.step === 'blockers') return ['zap', 'Use a trick before the fight?'];
      if (g.active === 1 && g.step === 'attackers') return ['first-strike', 'CPU is attacking! Use a spell?'];
      if (g.step === 'end') return ['moon', "CPU's turn is ending. Use a spell?"];
      if (g.step === 'begin_combat') return ['freeze', 'Freeze before the fight?'];
      return ['instant', 'Use a spell?'];
    }
  }
  return [null, ''];
}
function stackTargetText(o) {
  const refs = o.targets.flat();
  if (!refs.length) return '';
  const g = S.game;
  return ' → ' + refs.map((r) => r.t === 'player' ? (r.p === 0 ? 'you' : 'CPU') : r.t === 'perm' ? (g.perm(r.id) ? (g.perm(r.id).controller === 0 ? 'your ' : '') + g.name(g.perm(r.id)) : 'gone') : 'a card').join(', ');
}

function renderActions() {
  const g = S.game;
  const d = S.pending;
  const [icon, text] = promptInfo(d ?? null);
  const pr = $('#prompt');
  pr.innerHTML = (icon ? `<i class="mask-icon" style="${iconStyle(icon)}"></i>` : '<span class="dots"><i></i><i></i><i></i></span>') + `<span>${text}</span>`;
  pr.className = 'prompt ' + (g.active === 0 ? 'turn-you' : 'turn-cpu');
  const btns = [];
  if (d && d.player === 0) {
    if (d.type === 'priority') {
      if (g.stack.length) btns.push(['OK', 'pass', 'big-btn', 'check']);
      else if (g.active === 0 && g.step === 'main1') {
        const canAttack = g.creatures(0).some((p) => g.canAttackNow(p));
        if (canAttack) { btns.push(['End turn', 'endturn', 'small-btn', 'moon']); btns.push(['Attack', 'pass', 'big-btn red', 'first-strike']); }
        else btns.push(['End turn', 'endturn', 'big-btn night', 'moon']);
      } else if (g.active === 0 && g.step === 'main2') btns.push(['End turn', 'pass', 'big-btn night', 'moon']);
      else if (g.step === 'blockers') btns.push(['Fight!', 'pass', 'big-btn red', 'zap']);
      else btns.push(['OK', 'pass', 'big-btn', 'check']);
    } else if (d.type === 'attackers') {
      const n = S.sel.attackers.size;
      if (d.options.length > 1) btns.push([n === d.options.length ? 'Clear' : 'Everyone', 'allatk', 'small-btn', n === d.options.length ? 'cross' : 'first-strike']);
      btns.push([n ? `Attack! (${n})` : 'No attack', 'atk', n ? 'big-btn red' : 'big-btn', n ? 'first-strike' : 'check']);
    } else if (d.type === 'blockers') {
      const n = Object.keys(S.sel.blocks).length;
      btns.push([n ? `Block! (${n})` : 'No block', 'blk', 'big-btn blue', n ? 'toughness' : 'check']);
    } else if (d.type === 'targets') {
      if (d.max > 1) btns.push([`Done (${S.sel.targets.length})`, 'tdone', 'big-btn', 'check']);
      if (d.cancellable) btns.push(['Cancel', 'tcancel', 'small-btn', 'cross']);
    }
  }
  if (canUndo()) btns.unshift(['Go back', 'undo', 'small-btn undo-btn', 'undo']);
  $('#actions').innerHTML = btns.map(([label, act, cls, ic]) => `<button class="${cls}" data-act="${act}"><i class="bi" style="${iconStyle(ic)}"></i><span>${label}</span></button>`).join('');
}

// =============== Arrows ===============
function centerOf(el, box) { const r = el.getBoundingClientRect(); return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2]; }
function arrowPath(x1, y1, x2, y2, color, dash) {
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - Math.abs(x2 - x1) * 0.15 - 20;
  return `<path d="M${x1},${y1} Q${mx},${my} ${x2},${y2}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" ${dash ? 'stroke-dasharray="2 11"' : ''} opacity=".92" marker-end="url(#head-${color.slice(1)})"/>`;
}
function drawArrows(extra = '') {
  const svg = $('#arrows');
  const g = S.game;
  if (!g) return;
  const box = $('#table').getBoundingClientRect();
  const lines = [];
  const add = (a, b, color, dash) => { if (a && b) { const [x1, y1] = centerOf(a, box), [x2, y2] = centerOf(b, box); lines.push(arrowPath(x1, y1, x2, y2, color, dash)); } };
  const slot = (id) => document.querySelector(`[data-perm="${id}"]`);
  if (g.combat) {
    const def = $(`#av${1 - g.active}`);
    for (const a of g.combat.attackers) if (!g.combat.blocked.has(a)) add(slot(a), def, '#ff5c5c');
    for (const [b, a] of Object.entries(g.combat.blockerOf)) add(slot(b), slot(a), YOU);
  }
  if (S.pending?.type === 'attackers') for (const a of S.sel.attackers) add(slot(a), $('#av1'), '#ff5c5c', true);
  if (S.pending?.type === 'blockers') for (const [b, a] of Object.entries(S.sel.blocks)) add(slot(b), slot(a), YOU, true);
  const top = g.stack[g.stack.length - 1];
  if (top) {
    const from = document.querySelector(`[data-sid="${top.sid}"]`);
    for (const r of top.targets.flat()) add(from, r.t === 'player' ? $(`#av${r.p}`) : r.t === 'perm' ? slot(r.id) : null, '#ffcf4a');
  }
  const heads = [YOU, '#ffcf4a', '#ff5c5c'].map((c) => `<marker id="head-${c.slice(1)}" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${c}"/></marker>`).join('');
  svg.innerHTML = `<defs>${heads}</defs>${lines.join('')}${typeof extra === 'string' ? extra : ''}`;
}

// =============== Taps ===============
$('#table').addEventListener('click', (e) => {
  if (Date.now() - S.dragEndedAt < 350) return; // that was the end of a drag
  const g = S.game;
  const d = S.pending;
  const btn = e.target.closest('[data-act]');
  if (btn) { sfx.play('tap'); return onAction(btn.dataset.act); }
  if (e.target.closest('#logBtn')) { S.logOpen = !S.logOpen; $('#log').hidden = !S.logOpen; if (S.logOpen) renderLog(); return; }
  if (e.target.closest('#soundBtn')) { sfx.setMuted(!sfx.isMuted()); renderTools(); sfx.play('tap'); return; }
  if (e.target.closest('#menuBtn')) return leaveGame();
  const gy = e.target.closest('#gy0, #gy1');
  if (gy) return showGraveyard(+gy.id.slice(2));
  closePopover();
  const slotEl = e.target.closest('[data-perm]');
  const handEl = e.target.closest('[data-card]');
  const av = e.target.closest('.avatar');
  if (d && d.player === 0) {
    if (slotEl) {
      const id = +slotEl.dataset.perm;
      const p = g.perm(id);
      if (d.type === 'attackers' && d.options.includes(id)) { toggleAttack(id); return; }
      if (d.type === 'blockers') {
        if (d.options[id]) {
          if (S.sel.blocks[id] !== undefined) { delete S.sel.blocks[id]; S.sel.picked = null; sfx.play('tap'); return render(); }
          const opts = d.options[id].filter((a) => g.perm(a));
          if (opts.length === 1) { S.sel.blocks[id] = opts[0]; S.sel.picked = null; sfx.play('block'); } else { S.sel.picked = S.sel.picked === id ? null : id; sfx.play('pickup'); }
          return render();
        }
        if (S.sel.picked !== null && d.options[S.sel.picked]?.includes(id)) { S.sel.blocks[S.sel.picked] = id; S.sel.picked = null; sfx.play('block'); return render(); }
      }
      if (d.type === 'targets' && d.options.some((o) => o.t === 'perm' && o.id === id)) return pickTarget({ t: 'perm', id });
      if (d.type === 'priority') {
        const act = d.actions.find((a) => a.kind === 'activate' && a.id === id);
        if (act) return abilityPopover(slotEl, act);
      }
      if (!HOVER && p) return zoomModal(p.code, permNote(p));
      return;
    }
    if (av && d.type === 'targets') {
      const pl = +av.dataset.player;
      if (d.options.some((o) => o.t === 'player' && o.p === pl)) return pickTarget({ t: 'player', p: pl });
    }
    if (handEl && d.type === 'priority') {
      const id = +handEl.dataset.card;
      const act = d.actions.find((a) => a.kind !== 'activate' && a.id === id);
      if (act && HOVER) { sfx.play('tap'); return tryPlay(act); }
      if (act) return zoomModal(handEl.dataset.code, '', act.kind === 'land' ? 'Play land' : 'Play', () => tryPlay(act));
      if (HOVER) return nope(handEl, whyNot(handEl.dataset.code));
    }
  }
  if (!HOVER) {
    const any = e.target.closest('[data-code]');
    if (any) {
      const p = slotEl ? g.perm(+slotEl.dataset.perm) : null;
      const why = handEl && d?.player === 0 && d.type === 'priority' ? whyNot(handEl.dataset.code) : '';
      if (why) sfx.play('bonk');
      zoomModal(any.dataset.code, p ? permNote(p) : why);
    }
  }
});

function nope(el, why = '') {
  sfx.play('bonk');
  el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  if (why) toast(el, why);
}
// A short bubble over a card, e.g. why it can't be played right now.
function toast(el, text) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const box = $('#table').getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  t.style.left = `${Math.min(Math.max(r.left - box.left + r.width / 2, 110), box.width - 110)}px`;
  t.style.top = `${r.top - box.top - 12}px`;
  $('#table').appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
function whyNot(code) {
  const g = S.game;
  const d = CARDS[code];
  const myTurn = g.active === 0;
  const main = myTurn && (g.step === 'main1' || g.step === 'main2') && !g.stack.length;
  if (d.type === 'land') {
    if (!myTurn) return 'Lands go down on your turn.';
    if (g.landPlayed) return 'You already played a land this turn.';
    return 'Lands go down in your play step.';
  }
  if (d.type !== 'instant' && !main) return myTurn ? 'Play this in your play step.' : 'Only on your turn.';
  const have = g.lands(0).filter((l) => !l.tapped).length;
  if (!g.canPay(0, d.cost)) return have < d.mv ? `Needs ${d.mv} mana. You have ${have}.` : `Needs ${d.mv} mana with the right colours.`;
  if (d.targets && !g.hasTargets(0, d.targets)) return d.effect === 'grow3' ? 'Needs a creature to grow.' : d.effect === 'bite' ? 'Needs your creature and one of theirs.' : 'Needs a creature to aim at.';
  return "You can't play this right now.";
}
function toggleAttack(id, on = null) {
  const sel = S.sel.attackers;
  const want = on ?? !sel.has(id);
  if (want) { sel.add(id); sfx.play('attack'); } else { sel.delete(id); sfx.play('tap'); }
  render();
}
async function pickTarget(ref) {
  const d = S.pending;
  sfx.play('tap');
  const q = targetQuestion(d.source.code, d.source.kind, ref);
  if (q && !(await question(q))) return render();
  if (d.max === 1) return answer([ref]);
  const i = S.sel.targets.findIndex((r) => S.game.sameRef(r, ref));
  if (i >= 0) S.sel.targets.splice(i, 1); else if (S.sel.targets.length < d.max) S.sel.targets.push(ref);
  if (S.sel.targets.length === d.max) return answer(S.sel.targets.slice());
  render();
}
function onAction(act) {
  if (act === 'undo') return undo();
  const d = S.pending;
  if (!d) return;
  switch (act) {
    case 'pass': return passWithCare(false);
    case 'endturn': return passWithCare(true);
    case 'allatk': if (S.sel.attackers.size === d.options.length) S.sel.attackers.clear(); else { d.options.forEach((id) => S.sel.attackers.add(id)); sfx.play('attack'); } return render();
    case 'atk': return attackWithCare();
    case 'blk': return blockWithCare();
    case 'tdone': return answer(S.sel.targets.slice());
    case 'tcancel': return answer(null);
  }
}

// =============== Helper questions ===============
// The game stops and asks when a choice looks like a mistake. Kids are
// learning: the question explains why, and they still decide.
const HARMFUL = new Set(['zap2', 'zap3', 'destroy', 'bounce', 'freeze']);
const VERB = { zap2: 'zap', zap3: 'zap', destroy: 'destroy', bounce: 'send home', freeze: 'freeze' };

// Resolves 'yes', 'no', or 'skip' (questions turned off).
function question({ title, text, codes = [], yes = 'Yes, do it', no = 'No, go back', yesIcon = 'check', noIcon = 'undo' }) {
  if (S.noQuestions) return Promise.resolve('skip');
  clearHint();
  sfx.play('hmm');
  return overlay(`<div class="sheet question"><div class="pb-icon q"><i class="mask-icon" style="${iconStyle('question')}"></i></div>
    <h2>${title}</h2><p>${text}</p>
    ${codes.length ? `<div class="cards">${codes.map((c) => `<div data-code="${c}">${cardFace(c)}</div>`).join('')}</div>` : ''}
    <div class="row-btns"><button class="btn" data-a="yes"><i class="bi" style="${iconStyle(yesIcon)}"></i>${yes}</button><button class="btn ghost" data-a="no"><i class="bi" style="${iconStyle(noIcon)}"></i>${no}</button></div>
    <button class="link-btn" data-a="stop">Stop asking me these</button></div>`,
  { yes: () => 'yes', no: () => 'no', stop: () => { setQuestions(false); return 'skip'; } });
}
function setQuestions(on) {
  S.noQuestions = !on;
  try { localStorage.setItem('tw-no-questions', on ? '0' : '1'); } catch { /* private mode */ }
}

function castQuestion(code) {
  const g = S.game;
  const d = CARDS[code];
  const mine = g.creatures(0), theirs = g.creatures(1);
  if (d.effect === 'grow3') {
    if (!mine.length) return { title: `${d.name} needs a creature`, text: `${d.name} makes a creature bigger, but you don't have any creatures yet. It could only grow the CPU's creature. Play it anyway?`, codes: [code] };
    if (!g.combat && !g.stack.length) return { title: 'Save it for a fight?', text: `${d.name} only lasts until the end of this turn, so it works best while your creature is fighting. Play it now anyway?`, codes: [code] };
  }
  if (['destroy', 'bounce', 'freeze'].includes(d.effect) && !theirs.length) return { title: 'Nothing to hit', text: `The CPU has no creatures, so ${d.name} could only ${VERB[d.effect]} one of yours. Play it anyway?`, codes: [code] };
  if (d.etb?.effect === 'bounce' && !theirs.length) return { title: 'Careful!', text: `${d.name} has to send a creature home when it arrives. The CPU has none, so it will send one of yours home (maybe itself). Play it anyway?`, codes: [code] };
  return null;
}

function targetQuestion(code, kind, ref) {
  const g = S.game;
  const d = CARDS[code];
  const effect = kind === 'trigger' ? d.etb?.effect : d.effect;
  if (ref.t === 'card') return null;
  const p = ref.t === 'perm' ? g.perm(ref.id) : null;
  const mine = ref.t === 'player' ? ref.p === 0 : p?.controller === 0;
  if (HARMFUL.has(effect) && mine) {
    if (kind === 'trigger' && !g.creatures(1).length) return null; // it has to pick one of yours
    return ref.t === 'player'
      ? { title: "That's you!", text: `${d.name} would ${VERB[effect]} you. Are you sure?`, codes: [code] }
      : { title: `That's your ${g.name(p)}!`, text: `${d.name} would ${VERB[effect]} your own ${g.name(p)}. Are you sure?`, codes: [code, p.code] };
  }
  if (effect === 'grow3' && p && !mine) return { title: `That's the CPU's ${g.name(p)}!`, text: `${d.name} would make the CPU's ${g.name(p)} stronger. Are you sure?`, codes: [code, p.code] };
  return null;
}

async function tryPlay(act, ref = null) {
  if (act.kind === 'cast') {
    const q = castQuestion(act.code) || (ref && targetQuestion(act.code, 'spell', ref));
    if (q && (await question(q)) === 'no') return render();
  }
  if (!S.pending) return;
  S.queued = ref ? [ref] : [];
  answer({ kind: act.kind, id: act.id });
}

async function passWithCare(endTurn) {
  const g = S.game;
  const d = S.pending;
  const myMain = d.type === 'priority' && g.active === 0 && (g.step === 'main1' || g.step === 'main2') && !g.stack.length;
  if (myMain) {
    const land = d.actions.find((a) => a.kind === 'land');
    const creature = d.actions.find((a) => a.kind === 'cast' && CARDS[a.code].type === 'creature');
    const toFight = !endTurn && g.step === 'main1';
    let q = null;
    if (land) {
      q = { title: 'Play your land?', text: `You still have a ${CARDS[land.code].name} to play. Lands give you more mana for bigger spells. ${toFight ? 'Go to the fight' : 'End your turn'} anyway?`,
        codes: [land.code], yes: toFight ? 'Go fight' : 'End turn', yesIcon: toFight ? 'first-strike' : 'moon', no: 'Play it first' };
    } else if (creature && !toFight) {
      q = { title: 'Play a creature?', text: `You can still play ${CARDS[creature.code].name}. End your turn anyway?`, codes: [creature.code], yes: 'End turn', yesIcon: 'moon', no: 'Play it first' };
    }
    if (q && (await question(q)) === 'no') return render();
  }
  if (!S.pending) return;
  if (endTurn) S.passUntilTurn = g.turn;
  answer({ kind: 'pass' });
}

async function attackWithCare() {
  const g = S.game;
  const d = S.pending;
  const chosen = [...S.sel.attackers].map((id) => g.perm(id)).filter(Boolean);
  const blockers = g.creatures(1).filter((b) => !b.tapped && !g.has(b, 'cantBlock'));
  if (!chosen.length && d.options.length && !blockers.length) {
    const v = await question({ title: 'Nobody can block!', text: 'The CPU has no creatures ready to block, so your creatures could hit the CPU for free. Attack?',
      codes: d.options.slice(0, 3).map((id) => g.perm(id).code), yes: 'Attack!', yesIcon: 'first-strike', no: 'No attack', noIcon: 'cross' });
    if (!S.pending) return;
    return answer(v === 'yes' ? d.options.slice() : []);
  }
  const beats = (A) => blockers.find((b) => g.canBlock(b, A) && (() => { const f = fight(g, A, b); return f.aDies && !f.bDies; })());
  const risky = chosen.find((A) => beats(A));
  if (risky) {
    const b = beats(risky);
    const v = await question({ title: 'Careful!', text: `The CPU's ${g.name(b)} could block your ${g.name(risky)} and beat it. Attack anyway?`,
      codes: [risky.code, b.code], yes: 'Attack anyway', yesIcon: 'first-strike', no: 'Choose again' });
    if (v === 'no') return render();
  }
  if (!S.pending) return;
  answer([...S.sel.attackers]);
}

async function blockWithCare() {
  const g = S.game;
  const d = S.pending;
  const blocks = { ...S.sel.blocks };
  const life = g.players[0].life;
  const attackers = d.attackers.map((id) => g.perm(id)).filter(Boolean);
  const blockersOf = (A) => Object.entries(blocks).filter(([, a]) => a === A.id).map(([b]) => g.perm(+b)).filter(Boolean);
  const incoming = attackers.reduce((sum, A) => {
    const bl = blockersOf(A);
    if (!bl.length) return sum + g.power(A);
    if (!g.has(A, 'trample')) return sum;
    return sum + Math.max(0, g.power(A) - bl.reduce((t, b) => t + Math.max(0, g.toughness(b) - b.damage), 0));
  }, 0);
  const free = Object.keys(d.options).filter((b) => blocks[b] === undefined);
  if (incoming >= life && free.length) {
    const v = await question({ title: 'Watch out!', text: `This attack would knock you out: ${incoming} damage, and you have ${life} life. Block with more creatures?`,
      yes: 'Block more', yesIcon: 'toughness', no: 'Take the hits', noIcon: 'cross' });
    if (v === 'yes') return render();
  } else {
    for (const [bid, aid] of Object.entries(blocks)) {
      const B = g.perm(+bid), A = g.perm(aid);
      if (!B || !A) continue;
      const f = fight(g, A, B);
      if (f.bDies && !f.aDies && incoming + g.power(A) < life) {
        const v = await question({ title: 'Careful!', text: `Your ${g.name(B)} would lose this fight against the ${g.name(A)}. Block anyway to save ${g.power(A)} life?`,
          codes: [B.code, A.code], yes: 'Block anyway', yesIcon: 'toughness', no: 'Choose again' });
        if (v === 'no') return render();
        break;
      }
    }
  }
  if (!S.pending) return;
  answer(blocks);
}

// =============== Drags: cards up to play, creatures up to attack, blockers onto attackers ===============
let drag = null;
$('#table').addEventListener('pointerdown', (e) => {
  clearHint();
  if (S.pending?.player === 0) scheduleHint(); // still waiting: the hand may come back after another 10 s
  const d = S.pending;
  if (!d || d.player !== 0 || e.button > 0) return;
  const hand = e.target.closest('.hand-card');
  const slot = e.target.closest('.slot');
  const base = { x0: e.clientX, y0: e.clientY, moved: false, pid: e.pointerId };
  if (hand && d.type === 'priority') {
    const id = +hand.dataset.card;
    const act = d.actions.find((a) => a.kind !== 'activate' && a.id === id);
    if (act) drag = { ...base, kind: 'hand', el: hand, id, act };
  } else if (slot && d.type === 'attackers' && d.options.includes(+slot.dataset.perm)) {
    drag = { ...base, kind: 'attack', el: slot, id: +slot.dataset.perm };
  } else if (slot && d.type === 'blockers' && d.options[+slot.dataset.perm]) {
    drag = { ...base, kind: 'block', el: slot, id: +slot.dataset.perm };
  }
  // keep the finger on this card even if the browser wants to scroll or the card moves
  if (drag) { drag.lastX = e.clientX; drag.lastY = e.clientY; try { drag.el.setPointerCapture(e.pointerId); } catch { /* not supported */ } }
});
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pid) return;
  drag.lastX = e.clientX; drag.lastY = e.clientY;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.moved && Math.hypot(dx, dy) < 8) return;
  if (!drag.moved) startDrag(drag);
  moveDrag(drag, e, dx, dy);
});
addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.pid) endDrag(e); });
// Phones sometimes cancel a touch halfway (they decide it was a scroll). If the
// card was already moving, finish the drop where the finger was.
addEventListener('pointercancel', (e) => {
  if (!drag || e.pointerId !== drag.pid) return;
  if (drag.moved) endDrag({ clientX: drag.lastX, clientY: drag.lastY });
  else { cleanupDrag(drag); drag = null; }
});
document.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
$('#table').addEventListener('contextmenu', (e) => { if (e.target.closest('.hand-card, .slot')) e.preventDefault(); });

// Where a dragged card may land. Harmful spells only light up the other
// side and helpful ones only yours, so a toddler can't zap themselves by
// accident. (Tapping still offers every legal target.)
const HELPFUL = new Set(['grow3']);
function dropTargetsFor(code) {
  const d = CARDS[code];
  if (!d.targets) return [];
  const g = S.game;
  const all = g.targetOptions(0, d.targets[d.targets.length - 1]).concat(d.targets.length > 1 ? g.targetOptions(0, d.targets[0]) : []);
  const mine = (r) => (r.t === 'player' ? r.p === 0 : g.perm(r.id)?.controller === 0);
  if (d.effect === 'bite') return all; // your biter and their creature
  return all.filter((r) => (HELPFUL.has(d.effect) ? mine(r) : !mine(r)));
}
function refEl(r) { return r.t === 'player' ? $(`#av${r.p}`) : r.t === 'perm' ? document.querySelector(`[data-perm="${r.id}"]`) : null; }
function startDrag(dr) {
  dr.moved = true;
  sfx.play('pickup');
  if (dr.kind === 'hand') {
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.innerHTML = cardFace(dr.el.dataset.code);
    document.body.appendChild(ghost);
    dr.ghost = ghost;
    dr.el.classList.add('dragging');
    $('#table').classList.add('dropping');
    dr.targets = dropTargetsFor(dr.el.dataset.code).map(refEl).filter(Boolean);
    dr.targets.forEach((t) => t.classList.add('drop-target'));
  } else {
    dr.el.classList.add('held');
  }
}
function moveDrag(dr, e, dx, dy) {
  if (dr.kind === 'hand') {
    dr.ghost.style.left = `${e.clientX}px`;
    dr.ghost.style.top = `${e.clientY}px`;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    dr.targets.forEach((t) => t.classList.toggle('drop-hover', t.contains(under)));
  } else if (dr.kind === 'attack') {
    dr.el.style.transform = `translateY(${Math.max(-60, Math.min(40, dy))}px)`;
  } else if (dr.kind === 'block') {
    const box = $('#table').getBoundingClientRect();
    const [x1, y1] = centerOf(dr.el, box);
    drawArrows(arrowPath(x1, y1, e.clientX - box.left, e.clientY - box.top, YOU, true));
  }
}
function cleanupDrag(dr) {
  if (dr.ghost) dr.ghost.remove();
  dr.el.classList.remove('dragging', 'held');
  dr.el.style.transform = '';
  $('#table').classList.remove('dropping');
  (dr.targets || []).forEach((t) => t.classList.remove('drop-target', 'drop-hover'));
}
function endDrag(e) {
  const dr = drag;
  drag = null;
  if (!dr.moved) return; // a tap: the click handler takes it
  S.dragEndedAt = Date.now();
  cleanupDrag(dr);
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const d = S.pending;
  if (!d) return;
  if (dr.kind === 'hand') {
    const handTop = $('#hand').getBoundingClientRect().top;
    if (e.clientY > handTop + 10) { toast(dr.el, 'Drag it up onto the table!'); render(); return; } // dropped back in the hand
    const def = CARDS[dr.el.dataset.code];
    const slot = under?.closest('.slot');
    const av = under?.closest('.avatar');
    const ref = slot ? { t: 'perm', id: +slot.dataset.perm } : av ? { t: 'player', p: +av.dataset.player } : null;
    const ok = ref && def.targets && dropTargetsFor(dr.el.dataset.code).some((r) => S.game.sameRef(r, ref));
    tryPlay(dr.act, ok ? ref : null);
  } else if (dr.kind === 'attack') {
    const dy = e.clientY - dr.y0;
    if (dy < -18) toggleAttack(dr.id, true); else if (dy > 18) toggleAttack(dr.id, false); else render();
  } else if (dr.kind === 'block') {
    const slot = under?.closest('.slot');
    const aid = slot ? +slot.dataset.perm : null;
    if (aid !== null && d.options[dr.id]?.includes(aid)) { S.sel.blocks[dr.id] = aid; S.sel.picked = null; sfx.play('block'); }
    else nope(dr.el);
    render();
  }
}

// =============== The pointing hand ===============
function clearHint() {
  clearTimeout(S.hintTimer);
  document.querySelectorAll('.hint-hand, .hint-card').forEach((x) => x.remove());
}
function scheduleHint() {
  clearHint();
  if (!S.pending || S.pending.player !== 0) return;
  S.hintTimer = setTimeout(showHint, HINT_DELAY);
}
// The hand shows what the CPU's brain would do in your place: the same
// decide() the bot plays with. It only shows; the child still chooses.
function showHint() {
  const d = S.pending;
  const g = S.game;
  if (!d || d.player !== 0 || !$('#overlay').hidden || drag) return;
  let rec = null;
  try { rec = decide(g, d); } catch { rec = null; }
  const handOf = (id) => document.querySelector(`[data-card="${id}"]`);
  const slotOf = (id) => document.querySelector(`[data-perm="${id}"]`);
  const btn = () => $('#actions .big-btn');
  let from = null, to = null, tap = false, carry = null;
  if (d.type === 'priority') {
    if (rec?.kind === 'land') { from = handOf(rec.id); to = $('#lands0'); carry = rec.code; }
    else if (rec?.kind === 'cast') {
      const code = g.players[0].hand.find((c) => c.id === rec.id)?.code;
      const last = rec.plan?.[rec.plan.length - 1]?.[0];
      from = handOf(rec.id); carry = code;
      to = (last && refEl(last)) || (CARDS[code]?.type === 'creature' ? $('#creatures0') : $('#creatures1'));
    } else if (rec?.kind === 'activate') { from = slotOf(rec.id); tap = true; }
    else { from = btn(); tap = true; }
  } else if (d.type === 'attackers') {
    const want = (rec || []).filter((id) => !S.sel.attackers.has(id));
    const extra = [...S.sel.attackers].filter((id) => !(rec || []).includes(id));
    if (want.length) { from = slotOf(want[0]); to = 'up'; }
    else if (extra.length) { from = slotOf(extra[0]); to = 'down'; }
    else { from = btn(); tap = true; }
  } else if (d.type === 'blockers') {
    const todo = Object.entries(rec || {}).filter(([b, a]) => S.sel.blocks[b] !== a);
    if (todo.length) { from = slotOf(todo[0][0]); to = slotOf(todo[0][1]); }
    else { from = btn(); tap = true; }
  } else if (d.type === 'targets') {
    const pick = (rec || []).find((r) => !S.sel.targets.some((x) => g.sameRef(x, r)));
    from = pick ? refEl(pick) : btn();
    tap = true;
  }
  if (!from) return;
  const box = $('#table').getBoundingClientRect();
  const [x0, y0] = centerOf(from, box);
  const [x1, y1] = to === 'up' ? [x0, y0 - 80] : to === 'down' ? [x0, y0 + 80] : to ? centerOf(to, box) : [x0, y0];
  const hand = document.createElement('div');
  hand.className = 'hint-hand';
  hand.innerHTML = HAND_SVG;
  const T = (x, y, sc = 1) => `translate(${x}px, ${y}px) scale(${sc})`;
  const frames = tap
    ? [{ transform: T(x0, y0 + 40), opacity: 0 }, { transform: T(x0, y0), opacity: 1, offset: 0.25 }, { transform: T(x0, y0, 0.82), offset: 0.38 }, { transform: T(x0, y0), offset: 0.5 }, { transform: T(x0, y0, 0.82), offset: 0.62 }, { transform: T(x0, y0), opacity: 1, offset: 0.8 }, { transform: T(x0, y0 + 20), opacity: 0 }]
    : [{ transform: T(x0, y0), opacity: 0 }, { transform: T(x0, y0, 0.85), opacity: 1, offset: 0.18 }, { transform: T(x1, y1, 0.85), opacity: 1, offset: 0.72 }, { transform: T(x1, y1), opacity: 0 }];
  if (carry && !tap) {
    const card = document.createElement('div');
    card.className = 'hint-card';
    card.innerHTML = cardFace(carry);
    $('#table').appendChild(card);
    card.animate(frames.map((f) => ({ ...f, opacity: f.opacity === undefined ? undefined : f.opacity * 0.55 })), { duration: 1900, iterations: Infinity, easing: 'ease-in-out' });
  }
  $('#table').appendChild(hand);
  hand.animate(frames, { duration: tap ? 1500 : 1900, iterations: Infinity, easing: 'ease-in-out' });
}

function permNote(p) {
  const g = S.game;
  const bits = [];
  if (p.pumpP || p.pumpT) bits.push(`${p.pumpP >= 0 ? '+' : ''}${p.pumpP}/${p.pumpT >= 0 ? '+' : ''}${p.pumpT} this turn`);
  if (p.damage) bits.push(`${p.damage} damage`);
  if (p.frozen) bits.push("frozen: won't wake up next turn");
  if (p.sick && !g.has(p, 'haste')) bits.push('just arrived, attacks next turn');
  if (p.token) bits.push('Helper token');
  return bits.length ? `${g.name(p)} is ${g.power(p)}/${g.toughness(p)} · ${bits.join(' · ')}` : '';
}

// hover zoom (mouse)
if (HOVER) {
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('#table [data-code], .sheet [data-code]');
    const z = $('#zoom');
    if (!el || el.closest('#zoom') || drag) { z.innerHTML = ''; return; }
    const g = S.game;
    const p = el.dataset.perm ? g?.perm(+el.dataset.perm) : null;
    const note = p ? permNote(p) : '';
    z.innerHTML = cardFace(el.dataset.code) + (note ? `<div class="zoom-note">${note}</div>` : '');
    const r = el.getBoundingClientRect();
    const right = r.left < innerWidth * 0.42;
    z.style.left = right ? 'auto' : '14px';
    z.style.right = right ? '14px' : 'auto';
  });
}

// =============== Popovers and sheets ===============
function closePopover() { document.querySelectorAll('.popover').forEach((x) => x.remove()); }
function abilityPopover(slotEl, act) {
  const box = $('#table').getBoundingClientRect();
  const r = slotEl.getBoundingClientRect();
  const pop = document.createElement('div');
  pop.className = 'popover';
  pop.style.left = `${Math.max(8, Math.min(r.left - box.left, box.width - 240))}px`;
  pop.style.top = `${r.top - box.top - 70}px`;
  pop.innerHTML = `<button class="small-btn" data-fire><i class="bi" style="${iconStyle('fire-breath')}"></i><span>Fire Breath: +1 power (1 red)</span></button>`;
  pop.querySelector('[data-fire]').addEventListener('click', (e) => { e.stopPropagation(); answer({ kind: 'activate', id: act.id }); });
  $('#table').appendChild(pop);
  sfx.play('pickup');
}

function overlay(html, handlers = {}) {
  return new Promise((resolve) => {
    const o = $('#overlay');
    o.innerHTML = html;
    o.hidden = false;
    clearHint();
    o.onclick = (e) => {
      const b = e.target.closest('[data-a]');
      if (b && handlers[b.dataset.a]) {
        const v = handlers[b.dataset.a](b);
        if (v !== undefined) {
          o.hidden = true; o.innerHTML = ''; o.onclick = null; sfx.play('tap'); resolve(v);
          if (S.pending?.player === 0) scheduleHint(); // still your move: restart the 10 s hint timer
        }
        return;
      }
      if (handlers._click) handlers._click(e);
    };
  });
}

function zoomModal(code, note = '', actLabel = '', onAct = null) {
  sfx.play('pickup');
  overlay(`<div class="sheet zoom-modal">${cardFace(code)}${note ? `<p>${note}</p>` : ''}
    <div class="row-btns">${onAct ? `<button class="btn" data-a="act"><i class="bi" style="${iconStyle('play')}"></i>${actLabel}</button>` : ''}<button class="btn ghost" data-a="close"><i class="bi" style="${iconStyle('cross')}"></i>${onAct ? 'Not now' : 'Close'}</button></div></div>`,
  { act: () => 'act', close: () => 'close', _click: (e) => { if (e.target.id === 'overlay') { $('#overlay').hidden = true; } } })
    .then((v) => { if (v === 'act' && onAct) onAct(); });
}

function mulliganSheet(d) {
  const g = S.game;
  const hand = g.players[0].hand;
  const lands = hand.filter((c) => CARDS[c.code].type === 'land').length;
  overlay(`<div class="sheet"><h2>${d.mulligans ? 'Your new cards!' : 'Your cards!'}</h2>
    <p>${lands} land${lands === 1 ? '' : 's'}, ${hand.length - lands} spell${hand.length - lands === 1 ? '' : 's'}. ${g.firstPlayer === 0 ? 'You go first.' : 'The CPU goes first.'}${d.mulligans && !g.freeMulligans ? ` After you keep, put ${d.mulligans} card${d.mulligans > 1 ? 's' : ''} on the bottom.` : ''}</p>
    <div class="cards">${hand.map((c) => `<div data-code="${c.code}">${cardFace(c.code)}</div>`).join('')}</div>
    <div class="row-btns"><button class="btn" data-a="keep"><i class="bi" style="${iconStyle('check')}"></i>Keep</button><button class="btn ghost" data-a="mull"><i class="bi" style="${iconStyle('again')}"></i>New cards</button></div></div>`,
  { keep: () => 'keep', mull: () => 'mulligan' }).then(answer);
}

function pickCardsSheet(d, kind) {
  const g = S.game;
  const hand = g.players[0].hand;
  const chosen = new Set();
  const title = kind === 'bottom' ? `Put ${d.count} card${d.count > 1 ? 's' : ''} back under your deck` : `Too many cards! Pick ${d.count} to throw away`;
  const html = () => `<div class="sheet"><h2>${title}</h2><p>Tap the card${d.count > 1 ? 's' : ''}.</p>
    <div class="cards">${hand.map((c) => `<div class="pick${chosen.has(c.id) ? ' on' : ''}" data-a="pick" data-id="${c.id}" data-code="${c.code}">${cardFace(c.code)}</div>`).join('')}</div>
    <div class="row-btns"><button class="btn" data-a="done" ${chosen.size === d.count ? '' : 'disabled'}><i class="bi" style="${iconStyle('check')}"></i>Done (${chosen.size}/${d.count})</button></div></div>`;
  overlay(html(), {
    pick: (b) => { const id = +b.dataset.id; if (chosen.has(id)) chosen.delete(id); else if (chosen.size < d.count) chosen.add(id); sfx.play('tap'); $('#overlay').innerHTML = html(); return undefined; },
    done: () => (chosen.size === d.count ? [...chosen] : undefined),
  }).then(answer);
}

function graveTargetSheet(d) {
  const g = S.game;
  const cards = d.options.map((o) => g.players[0].graveyard.find((c) => c.id === o.id));
  overlay(`<div class="sheet"><h2>${CARDS[d.source.code].name}: dig one up!</h2><p>Tap a creature to put it back in your hand.</p>
    <div class="cards">${cards.map((c) => `<div class="pick" data-a="pick" data-id="${c.id}" data-code="${c.code}">${cardFace(c.code)}</div>`).join('')}</div></div>`,
  { pick: (b) => [{ t: 'card', id: +b.dataset.id }] }).then(answer);
}

function showGraveyard(pl) {
  const g = S.game;
  const cards = g.players[pl].graveyard;
  if (!$('#overlay').hidden) return;
  overlay(`<div class="sheet"><h2>${pl === 0 ? 'Your' : "CPU's"} graveyard</h2>
    ${cards.length ? `<div class="cards">${cards.map((c) => `<div data-code="${c.code}">${cardFace(c.code)}</div>`).join('')}</div>` : '<p>Empty so far.</p>'}
    <div class="row-btns"><button class="btn ghost" data-a="close"><i class="bi" style="${iconStyle('cross')}"></i>Close</button></div></div>`, { close: () => 'close' });
}

function leaveGame() {
  if (!$('#overlay').hidden) return;
  overlay(`<div class="sheet"><h2>Leave this game?</h2><p>It counts as a loss for ${COLORS[S.myColor].deck}.</p>
    <div class="row-btns"><button class="btn" data-a="stay"><i class="bi" style="${iconStyle('play')}"></i>Keep playing</button><button class="btn ghost" data-a="leave"><i class="bi" style="${iconStyle('home')}"></i>Leave</button></div></div>`,
  { stay: () => 'stay', leave: () => 'leave' }).then((v) => {
    if (v !== 'leave') return;
    if (!S.game.over) recordResult(false);
    S.runId++; S.game = null; S.pending = null; clearHint();
    $('#table').hidden = true; $('#menu').hidden = false; $('#log').hidden = true; S.logOpen = false;
    renderMenu();
  });
}

function recordResult(won) {
  const rec = loadRecord();
  const r = rec[S.myColor] || { w: 0, l: 0 };
  if (won) r.w++; else r.l++;
  rec[S.myColor] = r;
  saveRecord(rec);
}

function confetti() {
  const colors = ['#ffcf4a', '#4fb4ff', '#ff7a5c', '#5fe39a', '#c58bff', '#fff'];
  for (let i = 0; i < 90; i++) {
    const c = document.createElement('i');
    c.className = 'confetti';
    c.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.8}s;animation-duration:${2.2 + Math.random() * 1.6}s;--drift:${(Math.random() - 0.5) * 200}px;--spin:${Math.random() * 720}deg`;
    $('#overlay').appendChild(c);
  }
}

async function gameOver() {
  const g = S.game;
  const won = g.winner === 0;
  if (g.winner !== null) recordResult(won);
  sfx.play(won ? 'win' : 'lose');
  await sleep(500);
  const p = overlay(`<div class="sheet end-sheet"><div class="pb-icon big ${won ? 'win' : 'lose'}" style="background-image:url(art/${DECK_INFO[g.players[g.winner ?? 0].color].hero}.jpg)"></div>
    <h2>${won ? 'You win!' : g.winner === 1 ? 'The CPU wins' : 'Draw'}</h2>
    <p>${COLORS[g.players[0].color].deck} vs ${COLORS[g.players[1].color].deck} · ${g.turn} turns · life ${g.players[0].life} to ${g.players[1].life}</p>
    <div class="row-btns"><button class="btn" data-a="again"><i class="bi" style="${iconStyle('again')}"></i>Play again</button><button class="btn ghost" data-a="menu"><i class="bi" style="${iconStyle('home')}"></i>New deck</button></div></div>`,
  { again: () => 'again', menu: () => 'menu' });
  if (won) confetti();
  const v = await p;
  if (v === 'again') return startGame(S.myColor);
  $('#table').hidden = true; $('#menu').hidden = false; S.game = null;
  renderMenu();
}

// =============== Effects with sound ===============
// Each attacker flies at whatever it hits (a blocker, or the player's
// portrait) and springs back; blockers swing back a beat later.
async function swing(strikes) {
  const box = $('#table').getBoundingClientRect();
  const slotOf = (id) => document.querySelector(`[data-perm="${id}"]`);
  let any = false;
  for (const st of strikes) {
    const fromEl = slotOf(st.from);
    const toEl = st.to.t === 'player' ? $(`#av${st.to.p}`) : slotOf(st.to.id);
    if (!fromEl || !toEl) continue;
    any = true;
    const card = fromEl.querySelector('.card');
    const [x0, y0] = centerOf(fromEl, box), [x1, y1] = centerOf(toEl, box);
    const reach = st.to.t === 'player' ? 0.82 : st.back ? 0.32 : 0.5;
    const dx = (x1 - x0) * reach, dy = (y1 - y0) * reach;
    const delay = st.back ? 180 : 0;
    fromEl.style.zIndex = 30;
    card.animate([
      { transform: 'translate(0, 0) scale(1)' },
      { transform: `translate(${-dx * 0.08}px, ${-dy * 0.08}px) scale(1.06)`, offset: 0.22 },
      { transform: `translate(${dx}px, ${dy}px) scale(1.18)`, offset: 0.55 },
      { transform: `translate(${dx * 0.85}px, ${dy * 0.85}px) scale(1.12)`, offset: 0.66 },
      { transform: 'translate(0, 0) scale(1)' },
    ], { duration: 820, delay, easing: 'ease-in-out' }).finished.then(() => { fromEl.style.zIndex = ''; }).catch(() => {});
    setTimeout(() => impact(toEl), delay + 450);
    if (!st.back) setTimeout(() => sfx.play('swing'), 120);
  }
  if (!any) return;
  await sleep(450);
  sfx.play('hit');
  await sleep(420);
}
function impact(el) {
  if (!el.isConnected) return;
  const box = $('#table').getBoundingClientRect();
  const [x, y] = centerOf(el, box);
  const b = document.createElement('div');
  b.className = 'impact';
  b.style.left = `${x}px`; b.style.top = `${y}px`;
  b.innerHTML = `<i class="mask-icon" style="${iconStyle('zap')}"></i>`;
  $('#table').appendChild(b);
  setTimeout(() => b.remove(), 600);
}

async function flyCard(fromEl, toEl, html, ms = 450) {
  if (!fromEl || !toEl) return;
  const box = $('#table').getBoundingClientRect();
  const [x0, y0] = centerOf(fromEl, box), [x1, y1] = centerOf(toEl, box);
  const el = document.createElement('div');
  el.className = 'fly-card';
  el.innerHTML = html;
  $('#table').appendChild(el);
  el.animate([{ transform: `translate(${x0}px, ${y0}px) scale(.7) rotate(-10deg)` }, { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 40}px) scale(1.1)`, offset: 0.5 }, { transform: `translate(${x1}px, ${y1}px) scale(.9) rotate(4deg)` }], { duration: ms, easing: 'ease-in-out' });
  await sleep(ms - 30);
  el.remove();
}

async function showFx() {
  const g = S.game;
  if (!g || !g.fx.length) return;
  const fx = g.fx.splice(0);
  const box = $('#table').getBoundingClientRect();
  let wait = 0, hitPlayed = false;
  for (const f of fx) {
    switch (f.kind) {
      case 'draw': {
        sfx.play('draw');
        const mine = f.player === 0;
        if (mine && g.step === 'draw') { banner('draw', 'Draw!', YOU, 500); }
        await flyCard($(`#deck${f.player}`), mine ? $('#hand') : $('#oppHand'), cardBack(), mine ? 520 : 380);
        break;
      }
      case 'land': sfx.play('land'); S.popLand = f.player; break;
      case 'enter': sfx.play('enter'); S.pop.add(f.id); break;
      case 'cast':
        sfx.play('cast');
        if (f.player === 1) {
          const el = document.createElement('div');
          el.className = 'cast-show';
          el.innerHTML = `${cardFace(f.code)}<div class="cap">CPU plays ${CARDS[f.code].name}</div>`;
          $('#table').appendChild(el);
          setTimeout(() => el.remove(), 1150);
          wait = Math.max(wait, 800);
        }
        break;
      case 'breath': sfx.play('zap'); break;
      case 'freeze': sfx.play('freeze'); break;
      case 'attack':
        if (f.player === 1) await banner('first-strike', 'Attack!', CPU, 700, 'attack');
        else sfx.play('attack');
        break;
      case 'block': if (f.pairs.length) sfx.play('block'); break;
      case 'combat': {
        await swing(f.strikes || []);
        hitPlayed = true;
        break;
      }
      case 'hurt': case 'heal': {
        const target = f.ref.t === 'player' ? $(`#av${f.ref.p}`) : document.querySelector(`[data-perm="${f.ref.id}"]`);
        if (f.kind === 'heal') sfx.play('heal'); else if (!hitPlayed) { sfx.play(COMBAT_STEPS.has(g.step) ? 'hit' : 'zap'); hitPlayed = true; }
        if (!target) continue;
        const [x, y] = centerOf(target, box);
        const el = document.createElement('div');
        el.className = `float ${f.kind}`;
        el.textContent = (f.kind === 'hurt' ? '-' : '+') + f.n;
        el.style.left = `${x}px`; el.style.top = `${y - 20}px`;
        $('#table').appendChild(el);
        setTimeout(() => el.remove(), 1300);
        if (f.ref.t === 'player' && f.kind === 'hurt') { target.classList.remove('hurt'); void target.offsetWidth; target.classList.add('hurt'); }
        wait = Math.max(wait, 450);
        break;
      }
      case 'die': case 'bounce': {
        sfx.play(f.kind === 'die' ? 'die' : 'bounce');
        const src = document.querySelector(`[data-perm="${f.id}"]`);
        if (!src) continue;
        const r = src.getBoundingClientRect();
        const el = document.createElement('div');
        el.className = `fx-ghost ${f.kind}`;
        el.style.cssText = `left:${r.left - box.left}px;top:${r.top - box.top}px;width:${r.width}px;`;
        el.innerHTML = src.querySelector('.card').outerHTML;
        $('#table').appendChild(el);
        setTimeout(() => el.remove(), 800);
        wait = Math.max(wait, 500);
        break;
      }
    }
  }
  if (wait) await sleep(wait);
}

function renderLog() {
  const g = S.game;
  if (!g) return;
  const el = $('#log');
  el.innerHTML = g.log.map((l) => `<p class="${l.kind === 'turn' ? 'turn' : l.kind === 'big' ? 'big' : l.who !== null ? 'p' + l.who : ''}">${l.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('');
  el.scrollTop = el.scrollHeight;
}
function renderTools() {
  const off = sfx.isMuted();
  $('#soundBtn i').style.cssText = iconStyle(off ? 'mute' : 'sound');
  $('#soundBtn span').textContent = off ? 'Sound off' : 'Sound on';
  $('#soundBtn').classList.toggle('off', off);
  $('#logBtn i').style.cssText = iconStyle('scroll');
  $('#menuBtn i').style.cssText = iconStyle('home');
}

addEventListener('resize', () => S.game && requestAnimationFrame(() => drawArrows()));
if (/[?&]debug\b/.test(location.search)) window.TW = { S, render, CARDS };
renderTools();
renderMenu();
