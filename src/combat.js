// Жестокая боевая модель: шесть зон тела, кровь, кома, переломы и отрубание конечностей.
import { S, findUnit, nextIdValue, getArmor } from './state.js';
import { WEAPONS, PARTS, PART_INFO, LIMB_PARTS, COMA_DURATION, WORLD } from './config.js';
import { rnd, clamp, distance } from './utils.js';
import { t } from './i18n.js';
import { pushLog, showToast, addFloater, spawnBloodBurst, spawnSparks, spawnDustPuff } from './fx.js';
import { getCarryWeight, dropCarriedCorpse, closeLoot } from './items.js';
import { getTotalBleed, isArmUsable, getUsableLegs, getUsableArms, isPartUsable, getAttackProfile, isTargetable } from './body.js';
import { alertSquad, handleBanditCasualty, checkSquadCollapse } from './squads.js';
import { addContainer, stainBlood } from './world.js';
import { getSkillRank, grantXP } from './progression.js';

function unitName(unit) {
  return t(unit.nameKey);
}

function partName(part) {
  return t(PART_INFO[part].labelKey);
}

function chooseHitPart(attacker, target) {
  const weights = { head: 0.085, torso: 0.34, larm: 0.115, rarm: 0.115, lleg: 0.1725, rleg: 0.1725 };
  const ordered = [];
  PARTS.forEach(function addWeight(part) {
    let weight = weights[part];
    if (attacker.faction === 'player' && S.aimPart === part) weight *= 4.5;
    if (target.parts[part].severed) weight *= 0.08;
    else if (target.parts[part].fractured) weight *= 0.68;
    ordered.push({ part: part, weight: weight });
  });
  const total = ordered.reduce(function sum(acc, entry) { return acc + entry.weight; }, 0);
  let roll = rnd(0, total);
  for (let i = 0; i < ordered.length; i += 1) {
    roll -= ordered[i].weight;
    if (roll <= 0) return ordered[i].part;
  }
  return 'torso';
}

function dropEquippedWeapon(unit, reasonKey) {
  if (!unit.weapon) return;
  const weaponId = unit.weapon;
  const weapon = WEAPONS[weaponId] || WEAPONS.fists;
  const angle = rnd(0, Math.PI * 2);
  const x = clamp(unit.x + Math.cos(angle) * rnd(14, 24), 22, WORLD.w - 22);
  const y = clamp(unit.y + Math.sin(angle) * rnd(14, 24), 22, WORLD.h - 22);
  addContainer({
    type: 'ground', nameKey: 'containers.ground', x: x, y: y, r: 15, angle: rnd(-1.2, 1.2),
    loot: { food: 0, medkit: 0, scrap: 0, weapons: [weaponId], armors: [] }
  });
  unit.weapon = null;
  addFloater(unit.x, unit.y - 24, 'float.weaponKnocked', { weapon: t(weapon.nameKey) }, '#c68b6d', 10);
  if (unit.faction === 'player' || (S.focusTarget && S.focusTarget.id === unit.id)) {
    pushLog('log.weaponDropped', { name: unitName(unit), reason: t(reasonKey || 'reason.armBroken') }, 'danger');
  }
}

function createSeveredLimb(unit, part, source) {
  const angle = source ? Math.atan2(unit.y - source.y, unit.x - source.x) : rnd(0, Math.PI * 2);
  const kick = rnd(55, 105);
  S.limbs.push({
    id: nextIdValue('limb'), kind: 'limb', part: part, faction: unit.faction,
    x: unit.x + Math.cos(angle) * 12, y: unit.y + Math.sin(angle) * 12,
    z: 10, vz: rnd(48, 76), vx: Math.cos(angle + rnd(-0.35, 0.35)) * kick,
    vy: Math.sin(angle + rnd(-0.35, 0.35)) * kick, angle: angle + rnd(-0.7, 0.7),
    spin: rnd(-5.5, 5.5), settled: false, poolStamped: false, age: 0
  });
  stainBlood(unit.x, unit.y, 30, { angle: angle, alpha: 0.66 });
}

export function severLimb(unit, part, source, reason) {
  const info = unit.parts[part];
  if (!info || info.severed) return;
  info.severed = true;
  info.fractured = false;
  info.hp = 0;
  info.bleed = Math.min(6.2, Math.max(info.bleed, 1.6) + 2.6);
  createSeveredLimb(unit, part, source);
  spawnBloodBurst(unit.x, unit.y, source ? Math.atan2(unit.y - source.y, unit.x - source.x) : unit.angle, 22);
  addFloater(unit.x, unit.y - 30, 'float.severed', { part: partName(part).toUpperCase() }, '#d08a74', 12);
  const label = partName(part).toLowerCase();
  if (unit.faction === 'player' || (S.focusTarget && S.focusTarget.id === unit.id)) {
    pushLog('log.limbSevered', { name: unitName(unit), part: label }, 'danger');
  }
  if (unit.faction === 'player') showToast('toast.limbSevered', { name: unitName(unit), part: label }, 'danger');
  if (part === 'rarm') dropEquippedWeapon(unit, 'reason.rightArmSevered');
  if (unit.carriedCorpseId) dropCarriedCorpse(unit);
  if (!getUsableLegs(unit)) addFloater(unit.x, unit.y + 18, 'float.noLegs', null, '#c88770', 10);
}

export function fractureLimb(unit, part) {
  const info = unit.parts[part];
  if (!info || info.severed || info.fractured) return;
  info.fractured = true;
  info.fractureTimer = 28;
  if (info.hp > 0) info.hp = 0;
  info.bleed = Math.min(5.5, info.bleed + 0.75);
  addFloater(unit.x, unit.y - 27, 'float.fracture', { part: t(PART_INFO[part].shortKey) }, '#d0a367', 11);
  if (unit.faction === 'player' || (S.focusTarget && S.focusTarget.id === unit.id)) {
    pushLog('log.fracture', { name: unitName(unit), part: partName(part).toLowerCase() }, 'danger');
  }
  if (part === 'rarm') dropEquippedWeapon(unit, 'reason.rightArmFractured');
}

export function sendToComa(unit, causeKey, source, causeVars) {
  if (unit.state !== 'active') return;
  unit.state = 'coma';
  unit.blood = 0;
  unit.comaTimer = COMA_DURATION;
  unit.order = null;
  unit.attackId = null;
  unit.moving = false;
  unit.vx = 0;
  unit.vy = 0;
  if (unit.carriedCorpseId) dropCarriedCorpse(unit);
  if (unit.ai) {
    unit.ai.targetId = null;
    unit.ai.wait = 8;
  }
  stainBlood(unit.x, unit.y, 27, { alpha: 0.58 });
  spawnDustPuff(unit.x, unit.y, 6);
  spawnBloodBurst(unit.x, unit.y, unit.angle, 10);
  addFloater(unit.x, unit.y - 30, 'float.coma', null, '#d18a75', 14);
  pushLog('log.coma', { name: unitName(unit), cause: t(causeKey || 'cause.bloodLoss', causeVars) }, 'danger');
  if (unit.faction === 'player') showToast('toast.coma', { name: unitName(unit) }, 'danger');
  if (unit.id === S.activeLooterId) closeLoot();
}

export function killUnit(unit, causeKey, source, details) {
  if (unit.state === 'dead') return;
  const extra = details || {};
  unit.state = 'dead';
  unit.deadAt = S.simTime;
  unit.blood = 0;
  unit.comaTimer = 0;
  unit.order = null;
  unit.attackId = null;
  unit.moving = false;
  unit.vx = 0;
  unit.vy = 0;
  if (unit.carriedCorpseId) dropCarriedCorpse(unit);
  PARTS.forEach(function stopBleed(part) { unit.parts[part].bleed = 0; });
  if (unit.ai) unit.ai.targetId = null;
  stainBlood(unit.x, unit.y, 48, { alpha: 0.76 });
  spawnBloodBurst(unit.x, unit.y, extra.angle === undefined ? unit.angle : extra.angle, 24);
  addFloater(unit.x, unit.y - 34, 'float.dead', null, '#cf8a77', 15);
  const cause = t(causeKey || 'cause.bloodLoss', extra.causeVars);
  const partLabel = extra.part ? partName(extra.part).toLowerCase() : '';
  const reason = partLabel && cause.toLowerCase().indexOf(partLabel) === -1 ? ' · ' + partLabel : '';
  pushLog('log.death', { name: unitName(unit), cause: cause, reason: reason }, 'danger');
  if (unit.faction === 'player') showToast('toast.death', { name: unitName(unit) }, 'danger');
  if (unit.id === S.activeLooterId) closeLoot();
  if (unit.faction === 'bandits') handleBanditCasualty(unit);
  if (unit.faction === 'bandits' && source && source.faction === 'player' && source.state === 'active') {
    const killXp = { leader: 75, brute: 50, raider: 36, scout: 28 }[unit.role] || 32;
    grantXP(source, killXp, 'combat');
    if (source.progression && source.progression.stats) source.progression.stats.kills += 1;
  }
  S.units.forEach(function clearTarget(other) {
    if (other.order && other.order.type === 'attack' && other.order.targetId === unit.id) other.order = null;
    if (other.ai && other.ai.targetId === unit.id) other.ai.targetId = null;
    if (other.attackId === unit.id) other.attackId = null;
  });
  checkSquadCollapse();
}

export function applyDamage(target, part, rawDamage, source, weapon, meta) {
  if (target.state === 'dead') return { dealt: 0, part: part };
  const weaponData = weapon || WEAPONS.fists;
  if (target.parts[part].severed) part = 'torso';
  const info = target.parts[part];
  const armor = getArmor(target);
  const armorValue = (armor.armor[part] || 0) * (1 - (weaponData.armorPierce || 0) * 0.55);
  const ironHide = target.faction === 'player' ? 1 - getSkillRank(target, 'ironHide') * 0.06 : 1;
  const dealt = Math.max(1, Math.round(rawDamage * (1 - armorValue) * ironHide));
  const wasUsable = isPartUsable(target, part);
  const beforeHp = info.hp;

  info.hp = Math.max(-info.max, beforeHp - dealt);
  info.bleed = Math.min(6.2, info.bleed + (weaponData.bleed || 0.2) * (0.72 + dealt / info.max));
  target.blood = Math.max(0, target.blood - dealt * 0.045);
  target.hitFlash = 1;
  target.stagger = Math.max(target.stagger, clamp(0.12 + dealt / 150, 0.12, 0.38));
  if (source) target.lastDamageFrom = source.id;

  const hitAngle = source ? Math.atan2(target.y - source.y, target.x - source.x) : target.angle;
  stainBlood(target.x + Math.cos(hitAngle) * rnd(4, 13), target.y + Math.sin(hitAngle) * rnd(4, 13), clamp(8 + dealt * 0.58, 9, 23), { angle: hitAngle, alpha: 0.46 + clamp(dealt / 80, 0, 0.18) });
  spawnBloodBurst(target.x, target.y, hitAngle, clamp(dealt * 0.75, 6, 25));
  addFloater(target.x, target.y - 25, '@-' + dealt, null, armorValue > 0.25 ? '#b8ad93' : '#d48c77', dealt >= 20 ? 14 : 11);
  if (armorValue > 0.2 && armor.id !== 'rags') spawnSparks(target.x + Math.cos(hitAngle) * 5, target.y + Math.sin(hitAngle) * 5, 3);

  const result = { dealt: dealt, part: part, severed: false, fractured: false, dead: false, armor: armorValue };
  if (source && source.state === 'active' && source.faction === 'player' && target.faction === 'bandits') {
    grantXP(source, Math.max(1, Math.round(dealt * 0.2)), 'combat');
    if (source.progression && source.progression.stats) source.progression.stats.damageDealt += dealt;
  }

  // Тревога срабатывает до возможной смерти, иначе группа не узнала бы о нападении.
  if (source && source.state === 'active' && target.faction === 'bandits') alertSquad(target.squadId, source, target);

  if (part === 'head' || part === 'torso') {
    if (info.hp <= 0) {
      result.dead = true;
      killUnit(target, part === 'head' ? 'cause.head' : 'cause.torso', source, { part: part, angle: hitAngle });
      return result;
    }
  } else {
    const alreadyFractured = info.fractured;
    const technique = source && source.faction === 'player' ? 1 + getSkillRank(source, 'butcher') * 0.28 : 1;
    const severChance = (weaponData.sever || 0) * technique;
    const fractureChance = (weaponData.fracture || 0) * technique;
    const severThreshold = -info.max * 0.28;
    const forcefulSever = info.hp <= 0 && rnd() < severChance * (alreadyFractured ? 1.75 : 1.35);
    const catastrophic = info.hp <= severThreshold || (dealt >= info.max * 0.78 && rnd() < severChance + 0.12);
    if (!info.severed && (catastrophic || forcefulSever)) {
      result.severed = true;
      severLimb(target, part, source, 'hit');
    } else if (info.hp <= 0 || (!alreadyFractured && wasUsable && rnd() < clamp(fractureChance * (0.34 + dealt / info.max * 1.35), 0, 0.9))) {
      if (info.hp <= 0 && !alreadyFractured) {
        result.fractured = true;
        fractureLimb(target, part);
      }
    }
  }

  if (target.state === 'active' && target.blood <= 0) sendToComa(target, 'cause.bloodLoss', source);

  if (source && source.state === 'active' && target.faction === 'player' && target.state === 'active') {
    if (!target.order) {
      target.order = { type: 'attack', targetId: source.id };
      if (target.id === S.activeLooterId) closeLoot();
    }
  }
  return result;
}

export function attemptAttack(attacker, target) {
  if (!isTargetable(attacker) || !isTargetable(target)) return false;
  const profile = getAttackProfile(attacker);
  if (!profile.canAttack) return false;
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const dist = Math.hypot(dx, dy);
  const allowed = profile.reach + target.radius + 4;
  if (dist > allowed) return false;
  attacker.angle = Math.atan2(dy, dx);
  attacker.attackAnim = 1;
  attacker.attackCd = profile.weapon.cooldown * profile.cooldownMult * rnd(0.9, 1.12);
  const weaponData = profile.weapon;
  const aimed = attacker.faction === 'player' && S.aimPart !== 'any';
  let hitChance = 0.84 + (attacker.skill - target.skill) * 0.32 + profile.hitMod;
  if (aimed) hitChance += S.aimPart === 'head' ? -0.12 : S.aimPart === 'torso' ? 0.02 : -0.025;
  if (target.moving) hitChance -= 0.035;
  hitChance = clamp(hitChance, 0.38, 0.96);
  if (rnd() > hitChance) {
    addFloater(target.x, target.y - 24, 'float.miss', null, '#9b927f', 10);
    spawnDustPuff(target.x - Math.cos(attacker.angle) * 7, target.y - Math.sin(attacker.angle) * 7, 2);
    return false;
  }
  const part = chooseHitPart(attacker, target);
  const baseDamage = rnd(weaponData.minDmg, weaponData.maxDmg);
  const damage = baseDamage * (0.86 + attacker.skill * 0.28) * profile.damageMult;
  applyDamage(target, part, damage, attacker, weaponData, { attack: true });
  return true;
}

export function useMedkit(user, target, quiet) {
  if (!user || !target || user.state !== 'active' || (target.state !== 'active' && target.state !== 'coma')) return false;
  if (user.inventory.medkit <= 0) {
    if (!quiet) showToast('toast.noMedkit', { name: unitName(user) }, 'danger');
    return false;
  }
  if (!isArmUsable(user, 'larm') && !isArmUsable(user, 'rarm')) {
    if (!quiet) showToast('toast.noHands', null, 'danger');
    return false;
  }
  if (user.useCooldown > 0) return false;
  if (user.id !== target.id && distance(user.x, user.y, target.x, target.y) > 58) return false;
  if (!needsMedical(target) && target.state === 'active') {
    if (!quiet) showToast('toast.noTreatment', { name: unitName(target) });
    return false;
  }
  user.inventory.medkit -= 1;
  user.useCooldown = 1.25;
  const medicRank = getSkillRank(user, 'fieldMedic');
  const healFactor = 0.17 * (1 + medicRank * 0.2);
  PARTS.forEach(function treatPart(part) {
    const info = target.parts[part];
    info.bleed = 0;
    if (!info.severed && (info.hp < info.max || info.fractured)) {
      info.hp = Math.min(info.max, Math.max(info.hp, 0) + info.max * healFactor);
      if (info.fractured) {
        info.hp = Math.min(info.max, info.hp + 4);
        info.fractureTimer = Math.max(0, info.fractureTimer - 12 * (1 + medicRank * 0.2));
        if (info.fractureTimer <= 0 && info.hp > 0) {
          info.fractured = false;
          addFloater(target.x, target.y - 34, 'float.healedPart', null, '#c9b477', 11);
        }
      }
    }
  });
  target.blood = Math.min(100, target.blood + (target.state === 'coma' ? 32 : 24) * (1 + medicRank * 0.15));
  target.hitFlash = 0;
  if (target.state === 'coma' && target.blood >= 16) {
    target.state = 'active';
    target.comaTimer = 0;
    addFloater(target.x, target.y - 31, 'float.awake', null, '#c9b77f', 13);
  }
  addFloater(target.x, target.y - 27, 'float.bandage', null, '#c8b482', 11);
  spawnSparks(target.x, target.y, 4);
  pushLog('log.medkit', { user: unitName(user), target: unitName(target) }, 'good');
  return true;
}

export function needsMedical(unit) {
  if (unit.state === 'coma') return true;
  if (unit.blood < 99.5 || getTotalBleed(unit) > 0.01) return true;
  for (let i = 0; i < PARTS.length; i += 1) {
    const info = unit.parts[PARTS[i]];
    if (!info.severed && (info.hp < info.max - 0.1 || info.fractured)) return true;
  }
  return false;
}

export function eatFood(unit, quiet) {
  if (!unit || unit.state !== 'active' || unit.inventory.food <= 0) {
    if (!quiet) showToast('toast.noFood', null, 'danger');
    return false;
  }
  if (unit.hunger >= 99) {
    if (!quiet) showToast('toast.notHungry', { name: unitName(unit) });
    return false;
  }
  unit.inventory.food -= 1;
  unit.hunger = Math.min(100, unit.hunger + 40);
  addFloater(unit.x, unit.y - 28, 'float.full', null, '#c5b17a', 10);
  if (!quiet) pushLog('log.ate', { name: unitName(unit) }, 'good');
  return true;
}

