// Хибара, распределение работ и стройка из собранного лома.
import { S, findUnit, findShack, nextIdValue, activeSelectedUnits, getLootSource } from './state.js';
import { SHACK_COST } from './config.js';
import { distance } from './utils.js';
import { t } from './i18n.js';
import { pushLog, showToast, addFloater, spawnDustPuff, spawnSparks } from './fx.js';
import { canPlaceShack } from './world.js';
import { closeLoot } from './items.js';

export function stopShelter(unit) {
  unit.sheltering = false;
  unit.shelterId = null;
}

export function detachBuilderForOrder(unit) {
  if (!unit.buildingId) return;
  const shack = findShack(unit.buildingId);
  if (shack && !shack.built && shack.builderId === unit.id) {
    shack.builderId = null;
    shack.paused = true;
  }
  unit.buildingId = null;
}

export function interruptBuilder(unit) {
  if (!unit.buildingId) return;
  const shack = findShack(unit.buildingId);
  if (shack && !shack.built && shack.builderId === unit.id) {
    shack.builderId = null;
    shack.paused = false;
    pushLog('log.buildPaused', null, 'danger');
  }
  unit.buildingId = null;
}

export function getSquadScrap() {
  return S.units.reduce(function sum(total, unit) {
    return total + (unit.faction === 'player' && unit.state === 'active' ? unit.inventory.scrap : 0);
  }, 0);
}

export function spendSquadScrap(amount, preferredIds) {
  if (getSquadScrap() < amount) return false;
  const ordered = [];
  (preferredIds || []).map(findUnit).forEach(function addPreferred(unit) {
    if (unit && unit.faction === 'player' && unit.state === 'active' && ordered.indexOf(unit) === -1) ordered.push(unit);
  });
  S.units.forEach(function addOther(unit) {
    if (unit.faction === 'player' && unit.state === 'active' && ordered.indexOf(unit) === -1) ordered.push(unit);
  });
  let left = amount;
  ordered.forEach(function takeScrap(unit) {
    if (left <= 0) return;
    const take = Math.min(left, unit.inventory.scrap);
    unit.inventory.scrap -= take;
    left -= take;
  });
  return left === 0;
}

export function toggleBuildMode() {
  if (S.gameEnded) return;
  if (S.buildMode) {
    S.buildMode = false;
    return;
  }
  if (S.shacks.length > 0) {
    if (S.shacks[0].built) showToast('toast.shackExists');
    else showToast('toast.shackBuilding', { percent: Math.round(S.shacks[0].progress * 100) });
    return;
  }
  if (getSquadScrap() < SHACK_COST) {
    showToast('toast.needScrap', { need: SHACK_COST, have: getSquadScrap() }, 'danger');
    return;
  }
  if (!activeSelectedUnits().length) {
    showToast('toast.selectActive', null, 'danger');
    return;
  }
  S.buildMode = true;
}

export function assignBuilder(shack, preferredUnit) {
  if (!shack || shack.built) return null;
  let builder = preferredUnit && preferredUnit.faction === 'player' && preferredUnit.state === 'active' && !preferredUnit.sheltering ? preferredUnit : null;
  if (!builder) {
    let bestScore = Infinity;
    S.units.forEach(function chooseWorker(unit) {
      if (unit.faction !== 'player' || unit.state !== 'active' || unit.sheltering) return;
      const score = distance(unit.x, unit.y, shack.x, shack.y) - (S.selection.indexOf(unit.id) !== -1 ? 120 : 0);
      if (score < bestScore) {
        bestScore = score;
        builder = unit;
      }
    });
  }
  if (!builder) return null;
  if (shack.builderId && shack.builderId !== builder.id) {
    const previous = findUnit(shack.builderId);
    if (previous) {
      previous.buildingId = null;
      if (previous.order && previous.order.type === 'build') previous.order = null;
    }
  }
  detachBuilderForOrder(builder);
  stopShelter(builder);
  shack.builderId = builder.id;
  shack.paused = false;
  builder.buildingId = shack.id;
  builder.order = { type: 'build', targetId: shack.id };
  builder.attackId = null;
  if (builder.id === S.activeLooterId) closeLoot();
  return builder;
}

export function placeShack(x, y) {
  if (!canPlaceShack(x, y)) {
    showToast('toast.shackBlocked', null, 'danger');
    return null;
  }
  if (!spendSquadScrap(SHACK_COST, S.selection)) {
    showToast('toast.noScrap', null, 'danger');
    return null;
  }
  const shack = {
    id: nextIdValue('shack'), kind: 'shack', x: x, y: y, progress: 0, built: false,
    builderId: null, paused: false, announcedStage: 0, sparkTimer: 0, finishedAt: -1
  };
  S.shacks.push(shack);
  S.buildMode = false;
  const builder = assignBuilder(shack, activeSelectedUnits()[0] || null);
  spawnDustPuff(x, y, 12);
  if (builder) {
    pushLog('log.framePlaced', { name: t(builder.nameKey) }, 'normal');
    showToast('toast.buildStart', { name: t(builder.nameKey) });
  } else {
    pushLog('log.framePlacedEmpty', null, 'normal');
  }
  return shack;
}

export function getShackWorkPoint(shack, unit) {
  const side = unit && unit.id === 'p_nira' ? 1 : -1;
  return { x: shack.x - 50, y: shack.y + side * 19 };
}

export function completeShack(shack) {
  shack.progress = 1;
  shack.built = true;
  shack.finishedAt = S.simTime;
  shack.paused = false;
  const builder = findUnit(shack.builderId);
  if (builder) {
    builder.order = null;
    builder.buildingId = null;
    builder.buildingAnim = 0;
  }
  shack.builderId = null;
  spawnDustPuff(shack.x, shack.y, 18);
  spawnSparks(shack.x - 35, shack.y, 18);
  addFloater(shack.x, shack.y - 56, 'float.buildComplete', null, '#d1b174', 15);
  pushLog('log.shackBuilt', null, 'good');
  showToast('toast.shackReady', null, 'good');
}

export function ensureBuilders() {
  S.shacks.forEach(function checkShack(shack) {
    if (shack.built || shack.paused) return;
    const assigned = shack.builderId ? findUnit(shack.builderId) : null;
    const valid = assigned && assigned.state === 'active' && !assigned.sheltering && assigned.buildingId === shack.id && assigned.order && assigned.order.type === 'build';
    if (valid) return;
    if (assigned && assigned.buildingId === shack.id) assigned.buildingId = null;
    shack.builderId = null;
    const replacement = assignBuilder(shack, null);
    if (replacement && shack.progress > 0) pushLog('log.builderChanged', { name: t(replacement.nameKey) }, 'normal');
  });
}

