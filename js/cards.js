export const CARDS = {};
export const COLORS = {};
export const DECKS = {};

export const KW_LABEL = {
  flying: 'Flying', reach: 'Reach', firstStrike: 'First strike', deathtouch: 'Deathtouch',
  lifelink: 'Lifelink', trample: 'Trample', haste: 'Haste', cantBlock: "Can't block",
};

const KEYWORDS = { flying: 'flying', reach: 'reach', first_strike: 'firstStrike', deathtouch: 'deathtouch', lifelink: 'lifelink', trample: 'trample', haste: 'haste', cant_block: 'cantBlock' };
const COLOR_NAMES = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };

export const site = { base: '', t: null, rules: null, cardView: null, cardHtml: null };

export function deckList(color) {
  return DECKS[color].list.slice();
}

function costOf(s) {
  const out = { generic: 0 };
  for (const m of String(s || '').matchAll(/\{(\w+)\}/g)) {
    if (/^\d+$/.test(m[1])) out.generic += +m[1];
    else out[m[1]] = (out[m[1]] || 0) + 1;
  }
  return out;
}

function phraseOf(who) {
  if (who?.type === 'who') return phraseOf(who.params.who);
  return who;
}

function objectIds(what) {
  if (!what) return [];
  if (what.list) return what.list.flatMap(objectIds);
  if (what.id === 'card_type') return [what.params.kind.id];
  return [what.id];
}

function targetSpec(who) {
  const w = phraseOf(who);
  if (!w || w.type !== 'target') return null;
  if (w.id === 'any_target') return 'any';
  const thing = w.params.thing?.params || {};
  const kinds = objectIds(thing.what);
  const filters = (thing.post?.list || []).map((f) => f.id);
  if (w.id === 'up_to' && w.params.n === 2 && kinds.join() === 'creature') return 'upToTwoCreatures';
  if (w.id !== 'target') return null;
  if (kinds.join() === 'opponent') return 'opponent';
  if (kinds.includes('player')) return 'player';
  if (kinds.join() === 'creature') return filters.includes('you_control') ? 'ownCreature' : filters.includes('you_dont_control') ? 'oppCreature' : 'creature';
  if (kinds.join() === 'card' && (thing.pre?.list || []).some((a) => a.params?.kind?.id === 'creature')) return 'graveCreature';
  return null;
}

function effectOf(effects, card) {
  const list = effects.map((e) => e.inner || e);
  const [e] = list;
  const p = e?.params || {};
  const spec = (k) => targetSpec(p[k]);
  const one = (effect, targets, extra = {}) => ({ effect, targets: targets.filter(Boolean), ...extra });
  if (list.length === 2 && e.id === 'tap' && list[1].id === 'freeze') return spec('who') && one('freeze', [spec('who')]);
  if (list.length !== 1 || !e) return null;
  switch (e.id) {
    case 'zap': return spec('to') && one('zap', [spec('to')], { n: p.n });
    case 'destroy': return spec('who') === 'creature' && one('destroy', ['creature']);
    case 'bounce': return spec('who') === 'creature' && one('bounce', ['creature']);
    case 'pump': {
      const m = /^\+(\d+)\/\+(\d+)$/.exec(p.mod || '');
      return m && spec('who') === 'creature' && one('grow', ['creature'], { pump: [+m[1], +m[2]] });
    }
    case 'draw': return one('draw', [], { n: p.n });
    case 'gain_life': return p.who?.id === 'you' && one('gain', [], { n: p.n });
    case 'drain': return spec('who') === 'opponent' && one('drain', ['opponent'], { n: p.n, gain: p.gain });
    case 'tokens': return card.tokens[0] && one('tokens', [], { n: p.n, token: card.tokens[0] });
    case 'dig_up': return spec('what') === 'graveCreature' && one('regrow', ['graveCreature']);
    case 'bite': return spec('src') === 'ownCreature' && spec('to') === 'oppCreature' && one('bite', ['ownCreature', 'oppCreature']);
    case 'fire_breath': return one('firebreath', [], { n: p.n, cost: `{${p.mana}}` });
    default: return null;
  }
}

function gameRules(card, parts) {
  const out = { kw: [], problems: [] };
  for (const k of parts.keywords) {
    if (KEYWORDS[k.id]) out.kw.push(KEYWORDS[k.id]);
    else out.problems.push(k.id);
  }
  for (const a of parts.abilities) {
    if (a.effects.some((e) => e.id === 'land_mana')) continue;
    const fx = effectOf(a.effects, card);
    if (!fx) { out.problems.push(a.line); continue; }
    if (fx.effect === 'firebreath') out.ability = { cost: costOf(fx.cost), costStr: fx.cost, effect: 'firebreath', n: fx.n, label: 'Fire Breath' };
    else if (a.trigger?.id === 'enters') out.etb = fx;
    else if (!a.trigger && !card.isLand && !card.types.includes('Creature')) Object.assign(out, fx);
    else out.problems.push(a.line);
  }
  out.problems.push(...parts.unmatched.map((u) => u.line));
  return out;
}

const getJson = (base) => async (p) => {
  const res = await fetch(new URL(p, base));
  if (!res.ok) throw new Error(`Could not load ${p} (${res.status})`);
  return res.json();
};

export async function loadCards({ base, read = getJson(base), imageSize = async () => null } = {}) {
  const [decks, catalog, snapshot, settings, book, en, symbols] = await Promise.all(
    ['data/decks.json', 'data/cards.json', 'data/scryfall.json', 'data/settings.json', 'rules/phrasebook.json', 'text/en.json', 'data/symbols.json'].map(read),
  );
  const mod = (p) => import(new URL(p, base).href);
  const [{ loadRules, reword, translator }, { gameCards }, { cardView, cardHtml, cardTitle }, { useSymbols }] = await Promise.all(
    ['src/reword.js', 'src/print.js', 'src/card.js', 'src/symbols.js'].map(mod),
  );
  useSymbols(symbols);
  const rules = loadRules(book, settings, snapshot.types);
  const t = translator(null, en);
  Object.assign(site, { base, t, rules, cardView, cardHtml });
  const cards = gameCards(catalog, snapshot);
  const wanted = new Set(decks.decks.flatMap((d) => d.cards.map((e) => e.id)));
  for (const id of [...wanted]) for (const tk of cards[id]?.tokens || []) wanted.add(tk);
  await Promise.all([...wanted].map(async (id) => {
    const card = cards[id];
    if (!card) throw new Error(`data/decks.json uses "${id}", which is not in data/cards.json`);
    const { title, subtitle } = cardTitle(card, t);
    const color = (card.colors[0] || card.producedMana[0] || card.colorIdentity[0] || '').toUpperCase();
    const size = await imageSize(card.image.url);
    const r = gameRules(card, reword(card, rules));
    const type = card.isLand ? 'land' : card.types.includes('Creature') ? 'creature' : card.types.includes('Instant') ? 'instant' : card.types.includes('Sorcery') ? 'sorcery' : card.types[0].toLowerCase();
    CARDS[id] = {
      code: id, color, name: title, real: subtitle || card.name, type, token: card.isToken,
      costStr: card.manaCost, cost: costOf(card.manaCost), mv: card.manaValue,
      p: card.power === undefined ? undefined : +card.power, t: card.toughness === undefined ? undefined : +card.toughness,
      kw: r.kw, etb: r.etb, ability: r.ability, effect: r.effect, targets: r.targets, n: r.n, gain: r.gain, pump: r.pump, tokenCode: r.token,
      problems: r.problems, art: card.image.url, card, view: cardView(card, { t, rules, artUrl: card.image.url, size }),
    };
  }));
  for (const d of decks.decks) {
    const color = d.colors[0].toUpperCase();
    const list = d.cards.flatMap((e) => Array(e.count).fill(e.id));
    const problems = [...new Set(d.cards.flatMap((e) => CARDS[e.id].problems.map((p) => `${CARDS[e.id].real}: ${p}`)))];
    const land = d.cards.map((e) => CARDS[e.id]).find((c) => c.type === 'land');
    const creatures = d.cards.map((e) => CARDS[e.id]).filter((c) => c.type === 'creature');
    const hero = creatures.sort((a, b) => b.mv - a.mv || b.p - a.p)[0]?.code || d.cards[0].id;
    DECKS[color] = { id: d.id, list, problems, hero };
    COLORS[color] = { name: COLOR_NAMES[color], land: land?.name || '', deck: t.pick(d.name), plan: t.pick(d.description) };
  }
  return { decks: DECKS, cards: CARDS };
}
