// Производные характеристики тела: работоспособность зон, скорость и сила удара.
import { WEAPONS, PARTS } from './config.js';
import { clamp, lerp } from './utils.js';
import { getWeapon } from './state.js';
import { getWeightSpeedFactor } from './items.js';
import { t } from './i18n.js';

export function getTotalBleed(unit) {
  return PARTS.reduce(function sum(total, part) { return total + (unit.parts[part].bleed || 0); }, 0);
}

export function isPartUsable(unit, part) {
  const info = unit.parts[part];
  return !!info && info.hp > 0 && !info.severed && !info.fractured;
}

export function isArmUsable(unit, part) {
  return isPartUsable(unit, part);
}

export function isLegUsable(unit, part) {
  return isPartUsable(unit, part);
}

export function getUsableLegs(unit) {
  let count = 0;
  if (isLegUsable(unit, 'lleg')) count += 1;
  if (isLegUsable(unit, 'rleg')) count += 1;
  return count;
}

export function getUsableArms(unit) {
  let count = 0;
  if (isArmUsable(unit, 'larm')) count += 1;
  if (isArmUsable(unit, 'rarm')) count += 1;
  return count;
}

export function getMoveSpeedFactor(unit) {
  const legs = getUsableLegs(unit);
  let factor = legs >= 2 ? 1 : legs === 1 ? 0.52 : 0.24;
  if (unit.blood < 35) factor *= lerp(0.7, 1, clamp(unit.blood, 0, 35) / 35);
  if (unit.hunger < 25) factor *= lerp(0.78, 1, clamp(unit.hunger, 0, 25) / 25);
  factor *= getWeightSpeedFactor(unit);
  return factor;
}

export function getMoveSpeed(unit) {
  return unit.baseSpeed * getMoveSpeedFactor(unit);
}

export function getAttackProfile(unit) {
  const rarmOk = isArmUsable(unit, 'rarm');
  const larmOk = isArmUsable(unit, 'larm');
  const arms = (rarmOk ? 1 : 0) + (larmOk ? 1 : 0);
  const weapon = rarmOk && unit.weapon ? getWeapon(unit) : WEAPONS.fists;
  let damageMult = 1;
  let cooldownMult = 1;
  if (!rarmOk) {
    if (arms === 0) return { weapon: WEAPONS.fists, damageMult: 0, cooldownMult: 1, reach: 0, hitMod: -1, canAttack: false };
    damageMult *= 0.58;
    cooldownMult *= 1.18;
  } else if (!larmOk) {
    damageMult *= 0.74;
    cooldownMult *= 1.12;
  }
  if (getUsableLegs(unit) === 0) {
    damageMult *= 0.74;
    cooldownMult *= 1.2;
  }
  if (unit.blood < 38) {
    const weak = clamp(unit.blood, 0, 38) / 38;
    damageMult *= lerp(0.68, 1, weak);
    cooldownMult *= lerp(1.28, 1, weak);
  }
  if (unit.hunger < 22) {
    const fed = clamp(unit.hunger, 0, 22) / 22;
    damageMult *= lerp(0.76, 1, fed);
    cooldownMult *= lerp(1.18, 1, fed);
  }
  return {
    weapon: weapon,
    damageMult: damageMult,
    cooldownMult: cooldownMult,
    reach: weapon.reach + unit.radius,
    hitMod: (rarmOk ? 0 : -0.08) + (larmOk ? 0 : -0.06),
    canAttack: true
  };
}

export function getAverageBodyCondition(unit) {
  let sum = 0;
  let weight = 0;
  PARTS.forEach(function addPart(part) {
    const info = unit.parts[part];
    const partWeight = part === 'torso' ? 2.4 : part === 'head' ? 1.8 : 1;
    sum += info.severed ? 0 : clamp(info.hp / info.max, 0, 1) * partWeight;
    weight += partWeight;
  });
  return clamp(sum / weight, 0, 1);
}

export function isTargetable(unit) {
  return !!unit && unit.state === 'active' && !unit.sheltering;
}

export function isDowned(unit) {
  return unit.state === 'coma' || unit.state === 'dead';
}

export function getStatusKey(unit) {
  if (unit.state === 'dead') return 'status.dead';
  if (unit.state === 'coma') return 'status.coma';
  if (unit.sheltering) return 'status.shelter';
  if (unit.order && unit.order.type === 'build') return 'status.build';
  if (unit.order && unit.order.type === 'attack') return 'status.fight';
  if (unit.order && unit.order.type === 'loot') return 'status.loot';
  if (unit.order && unit.order.type === 'rescue') return 'status.rescue';
  if (unit.moving) return 'status.move';
  return 'status.active';
}

export function getStatusLabel(unit) {
  return t(getStatusKey(unit));
}

