// Свободное развитие одинокого героя: опыт, уровни и навыки без сюжетных ограничений.
import { S, findUnit } from './state.js';
import { clamp } from './utils.js';
import { t } from './i18n.js';
import { pushLog, showToast } from './fx.js';

export const MAX_LEVEL = 30;

export const SKILLS = Object.freeze([
  { id: 'steelEdge', branch: 'combat', maxRank: 3, glyph: '⚔', nameKey: 'skill.steelEdge.name', descKey: 'skill.steelEdge.desc' },
  { id: 'butcher', branch: 'combat', maxRank: 3, glyph: '✕', nameKey: 'skill.butcher.name', descKey: 'skill.butcher.desc' },
  { id: 'ironHide', branch: 'body', maxRank: 3, glyph: '⬟', nameKey: 'skill.ironHide.name', descKey: 'skill.ironHide.desc' },
  { id: 'fieldMedic', branch: 'body', maxRank: 3, glyph: '+', nameKey: 'skill.fieldMedic.name', descKey: 'skill.fieldMedic.desc' },
  { id: 'beastOfBurden', branch: 'survival', maxRank: 3, glyph: '▣', nameKey: 'skill.beastOfBurden.name', descKey: 'skill.beastOfBurden.desc' },
  { id: 'ashArtisan', branch: 'survival', maxRank: 3, glyph: '⚒', nameKey: 'skill.ashArtisan.name', descKey: 'skill.ashArtisan.desc' }
]);

export function createProgression() {
  const skills = {};
  SKILLS.forEach(function emptySkill(skill) { skills[skill.id] = 0; });
  return {
    xp: 0,
    skillPoints: 0,
    growthLevel: 1,
    skills: skills,
    stats: { kills: 0, looted: 0, crafted: 0, damageDealt: 0, parleys: 0 }
  };
}

export function ensureProgression(unit) {
  if (!unit || unit.faction !== 'player') return null;
  const base = createProgression();
  const data = unit.progression && typeof unit.progression === 'object' ? unit.progression : base;
  data.xp = Math.max(0, Math.floor(Number(data.xp) || 0));
  data.skillPoints = Math.max(0, Math.floor(Number(data.skillPoints) || 0));
  data.growthLevel = clamp(Math.floor(Number(data.growthLevel) || 1), 1, MAX_LEVEL);
  data.skills = Object.assign({}, base.skills, data.skills || {});
  SKILLS.forEach(function normalizeSkill(skill) { data.skills[skill.id] = clamp(Math.floor(Number(data.skills[skill.id]) || 0), 0, skill.maxRank); });
  data.stats = Object.assign({}, base.stats, data.stats || {});
  Object.keys(data.stats).forEach(function normalizeStat(key) { data.stats[key] = Math.max(0, Math.floor(Number(data.stats[key]) || 0)); });
  // Удаляем устаревшее служебное поле старых сохранений.
  delete data.story;
  unit.progression = data;
  return data;
}

export function getHero() {
  return findUnit('p_kai') || S.units.find(function playerUnit(unit) { return unit.faction === 'player'; }) || null;
}

export function xpForNextLevel(level) {
  return level >= MAX_LEVEL ? 0 : 90 + (level - 1) * 55;
}

export function getLevelInfo(unit) {
  const data = ensureProgression(unit);
  if (!data) return { level: 1, xp: 0, next: 90, totalXp: 0, percent: 0, max: false };
  let level = 1;
  let remaining = data.xp;
  while (level < MAX_LEVEL) {
    const need = xpForNextLevel(level);
    if (remaining < need) break;
    remaining -= need;
    level += 1;
  }
  const next = xpForNextLevel(level);
  return { level: level, xp: remaining, next: next, totalXp: data.xp, percent: level >= MAX_LEVEL ? 100 : clamp(remaining / next, 0, 1) * 100, max: level >= MAX_LEVEL };
}

function applyLevelGrowth(unit, levelsGained, newLevel) {
  const data = ensureProgression(unit);
  if (!data || levelsGained <= 0) return;
  data.skillPoints += levelsGained;
  data.growthLevel = newLevel;
  unit.skill = Math.min(0.92, (unit.skill || 0.5) + levelsGained * 0.018);
  Object.keys(unit.parts).forEach(function growPart(part) {
    const info = unit.parts[part];
    if (info.severed) return;
    info.max += levelsGained;
    if (info.hp > 0) info.hp = Math.min(info.max, info.hp + levelsGained);
  });
}

export function grantXP(unit, amount, reason) {
  if (!unit || unit.faction !== 'player' || unit.state === 'dead') return 0;
  const data = ensureProgression(unit);
  const gained = Math.max(0, Math.round(Number(amount) || 0));
  if (!data || gained <= 0) return 0;
  const before = getLevelInfo(unit);
  data.xp += gained;
  const after = getLevelInfo(unit);
  if (after.level > before.level) {
    applyLevelGrowth(unit, after.level - before.level, after.level);
    const points = after.level - before.level;
    showToast('prog.levelUp', { level: after.level, points: points }, 'good');
    pushLog('log.levelUp', { name: t(unit.nameKey), level: after.level }, 'good');
  }
  if (reason === 'craft') data.stats.crafted += 1;
  else if (reason === 'loot') data.stats.looted += 1;
  else if (reason === 'parley') data.stats.parleys += 1;
  S.ui.inventoryVersion = '';
  S.ui.inspectorVersion = '';
  return gained;
}

export function getSkillRank(unit, skillId) {
  if (!unit || unit.faction !== 'player') return 0;
  const skills = unit.progression && unit.progression.skills;
  return skills && Number.isFinite(skills[skillId]) ? clamp(Math.floor(skills[skillId]), 0, 3) : 0;
}

export function canUpgradeSkill(unit, skillId) {
  const data = unit && unit.faction === 'player' ? unit.progression : null;
  const skill = SKILLS.find(function findSkill(entry) { return entry.id === skillId; });
  return !!(data && skill && data.skillPoints > 0 && (data.skills[skillId] || 0) < skill.maxRank);
}

export function upgradeSkill(unit, skillId) {
  if (!canUpgradeSkill(unit, skillId)) return false;
  const data = ensureProgression(unit);
  const skill = SKILLS.find(function findSkill(entry) { return entry.id === skillId; });
  data.skills[skillId] = (data.skills[skillId] || 0) + 1;
  data.skillPoints -= 1;
  const name = t(skill.nameKey);
  pushLog('log.skillLearned', { name: t(unit.nameKey), skill: name, rank: data.skills[skillId] }, 'good');
  showToast('prog.skillLearned', { skill: name, rank: data.skills[skillId] }, 'good');
  S.ui.inventoryVersion = '';
  S.ui.inspectorVersion = '';
  S.ui.squadVersion = '';
  return true;
}
