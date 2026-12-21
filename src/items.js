// Инвентарь, вес, переноска тел и операции обыска.
import { S, findUnit, getLootSource, nextIdValue, inventory } from './state.js';
import { ITEM_INFO, WEAPONS, ARMORS, OUTFITS, PARTS, BASE_CARRY_LIMIT, WORLD } from './config.js';
import { distance } from './utils.js';
import { t } from './i18n.js';
import { pushLog, showToast, addFloater, spawnDustPuff } from './fx.js';
import { getSkillRank, grantXP } from './progression.js';

export function getCorpseWeight(unit) {
  let weight = 38;
  const inv = unit.inventory;
  weight += inv.food * ITEM_INFO.food.weight;
  weight += inv.medkit * ITEM_INFO.medkit.weight;
  weight += inv.scrap * ITEM_INFO.scrap.weight;
  weight += (inv.cloth || 0) * ITEM_INFO.cloth.weight;
  weight += (inv.parts || 0) * ITEM_INFO.parts.weight;
  inv.weapons.forEach(function addWeapon(weaponId) {
    weight += (WEAPONS[weaponId] || WEAPONS.fists).weight;
  });
  inv.armors.forEach(function addArmor(armorId) {
    weight += (ARMORS[armorId] || ARMORS.none).weight;
  });
  (inv.outfits || []).forEach(function addOutfit(outfitId) {
    weight += (OUTFITS[outfitId] || OUTFITS.wraith).weight;
  });
  if (unit.weapon) weight += (WEAPONS[unit.weapon] || WEAPONS.fists).weight;
  if (unit.armor) weight += (ARMORS[unit.armor] || ARMORS.none).weight;
  if (unit.outfit) weight += (OUTFITS[unit.outfit] || OUTFITS.wraith).weight;
  return weight;
}

export function getCarryWeight(unit) {
  let weight = 0;
  const inv = unit.inventory;
  weight += inv.food * ITEM_INFO.food.weight;
  weight += inv.medkit * ITEM_INFO.medkit.weight;
  weight += inv.scrap * ITEM_INFO.scrap.weight;
  weight += (inv.cloth || 0) * ITEM_INFO.cloth.weight;
  weight += (inv.parts || 0) * ITEM_INFO.parts.weight;
  inv.weapons.forEach(function addWeapon(weaponId) {
    weight += (WEAPONS[weaponId] || WEAPONS.fists).weight;
  });
  inv.armors.forEach(function addArmor(armorId) {
    weight += (ARMORS[armorId] || ARMORS.none).weight;
  });
  (inv.outfits || []).forEach(function addOutfit(outfitId) {
    weight += (OUTFITS[outfitId] || OUTFITS.wraith).weight;
  });
  if (unit.weapon) weight += (WEAPONS[unit.weapon] || WEAPONS.fists).weight;
  if (unit.armor) weight += (ARMORS[unit.armor] || ARMORS.none).weight;
  if (unit.outfit) weight += (OUTFITS[unit.outfit] || OUTFITS.wraith).weight;
  if (unit.carriedCorpseId) {
    const corpse = findUnit(unit.carriedCorpseId);
    if (corpse) weight += getCorpseWeight(corpse);
  }
  return weight;
}

export function getCarryLimit(unit) {
  return BASE_CARRY_LIMIT + (unit.role === 'brute' ? 8 : 0) + getSkillRank(unit, 'beastOfBurden') * 5;
}

export function getWeightSpeedFactor(unit) {
  const limit = getCarryLimit(unit);
  const over = getCarryWeight(unit) - limit;
  if (over <= 0) return 1;
  const penalty = 0.62 * (1 - getSkillRank(unit, 'beastOfBurden') * 0.12);
  return Math.max(0.38, Math.min(1, 1 - (over / (limit * 1.55)) * penalty));
}

export function dropCarriedCorpse(unit) {
  if (!unit.carriedCorpseId) return;
  const corpse = findUnit(unit.carriedCorpseId);
  unit.carriedCorpseId = null;
  if (!corpse) return;
  corpse.carriedById = null;
  const angle = unit.angle + Math.PI / 2;
  corpse.x = Math.max(24, Math.min(WORLD.w - 24, unit.x + Math.cos(angle) * 22));
  corpse.y = Math.max(24, Math.min(WORLD.h - 24, unit.y + Math.sin(angle) * 22));
  corpse.angle = unit.angle + (Math.random() - 0.5) * 1.6;
  addFloater(corpse.x, corpse.y - 20, 'float.bodyDropped', null, '#aa9d85', 10);
}

export function toggleCarryCorpse(unit, corpse) {
  if (!unit || !corpse || unit.faction !== 'player' || unit.state !== 'active') {
    showToast('toast.carryActiveOnly', null, 'danger');
    return false;
  }
  if (corpse.state !== 'coma' && corpse.state !== 'dead') {
    showToast('toast.corpseResists', null, 'danger');
    return false;
  }
  if (unit.carriedCorpseId === corpse.id) {
    dropCarriedCorpse(unit);
    pushLog('log.bodyDropped', { name: t(unit.nameKey) });
    return true;
  }
  if (corpse.carriedById && corpse.carriedById !== unit.id) {
    const carrier = findUnit(corpse.carriedById);
    showToast('toast.carriedOther', { name: carrier ? t(carrier.nameKey) : t('status.active') }, 'danger');
    return false;
  }
  if (unit.carriedCorpseId) dropCarriedCorpse(unit);
  unit.carriedCorpseId = corpse.id;
  corpse.carriedById = unit.id;
  corpse.x = unit.x - Math.cos(unit.angle) * 15;
  corpse.y = unit.y - Math.sin(unit.angle) * 15;
  corpse.angle = unit.angle;
  if (S.activeLoot && S.activeLoot.kind === 'unit' && S.activeLoot.id === corpse.id && S.activeLooterId !== unit.id) closeLoot();
  addFloater(unit.x, unit.y - 28, 'float.bodyStowed', { weight: Math.round(getCorpseWeight(corpse)) }, '#c29a62', 10);
  pushLog('log.carry', { name: t(unit.nameKey), corpse: t(corpse.nameKey) });
  return true;
}

export function getLootEntries(source) {
  const result = [];
  if (!source) return result;
  const bag = source.kind === 'unit' ? source.inventory : source.loot;
  if (!bag) return result;
  ['scrap', 'cloth', 'parts', 'medkit', 'food'].forEach(function addItem(item) {
    if (bag[item] > 0) {
      const info = ITEM_INFO[item];
      result.push({
        key: 'item:' + item,
        label: t(info.nameKey),
        note: t(info.noteKey),
        count: bag[item],
        weight: bag[item] * info.weight,
        type: 'item',
        item: item
      });
    }
  });
  if (source.kind === 'unit' && source.weapon && WEAPONS[source.weapon]) {
    const weapon = WEAPONS[source.weapon];
    result.push({
      key: 'weapon:equip', label: t(weapon.nameKey), note: t('loot.noteWeapon', { weight: weapon.weight.toFixed(1) }),
      count: 1, weight: weapon.weight, type: 'weapon', weaponId: weapon.id
    });
  }
  bag.weapons.forEach(function addBagWeapon(weaponId, index) {
    const weapon = WEAPONS[weaponId];
    if (!weapon) return;
    result.push({
      key: 'weapon:bag:' + index, label: t(weapon.nameKey), note: t('loot.noteWeapon', { weight: weapon.weight.toFixed(1) }),
      count: 1, weight: weapon.weight, type: 'weapon', weaponId: weaponId, index: index
    });
  });
  if (source.kind === 'unit' && source.armor && ARMORS[source.armor]) {
    const armor = ARMORS[source.armor];
    result.push({
      key: 'armor:equip', label: t(armor.nameKey), note: t('loot.noteArmor', { weight: armor.weight.toFixed(1) }),
      count: 1, weight: armor.weight, type: 'armor', armorId: armor.id
    });
  }
  bag.armors.forEach(function addBagArmor(armorId, index) {
    const armor = ARMORS[armorId];
    if (!armor) return;
    result.push({
      key: 'armor:bag:' + index, label: t(armor.nameKey), note: t('loot.noteArmor', { weight: armor.weight.toFixed(1) }),
      count: 1, weight: armor.weight, type: 'armor', armorId: armorId, index: index
    });
  });
  if (source.kind === 'unit' && source.outfit && OUTFITS[source.outfit]) {
    const outfit = OUTFITS[source.outfit];
    result.push({
      key: 'outfit:equip', label: t(outfit.nameKey), note: t('loot.noteOutfit', { weight: outfit.weight.toFixed(1) }),
      count: 1, weight: outfit.weight, type: 'outfit', outfitId: outfit.id
    });
  }
  (bag.outfits || []).forEach(function addBagOutfit(outfitId, index) {
    const outfit = OUTFITS[outfitId];
    if (!outfit) return;
    result.push({
      key: 'outfit:bag:' + index, label: t(outfit.nameKey), note: t('loot.noteOutfit', { weight: outfit.weight.toFixed(1) }),
      count: 1, weight: outfit.weight, type: 'outfit', outfitId: outfitId, index: index
    });
  });
  return result;
}

export function getLootTotalWeight(source) {
  return getLootEntries(source).reduce(function sum(total, entry) { return total + entry.weight; }, 0);
}

export function weaponScore(weaponId) {
  if (!weaponId || !WEAPONS[weaponId]) return 0;
  const weapon = WEAPONS[weaponId];
  return ((weapon.minDmg + weapon.maxDmg) * 0.5 / weapon.cooldown) + weapon.reach * 0.055 + weapon.bleed * 2.8 + weapon.sever * 4;
}

export function armorScore(armorId) {
  if (!armorId || !ARMORS[armorId]) return 0;
  const armor = ARMORS[armorId];
  return PARTS.reduce(function sum(total, part) { return total + (armor.armor[part] || 0); }, 0);
}

export function giveWeaponToUnit(unit, weaponId) {
  if (!WEAPONS[weaponId]) return;
  const canWield = (unit.parts.larm.hp > 0 && !unit.parts.larm.severed && !unit.parts.larm.fractured) ||
    (unit.parts.rarm.hp > 0 && !unit.parts.rarm.severed && !unit.parts.rarm.fractured);
  if (canWield && weaponScore(weaponId) > weaponScore(unit.weapon)) {
    const old = unit.weapon;
    unit.weapon = weaponId;
    if (old) unit.inventory.weapons.push(old);
  } else {
    unit.inventory.weapons.push(weaponId);
  }
}

export function giveArmorToUnit(unit, armorId) {
  if (!ARMORS[armorId]) return;
  if (armorScore(armorId) > armorScore(unit.armor)) {
    const old = unit.armor;
    unit.armor = armorId;
    if (old) unit.inventory.armors.push(old);
  } else {
    unit.inventory.armors.push(armorId);
  }
}

export function giveOutfitToUnit(unit, outfitId) {
  if (!unit || !OUTFITS[outfitId]) return false;
  if (!Array.isArray(unit.inventory.outfits)) unit.inventory.outfits = [];
  unit.inventory.outfits.push(outfitId);
  return true;
}

export function equipOwnedOutfit(unit, outfitId) {
  if (!unit || !OUTFITS[outfitId] || !Array.isArray(unit.inventory.outfits)) return false;
  if (unit.outfit === outfitId) return false;
  const index = unit.inventory.outfits.indexOf(outfitId);
  if (index === -1) return false;
  unit.inventory.outfits.splice(index, 1);
  if (unit.outfit) unit.inventory.outfits.push(unit.outfit);
  unit.outfit = outfitId;
  return true;
}

export function canLootAtRange(source, taker) {
  if (!source || !taker) return false;
  if (source.kind === 'unit' && source.carriedById === taker.id) return true;
  const sourceRadius = source.kind === 'unit' ? source.radius : source.r;
  return distance(source.x, source.y, taker.x, taker.y) <= sourceRadius + 46;
}

export function takeLootEntry(source, taker, key, quiet) {
  if (!source || !taker || taker.state !== 'active' || !canLootAtRange(source, taker)) return false;
  const bag = source.kind === 'unit' ? source.inventory : source.loot;
  if (!bag) return false;
  const partsKey = key.split(':');
  let takenLabel = '';
  if (partsKey[0] === 'item') {
    const item = partsKey[1];
    if (!bag[item] || bag[item] <= 0) return false;
    bag[item] -= 1;
    taker.inventory[item] = (taker.inventory[item] || 0) + 1;
    takenLabel = t(ITEM_INFO[item].nameKey);
  } else if (partsKey[0] === 'weapon') {
    let weaponId = null;
    if (partsKey[1] === 'equip') {
      if (source.kind !== 'unit' || !source.weapon) return false;
      weaponId = source.weapon;
      source.weapon = null;
    } else if (partsKey[1] === 'bag') {
      const index = Number(partsKey[2]);
      if (!Number.isInteger(index) || index < 0 || index >= bag.weapons.length) return false;
      weaponId = bag.weapons.splice(index, 1)[0];
    }
    if (!weaponId || !WEAPONS[weaponId]) return false;
    giveWeaponToUnit(taker, weaponId);
    takenLabel = t(WEAPONS[weaponId].nameKey);
  } else if (partsKey[0] === 'armor') {
    let armorId = null;
    if (partsKey[1] === 'equip') {
      if (source.kind !== 'unit' || !source.armor) return false;
      armorId = source.armor;
      source.armor = null;
    } else if (partsKey[1] === 'bag') {
      const index = Number(partsKey[2]);
      if (!Number.isInteger(index) || index < 0 || index >= bag.armors.length) return false;
      armorId = bag.armors.splice(index, 1)[0];
    }
    if (!armorId || !ARMORS[armorId]) return false;
    giveArmorToUnit(taker, armorId);
    takenLabel = t(ARMORS[armorId].nameKey);
  } else if (partsKey[0] === 'outfit') {
    let outfitId = null;
    if (partsKey[1] === 'equip') {
      if (source.kind !== 'unit' || !source.outfit) return false;
      outfitId = source.outfit;
      source.outfit = null;
    } else if (partsKey[1] === 'bag') {
      const index = Number(partsKey[2]);
      if (!Array.isArray(bag.outfits) || !Number.isInteger(index) || index < 0 || index >= bag.outfits.length) return false;
      outfitId = bag.outfits.splice(index, 1)[0];
    }
    if (!outfitId || !OUTFITS[outfitId]) return false;
    giveOutfitToUnit(taker, outfitId);
    takenLabel = t(OUTFITS[outfitId].nameKey);
  }
  if (source.kind === 'container') source.depleted = getLootEntries(source).length === 0;
  if (takenLabel) grantXP(taker, partsKey[0] === 'item' ? 3 : 10, 'loot');
  if (!quiet && takenLabel) addFloater(taker.x, taker.y - 26, 'float.lootItem', { item: takenLabel.toUpperCase() }, '#c5ad77', 9);
  S.ui.lootVersion = '';
  return true;
}

export function takeAllLoot() {
  const source = getLootSource(S.activeLoot);
  const taker = findUnit(S.activeLooterId);
  if (!source || !taker || taker.state !== 'active' || !canLootAtRange(source, taker)) return 0;
  let count = 0;
  let guard = 0;
  while (getLootEntries(source).length > 0 && guard < 60) {
    guard += 1;
    const first = getLootEntries(source)[0];
    if (!takeLootEntry(source, taker, first.key, true)) break;
    count += 1;
  }
  if (count > 0) {
    const weight = getCarryWeight(taker);
    const limit = getCarryLimit(taker);
    pushLog('log.looted', { name: t(taker.nameKey), count: count, weight: weight.toFixed(1) }, 'good');
    if (weight > limit) showToast('toast.overload', { weight: weight.toFixed(1), limit: limit });
    else addFloater(taker.x, taker.y - 30, 'float.lootCollected', null, '#c5ad77', 10);
  }
  return count;
}

export function openLoot(ref, looter) {
  if (!getLootSource(ref) || !looter || looter.state !== 'active') return;
  S.activeLoot = { kind: ref.kind, id: ref.id };
  S.activeLooterId = looter.id;
  const game = document.getElementById('game');
  if (game) game.classList.add('looting');
  const panel = document.getElementById('lootPanel');
  if (panel) panel.hidden = false;
  S.ui.lootVersion = '';
}

export function closeLoot() {
  S.activeLoot = null;
  S.activeLooterId = null;
  const panel = document.getElementById('lootPanel');
  if (panel) panel.hidden = true;
  const game = document.getElementById('game');
  if (game) game.classList.remove('looting');
  S.ui.lootVersion = '';
}

