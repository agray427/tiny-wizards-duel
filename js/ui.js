// Screen, input and pacing. The engine yields decisions; the CPU answers its
// own, and this file turns yours into clicks.
import { Game, STEPS } from './engine.js';
import { decide } from './ai.js';
import { CARDS, COLORS, deckList } from './cards.js';
import { cardFace, cardMini, cardBack, iconStyle } from './card-view.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOVER = matchMedia('(hover: hover) and (pointer: fine)').matches;
const ORDER = ['W', 'U', 'B', 'R', 'G'];
const COLOR_KEY = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
const AVATAR = { W: '#d9a43a', U: '#2f84d6', B: '#7446b0', R: '#d9472e', G: '#3e9b3e' };
const DECK_INFO = {
  W: { hero: 'W06', blurb: 'Lots of little soldiers, Helpers and a Kind Angel.' },
  U: { hero: 'U05', blurb: 'Flyers that send blockers home and freeze attackers.' },
  B: { hero: 'B07', blurb: 'Vampires, a poison rat and Destroy!' },
  R: { hero: 'R07', blurb: 'Zap anything, then let the dragons breathe fire.' },
  G: { hero: 'G07', blurb: 'Huge beasts that stomp right over blockers.' },
};
const PHASES = [['main1', 'Main 1'], ['combat', 'Combat'], ['main2', 'Main 2'], ['end', 'End']];
const COMBAT_STEPS = new Set(['begin_combat', 'attackers', 'blockers', 'first_damage', 'damage', 'end_combat']);

const S = { game: null, it: null, runId: 0, pending: null, resolve: null, sel: null, myColor: null, picked: null, passUntilTurn: 0, lastTurn: 0, beat: 0, logOpen: false };

// ---------- storage (per-browser win record) ----------
function loadRecord() { try { return JSON.parse(localStorage.getItem('tw-record') || '{}'); } catch { return {}; } }
function saveRecord(r) { try { localStorage.setItem('tw-record', JSON.stringify(r)); } catch { /* private mode */ } }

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
  btn.textContent = S.picked ? `Play ${COLORS[S.picked].deck}` : 'Pick a deck';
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
  renderMenu();
});
$('#playBtn').addEventListener('click', () => S.picked && startGame(S.picked));

// =============== Game start ===============
async function startGame(myColor) {
  S.myColor = myColor;
  const others = ORDER.filter((c) => c !== myColor);
  const cpuColor = others[Math.floor(Math.random() * others.length)];
  S.game = new Game({ colors: [myColor, cpuColor], names: ['You', 'CPU'], seed: (Math.random() * 2 ** 31) | 0 });
  S.it = S.game.play();
  S.pending = null; S.passUntilTurn = 0; S.lastTurn = 0; S.sel = null;
  $('#menu').hidden = true; $('#table').hidden = false;
  $('#av0').style.setProperty('--av', AVATAR[myColor]);
  $('#av1').style.setProperty('--av', AVATAR[cpuColor]);
  $('#name0').textContent = `You · ${COLORS[myColor].deck}`;
  $('#name1').textContent = `CPU · ${COLORS[cpuColor].deck}`;
  render();
  // reveal the CPU's deck
  await overlay(`<div class="sheet"><h2>Your opponent plays ${COLORS[cpuColor].deck}</h2>
    <div class="cards"><div>${cardFace(DECK_INFO[cpuColor].hero)}</div></div>
    <p>${DECK_INFO[cpuColor].blurb}<br>${S.game.active === 0 ? 'You go first.' : 'The CPU goes first.'}</p>
    <div class="row-btns"><button class="btn" data-a="go">Shuffle up</button></div></div>`, { go: () => 'go' });
  drive();
}

// =============== Driver ===============
async function drive() {
  const g = S.game;
  const run = ++S.runId;
  let r = S.it.next();
  while (!r.done) {
    if (run !== S.runId) return;
    const d = r.value;
    await showFx();
    if (g.turn !== S.lastTurn && g.turn > 0) { S.lastTurn = g.turn; render(d); await turnBanner(); }
    render(d);
    if (S.beat) { await sleep(S.beat); S.beat = 0; if (run !== S.runId) return; }
    let ans;
    if (d.player === 1) {
      ans = decide(g, d);
      S.beat = cpuBeat(d, ans);
      if (d.type === 'priority' && ans.kind !== 'pass') await sleep(250);
    } else if (d.type === 'attackers' && S.passUntilTurn === g.turn) {
      ans = [];
    } else if (d.type === 'priority' && autoPass(d)) {
      ans = { kind: 'pass' };
      const top = g.stack[g.stack.length - 1];
      if (top && top.controller === 1) await sleep(top.targets.flat().length ? 1100 : 700);
      else await sleep(g.active === 1 ? 60 : 0);
    } else {
      ans = await ask(d);
      if (run !== S.runId) return;
    }
    r = S.it.next(ans);
  }
  await showFx();
  render(null);
  gameOver();
}

function cpuBeat(d, ans) {
  if (d.type === 'priority') return ans.kind === 'land' ? 450 : ans.kind === 'pass' ? 0 : 150;
  if (d.type === 'attackers') return ans.length ? 900 : 0;
  if (d.type === 'blockers') return Object.keys(ans).length ? 1000 : 400;
  if (d.type === 'targets') return 300;
  return 0;
}

// When to stop for you: like Arena's smart stops. Always at your first main
// phase; otherwise only when you could do something that matters right now.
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
    S.sel = { attackers: new Set(), blocks: {}, picked: null, targets: [], cards: new Set() };
    S.resolve = (ans) => { S.pending = null; S.resolve = null; S.sel = null; closePopover(); resolve(ans); };
    if (d.type === 'mulligan') return mulliganSheet(d);
    if (d.type === 'bottom') return pickCardsSheet(d, 'bottom');
    if (d.type === 'discard') return pickCardsSheet(d, 'discard');
    if (d.type === 'targets' && d.spec === 'graveCreature') return graveTargetSheet(d);
    render(d);
  });
}
function answer(ans) { if (S.resolve) S.resolve(ans); }

// =============== Rendering ===============
function render(d = S.pending) {
  const g = S.game;
  if (!g) return;
  for (const pl of [0, 1]) {
    const P = g.players[pl];
    $(`#life${pl}`).textContent = P.life;
    $(`#info${pl}`).textContent = `Deck ${P.library.length} · Hand ${P.hand.length}`;
    $(`#gy${pl}`).textContent = `Graveyard ${P.graveyard.length}`;
    renderCreatures(pl);
    renderLands(pl);
  }
  $('#oppHand').innerHTML = g.players[1].hand.map(() => cardBack()).join('');
  renderPhases();
  renderStack();
  renderHand();
  renderAvatars();
  renderActions();
  requestAnimationFrame(drawArrows);
  if (S.logOpen) renderLog();
}

function permState(p) {
  const g = S.game;
  return { p: g.power(p), t: g.toughness(p) - p.damage };
}
function renderCreatures(pl) {
  const g = S.game;
  const d = S.pending;
  const list = g.creatures(pl);
  const el = $(`#creatures${pl}`);
  el.style.setProperty('--n', Math.max(list.length, 1));
  el.innerHTML = list.map((p) => {
    const cls = ['slot'];
    if (p.tapped) cls.push('tapped');
    if (p.sick && !g.has(p, 'haste') && pl === g.active) cls.push('sick');
    if (p.frozen) cls.push('frozen');
    const c = g.combat;
    const atk = c && c.attackers.includes(p.id);
    const blk = c && c.blockerOf[p.id] !== undefined;
    if (atk) cls.push('attacking');
    if (blk) cls.push('blocking');
    if (d) {
      if (d.type === 'attackers' && d.options.includes(p.id)) { cls.push('can'); if (S.sel.attackers.has(p.id)) cls.push('attacking', 'chosen'); }
      if (d.type === 'blockers') {
        if (d.options[p.id]) cls.push('can');
        if (S.sel.picked === p.id) cls.push('picked-blocker');
        if (S.sel.blocks[p.id] !== undefined) cls.push('blocking');
        if (S.sel.picked !== null && d.options[S.sel.picked]?.includes(p.id)) cls.push('target');
      }
      if (d.type === 'targets' && d.options.some((o) => o.t === 'perm' && o.id === p.id)) {
        cls.push(S.sel.targets.some((r) => r.id === p.id) ? 'chosen' : 'target');
      }
      if (d.type === 'priority' && d.actions.some((a) => a.kind === 'activate' && a.id === p.id)) cls.push('can');
    }
    const dmg = p.damage ? ` data-dmg="-${p.damage}"` : '';
    if (p.damage) cls.push('dmg');
    const badge = atk || (d?.type === 'attackers' && S.sel.attackers.has(p.id)) ? `<span class="badge-atk"><i class="mask-icon" style="${iconStyle('power')}"></i></span>`
      : blk || (d?.type === 'blockers' && S.sel.blocks[p.id] !== undefined) ? `<span class="badge-atk blk"><i class="mask-icon" style="${iconStyle('toughness')}"></i></span>` : '';
    return `<div class="${cls.join(' ')}" data-perm="${p.id}" data-code="${p.code}"${dmg}>${badge}${cardMini(p.code, permState(p))}</div>`;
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
  const open = lands.filter((l) => !l.tapped).length;
  $(`#lands${pl}`).innerHTML = keys.map((k) => {
    const n = groups[k].length;
    const code = groups[k][0].code;
    const layers = Array.from({ length: Math.min(n, 3) }, (_, i) => `<div class="stackcard" style="transform:translate(${i * 4}px, ${-i * 3}px)">${landMini(code)}</div>`).join('');
    return `<div class="pile${k.endsWith('-t') ? ' tapped-pile' : ''}" data-code="${code}" title="${n} ${CARDS[code].name}${n > 1 ? 's' : ''}${k.endsWith('-t') ? ' (used)' : ''}"><div style="visibility:hidden">${landMini(code)}</div>${layers}<span class="count">${n}</span></div>`;
  }).join('') + (lands.length ? `<span class="mana-note">${open} of ${lands.length} mana open</span>` : '');
}
function renderPhases() {
  const g = S.game;
  const cur = COMBAT_STEPS.has(g.step) ? 'combat' : g.step === 'cleanup' ? 'end' : g.step;
  const el = $('#phases');
  el.style.setProperty('--turn', g.active === 0 ? 'var(--you)' : 'var(--cpu)');
  el.innerHTML = PHASES.map(([k, label]) => `<span class="phase${k === cur ? ' on' : ''}">${k === cur && COMBAT_STEPS.has(g.step) ? STEPS.find((s) => s[0] === g.step)[1] : label}</span>`).join('');
}
function renderStack() {
  const g = S.game;
  $('#stack').innerHTML = g.stack.map((o, i) => {
    const top = i === g.stack.length - 1;
    const label = o.kind === 'spell' ? '' : o.kind === 'trigger' ? 'ability' : 'Fire Breath';
    return `<div class="stack-item${top ? ' top' : ''}" data-sid="${o.sid}" data-code="${o.code}">${cardFace(o.code)}<div class="who-cast">${o.controller === 0 ? 'Yours' : 'CPU'}${label ? ' · ' + label : ''}</div></div>`;
  }).join('');
}
function renderHand() {
  const g = S.game;
  const d = S.pending;
  const hand = g.players[0].hand;
  const el = $('#hand');
  const legal = new Set(d?.type === 'priority' ? d.actions.filter((a) => a.kind !== 'activate').map((a) => a.id) : []);
  const n = hand.length;
  const overlap = n <= 5 ? -0.08 : n <= 7 ? -0.25 : -0.42;
  el.innerHTML = hand.map((c, i) => {
    const rot = (i - (n - 1) / 2) * (n > 1 ? Math.min(4, 24 / n) : 0);
    const lift = Math.abs(i - (n - 1) / 2) ** 2 * 1.2;
    return `<div class="hand-card${legal.has(c.id) ? ' can' : ''}" data-card="${c.id}" data-code="${c.code}" style="--overlap:${overlap};transform:rotate(${rot}deg) translateY(${lift}px)">${cardFace(c.code)}</div>`;
  }).join('');
}
function renderAvatars() {
  const d = S.pending;
  for (const pl of [0, 1]) {
    const av = $(`#av${pl}`);
    av.classList.remove('target', 'chosen', 'can');
    if (d?.type === 'targets' && d.options.some((o) => o.t === 'player' && o.p === pl)) av.classList.add('target');
  }
}

function promptText(d) {
  const g = S.game;
  if (g.over) return g.winner === 0 ? 'You win!' : g.winner === 1 ? 'The CPU wins.' : 'Draw.';
  if (!d) return g.active === 1 ? "CPU's turn…" : '…';
  if (d.player === 1) return 'CPU is thinking…';
  const top = g.stack[g.stack.length - 1];
  switch (d.type) {
    case 'attackers': return 'Choose attackers. Tap creatures to send them in.';
    case 'blockers': {
      const incoming = g.combat.attackers.map((id) => g.perm(id)).filter((a) => a && !Object.values(S.sel.blocks).includes(a.id)).reduce((s, a) => s + g.power(a), 0);
      return S.sel.picked !== null ? 'Now tap the attacker it should block.' : `CPU attacks! Tap your creature, then the attacker it blocks. Unblocked: ${incoming} damage.`;
    }
    case 'targets': {
      const name = CARDS[d.source.code].name;
      const what = { creature: 'a creature', any: 'a creature or player', player: 'a player', opponent: 'an opponent', ownCreature: 'your creature that bites', oppCreature: 'the creature to bite', upToTwoCreatures: 'up to two creatures' }[d.spec];
      return `${name}: choose ${what}.`;
    }
    case 'priority': {
      if (top) return top.controller === 1 ? `CPU: ${CARDS[top.code].name}${stackTargetText(top)}. Answer it?` : 'Waiting…';
      if (g.active === 0) {
        if (g.step === 'main1') return g.landPlayed ? 'Cast spells, or go to combat.' : 'Your turn. Play a land and cast spells.';
        if (g.step === 'main2') return 'Cast more spells, or end your turn.';
        if (g.step === 'blockers') return 'Blocks are set. Use a trick before damage?';
        if (g.step === 'begin_combat') return 'Freeze their blockers before you attack?';
      } else {
        if (g.step === 'attackers') return 'CPU is attacking. Cast a spell before blocks?';
        if (g.step === 'blockers') return 'Blocks are set. Use a trick before damage?';
        if (g.step === 'end') return "End of the CPU's turn. Cast an instant?";
        if (g.step === 'begin_combat') return 'Freeze their attackers before combat?';
      }
      return 'Your move.';
    }
  }
  return '';
}
function stackTargetText(o) {
  const refs = o.targets.flat();
  if (!refs.length) return '';
  return ' → ' + refs.map((r) => r.t === 'player' ? (r.p === 0 ? 'you' : 'CPU') : r.t === 'perm' ? (S.game.perm(r.id) ? (S.game.perm(r.id).controller === 0 ? 'your ' : '') + S.game.name(S.game.perm(r.id)) : 'gone') : 'a card').join(', ');
}

function renderActions() {
  const g = S.game;
  const d = S.pending;
  const el = $('#actions');
  const pr = $('#prompt');
  pr.textContent = promptText(d ?? null);
  pr.className = 'prompt ' + (g.active === 0 ? 'turn-you' : 'turn-cpu');
  const btns = [];
  if (d && d.player === 0) {
    if (d.type === 'priority') {
      if (g.stack.length) btns.push(['Resolve', 'pass', 'big-btn']);
      else if (g.active === 0 && g.step === 'main1') {
        const canAttack = g.creatures(0).some((p) => g.canAttackNow(p));
        if (canAttack) { btns.push(['End turn', 'endturn', 'small-btn']); btns.push(['Attack', 'pass', 'big-btn red']); }
        else btns.push(['End turn', 'endturn', 'big-btn']);
      } else if (g.active === 0 && g.step === 'main2') btns.push(['End turn', 'pass', 'big-btn']);
      else if (g.active === 1 && g.step === 'attackers') btns.push(['To blocks', 'pass', 'big-btn blue']);
      else if (g.step === 'blockers') btns.push(['Fight!', 'pass', 'big-btn red']);
      else btns.push(['Pass', 'pass', 'big-btn']);
    } else if (d.type === 'attackers') {
      const n = S.sel.attackers.size;
      if (d.options.length > 1) btns.push([n === d.options.length ? 'Clear' : 'All attack', 'allatk', 'small-btn']);
      btns.push([n ? `Attack with ${n}` : 'No attack', 'atk', n ? 'big-btn red' : 'big-btn']);
    } else if (d.type === 'blockers') {
      const n = Object.keys(S.sel.blocks).length;
      btns.push([n ? `Block with ${n}` : 'No blocks', 'blk', 'big-btn blue']);
    } else if (d.type === 'targets') {
      if (d.max > 1) btns.push([`Done (${S.sel.targets.length})`, 'tdone', 'big-btn']);
      if (d.cancellable) btns.push(['Cancel', 'tcancel', 'small-btn']);
    }
  }
  el.innerHTML = btns.map(([label, act, cls]) => `<button class="${cls}" data-act="${act}">${label}</button>`).join('');
}

// =============== Arrows ===============
function centerOf(el, box) { const r = el.getBoundingClientRect(); return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2]; }
function drawArrows() {
  const svg = $('#arrows');
  const g = S.game;
  if (!g) return;
  const box = $('#table').getBoundingClientRect();
  const lines = [];
  const add = (a, b, color, dash) => {
    if (!a || !b) return;
    const [x1, y1] = centerOf(a, box), [x2, y2] = centerOf(b, box);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - Math.abs(x2 - x1) * 0.15 - 20;
    lines.push(`<path d="M${x1},${y1} Q${mx},${my} ${x2},${y2}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" ${dash ? 'stroke-dasharray="2 10"' : ''} opacity=".9" marker-end="url(#head-${color.slice(1)})"/>`);
  };
  const slot = (id) => document.querySelector(`[data-perm="${id}"]`);
  if (g.combat) for (const [b, a] of Object.entries(g.combat.blockerOf)) add(slot(b), slot(a), '#4fb4ff');
  if (S.pending?.type === 'blockers') for (const [b, a] of Object.entries(S.sel.blocks)) add(slot(b), slot(a), '#4fb4ff', true);
  const top = g.stack[g.stack.length - 1];
  if (top) {
    const from = document.querySelector(`[data-sid="${top.sid}"]`);
    for (const r of top.targets.flat()) add(from, r.t === 'player' ? $(`#av${r.p}`) : r.t === 'perm' ? slot(r.id) : null, '#ffcf4a');
  }
  const heads = ['#4fb4ff', '#ffcf4a'].map((c) => `<marker id="head-${c.slice(1)}" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${c}"/></marker>`).join('');
  svg.innerHTML = `<defs>${heads}</defs>${lines.join('')}`;
}

// =============== Input ===============
$('#table').addEventListener('click', (e) => {
  const g = S.game;
  const d = S.pending;
  const btn = e.target.closest('[data-act]');
  if (btn) return onAction(btn.dataset.act);
  if (e.target.closest('#logBtn')) { S.logOpen = !S.logOpen; $('#log').hidden = !S.logOpen; if (S.logOpen) renderLog(); return; }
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
      if (d.type === 'attackers' && d.options.includes(id)) { S.sel.attackers.has(id) ? S.sel.attackers.delete(id) : S.sel.attackers.add(id); return render(); }
      if (d.type === 'blockers') {
        if (d.options[id]) {
          if (S.sel.blocks[id] !== undefined) { delete S.sel.blocks[id]; S.sel.picked = null; return render(); }
          const opts = d.options[id].filter((a) => g.perm(a));
          if (opts.length === 1) { S.sel.blocks[id] = opts[0]; S.sel.picked = null; } else S.sel.picked = S.sel.picked === id ? null : id;
          return render();
        }
        if (S.sel.picked !== null && d.options[S.sel.picked]?.includes(id)) { S.sel.blocks[S.sel.picked] = id; S.sel.picked = null; return render(); }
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
      if (act && HOVER) return answer({ kind: act.kind, id });
      if (act) return zoomModal(handEl.dataset.code, '', act.kind === 'land' ? 'Play land' : 'Cast', () => answer({ kind: act.kind, id }));
    }
  }
  if (!HOVER) {
    const any = e.target.closest('[data-code]');
    if (any) {
      const p = slotEl ? g.perm(+slotEl.dataset.perm) : null;
      zoomModal(any.dataset.code, p ? permNote(p) : '');
    }
  }
});

function pickTarget(ref) {
  const d = S.pending;
  if (d.max === 1) return answer([ref]);
  const i = S.sel.targets.findIndex((r) => S.game.sameRef(r, ref));
  if (i >= 0) S.sel.targets.splice(i, 1); else if (S.sel.targets.length < d.max) S.sel.targets.push(ref);
  if (S.sel.targets.length === d.max) return answer(S.sel.targets.slice());
  render();
}

function onAction(act) {
  const d = S.pending;
  if (!d) return;
  switch (act) {
    case 'pass': return answer({ kind: 'pass' });
    case 'endturn': S.passUntilTurn = S.game.turn; return answer({ kind: 'pass' });
    case 'allatk': if (S.sel.attackers.size === d.options.length) S.sel.attackers.clear(); else d.options.forEach((id) => S.sel.attackers.add(id)); return render();
    case 'atk': return answer([...S.sel.attackers]);
    case 'blk': return answer({ ...S.sel.blocks });
    case 'tdone': return answer(S.sel.targets.slice());
    case 'tcancel': return answer(null);
  }
}

function permNote(p) {
  const g = S.game;
  const bits = [];
  if (p.pumpP || p.pumpT) bits.push(`${p.pumpP >= 0 ? '+' : ''}${p.pumpP}/${p.pumpT >= 0 ? '+' : ''}${p.pumpT} this turn`);
  if (p.damage) bits.push(`${p.damage} damage`);
  if (p.frozen) bits.push("frozen: won't wake up next turn");
  if (p.sick && !g.has(p, 'haste')) bits.push('just arrived');
  if (p.token) bits.push('Helper token');
  return bits.length ? `${g.name(p)} is ${g.power(p)}/${g.toughness(p)}` + (bits.length ? ' · ' + bits.join(' · ') : '') : '';
}

// ---------- hover zoom (mouse) ----------
if (HOVER) {
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('#table [data-code], .sheet [data-code]');
    const z = $('#zoom');
    if (!el || el.closest('#zoom')) { z.innerHTML = ''; return; }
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

// ---------- popovers and overlays ----------
function closePopover() { document.querySelectorAll('.popover').forEach((x) => x.remove()); }
function abilityPopover(slotEl, act) {
  const box = $('#table').getBoundingClientRect();
  const r = slotEl.getBoundingClientRect();
  const pop = document.createElement('div');
  pop.className = 'popover';
  pop.style.left = `${Math.min(r.left - box.left, box.width - 230)}px`;
  pop.style.top = `${r.top - box.top - 64}px`;
  pop.innerHTML = `<button class="small-btn" data-fire>Fire Breath: +1 power (pay 1 red)</button>`;
  pop.querySelector('[data-fire]').addEventListener('click', (e) => { e.stopPropagation(); answer({ kind: 'activate', id: act.id }); });
  $('#table').appendChild(pop);
}

function overlay(html, handlers = {}) {
  return new Promise((resolve) => {
    const o = $('#overlay');
    o.innerHTML = html;
    o.hidden = false;
    o.onclick = (e) => {
      const b = e.target.closest('[data-a]');
      if (b && handlers[b.dataset.a]) {
        const v = handlers[b.dataset.a](b);
        if (v !== undefined) { o.hidden = true; o.innerHTML = ''; o.onclick = null; resolve(v); }
        return;
      }
      if (handlers._click) handlers._click(e);
    };
  });
}

function zoomModal(code, note = '', actLabel = '', onAct = null) {
  overlay(`<div class="sheet zoom-modal">${cardFace(code)}${note ? `<p>${note}</p>` : ''}
    <div class="row-btns">${onAct ? `<button class="btn" data-a="act">${actLabel}</button>` : ''}<button class="btn ghost" data-a="close">${onAct ? 'Cancel' : 'Close'}</button></div></div>`,
  { act: () => 'act', close: () => 'close', _click: (e) => { if (e.target.id === 'overlay') { $('#overlay').hidden = true; } } })
    .then((v) => { if (v === 'act' && onAct) onAct(); });
}

function mulliganSheet(d) {
  const g = S.game;
  const hand = g.players[0].hand;
  const lands = hand.filter((c) => CARDS[c.code].type === 'land').length;
  overlay(`<div class="sheet"><h2>${d.mulligans ? `New hand (mulligan ${d.mulligans})` : 'Your opening hand'}</h2>
    <p>${lands} land${lands === 1 ? '' : 's'}, ${hand.length - lands} spell${hand.length - lands === 1 ? '' : 's'}. ${g.firstPlayer === 0 ? 'You go first.' : 'The CPU goes first.'}${d.mulligans ? ` After you keep, put ${d.mulligans} card${d.mulligans > 1 ? 's' : ''} on the bottom.` : ''}</p>
    <div class="cards">${hand.map((c) => `<div data-code="${c.code}">${cardFace(c.code)}</div>`).join('')}</div>
    <div class="row-btns"><button class="btn" data-a="keep">Keep</button><button class="btn ghost" data-a="mull">Mulligan (draw ${7} again)</button></div></div>`,
  { keep: () => 'keep', mull: () => 'mulligan' }).then(answer);
}

function pickCardsSheet(d, kind) {
  const g = S.game;
  const hand = g.players[0].hand;
  const chosen = new Set();
  const title = kind === 'bottom' ? `Put ${d.count} card${d.count > 1 ? 's' : ''} on the bottom of your deck` : `Too many cards: discard ${d.count}`;
  const html = () => `<div class="sheet"><h2>${title}</h2><p>Tap cards to choose them.</p>
    <div class="cards">${hand.map((c) => `<div class="pick${chosen.has(c.id) ? ' on' : ''}" data-a="pick" data-id="${c.id}" data-code="${c.code}">${cardFace(c.code)}</div>`).join('')}</div>
    <div class="row-btns"><button class="btn" data-a="done" ${chosen.size === d.count ? '' : 'disabled'}>${kind === 'bottom' ? 'Put on bottom' : 'Discard'} (${chosen.size}/${d.count})</button></div></div>`;
  overlay(html(), {
    pick: (b) => { const id = +b.dataset.id; if (chosen.has(id)) chosen.delete(id); else if (chosen.size < d.count) chosen.add(id); $('#overlay').innerHTML = html(); return undefined; },
    done: () => (chosen.size === d.count ? [...chosen] : undefined),
  }).then(answer);
}

function graveTargetSheet(d) {
  const g = S.game;
  const cards = d.options.map((o) => g.players[0].graveyard.find((c) => c.id === o.id));
  overlay(`<div class="sheet"><h2>${CARDS[d.source.code].name}: take a creature back</h2><p>Pick a creature card from your graveyard to put into your hand.</p>
    <div class="cards">${cards.map((c) => `<div class="pick" data-a="pick" data-id="${c.id}" data-code="${c.code}">${cardFace(c.code)}</div>`).join('')}</div></div>`,
  { pick: (b) => [{ t: 'card', id: +b.dataset.id }] }).then(answer);
}

function showGraveyard(pl) {
  const g = S.game;
  const cards = g.players[pl].graveyard;
  const o = $('#overlay');
  if (!o.hidden) return;
  overlay(`<div class="sheet"><h2>${pl === 0 ? 'Your' : "CPU's"} graveyard</h2>
    ${cards.length ? `<div class="cards">${cards.map((c) => `<div data-code="${c.code}">${cardFace(c.code)}</div>`).join('')}</div>` : '<p>Empty so far.</p>'}
    <div class="row-btns"><button class="btn ghost" data-a="close">Close</button></div></div>`, { close: () => 'close' });
}

function leaveGame() {
  if (!$('#overlay').hidden) return;
  overlay(`<div class="sheet"><h2>Leave this game?</h2><p>It counts as a loss for ${COLORS[S.myColor].deck}.</p>
    <div class="row-btns"><button class="btn" data-a="stay">Keep playing</button><button class="btn ghost" data-a="leave">Leave</button></div></div>`,
  { stay: () => 'stay', leave: () => 'leave' }).then((v) => {
    if (v !== 'leave') return;
    if (!S.game.over) recordResult(false);
    S.runId++; S.game = null; S.pending = null;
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

async function gameOver() {
  const g = S.game;
  const won = g.winner === 0;
  if (g.winner !== null) recordResult(won);
  await sleep(600);
  const v = await overlay(`<div class="sheet"><h2>${won ? 'You win!' : g.winner === 1 ? 'The CPU wins' : 'Draw'}</h2>
    <p>${COLORS[g.players[0].color].deck} vs ${COLORS[g.players[1].color].deck} · ${g.turn} turns · life ${g.players[0].life} to ${g.players[1].life}</p>
    <div class="row-btns"><button class="btn" data-a="again">Play again</button><button class="btn ghost" data-a="menu">Pick a different deck</button></div></div>`,
  { again: () => 'again', menu: () => 'menu' });
  if (v === 'again') return startGame(S.myColor);
  $('#table').hidden = true; $('#menu').hidden = false; S.game = null;
  renderMenu();
}

// =============== Effects ===============
async function showFx() {
  const g = S.game;
  if (!g || !g.fx.length) return;
  const fx = g.fx.splice(0);
  const box = $('#table').getBoundingClientRect();
  let wait = 0;
  for (const f of fx) {
    if (f.kind === 'cast' && f.player === 1) {
      const el = document.createElement('div');
      el.className = 'cast-show';
      el.innerHTML = `${cardFace(f.code)}<div class="cap">CPU casts ${CARDS[f.code].name}</div>`;
      $('#table').appendChild(el);
      setTimeout(() => el.remove(), 1150);
      wait = Math.max(wait, 750);
    }
    if (f.kind === 'hurt' || f.kind === 'heal') {
      const target = f.ref.t === 'player' ? $(`#av${f.ref.p}`) : document.querySelector(`[data-perm="${f.ref.id}"]`);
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
    }
    if (f.kind === 'die' || f.kind === 'bounce') {
      const src = document.querySelector(`[data-perm="${f.id}"]`);
      if (!src) continue;
      const r = src.getBoundingClientRect();
      const el = document.createElement('div');
      el.className = 'fx-ghost';
      el.style.cssText = `left:${r.left - box.left}px;top:${r.top - box.top}px;width:${r.width}px;`;
      el.innerHTML = src.querySelector('.card').outerHTML;
      $('#table').appendChild(el);
      setTimeout(() => el.remove(), 800);
      wait = Math.max(wait, 500);
    }
  }
  if (wait) await sleep(wait);
}

async function turnBanner() {
  const g = S.game;
  const el = document.createElement('div');
  el.className = 'banner-turn';
  el.style.boxShadow = `0 0 0 3px ${g.active === 0 ? 'var(--you)' : 'var(--cpu)'}`;
  el.textContent = g.active === 0 ? 'Your turn' : "CPU's turn";
  $('#table').appendChild(el);
  setTimeout(() => el.remove(), 1150);
  await sleep(g.active === 0 ? 700 : 500);
}

function renderLog() {
  const g = S.game;
  if (!g) return;
  const el = $('#log');
  el.innerHTML = g.log.map((l) => `<p class="${l.kind === 'turn' ? 'turn' : l.kind === 'big' ? 'big' : l.who !== null ? 'p' + l.who : ''}">${l.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('');
  el.scrollTop = el.scrollHeight;
}

addEventListener('resize', () => S.game && requestAnimationFrame(drawArrows));
if (/[?&]debug\b/.test(location.search)) window.TW = { S, render, CARDS };
renderMenu();
