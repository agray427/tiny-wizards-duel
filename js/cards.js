// Every Tiny Wizards card. Each one plays exactly like the real Magic card
// named in `real` (the kit's promise: kids can play against real decks).
// cost: { generic, W, U, B, R, G }

export const COLORS = {
  W: { name: 'White', land: 'Plains', deck: 'Team Up', plan: 'Call lots of friends, more than anyone can block.' },
  U: { name: 'Blue', land: 'Island', deck: 'Sky Flyers', plan: 'Fly over everybody and send blockers home.' },
  B: { name: 'Black', land: 'Swamp', deck: 'Spooky Night', plan: 'Destroy their best creature, then dig yours back up.' },
  R: { name: 'Red', land: 'Mountain', deck: 'Fire & Dragons', plan: 'Zap anything in the way, then dragons breathe fire.' },
  G: { name: 'Green', land: 'Forest', deck: 'Big Beasts', plan: 'Be the biggest and stomp right through.' },
};

const c = (s) => {
  // '{2}{U}{U}' -> { generic: 2, U: 2 }
  const out = { generic: 0 };
  for (const m of s.matchAll(/\{(\w)\}/g)) {
    if (/\d/.test(m[1])) out.generic += +m[1];
    else out[m[1]] = (out[m[1]] || 0) + 1;
  }
  return out;
};

const DEFS = [
  // ---------- White ----------
  { code: 'W01', color: 'W', name: 'Shield Soldier', real: 'Elite Vanguard', copies: 4, type: 'creature', cost: '{W}', p: 2, t: 1, text: 'A brave little soldier.' },
  { code: 'W02', color: 'W', name: 'Little Hawk', real: 'Suntail Hawk', copies: 4, type: 'creature', cost: '{W}', p: 1, t: 1, kw: ['flying'], text: 'Flies.' },
  { code: 'W03', color: 'W', name: 'Call Two Helpers', real: 'Raise the Alarm', copies: 4, type: 'instant', cost: '{1}{W}', effect: 'tokens2', text: 'Make two 1/1 Helper soldiers. Any time!' },
  { code: 'W04', color: 'W', name: 'Knight and Helper', real: 'Attended Knight', copies: 4, type: 'creature', cost: '{2}{W}', p: 2, t: 2, kw: ['firstStrike'], etb: { effect: 'token1' }, text: 'Hits first. Brings a 1/1 Helper.' },
  { code: 'W05', color: 'W', name: 'Elephant Soldier', real: 'Loxodon Line Breaker', copies: 4, type: 'creature', cost: '{2}{W}', p: 3, t: 2, text: 'A big, strong soldier.' },
  { code: 'W06', color: 'W', name: 'Kind Angel', real: 'Angel of Mercy', copies: 4, type: 'creature', cost: '{4}{W}', p: 3, t: 3, kw: ['flying'], etb: { effect: 'gain3' }, text: 'Flies. Enters: you get 3 life.' },
  // ---------- Blue ----------
  { code: 'U01', color: 'U', name: 'Little Crow', real: 'Storm Crow', copies: 4, type: 'creature', cost: '{1}{U}', p: 1, t: 2, kw: ['flying'], text: 'Flies.' },
  { code: 'U02', color: 'U', name: 'Thinking Cloud', real: 'Cloudkin Seer', copies: 4, type: 'creature', cost: '{2}{U}', p: 2, t: 1, kw: ['flying'], etb: { effect: 'draw1' }, text: 'Flies. Enters: draw a card.' },
  { code: 'U03', color: 'U', name: 'Sky Drake', real: 'Wind Drake', copies: 4, type: 'creature', cost: '{2}{U}', p: 2, t: 2, kw: ['flying'], text: 'Flies.' },
  { code: 'U04', color: 'U', name: 'Send-Back Raven', real: 'Mist Raven', copies: 4, type: 'creature', cost: '{2}{U}{U}', p: 2, t: 2, kw: ['flying'], etb: { targets: ['creature'], effect: 'bounce' }, text: "Flies. Enters: send a creature back to its owner's hand." },
  { code: 'U05', color: 'U', name: 'Big Wind Spirit', real: 'Air Elemental', copies: 4, type: 'creature', cost: '{3}{U}{U}', p: 4, t: 4, kw: ['flying'], text: 'Flies.' },
  { code: 'U06', color: 'U', name: 'Go Back Home!', real: 'Unsummon', copies: 2, type: 'instant', cost: '{U}', targets: ['creature'], effect: 'bounce', text: "Send a creature back to its owner's hand. Any time!" },
  { code: 'U07', color: 'U', name: 'Freeze Two', real: 'Frost Breath', copies: 2, type: 'instant', cost: '{2}{U}', targets: ['upToTwoCreatures'], effect: 'freeze', text: 'Turn up to two creatures sideways. They stay frozen through their next wake-up.' },
  // ---------- Black ----------
  { code: 'B01', color: 'B', name: 'Poison Rat', real: 'Typhoid Rats', copies: 2, type: 'creature', cost: '{B}', p: 1, t: 1, kw: ['deathtouch'], text: 'Its damage destroys any creature.' },
  { code: 'B02', color: 'B', name: 'Little Vampire', real: 'Child of Night', copies: 4, type: 'creature', cost: '{1}{B}', p: 2, t: 1, kw: ['lifelink'], text: 'When it deals damage, you get that much life.' },
  { code: 'B03', color: 'B', name: 'Flying Vampire', real: 'Vampire Interloper', copies: 4, type: 'creature', cost: '{1}{B}', p: 2, t: 1, kw: ['flying', 'cantBlock'], text: 'Flies. Never blocks.' },
  { code: 'B04', color: 'B', name: 'Zombie', real: 'Walking Corpse', copies: 4, type: 'creature', cost: '{1}{B}', p: 2, t: 2, text: 'A shuffling zombie.' },
  { code: 'B05', color: 'B', name: 'Destroy!', real: 'Murder', copies: 4, type: 'instant', cost: '{1}{B}{B}', targets: ['creature'], effect: 'destroy', text: 'Destroy any creature. Any time!' },
  { code: 'B06', color: 'B', name: 'Grave Digger', real: 'Gravedigger', copies: 4, type: 'creature', cost: '{3}{B}', p: 2, t: 2, etb: { targets: ['graveCreature'], effect: 'regrow' }, text: 'Enters: you may take a creature from your graveyard into your hand.' },
  { code: 'B07', color: 'B', name: 'Vampire King', real: 'Vampire Sovereign', copies: 2, type: 'creature', cost: '{3}{B}{B}', p: 3, t: 4, kw: ['flying'], etb: { targets: ['opponent'], effect: 'drain3' }, text: 'Flies. Enters: an opponent loses 3 life and you get 3.' },
  // ---------- Red ----------
  { code: 'R01', color: 'R', name: 'Little Zap', real: 'Shock', copies: 4, type: 'instant', cost: '{R}', targets: ['any'], effect: 'zap2', text: 'Zap a creature or player for 2. Any time!' },
  { code: 'R02', color: 'R', name: 'Fire Lizard', real: 'Viashino Pyromancer', copies: 4, type: 'creature', cost: '{1}{R}', p: 2, t: 1, etb: { targets: ['player'], effect: 'zap2' }, text: 'Enters: zap a player for 2.' },
  { code: 'R03', color: 'R', name: 'Big Zap!', real: 'Lightning Strike', copies: 4, type: 'instant', cost: '{1}{R}', targets: ['any'], effect: 'zap3', text: 'Zap a creature or player for 3. Any time!' },
  { code: 'R04', color: 'R', name: 'Hill Giant', real: 'Hill Giant', copies: 2, type: 'creature', cost: '{3}{R}', p: 3, t: 3, text: 'A big, grumpy giant.' },
  { code: 'R05', color: 'R', name: 'Baby Dragon', real: 'Furnace Whelp', copies: 4, type: 'creature', cost: '{2}{R}{R}', p: 2, t: 2, kw: ['flying'], ability: { cost: '{R}', effect: 'firebreath', label: 'Fire Breath: +1 power' }, text: 'Flies. Pay 1 red: +1 power this turn. You can repeat this!' },
  { code: 'R06', color: 'R', name: 'Thunder Giant', real: 'Thundering Giant', copies: 2, type: 'creature', cost: '{3}{R}{R}', p: 4, t: 3, kw: ['haste'], text: 'Can attack right away.' },
  { code: 'R07', color: 'R', name: 'Big Fire Dragon', real: 'Shivan Dragon', copies: 4, type: 'creature', cost: '{4}{R}{R}', p: 5, t: 5, kw: ['flying'], ability: { cost: '{R}', effect: 'firebreath', label: 'Fire Breath: +1 power' }, text: 'Flies. Pay 1 red: +1 power this turn. You can repeat this!' },
  // ---------- Green ----------
  { code: 'G01', color: 'G', name: 'Grow Big!', real: 'Giant Growth', copies: 4, type: 'instant', cost: '{G}', targets: ['creature'], effect: 'grow3', text: 'A creature gets +3/+3 until end of turn. Any time!' },
  { code: 'G02', color: 'G', name: 'Bite!', real: 'Rabid Bite', copies: 2, type: 'sorcery', cost: '{1}{G}', targets: ['ownCreature', 'oppCreature'], effect: 'bite', text: "Your creature bites another player's creature: damage equal to its power. Your turn only." },
  { code: 'G03', color: 'G', name: 'Stomping Beast', real: "Garruk's Companion", copies: 4, type: 'creature', cost: '{G}{G}', p: 3, t: 2, kw: ['trample'], text: 'Extra damage past a blocker hits the player.' },
  { code: 'G04', color: 'G', name: 'Centaur', real: 'Centaur Courser', copies: 4, type: 'creature', cost: '{2}{G}', p: 3, t: 3, text: 'A fast, strong centaur.' },
  { code: 'G05', color: 'G', name: 'Armored Beast', real: 'Leatherback Baloth', copies: 4, type: 'creature', cost: '{G}{G}{G}', p: 4, t: 5, text: 'A huge beast with armor on its back.' },
  { code: 'G06', color: 'G', name: 'Giant Spider', real: 'Giant Spider', copies: 4, type: 'creature', cost: '{3}{G}', p: 2, t: 4, kw: ['reach'], text: 'Can block flyers.' },
  { code: 'G07', color: 'G', name: 'Huge Dinosaur', real: 'Colossal Dreadmaw', copies: 2, type: 'creature', cost: '{4}{G}{G}', p: 6, t: 6, kw: ['trample'], text: 'Extra damage past a blocker hits the player.' },
  // ---------- Token and lands ----------
  { code: 'WT', color: 'W', name: 'Helper', real: 'Soldier token', type: 'creature', token: true, cost: '', p: 1, t: 1, text: 'A 1/1 Helper soldier.' },
  ...Object.entries(COLORS).map(([k, v]) => ({ code: 'L_' + k, color: k, name: v.land, real: v.land, copies: 16, type: 'land', cost: '', text: `Tap: add one ${v.name.toLowerCase()} mana.` })),
];

export const CARDS = {};
for (const d of DEFS) {
  d.kw = d.kw || [];
  d.costStr = d.cost;
  d.cost = c(d.cost);
  d.mv = Object.values(d.cost).reduce((a, b) => a + b, 0);
  if (d.ability) { d.ability.costStr = d.ability.cost; d.ability.cost = c(d.ability.cost); }
  d.img = `cards/${d.code}.jpg`;
  CARDS[d.code] = d;
}

// A deck is every card of one colour (24 spells) plus 16 of its basic land: 40 cards.
export function deckList(color) {
  const list = [];
  for (const d of DEFS) {
    if (d.color !== color || d.token) continue;
    for (let i = 0; i < d.copies; i++) list.push(d.code);
  }
  return list;
}

export const KW_LABEL = {
  flying: 'Flying', reach: 'Reach', firstStrike: 'First strike', deathtouch: 'Deathtouch',
  lifelink: 'Lifelink', trample: 'Trample', haste: 'Haste', cantBlock: "Can't block",
};
