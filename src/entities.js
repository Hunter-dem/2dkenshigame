// Отряды, приказы, передвижение, ИИ бандитов и пошаговая симуляция выживания.
import { S, findUnit, getLootSource, nextIdValue, getWeapon, emptyInventory } from './state.js';
import {
  WORLD, ROLE_BODIES, BANDIT_NAME_KEYS, PARTS, PART_INFO, LIMB_PARTS,
  FIXED_DT, MAX_STEP_COUNT, COMA_DURATION, ZOOM_MIN, STARTING_OUTFITS
} from './config.js';
import {
  rnd, clamp, distance, turnToward, setRandomSeed, mulberry32
} from './utils.js';
import { t } from './i18n.js';
import { pushLog, showToast, addFloater, spawnDustPuff, updateEffects } from './fx.js';
import {
  getCarryWeight, getCarryLimit, getLootEntries, openLoot, closeLoot
} from './items.js';
import {
  getTotalBleed, getMoveSpeed, getAttackProfile, getUsableArms, getUsableLegs, isTargetable, getStatusLabel
} from './body.js';
import { attemptAttack, useMedkit, eatFood, killUnit, sendToComa } from './combat.js';
import { alertSquad } from './squads.js';
import { stampFootprint, stampBloodDrop, stainBlood } from './world.js';
import { createProgression } from './progression.js';
import { beginBanditChallenge, isParleyActive, startDialogue, clearSquadApproach, TALK_DISTANCE } from './dialogue.js';
import { normalizeAppearance, appearanceForBandit, outfitForBandit } from './appearance.js';

const LEGACY = WORLD.legacyScale;

function lx(value) { return value * LEGACY; }
function ly(value) { return value * LEGACY; }

export function createParts(role) {
  const template = ROLE_BODIES[role] || ROLE_BODIES.raider;
  const parts = {};
  PARTS.forEach(function makePart(part) {
    parts[part] = { hp: template[part], max: template[part], bleed: 0, severed: false, fractured: false, fractureTimer: 0 };
  });
  return parts;
}

export function createUnit(options) {
  const role = options.role || 'raider';
  const bodyRole = options.bodyRole || role;
  return {
    id: options.id || nextIdValue('u'), kind: 'unit', faction: options.faction || 'bandits',
    squadId: options.squadId || null, nameKey: options.nameKey || 'names.voron', role: role,
    x: options.x, y: options.y, angle: options.angle === undefined ? rnd(-Math.PI, Math.PI) : options.angle,
    radius: options.radius || (role === 'brute' ? 12.5 : 11), baseSpeed: options.baseSpeed || 104,
    skill: options.skill === undefined ? 0.5 : options.skill, parts: createParts(bodyRole),
    blood: 100, hunger: options.hunger === undefined ? 82 : options.hunger, state: 'active', comaTimer: 0,
    weapon: options.weapon || null, armor: options.armor || null,
    outfit: options.outfit || 'wraith', appearance: normalizeAppearance(options.appearance),
    inventory: Object.assign(emptyInventory(), options.inventory || {}),
    order: null, attackId: null, ai: null,
    carriedCorpseId: null, carriedById: null, attackCd: rnd(0.1, 0.55), attackAnim: 0, hitFlash: 0,
    stagger: 0, healLock: 0, useCooldown: 0, moving: false, vx: 0, vy: 0, moveSpeed: 0,
    walkPhase: rnd(0, Math.PI * 2), footSide: 1, footAccum: 0, bleedAccum: 0, poolTimer: undefined,
    dustTimer: undefined, deadAt: -1,
    lastDamageFrom: null, paletteSeed: rnd(0, 100000), statusText: '', weightHeavy: false, totalBleedCache: 0,
    progression: options.progression || null
  };
}

export function initializeSquadsAndUnits() {
  S.units.length = 0;
  Object.keys(S.squads).forEach(function clearSquad(key) { delete S.squads[key]; });

  const startKai = { x: lx(1136), y: ly(1308) };
  const starterOutfit = STARTING_OUTFITS.includes(S.settings.starterOutfit) ? S.settings.starterOutfit : STARTING_OUTFITS[0];
  const kai = createUnit({
    id: 'p_kai', faction: 'player', squadId: 'player', nameKey: 'names.kai', role: 'drifter',
    x: startKai.x, y: startKai.y, angle: 0.1, baseSpeed: 108, skill: 0.56, hunger: 77,
    weapon: 'blade', armor: 'rags', outfit: starterOutfit, appearance: normalizeAppearance(null),
    inventory: { food: 2, medkit: 2, scrap: 5, cloth: 3, parts: 1, weapons: [], armors: [], outfits: [] },
    progression: createProgression()
  });
  S.units.push(kai);
  S.squads.player = { id: 'player', faction: 'player', memberIds: [kai.id] };

  function scaledPatrol(points) {
    return points.map(function scalePoint(point) { return [lx(point[0]), ly(point[1])]; });
  }

  const definitions = [
    {
      id: 'dust_dogs', homeX: lx(1860), homeY: ly(1200), patrol: scaledPatrol([[1745, 1140], [1910, 1080], [2010, 1265], [1800, 1380]]),
      members: [
        { role: 'leader', weapon: 'club', armor: 'hide', invent: [1, 1, 1] },
        { role: 'raider', weapon: 'pipe', armor: 'rags', invent: [0, 0, 1] },
        { role: 'scout', weapon: 'blade', armor: 'rags', invent: [1, 0, 0] }
      ]
    },
    {
      id: 'rust_fangs', homeX: lx(2570), homeY: ly(1760), patrol: scaledPatrol([[2450, 1610], [2670, 1580], [2720, 1830], [2490, 1930]]),
      members: [
        { role: 'leader', weapon: 'cleaver', armor: 'scrap', invent: [1, 1, 2] },
        { role: 'brute', weapon: 'club', armor: 'hide', invent: [1, 0, 1] },
        { role: 'raider', weapon: 'crowbar', armor: 'rags', invent: [0, 1, 1] },
        { role: 'scout', weapon: 'pipe', armor: 'rags', invent: [1, 0, 0] }
      ]
    },
    {
      id: 'carrion', homeX: lx(800), homeY: ly(770), patrol: scaledPatrol([[650, 860], [880, 920], [1010, 720], [760, 580]]),
      members: [
        { role: 'leader', weapon: 'crowbar', armor: 'hide', invent: [1, 1, 1] },
        { role: 'raider', weapon: 'club', armor: 'rags', invent: [1, 0, 1] },
        { role: 'raider', weapon: 'pipe', armor: 'rags', invent: [0, 0, 1] }
      ]
    },
    {
      id: 'vultures', homeX: lx(2990), homeY: ly(820), patrol: scaledPatrol([[2830, 860], [2990, 990], [3150, 760], [3040, 610]]),
      members: [
        { role: 'leader', weapon: 'blade', armor: 'scrap', invent: [1, 1, 2] },
        { role: 'brute', weapon: 'crowbar', armor: 'hide', invent: [1, 0, 2] },
        { role: 'scout', weapon: 'blade', armor: 'rags', invent: [1, 1, 0] },
        { role: 'raider', weapon: 'pipe', armor: 'rags', invent: [0, 0, 1] }
      ]
    },
    {
      id: 'quiet_jackals', homeX: lx(1600), homeY: ly(2040), patrol: scaledPatrol([[1450, 1950], [1640, 1870], [1770, 2040], [1540, 2160]]),
      members: [
        { role: 'leader', weapon: 'club', armor: 'hide', invent: [1, 1, 1] },
        { role: 'raider', weapon: 'crowbar', armor: 'rags', invent: [1, 0, 1] },
        { role: 'scout', weapon: 'pipe', armor: 'rags', invent: [0, 0, 0] }
      ]
    },
    {
      id: 'salt_hounds', homeX: 5480, homeY: 3540, patrol: [[5320, 3460], [5460, 3360], [5620, 3470], [5550, 3660], [5360, 3610]],
      members: [
        { role: 'leader', weapon: 'cleaver', armor: 'hide', invent: [1, 1, 2] },
        { role: 'brute', weapon: 'club', armor: 'scrap', invent: [1, 0, 1] },
        { role: 'raider', weapon: 'crowbar', armor: 'hide', invent: [1, 1, 1] },
        { role: 'scout', weapon: 'blade', armor: 'rags', invent: [0, 1, 0] }
      ]
    },
    {
      id: 'ash_crows', homeX: 3700, homeY: 3500, patrol: [[3540, 3410], [3680, 3320], [3850, 3460], [3760, 3640], [3560, 3570]],
      members: [
        { role: 'leader', weapon: 'blade', armor: 'hide', invent: [1, 1, 1] },
        { role: 'raider', weapon: 'crowbar', armor: 'rags', invent: [1, 0, 1] },
        { role: 'raider', weapon: 'pipe', armor: 'rags', invent: [0, 1, 1] },
        { role: 'scout', weapon: 'club', armor: 'rags', invent: [1, 0, 0] }
      ]
    },
    {
      id: 'bone_pickers', homeX: 1040, homeY: 3500, patrol: [[880, 3400], [1040, 3300], [1220, 3430], [1120, 3650], [900, 3600]],
      members: [
        { role: 'leader', weapon: 'club', armor: 'scrap', invent: [1, 1, 2] },
        { role: 'brute', weapon: 'crowbar', armor: 'hide', invent: [1, 0, 2] },
        { role: 'raider', weapon: 'pipe', armor: 'rags', invent: [1, 1, 1] },
        { role: 'scout', weapon: 'blade', armor: 'rags', invent: [0, 0, 1] }
      ]
    },
    {
      id: 'smoke_legion', homeX: 5480, homeY: 980, patrol: [[5280, 910], [5460, 830], [5650, 950], [5550, 1130], [5310, 1080]],
      members: [
        { role: 'leader', weapon: 'cleaver', armor: 'scrap', invent: [1, 1, 2] },
        { role: 'brute', weapon: 'club', armor: 'hide', invent: [1, 0, 2] },
        { role: 'raider', weapon: 'blade', armor: 'hide', invent: [1, 1, 1] },
        { role: 'scout', weapon: 'pipe', armor: 'rags', invent: [0, 1, 0] },
        { role: 'raider', weapon: 'crowbar', armor: 'rags', invent: [1, 0, 1] }
      ]
    }
  ];

  let nameCursor = 0;
  definitions.forEach(function addSquad(definition) {
    const squad = {
      id: definition.id, faction: 'bandits', memberIds: [], homeX: definition.homeX, homeY: definition.homeY,
      patrol: definition.patrol, alertUntil: 0, targetId: null, lastAlertX: definition.homeX, lastAlertY: definition.homeY,
      morale: 100, brokenUntil: 0, parleyUntil: 0, challengeUntil: 0, challengeCooldownUntil: 0,
      talkState: null, envoyId: null, approachBestDistance: 0, approachStuck: 0
    };
    S.squads[squad.id] = squad;
    definition.members.forEach(function addMember(member, index) {
      const angle = index * (Math.PI * 2 / definition.members.length);
      const x = clamp(definition.homeX + Math.cos(angle) * (42 + index * 11), 30, WORLD.w - 30);
      const y = clamp(definition.homeY + Math.sin(angle) * (35 + index * 8), 30, WORLD.h - 30);
      const stats = { scout: { speed: 111, skill: 0.43 }, raider: { speed: 101, skill: 0.47 }, brute: { speed: 86, skill: 0.48 }, leader: { speed: 101, skill: 0.56 } }[member.role];
      const unit = createUnit({
        faction: 'bandits', squadId: squad.id, nameKey: BANDIT_NAME_KEYS[nameCursor % BANDIT_NAME_KEYS.length], role: member.role,
        x: x, y: y, angle: angle + Math.PI, baseSpeed: stats.speed, skill: stats.skill, hunger: 60 + (nameCursor % 4) * 9,
        weapon: member.weapon, armor: member.armor, outfit: outfitForBandit(member.role, nameCursor), appearance: appearanceForBandit(member.role, nameCursor),
        inventory: {
          food: member.invent[0], medkit: member.invent[1], scrap: member.invent[2],
          cloth: member.role === 'leader' ? 2 : (nameCursor % 3 === 0 ? 1 : 0),
          parts: member.role === 'brute' || member.role === 'leader' ? 1 : 0,
          weapons: [], armors: [], outfits: []
        }
      });
      unit.ai = { patrolIndex: index % definition.patrol.length, think: rnd(0, 0.35), wait: rnd(0, 1.5), targetId: null, lastSeenX: x, lastSeenY: y, healCooldown: 0 };
      S.units.push(unit);
      squad.memberIds.push(unit.id);
      nameCursor += 1;
    });
  });
}

export function formationSlots(list, targetX, targetY) {
  const cx = list.reduce(function sum(total, unit) { return total + unit.x; }, 0) / Math.max(1, list.length);
  const cy = list.reduce(function sum(total, unit) { return total + unit.y; }, 0) / Math.max(1, list.length);
  const dx = targetX - cx;
  const dy = targetY - cy;
  const length = Math.hypot(dx, dy) || 1;
  const fx = dx / length;
  const fy = dy / length;
  const rx = -fy;
  const ry = fx;
  const templates = [[0, 0], [0, 24], [0, -24], [24, 13], [24, -13], [48, 0], [48, 26], [48, -26]];
  return list.map(function makeSlot(unit, index) {
    const slot = templates[index] || [48 + Math.floor(index / 4) * 24, (index % 2 ? 1 : -1) * 30];
    return { unit: unit, x: clamp(targetX + fx * slot[0] + rx * slot[1], 28, WORLD.w - 28), y: clamp(targetY + fy * slot[0] + ry * slot[1], 28, WORLD.h - 28) };
  });
}

function selectedActive(ids) {
  return ids.map(findUnit).filter(function active(unit) { return unit && unit.faction === 'player' && unit.state === 'active'; });
}

export function issueMoveOrder(ids, x, y) {
  const list = selectedActive(ids);
  if (!list.length) return false;
  const moveId = nextIdValue('move');
  const slots = formationSlots(list, clamp(x, 24, WORLD.w - 24), clamp(y, 24, WORLD.h - 24));
  slots.forEach(function giveMove(slot) {
    const unit = slot.unit;
    unit.order = { type: 'move', x: slot.x, y: slot.y, moveId: moveId };
    unit.attackId = null;
    if (unit.id === S.activeLooterId) closeLoot();
  });
  return true;
}

export function issueAttackOrder(ids, target) {
  if (!target || target.faction !== 'bandits' || target.state !== 'active') return false;
  const list = selectedActive(ids);
  if (!list.length) return false;
  list.forEach(function giveAttack(unit) {
    unit.order = { type: 'attack', targetId: target.id };
    unit.attackId = null;
    if (unit.id === S.activeLooterId) closeLoot();
  });
  return true;
}

export function issueLootOrder(ids, source) {
  if (!source) return false;
  let best = null;
  let bestDist = Infinity;
  ids.map(findUnit).forEach(function chooseLooter(unit) {
    if (!unit || unit.faction !== 'player' || unit.state !== 'active') return;
    if (source.kind === 'container' && getLootEntries(source).length === 0) return;
    const dist = distance(unit.x, unit.y, source.x, source.y);
    if (dist < bestDist) { best = unit; bestDist = dist; }
  });
  if (!best) { showToast('toast.lootEmpty', { name: t(source.nameKey || 'containers.scrap') }, 'danger'); return false; }
  if (source.kind === 'unit' && source.carriedById === best.id) { openLoot({ kind: 'unit', id: source.id }, best); return true; }
  best.order = { type: 'loot', targetKind: source.kind, targetId: source.id };
  best.attackId = null;
  if (best.id !== S.activeLooterId) closeLoot();
  return true;
}

export function issueRescueOrder(ids, patient) {
  if (!patient || patient.faction !== 'player' || patient.state !== 'coma') return false;
  let best = null;
  let bestScore = Infinity;
  ids.map(findUnit).forEach(function chooseRescuer(unit) {
    if (!unit || unit.id === patient.id || unit.faction !== 'player' || unit.state !== 'active') return;
    const score = distance(unit.x, unit.y, patient.x, patient.y) - (unit.inventory.medkit > 0 ? 1000 : 0);
    if (score < bestScore) { best = unit; bestScore = score; }
  });
  if (!best) return false;
  best.order = { type: 'rescue', targetId: patient.id };
  best.attackId = null;
  if (best.id === S.activeLooterId) closeLoot();
  return true;
}

export function resolveObstacleCollisions(unit) {
  unit.x = clamp(unit.x, unit.radius + 8, WORLD.w - unit.radius - 8);
  unit.y = clamp(unit.y, unit.radius + 8, WORLD.h - unit.radius - 8);
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < S.obstacles.length; i += 1) {
      const obstacle = S.obstacles[i];
      if (Math.abs(unit.x - obstacle.x) > obstacle.col + unit.radius || Math.abs(unit.y - obstacle.y) > obstacle.col + unit.radius) continue;
      const dx = unit.x - obstacle.x;
      const dy = unit.y - obstacle.y;
      const minDist = obstacle.col + unit.radius;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq) || 0.001;
        const push = minDist - dist;
        unit.x += (dx / dist) * push;
        unit.y += (dy / dist) * push;
      }
    }
  }
}

export function steerDirection(unit, targetX, targetY) {
  const dx = targetX - unit.x;
  const dy = targetY - unit.y;
  const dist = Math.hypot(dx, dy) || 1;
  let sx = dx / dist;
  let sy = dy / dist;
  let avoidX = 0;
  let avoidY = 0;
  for (let i = 0; i < S.obstacles.length; i += 1) {
    const obstacle = S.obstacles[i];
    const far = obstacle.col + 92;
    if (Math.abs(obstacle.x - unit.x) > far || Math.abs(obstacle.y - unit.y) > far) continue;
    const rx = obstacle.x - unit.x;
    const ry = obstacle.y - unit.y;
    const ahead = rx * sx + ry * sy;
    if (ahead < -8 || ahead > far + 12) continue;
    const cross = sx * ry - sy * rx;
    const clearance = obstacle.col + unit.radius + 20;
    if (Math.abs(cross) > clearance) continue;
    const strength = (1 - clamp(ahead / (far + 12), 0, 1)) * (1 - Math.abs(cross) / clearance);
    const turn = cross === 0 ? ((unit.paletteSeed % 2) ? 1 : -1) : (cross < 0 ? 1 : -1);
    avoidX += -sy * turn * strength * 2.45;
    avoidY += sx * turn * strength * 2.45;
    if (ahead > 0 && dist < far + obstacle.col && strength > 0.25) {
      avoidX += -sy * turn * 0.7;
      avoidY += sx * turn * 0.7;
    }
  }
  sx += avoidX;
  sy += avoidY;
  const length = Math.hypot(sx, sy) || 1;
  return { x: sx / length, y: sy / length };
}

export function moveToward(unit, targetX, targetY, dt, speedMult, stopDistance) {
  const dx = targetX - unit.x;
  const dy = targetY - unit.y;
  const dist = Math.hypot(dx, dy);
  const stop = stopDistance === undefined ? 4 : stopDistance;
  if (dist <= stop) {
    unit.moving = false; unit.moveSpeed = 0; unit.vx = 0; unit.vy = 0;
    return true;
  }
  const direction = steerDirection(unit, targetX, targetY);
  let speed = getMoveSpeed(unit) * (speedMult === undefined ? 1 : speedMult);
  if (unit.stagger > 0) speed *= 0.62;
  const step = Math.min(dist, speed * dt);
  const beforeX = unit.x;
  const beforeY = unit.y;
  unit.x += direction.x * step;
  unit.y += direction.y * step;
  resolveObstacleCollisions(unit);
  unit.angle = turnToward(unit.angle, Math.atan2(dy, dx), clamp(dt * 10, 0, 1));
  unit.moving = true;
  unit.moveSpeed = speed;
  unit.vx = direction.x * speed;
  unit.vy = direction.y * speed;
  unit.walkPhase += dt * (4.2 + speed * 0.035) * (unit.moveSpeed < 35 ? 0.7 : 1);

  const heavy = getCarryWeight(unit) > getCarryLimit(unit);
  unit.weightHeavy = heavy;
  const stride = 20 + (heavy ? 3 : 0);
  unit.footAccum += Math.hypot(unit.x - beforeX, unit.y - beforeY);
  if (unit.footAccum >= stride) {
    unit.footAccum -= stride;
    stampFootprint(unit);
  }
  unit.dustTimer = (unit.dustTimer === undefined ? rnd(0, 0.4) : unit.dustTimer) - dt;
  if (unit.dustTimer <= 0) {
    unit.dustTimer = rnd(0.34, 0.7) * (unit.moveSpeed < 40 ? 1.6 : 1);
    spawnDustPuff(unit.x - Math.cos(unit.angle) * 7, unit.y - Math.sin(unit.angle) * 7, 1, 'rgba(150, 113, 71, 0.17)');
  }
  if (unit.carriedCorpseId) {
    const corpse = findUnit(unit.carriedCorpseId);
    if (corpse) {
      corpse.x = unit.x - Math.cos(unit.angle) * 15;
      corpse.y = unit.y - Math.sin(unit.angle) * 15;
      corpse.angle = unit.angle;
    }
  }
  return dist <= stop + step;
}

function updateMoveOrder(unit, dt) {
  const order = unit.order;
  if (moveToward(unit, order.x, order.y, dt, 1, 6)) {
    unit.x = order.x; unit.y = order.y; unit.order = null;
  }
}

function updateAttackOrder(unit, dt) {
  const target = findUnit(unit.order.targetId);
  if (!target || target.state !== 'active') { unit.order = null; return; }
  const profile = getAttackProfile(unit);
  const reach = profile.reach + target.radius + 4;
  const dist = distance(unit.x, unit.y, target.x, target.y);
  if (dist <= reach) {
    unit.moving = false; unit.moveSpeed = 0;
    unit.angle = turnToward(unit.angle, Math.atan2(target.y - unit.y, target.x - unit.x), clamp(dt * 13, 0, 1));
    if (unit.attackCd <= 0 && profile.canAttack) attemptAttack(unit, target);
  } else moveToward(unit, target.x, target.y, dt, 1.08, Math.max(6, reach - 7));
}

function updateLootOrder(unit, dt) {
  const order = unit.order;
  const source = getLootSource({ kind: order.targetKind, id: order.targetId });
  if (!source) { unit.order = null; return; }
  if (source.kind === 'container' && getLootEntries(source).length === 0) { unit.order = null; showToast('toast.lootEmpty', { name: t(source.nameKey) }); return; }
  if (source.kind === 'unit' && source.state === 'active') { unit.order = null; return; }
  if (source.kind === 'unit' && source.carriedById && source.carriedById !== unit.id) { unit.order = null; showToast('toast.bodyCarried'); return; }
  const dist = distance(unit.x, unit.y, source.x, source.y);
  const reach = (source.kind === 'unit' ? source.radius : source.r) + 34;
  if (dist <= reach) {
    unit.moving = false; unit.moveSpeed = 0; unit.order = null;
    openLoot({ kind: source.kind, id: source.id }, unit);
  } else moveToward(unit, source.x, source.y, dt, 1, Math.max(8, reach - 5));
}

function updateRescueOrder(unit, dt) {
  const patient = findUnit(unit.order.targetId);
  if (!patient || patient.state !== 'coma') { unit.order = null; return; }
  const dist = distance(unit.x, unit.y, patient.x, patient.y);
  if (dist <= 48) {
    unit.moving = false; unit.moveSpeed = 0;
    unit.angle = Math.atan2(patient.y - unit.y, patient.x - unit.x);
    if (unit.inventory.medkit > 0) {
      if (useMedkit(unit, patient)) unit.order = null;
    } else if (patient.inventory.medkit > 0) {
      patient.inventory.medkit -= 1;
      unit.inventory.medkit += 1;
      addFloater(unit.x, unit.y - 27, 'float.patientMed', null, '#c8b482', 9);
      if (useMedkit(unit, patient)) unit.order = null;
    } else {
      showToast('toast.noRescueMed', { name: t(unit.nameKey), patient: t(patient.nameKey) }, 'danger');
      unit.order = null;
    }
  } else moveToward(unit, patient.x, patient.y, dt, 1.04, 42);
}

function updatePlayerOrder(unit, dt) {
  if (!unit.order) { unit.moving = false; unit.moveSpeed = 0; return; }
  switch (unit.order.type) {
    case 'move': updateMoveOrder(unit, dt); break;
    case 'attack': updateAttackOrder(unit, dt); break;
    case 'loot': updateLootOrder(unit, dt); break;
    case 'rescue': updateRescueOrder(unit, dt); break;
    default: unit.order = null; break;
  }
}

function updateBanditAI(unit, dt) {
  const ai = unit.ai;
  const squad = S.squads[unit.squadId];
  if (!ai || !squad) return;
  ai.think -= dt;
  ai.healCooldown = Math.max(0, ai.healCooldown - dt);
  if (ai.healCooldown <= 0 && unit.inventory.medkit > 0 && unit.useCooldown <= 0 && (unit.blood < 38 || unit.parts.torso.hp < unit.parts.torso.max * 0.28)) {
    ai.healCooldown = 16;
    if (useMedkit(unit, unit, true)) addFloater(unit.x, unit.y - 30, 'float.banditHeals', null, '#b3a17a', 9);
  }
  if (squad.brokenUntil > S.simTime) {
    // После обвала боевого духа уцелевшие бегут к своей стоянке и не нападают.
    ai.targetId = null; unit.attackId = null;
    const memberIndex = Math.max(0, squad.memberIds.indexOf(unit.id));
    const angle = memberIndex * 2.17 + squad.homeX * 0.0001;
    const tx = clamp(squad.homeX + Math.cos(angle) * 48, 40, WORLD.w - 40);
    const ty = clamp(squad.homeY + Math.sin(angle) * 36, 40, WORLD.h - 40);
    if (distance(unit.x, unit.y, tx, ty) > 24) moveToward(unit, tx, ty, dt, 1.05, 18);
    else { unit.moving = false; unit.moveSpeed = 0; unit.vx = 0; unit.vy = 0; }
    return;
  }
  if (squad.brokenUntil > 0 && squad.brokenUntil <= S.simTime) {
    squad.brokenUntil = 0;
    squad.morale = Math.max(squad.morale, 55);
    ai.wait = rnd(1.5, 4);
  }
  const parley = isParleyActive(squad);
  if (parley) {
    ai.targetId = null;
    unit.attackId = null;
  }
  if (squad.talkState === 'talking' || S.dialogue) {
    const speaker = findUnit(squad.targetId);
    ai.targetId = null; ai.wait = 0; unit.attackId = null;
    unit.moving = false; unit.moveSpeed = 0; unit.vx = 0; unit.vy = 0;
    if (speaker) unit.angle = turnToward(unit.angle, Math.atan2(speaker.y - unit.y, speaker.x - unit.x), clamp(dt * 4, 0, 1));
    return;
  }
  // К герою идёт только один парламентёр. Остальные стоят и смотрят, поэтому банда не кружит вокруг цели.
  if (!parley && squad.talkState === 'approach') {
    const talkTarget = findUnit(squad.targetId), envoy = findUnit(squad.envoyId);
    if (!talkTarget || !isTargetable(talkTarget) || !envoy || envoy.state !== 'active') {
      clearSquadApproach(squad); squad.challengeCooldownUntil = S.simTime + 10; squad.targetId = null; ai.targetId = null;
      return;
    }
    if (squad.challengeUntil <= S.simTime && squad.alertUntil <= S.simTime) {
      clearSquadApproach(squad); squad.challengeCooldownUntil = S.simTime + 18;
      alertSquad(squad.id, talkTarget, envoy);
      return;
    }
    ai.targetId = talkTarget.id; ai.wait = 0; unit.attackId = null;
    if (unit.id === envoy.id) {
      const dist = distance(unit.x, unit.y, talkTarget.x, talkTarget.y);
      if (dist <= TALK_DISTANCE + talkTarget.radius) {
        unit.moving = false; unit.moveSpeed = 0; unit.vx = 0; unit.vy = 0;
        unit.angle = Math.atan2(talkTarget.y - unit.y, talkTarget.x - unit.x);
        startDialogue(unit);
        return;
      }
      if (dist < (squad.approachBestDistance === undefined ? Infinity : squad.approachBestDistance) - 2) {
        squad.approachBestDistance = dist; squad.approachStuck = 0;
      } else {
        squad.approachStuck = (squad.approachStuck || 0) + dt;
        // Если на пути камень и парламентёр не может приблизиться, разговор всё равно начинается на дистанции оклика.
        if (squad.approachStuck > 2.1 && dist <= 320) { startDialogue(unit); return; }
      }
      moveToward(unit, talkTarget.x, talkTarget.y, dt, 0.98, Math.max(18, TALK_DISTANCE - 8));
      return;
    }
    unit.moving = false; unit.moveSpeed = 0; unit.vx = 0; unit.vy = 0;
    unit.angle = turnToward(unit.angle, Math.atan2(talkTarget.y - unit.y, talkTarget.x - unit.x), clamp(dt * 4, 0, 1));
    return;
  }
  let target = null;
  if (squad.alertUntil > S.simTime && squad.targetId) {
    target = findUnit(squad.targetId);
    if (!isTargetable(target)) {
      squad.alertUntil = 0; squad.targetId = null; target = null; ai.targetId = null; ai.wait = rnd(2, 4);
    }
  }
  if (!parley && !target && ai.think <= 0) {
    ai.think = rnd(0.34, 0.52);
    if (!squad.talkState && !parley && (squad.challengeCooldownUntil || 0) <= S.simTime && squad.alertUntil <= S.simTime) {
      let nearest = null;
      let nearestDist = unit.role === 'scout' ? 285 : 248;
      S.units.forEach(function findTarget(candidate) {
        if (candidate.faction !== 'player' || !isTargetable(candidate)) return;
        const dist = distance(unit.x, unit.y, candidate.x, candidate.y);
        if (dist < nearestDist) { nearest = candidate; nearestDist = dist; }
      });
      if (nearest && beginBanditChallenge(squad, nearest)) return;
    }
  }
  if (target) {
    ai.targetId = target.id; ai.wait = 0;
    const profile = getAttackProfile(unit);
    const reach = profile.reach + target.radius + 4;
    const dist = distance(unit.x, unit.y, target.x, target.y);
    if (dist <= reach) {
      unit.moving = false; unit.moveSpeed = 0;
      unit.angle = turnToward(unit.angle, Math.atan2(target.y - unit.y, target.x - unit.x), clamp(dt * 12, 0, 1));
      if (unit.attackCd <= 0 && profile.canAttack) attemptAttack(unit, target);
    } else moveToward(unit, target.x, target.y, dt, 1.07, Math.max(6, reach - 6));
    return;
  }
  ai.targetId = null;
  if (ai.wait > 0) {
    ai.wait -= dt; unit.moving = false; unit.moveSpeed = 0; unit.vx = 0; unit.vy = 0;
    if (ai.wait <= 0) ai.patrolIndex = (ai.patrolIndex + 1) % squad.patrol.length;
    return;
  }
  const point = squad.patrol[ai.patrolIndex % squad.patrol.length];
  const memberIndex = Math.max(0, squad.memberIds.indexOf(unit.id));
  const offsets = [[0, 0], [-17, 17], [17, 18], [-22, -16], [22, -17]];
  const offset = offsets[memberIndex % offsets.length];
  const tx = clamp(point[0] + offset[0], 40, WORLD.w - 40);
  const ty = clamp(point[1] + offset[1], 40, WORLD.h - 40);
  if (distance(unit.x, unit.y, tx, ty) < 15) { ai.wait = rnd(2.4, 6.2); unit.moving = false; unit.moveSpeed = 0; }
  else moveToward(unit, tx, ty, dt, 0.43, 13);
}

function updateBleedingAndNeeds(unit, dt) {
  if (unit.state === 'dead') return;
  const active = unit.state === 'active';
  const hungerRate = active ? (unit.moving ? 0.05 : 0.036) : 0.016;
  unit.hunger = Math.max(0, unit.hunger - hungerRate * dt);
  if (active && unit.hunger < 27 && unit.inventory.food > 0) eatFood(unit, true);
  if (unit.hunger <= 0) unit.blood = Math.max(0, unit.blood - 0.14 * dt);

  if (active) {
    PARTS.forEach(function slowHeal(part) {
      const info = unit.parts[part];
      if (info.severed) return;
      if (info.hp > 0 && info.hp < info.max) info.hp = Math.min(info.max, info.hp + 0.035 * dt);
      if (info.fractured) {
        info.fractureTimer -= dt * 0.12;
        if (info.fractureTimer <= 0 && info.hp > 0) {
          info.fractured = false; info.fractureTimer = 0;
          addFloater(unit.x, unit.y - 27, 'float.healedPart', null, '#c9b477', 10);
          if (unit.faction === 'player') pushLog('log.fractureHealed', { name: t(unit.nameKey), part: t(PART_INFO[part].labelKey).toLowerCase() }, 'good');
        }
      }
    });
  }

  const totalBleed = getTotalBleed(unit);
  unit.totalBleedCache = totalBleed;
  if (totalBleed > 0) {
    unit.blood = Math.max(0, unit.blood - totalBleed * dt);
    unit.poolTimer = (unit.poolTimer === undefined ? rnd(0.2, 0.9) : unit.poolTimer) - dt;
    if (unit.moving) {
      unit.bleedAccum += unit.moveSpeed * dt;
      if (unit.bleedAccum >= 19) { unit.bleedAccum = 0; stampBloodDrop(unit); }
    } else if (unit.poolTimer <= 0) {
      unit.poolTimer = rnd(1.2, 2.5);
      stainBlood(unit.x + rnd(-7, 7), unit.y + rnd(-7, 7), 11 + Math.min(15, totalBleed * 3), { alpha: 0.38 });
    }
  }
  if (unit.state === 'active' && unit.blood <= 0) {
    sendToComa(unit, 'cause.bloodLoss', unit.lastDamageFrom ? findUnit(unit.lastDamageFrom) : null);
    return;
  }
  if (unit.state === 'coma') {
    unit.comaTimer -= dt;
    if (unit.faction === 'player' && unit.inventory.medkit > 0 && getUsableArms(unit) > 0 && unit.comaTimer < COMA_DURATION - 1.5) {
      unit.inventory.medkit -= 1;
      wakeSoloHero(unit, 32, 0.08);
      pushLog('log.emergencyMedkit', { name: t(unit.nameKey) }, 'good');
      showToast('toast.emergencyMedkit', { name: t(unit.nameKey) }, 'good');
      return;
    }
    // Одинокий герой сам приходит в себя после короткого обморока: союзника для спасения нет.
    if (unit.faction === 'player' && unit.comaTimer <= COMA_DURATION - 12) {
      wakeSoloHero(unit, 24, 0.06);
      pushLog('log.selfRecover', { name: t(unit.nameKey) }, 'good');
      showToast('toast.selfRecover', { name: t(unit.nameKey) }, 'good');
      return;
    }
    unit.poolTimer = (unit.poolTimer === undefined ? 0.5 : unit.poolTimer) - dt;
    if (unit.poolTimer <= 0) {
      unit.poolTimer = rnd(2.4, 4.2);
      stainBlood(unit.x + rnd(-13, 13), unit.y + rnd(-10, 10), 11 + totalBleed * 2.2, { alpha: 0.34 });
    }
    if (unit.comaTimer <= 0) killUnit(unit, 'cause.bloodLoss', unit.lastDamageFrom ? findUnit(unit.lastDamageFrom) : null, {});
  }
}

function wakeSoloHero(unit, bloodAfter, healRatio) {
  unit.blood = bloodAfter;
  unit.state = 'active';
  unit.comaTimer = 0;
  unit.order = null;
  unit.attackId = null;
  PARTS.forEach(function stabilizeWound(part) {
    unit.parts[part].bleed = 0;
    if (!unit.parts[part].severed && unit.parts[part].hp > 0) unit.parts[part].hp = Math.min(unit.parts[part].max, unit.parts[part].hp + unit.parts[part].max * healRatio);
  });
  addFloater(unit.x, unit.y - 32, 'float.awake', null, '#e0e1d8', 12);
}

function separateUnits() {
  for (let i = 0; i < S.units.length; i += 1) {
    const a = S.units[i];
    if (a.state !== 'active') continue;
    for (let j = i + 1; j < S.units.length; j += 1) {
      const b = S.units[j];
      if (b.state !== 'active') continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minDist = a.radius + b.radius - 1;
      const distSq = dx * dx + dy * dy;
      if (distSq > 0.0001 && distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const push = (minDist - dist) * 0.5;
        const nx = dx / dist;
        const ny = dy / dist;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      }
    }
  }
  S.units.forEach(function fixCollision(unit) {
    if (unit.state === 'active') resolveObstacleCollisions(unit);
  });
}

function updateCarriedPositions() {
  S.units.forEach(function syncCorpse(corpse) {
    if (!corpse.carriedById) return;
    const carrier = findUnit(corpse.carriedById);
    if (!carrier || carrier.state === 'dead' || carrier.carriedCorpseId !== corpse.id) { corpse.carriedById = null; return; }
    if (!carrier.moving) {
      corpse.x = carrier.x - Math.cos(carrier.angle) * 15;
      corpse.y = carrier.y - Math.sin(carrier.angle) * 15;
    }
    corpse.angle = carrier.angle;
  });
}

export function stepSimulation(dt) {
  if (S.paused || S.gameEnded) return;
  S.simTime += dt;
  S.units.forEach(function updateUnit(unit) {
    unit.attackCd = Math.max(0, unit.attackCd - dt);
    unit.attackAnim = Math.max(0, unit.attackAnim - dt * 3.9);
    unit.hitFlash = Math.max(0, unit.hitFlash - dt * 3.6);
    unit.stagger = Math.max(0, unit.stagger - dt);
    unit.useCooldown = Math.max(0, unit.useCooldown - dt);
    unit.healLock = Math.max(0, unit.healLock - dt);
    if (unit.state !== 'active') {
      unit.moving = false; unit.moveSpeed = 0; unit.vx = 0; unit.vy = 0;
    }
    updateBleedingAndNeeds(unit, dt);
    if (unit.state === 'active') {
      if (unit.faction === 'player') updatePlayerOrder(unit, dt);
      else updateBanditAI(unit, dt);
    }
  });
  separateUnits();
  updateCarriedPositions();
  updateEffects(dt);
}

