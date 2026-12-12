// Builds Tiny Wizards cards in HTML from the textless art + the card text,
// so they stay sharp at any size. Layout follows the printed frame
// (build_cards.py in the art kit): glass title banner, real-name ribbon,
// cost gem with colour pips, icon rows, orange/blue power-toughness discs.
// All sizes are in cqw (percent of the card's width).
import { CARDS, COLORS, KW_LABEL } from './cards.js';

export const ICONS = {
  W02: 'Flying', W03: 'Helper', W04: 'First Strike; Helper', W06: 'Flying; Heal',
  U01: 'Flying', U02: 'Flying; Draw', U03: 'Flying', U04: 'Flying; Go Home', U05: 'Flying', U06: 'Go Home', U07: 'Freeze',
  B01: 'Deathtouch', B02: 'Lifelink', B03: "Flying; Can't Block", B05: 'Destroy', B06: 'Bring Back', B07: 'Flying; Drain',
  R01: 'Zap', R02: 'Zap', R03: 'Zap', R05: 'Flying; Fire Breath', R06: 'Haste', R07: 'Flying; Fire Breath',
  G01: 'Grow', G02: 'Bite', G03: 'Trample', G06: 'Reach', G07: 'Trample',
};
export const ICON_FILE = {
  Flying: 'flying', Reach: 'reach', 'First Strike': 'first-strike', Deathtouch: 'deathtouch', Lifelink: 'lifelink',
  Trample: 'trample', Haste: 'haste', "Can't Block": 'cant-block', 'Fire Breath': 'fire-breath', Helper: 'helper',
  Heal: 'heal', Draw: 'draw', 'Go Home': 'go-home', Freeze: 'freeze', Destroy: 'destroy', 'Bring Back': 'bring-back',
  Drain: 'drain', Zap: 'zap', Grow: 'grow', Bite: 'bite',
};
export const KW_ICON = { flying: 'flying', reach: 'reach', firstStrike: 'first-strike', deathtouch: 'deathtouch', lifelink: 'lifelink', trample: 'trample', haste: 'haste', cantBlock: 'cant-block' };
const TIMING = { 'Any time!': 'instant', 'Your turn only.': 'sorcery' };
const COLOR_KEY = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// A few symbols the kit doesn't have, drawn to sit beside its icons.
const svgUrl = (body) => 'url(data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29') + ')';
export const CUSTOM_ICONS = {
  moon: svgUrl('<path d="M58 6a44 44 0 1 0 36 68A36 36 0 1 1 58 6z"/><circle cx="80" cy="22" r="6"/><circle cx="90" cy="44" r="4"/>'),
  check: svgUrl('<path d="M14 54l24 24 48-52" fill="none" stroke="#000" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>'),
  cross: svgUrl('<path d="M24 24l52 52M76 24L24 76" stroke="#000" stroke-width="16" stroke-linecap="round"/>'),
  heart: svgUrl('<path d="M50 92C16 66 3 50 3 30A23 23 0 0 1 50 19a23 23 0 0 1 47 11c0 20-13 36-47 62z"/>'),
  sound: svgUrl('<path d="M8 36h18l26-22v72L26 64H8z"/><path d="M64 32a24 24 0 0 1 0 36M76 18a42 42 0 0 1 0 64" fill="none" stroke="#000" stroke-width="9" stroke-linecap="round"/>'),
  mute: svgUrl('<path d="M8 36h18l26-22v72L26 64H8z"/><path d="M66 36l26 28M92 36L66 64" stroke="#000" stroke-width="10" stroke-linecap="round"/>'),
  play: svgUrl('<path d="M30 14l56 36-56 36z" stroke="#000" stroke-width="10" stroke-linejoin="round"/>'),
  home: svgUrl('<path d="M50 10L6 48h13v42h24V66h14v24h24V48h13z"/>'),
  scroll: svgUrl('<rect x="18" y="10" width="64" height="80" rx="10"/><path d="M32 32h36M32 50h36M32 68h24" stroke="#fff" stroke-width="8" stroke-linecap="round"/>'),
  undo: svgUrl('<path d="M36 30h30a24 24 0 0 1 0 48H40" fill="none" stroke="#000" stroke-width="13" stroke-linecap="round"/><path d="M42 8L12 30l30 22z"/>'),
  question: svgUrl('<path d="M32 34a18 18 0 1 1 26 16c-6 3-8 7-8 13v4" fill="none" stroke="#000" stroke-width="13" stroke-linecap="round"/><circle cx="50" cy="86" r="8"/>'),
  again: svgUrl('<path d="M50 14a36 36 0 1 0 34 24" fill="none" stroke="#000" stroke-width="13" stroke-linecap="round"/><path d="M50 0l22 16-22 16z"/>'),
};
export const iconStyle = (name) => `--icon:${CUSTOM_ICONS[name] || `url(icons/${name}.svg)`}`;

function rows(d) {
  const sents = (d.text.match(/[^.!?]+[.!?]+\)?/g) || [d.text]).map((s) => s.trim()).filter(Boolean);
  const icons = (ICONS[d.code] || '').split(';').map((s) => s.trim()).filter(Boolean);
  let ii = 0;
  return sents.map((s) => {
    if (TIMING[s]) return { icon: TIMING[s], text: s, bold: s.length, timing: true };
    let icon = null;
    if (ii < icons.length) icon = ICON_FILE[icons[ii++]];
    let bold = 0;
    if (icon && s.split(' ').length <= 4) bold = s.length;
    else if (s.includes(':') && s.indexOf(':') < 22) bold = s.indexOf(':') + 1;
    return { icon, text: s, bold };
  });
}

function pips(d) {
  const out = [];
  for (const k of ['W', 'U', 'B', 'R', 'G']) for (let i = 0; i < (d.cost[k] || 0); i++) out.push(k);
  return out;
}

// Full card face (hand, zoom, menus).
export function cardFace(code, opts = {}) {
  const d = CARDS[code];
  const col = COLOR_KEY[d.color];
  if (d.type === 'land') {
    return `<div class="card face land c-${col}" data-code="${code}">
      <div class="art" style="background-image:url(art/${code}.jpg)"></div><div class="edge"></div>
      <div class="plate"><i class="orb pip-${d.color}"></i><div><b>${esc(d.name)}</b><small>Basic Land · tap for 1 ${COLORS[d.color].name.toLowerCase()}</small></div></div>
    </div>`;
  }
  const rs = rows(d);
  const hasIcons = rs.some((r) => r.icon);
  const len = d.text.length;
  const top = len <= 48 ? 61 : len <= 78 ? 59 : 56.5;              // mm from the top, like the print layout
  const fs = len <= 48 ? 5.9 : len <= 78 ? 5.5 : 5.2;
  const panelH = (85.4 - top) * (100 / 63);                          // cqw
  const creature = d.type === 'creature';
  if (opts.bare) {
    return `<div class="card face c-${col}" data-code="${code}"><div class="art" style="background-image:url(art/${code}.jpg)"></div><div class="edge"></div></div>`;
  }
  const nameSize = Math.min(9.8, 76 / (d.name.length * 0.56));
  const realSize = Math.min(4.1, 58 / (d.real.length * 0.48));
  const body = rs.map((r) => {
    const t = r.bold ? `<b>${esc(r.text.slice(0, r.bold))}</b>${esc(r.text.slice(r.bold))}` : esc(r.text);
    if (!hasIcons) return `<p class="flavor">${t}</p>`;
    const ic = r.icon ? `<i class="ic${r.timing ? ' timing' : ''}"><i style="${iconStyle(r.icon)}"></i></i>` : '';
    return `<p class="row">${ic}${t}</p>`;
  }).join('');
  const ptGap = creature ? `<span class="ptgap1" style="height:${(panelH - 3.6 - 21.5).toFixed(1)}cqw"></span><span class="ptgap2"></span>` : '';
  return `<div class="card face c-${col}${d.token ? ' token' : ''}" data-code="${code}">
    <div class="art" style="background-image:url(art/${code}.jpg)"></div><div class="edge"></div>
    <div class="banner"><span style="font-size:${nameSize.toFixed(2)}cqw">${esc(d.name)}</span></div>
    <div class="ribbon"><span style="font-size:${realSize.toFixed(2)}cqw">${esc(d.real)}</span></div>
    ${d.token ? '' : `<div class="gem"><span>${d.mv}</span></div><div class="pips">${pips(d).map((k) => `<i class="pip-${k}"></i>`).join('')}</div>`}
    <div class="panel" style="height:${panelH.toFixed(1)}cqw;font-size:${fs}cqw">${ptGap}${body}</div>
    ${creature ? ptDiscs(d.p, d.t) : ''}
  </div>`;
}

export function ptDiscs(p, t, cls = '') {
  return `<div class="pt"><span class="pw ${cls.split(' ')[0] || ''}"><i style="${iconStyle('power')}"></i><b>${p}</b></span><span class="tg ${cls.split(' ')[1] || ''}"><i style="${iconStyle('toughness')}"></i><b>${t}</b></span></div>`;
}

// Small battlefield version: art, name, keyword icons and live power/toughness.
export function cardMini(code, state = {}) {
  const d = CARDS[code];
  const col = COLOR_KEY[d.color];
  const kws = d.kw.map((k) => `<i class="kw" title="${KW_LABEL[k]}"><i style="${iconStyle(KW_ICON[k])}"></i></i>`).join('')
    + (d.ability ? `<i class="kw" title="Fire Breath"><i style="${iconStyle('fire-breath')}"></i></i>` : '');
  const pc = state.p > d.p ? 'up' : state.p < d.p ? 'down' : '';
  const tc = state.t > d.t ? 'up' : state.t < d.t ? 'down' : '';
  return `<div class="card mini c-${col}" data-code="${code}">
    <div class="art" style="background-image:url(art/${code}.jpg)"></div><div class="edge"></div>
    <div class="mname">${esc(d.name)}</div>
    <div class="kws">${kws}</div>
    ${d.type === 'creature' ? ptDiscs(state.p ?? d.p, state.t ?? d.t, `${pc} ${tc}`) : ''}
  </div>`;
}

export function cardBack() { return '<div class="card back"><div class="art" style="background-image:url(art/back.jpg)"></div></div>'; }
