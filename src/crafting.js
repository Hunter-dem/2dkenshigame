// Полевой крафт из переносимых материалов выбранного бойца.
import { S } from './state.js';
import { ITEM_INFO, WEAPONS, ARMORS } from './config.js';
import { giveWeaponToUnit, giveArmorToUnit } from './items.js';
import { pushLog, showToast, addFloater } from './fx.js';
import { t } from './i18n.js';
import { rnd } from './utils.js';
import { getSkillRank, grantXP } from './progression.js';

export const RECIPES = Object.freeze([
  { id: 'field_medkit', category: 'medical', nameKey: 'recipe.fieldMedkit.name', descKey: 'recipe.fieldMedkit.desc', output: { kind: 'item', id: 'medkit', count: 1 }, cost: { scrap: 2, cloth: 1 } },
  { id: 'pipe', category: 'weapon', nameKey: 'recipe.pipe.name', descKey: 'recipe.pipe.desc', output: { kind: 'weapon', id: 'pipe' }, cost: { scrap: 3 } },
  { id: 'club', category: 'weapon', nameKey: 'recipe.club.name', descKey: 'recipe.club.desc', output: { kind: 'weapon', id: 'club' }, cost: { scrap: 4, cloth: 1 } },
  { id: 'crowbar', category: 'weapon', nameKey: 'recipe.crowbar.name', descKey: 'recipe.crowbar.desc', output: { kind: 'weapon', id: 'crowbar' }, cost: { scrap: 5, parts: 1 } },
  { id: 'blade', category: 'weapon', nameKey: 'recipe.blade.name', descKey: 'recipe.blade.desc', output: { kind: 'weapon', id: 'blade' }, cost: { scrap: 6, parts: 2 } },
  { id: 'cleaver', category: 'weapon', nameKey: 'recipe.cleaver.name', descKey: 'recipe.cleaver.desc', output: { kind: 'weapon', id: 'cleaver' }, cost: { scrap: 8, parts: 2, cloth: 1 } },
  { id: 'rags', category: 'armor', nameKey: 'recipe.rags.name', descKey: 'recipe.rags.desc', output: { kind: 'armor', id: 'rags' }, cost: { scrap: 2, cloth: 3 } },
  { id: 'hide', category: 'armor', nameKey: 'recipe.hide.name', descKey: 'recipe.hide.desc', output: { kind: 'armor', id: 'hide' }, cost: { scrap: 6, cloth: 3, parts: 1 } },
  { id: 'scrap_armor', category: 'armor', nameKey: 'recipe.scrapArmor.name', descKey: 'recipe.scrapArmor.desc', output: { kind: 'armor', id: 'scrap' }, cost: { scrap: 12, cloth: 2, parts: 3 } }
]);

export function getRecipeById(id) {
  return RECIPES.find(function find(recipe) { return recipe.id === id; }) || null;
}

export function canCraft(recipe, unit) {
  return !getRecipeBlockReason(recipe, unit);
}

export function getRecipeOutputName(recipe) {
  if (recipe.output.kind === 'item') return t(ITEM_INFO[recipe.output.id].nameKey);
  if (recipe.output.kind === 'weapon') return t(WEAPONS[recipe.output.id].nameKey);
  return t(ARMORS[recipe.output.id].nameKey);
}

export function getRecipeBlockReason(recipe, unit) {
  if (!unit || unit.state !== 'active' || unit.faction !== 'player') return 'craft.needWorker';
  for (const item of Object.keys(recipe.cost)) {
    if ((unit.inventory[item] || 0) < recipe.cost[item]) return 'craft.notEnough';
  }
  return '';
}

export function craftRecipe(recipeId, unit) {
  const recipe = getRecipeById(recipeId);
  if (!recipe) return false;
  const reason = getRecipeBlockReason(recipe, unit);
  if (reason) {
    if (reason === 'craft.notEnough') showToast('toast.craftNotEnough', null, 'danger');
    else showToast('toast.selectFighter', null, 'danger');
    return false;
  }
  Object.keys(recipe.cost).forEach(function spend(item) {
    unit.inventory[item] = (unit.inventory[item] || 0) - recipe.cost[item];
  });
  const artisanRank = getSkillRank(unit, 'ashArtisan');
  let savedItem = '';
  if (artisanRank > 0) {
    Object.keys(recipe.cost).some(function trySave(item) {
      if (recipe.cost[item] > 0 && rnd() < artisanRank * 0.14) { unit.inventory[item] = (unit.inventory[item] || 0) + 1; savedItem = item; return true; }
      return false;
    });
  }
  if (recipe.output.kind === 'item') unit.inventory[recipe.output.id] = (unit.inventory[recipe.output.id] || 0) + (recipe.output.count || 1);
  else if (recipe.output.kind === 'weapon') giveWeaponToUnit(unit, recipe.output.id);
  else if (recipe.output.kind === 'armor') giveArmorToUnit(unit, recipe.output.id);
  const itemName = getRecipeOutputName(recipe);
  grantXP(unit, (recipe.output.kind === 'item' ? 14 : 22) * (1 + artisanRank * 0.15), 'craft');
  if (savedItem) pushLog('log.craftSaved', { name: t(unit.nameKey), item: t(ITEM_INFO[savedItem].nameKey) }, 'good');
  addFloater(unit.x, unit.y - 30, 'float.crafted', { item: itemName }, '#d2b171', 12);
  pushLog('log.crafted', { name: t(unit.nameKey), item: itemName }, 'good');
  showToast('toast.crafted', { item: itemName }, 'good');
  S.ui.inventoryVersion = '';
  S.ui.inspectorVersion = '';
  S.ui.lootVersion = '';
  return true;
}

