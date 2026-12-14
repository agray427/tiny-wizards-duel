import { CARDS, KW_LABEL, site } from './cards.js';

export const KW_ICON = { flying: 'flying', reach: 'reach', firstStrike: 'first-strike', deathtouch: 'deathtouch', lifelink: 'lifelink', trample: 'trample', haste: 'haste', cantBlock: 'cant-block' };
const COLOR_KEY = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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

export const artStyle = (code) => {
  const [x, y] = CARDS[code].card.art.focus;
  return `background-image:url('${esc(CARDS[code].art)}');background-position:${x}% ${y}%`;
};
const siteIcon = (n) => new URL(`src/icons/${n}.svg`, site.base).href;

export function cardFace(code, opts = {}) {
  const d = CARDS[code];
  if (opts.bare) return `<div class="card face bare c-${COLOR_KEY[d.color]}" data-code="${code}"><div class="art" style="${artStyle(code)}"></div></div>`;
  return `<div class="card face" data-code="${code}">${site.cardHtml(d.view, { iconUrl: siteIcon })}</div>`;
}

export function ptDiscs(p, t, cls = '') {
  return `<div class="pt"><span class="pw ${cls.split(' ')[0] || ''}"><i style="${iconStyle('power')}"></i><b>${p}</b></span><span class="tg ${cls.split(' ')[1] || ''}"><i style="${iconStyle('toughness')}"></i><b>${t}</b></span></div>`;
}

export function cardMini(code, state = {}) {
  const d = CARDS[code];
  const col = COLOR_KEY[d.color];
  const kws = d.kw.map((k) => `<i class="kw" title="${KW_LABEL[k]}"><i style="${iconStyle(KW_ICON[k])}"></i></i>`).join('')
    + (d.ability ? `<i class="kw" title="${esc(d.ability.label)}"><i style="${iconStyle('fire-breath')}"></i></i>` : '');
  const pc = state.p > d.p ? 'up' : state.p < d.p ? 'down' : '';
  const tc = state.t > d.t ? 'up' : state.t < d.t ? 'down' : '';
  return `<div class="card mini c-${col}" data-code="${code}">
    <div class="art" style="${artStyle(code)}"></div><div class="edge"></div>
    <div class="mname">${esc(d.name)}</div>
    <div class="kws">${kws}</div>
    ${d.type === 'creature' ? ptDiscs(state.p ?? d.p, state.t ?? d.t, `${pc} ${tc}`) : ''}
  </div>`;
}

export function cardBack() { return '<div class="card back"><i class="o-w"></i><i class="o-u"></i><i class="o-b"></i><i class="o-r"></i><i class="o-g"></i></div>'; }
