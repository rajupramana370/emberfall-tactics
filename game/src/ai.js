// Emberfall Tactics — enemy decision making. For the acting foe we score
// every reachable tile: expected damage against the best target from that
// tile (kills and splash victims count extra), plus terrain safety, minus
// the counterattack and next-round danger of standing there. If nobody is
// in reach, the foe advances on the nearest hero, preferring cover.

import { CLASSES, COMBAT } from './config.js';
import {
  damagePreview, hitChance, livingHeroes, manhattan, reachableTiles, terrainAt,
} from './state.js';

function rangeFrom(state, unit, x, y) {
  const c = CLASSES[unit.cls];
  const bonus = c.ranged ? terrainAt(state, x, y).rangeUp : 0;
  return [c.range[0], c.range[1] + bonus];
}

function canHitFrom(state, unit, x, y, target) {
  const [min, max] = rangeFrom(state, unit, x, y);
  const d = manhattan(x, y, target.x, target.y);
  return d >= min && d <= max;
}

// How much pain the heroes could return to a foe standing on (x, y).
function dangerAt(state, unit, x, y) {
  let danger = 0;
  for (const hero of livingHeroes(state)) {
    const reach = CLASSES[hero.cls].move + CLASSES[hero.cls].range[1];
    if (manhattan(x, y, hero.x, hero.y) <= reach) {
      danger += Math.max(0, CLASSES[hero.cls].atk - CLASSES[unit.cls].def) * 0.35;
    }
  }
  return danger;
}

function scoreAttack(state, unit, x, y, target) {
  const ghost = { ...unit, x, y };
  const expected = damagePreview(state, ghost, target) * (hitChance(state, ghost, target) / 100);
  let score = expected * 2;
  if (expected >= target.hp) score += 30; // secure the kill
  if (target.cls === 'cleric') score += 6; // silence the healer first
  if (target.cls === 'mage') score += 4;
  score += (1 - target.hp / target.maxHp) * 8; // finish the wounded
  if (CLASSES[unit.cls].splash) {
    for (const hero of livingHeroes(state)) {
      if (hero.id !== target.id && manhattan(hero.x, hero.y, target.x, target.y) === 1) score += 7;
    }
  }
  // Eating a counterattack is worth it for a kill, not for a scratch.
  if (canHitFrom(state, target, target.x, target.y, ghost)) {
    score -= damagePreview(state, target, ghost, COMBAT.counterScale) * 0.8;
  }
  return score;
}

// Returns { path, targetId } — path includes the start tile; targetId is
// null when the foe can only advance this turn.
export function planEnemyTurn(state, unit) {
  const heroes = livingHeroes(state);
  const tiles = [...reachableTiles(state, unit).values()];
  let best = null;

  for (const tile of tiles) {
    const ground = terrainAt(state, tile.x, tile.y);
    const safety = ground.cover * 0.06 + ground.defense * 1.2 - dangerAt(state, unit, tile.x, tile.y) * 0.4;
    for (const hero of heroes) {
      if (!canHitFrom(state, unit, tile.x, tile.y, hero)) continue;
      const score = scoreAttack(state, unit, tile.x, tile.y, hero) + safety - tile.cost * 0.15;
      if (!best || score > best.score) best = { score, path: tile.path, targetId: hero.id };
    }
  }
  if (best) return best;

  // Nobody in reach: close the distance, hugging cover on the way.
  let advance = null;
  for (const tile of tiles) {
    const nearest = Math.min(...heroes.map((h) => manhattan(tile.x, tile.y, h.x, h.y)));
    const ground = terrainAt(state, tile.x, tile.y);
    const score = -nearest * 3 + ground.cover * 0.05 + ground.defense - dangerAt(state, unit, tile.x, tile.y) * 0.25;
    if (!advance || score > advance.score) advance = { score, path: tile.path, targetId: null };
  }
  return advance;
}
