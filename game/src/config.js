// Emberfall Tactics — static design data: board geometry, terrain rules, unit
// classes and the two campaign maps. Everything the rules and the renderer
// need to agree on lives here, so balancing is a one-file edit.

export const VIEW = { w: 1280, h: 800 };
export const BOARD = { cols: 10, rows: 8, tile: 76, x: 24, y: 96 };
export const PANEL = { x: 808, y: 96, w: 448, h: 608 };

// Terrain keyed by the single letters used in the map rows below.
//   moveCost  movement points to enter (Infinity = impassable)
//   cover     hit-chance penalty for anyone shooting at a unit standing here
//   defense   flat damage soaked by a unit standing here
//   rangeUp   extra attack range granted to ranged units standing here
//   heal      hit points restored at the start of the unit's own turn
export const TERRAIN = {
  '.': { id: 'plain',   name: 'Meadow',  moveCost: 1,        cover: 0,  defense: 0, rangeUp: 0, heal: 0 },
  'F': { id: 'forest',  name: 'Forest',  moveCost: 2,        cover: 30, defense: 2, rangeUp: 0, heal: 0 },
  'H': { id: 'hill',    name: 'Hill',    moveCost: 2,        cover: 10, defense: 1, rangeUp: 1, heal: 0 },
  '~': { id: 'river',   name: 'River',   moveCost: Infinity, cover: 0,  defense: 0, rangeUp: 0, heal: 0 },
  '=': { id: 'bridge',  name: 'Bridge',  moveCost: 1,        cover: 0,  defense: 0, rangeUp: 0, heal: 0 },
  'V': { id: 'village', name: 'Village', moveCost: 1,        cover: 15, defense: 1, rangeUp: 0, heal: 5 },
  'M': { id: 'peak',    name: 'Peak',    moveCost: Infinity, cover: 0,  defense: 0, rangeUp: 0, heal: 0 },
  'R': { id: 'ruin',    name: 'Ruins',   moveCost: 2,        cover: 25, defense: 2, rangeUp: 0, heal: 0 },
};

export const TERRAIN_HELP = {
  plain: 'Open ground. No bonuses.',
  forest: 'Cover: attackers suffer -30% to hit, +2 defence. Costs 2 to enter.',
  hill: 'High ground: +1 range for bows and spells, +1 defence. Costs 2 to enter.',
  river: 'Impassable. Cross at the bridge.',
  bridge: 'A plank bridge over the river.',
  village: 'Shelter: heals 5 HP at the start of your turn, +1 defence.',
  peak: 'Impassable rock.',
  ruin: 'Broken walls: -25% to be hit, +2 defence. Costs 2 to enter.',
};

// Unit classes. range is [min, max] in Manhattan tiles; a hill extends max
// for classes with ranged: true. splash > 0 means the attack also singes
// every enemy beside the target tile for half damage (the mage).
export const CLASSES = {
  knight:   { title: 'Knight',    hp: 42, atk: 13, def: 5, move: 4, range: [1, 1], spd: 6,  ranged: false,
              blurb: 'Armoured anchor. Holds the bridge, shrugs off blows.' },
  archer:   { title: 'Archer',    hp: 28, atk: 11, def: 2, move: 5, range: [2, 3], spd: 9,  ranged: true,
              blurb: 'Longbow, range 2-3. Deadly from a hill, fragile up close.' },
  mage:     { title: 'Pyromancer', hp: 26, atk: 15, def: 1, move: 4, range: [1, 2], spd: 7, ranged: true, splash: 0.5,
              blurb: 'Ember magic. Her fireball splashes onto neighbours.' },
  cleric:   { title: 'Cleric',    hp: 30, atk: 8,  def: 3, move: 5, range: [1, 2], spd: 8,  ranged: true, heal: 14,
              blurb: 'Mends allies for 14 HP at range 2. Keep him standing.' },
  raider:   { title: 'Raider',    hp: 24, atk: 9, def: 3, move: 5, range: [1, 1], spd: 7,  ranged: false,
              blurb: 'Fast ember-cult blade.' },
  brute:    { title: 'Brute',     hp: 38, atk: 11, def: 4, move: 3, range: [1, 1], spd: 4,  ranged: false,
              blurb: 'Slow, huge, hits like a falling gate.' },
  skirmisher: { title: 'Skirmisher', hp: 20, atk: 8, def: 2, move: 5, range: [2, 3], spd: 8, ranged: true,
              blurb: 'Cult bowman. Picks at your back line.' },
  hexer:    { title: 'Hexer',     hp: 19, atk: 10, def: 1, move: 4, range: [1, 2], spd: 7,  ranged: true, splash: 0.5,
              blurb: 'Throws cinder hexes that splash.' },
  warden:   { title: 'Ash Warden', hp: 44, atk: 12, def: 5, move: 4, range: [1, 2], spd: 6, ranged: true,
              blurb: 'The host\'s champion. Bring everyone.' },
};

// The four heroes, in roster order. Colours drive cloaks, rings and portraits.
export const HEROES = [
  { cls: 'knight', name: 'Bram',  color: '#3f7fbf', trim: '#cfe6ff', skin: '#e8b48c', hair: '#5a3a22' },
  { cls: 'archer', name: 'Sylvi', color: '#3f9e5f', trim: '#d8f3c8', skin: '#f0c49c', hair: '#2e5d3a' },
  { cls: 'mage',   name: 'Odile', color: '#b04a8a', trim: '#ffd9ec', skin: '#eec39f', hair: '#7a2d5a' },
  { cls: 'cleric', name: 'Tomas', color: '#d9a441', trim: '#fff3cf', skin: '#c98d5f', hair: '#3a2a1a' },
];

const ENEMY_LOOK = {
  raider:     { color: '#8a4a2b', trim: '#e8c39a', skin: '#d9a06b', hair: '#2b1a10' },
  brute:      { color: '#6e3b2e', trim: '#d9a06b', skin: '#c98d5f', hair: '#1c120c' },
  skirmisher: { color: '#7a5a2e', trim: '#f0d9a8', skin: '#e0aa76', hair: '#40301c' },
  hexer:      { color: '#5a3a7a', trim: '#d9c8ff', skin: '#e8b48c', hair: '#241436' },
  warden:     { color: '#3a3f4a', trim: '#ff9a4d', skin: '#d9a06b', hair: '#101216' },
};

function foe(cls, name, x, y) {
  return { cls, name, x, y, ...ENEMY_LOOK[cls] };
}

// Two maps make a short campaign: clear Ember Ford, then storm the Ashen
// Keep yard. Rows are BOARD.rows strings of BOARD.cols terrain letters.
export const MAPS = [
  {
    id: 'ember-ford',
    name: 'Map 1 — Ember Ford',
    objective: 'Defeat the ember host holding the ford.',
    rows: [
      'F...~~..F.',
      '.F.H~~.H..',
      '....~~....',
      '..F.==.F..',
      '.V..~~..V.',
      '....~~.R..',
      '.H..~~..F.',
      'F...~~...F',
    ],
    heroes: [[1, 3], [0, 2], [0, 5], [1, 5]],
    foes: [
      foe('raider', 'Karg', 7, 3),
      foe('skirmisher', 'Vess', 8, 2),
      foe('brute', 'Hulda', 7, 5),
      foe('hexer', 'Morvain', 9, 4),
      foe('raider', 'Pell', 6, 6),
      foe('skirmisher', 'Ilsa', 9, 1),
    ],
  },
  {
    id: 'ashen-keep',
    name: 'Map 2 — The Ashen Keep',
    objective: 'Break the Ash Warden and his guard.',
    rows: [
      'M..R....RM',
      '.F......F.',
      '...HHH....',
      '.V..FF..V.',
      '....FF....',
      '.R......R.',
      '..F....F..',
      '....VV....',
    ],
    heroes: [[4, 7], [3, 7], [6, 7], [5, 6]],
    foes: [
      foe('warden', 'Ash Warden', 5, 1),
      foe('brute', 'Ghor', 3, 2),
      foe('hexer', 'Morvain', 5, 0),
      foe('skirmisher', 'Vess', 1, 1),
      foe('skirmisher', 'Ilsa', 8, 1),
      foe('raider', 'Karg', 2, 4),
    ],
  },
];

export const COMBAT = {
  baseHit: 88,        // percent before cover / high-ground modifiers
  hillHitBonus: 12,   // attacker standing on a hill
  critChance: 12,     // percent
  critMultiplier: 1.6,
  counterScale: 0.45, // defender's counterattack damage fraction
  minDamage: 1,
};
