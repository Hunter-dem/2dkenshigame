// Развитие одинокого героя: опыт, уровни, навыки и сюжет о пробуждении маяка.
import { S, findUnit } from './state.js';
import { clamp, distance } from './utils.js';
import { t } from './i18n.js';
import { pushLog, showToast } from './fx.js';

export const MAX_LEVEL = 30;
export const STORY_TOTAL_RELAYS = 3;

export const SKILLS = Object.freeze([
  { id: 'steelEdge', branch: 'combat', maxRank: 3, glyph: '⚔', nameKey: 'skill.steelEdge.name', descKey: 'skill.steelEdge.desc' },
  { id: 'butcher', branch: 'combat', maxRank: 3, glyph: '✕', nameKey: 'skill.butcher.name', descKey: 'skill.butcher.desc' },
  { id: 'ironHide', branch: 'body', maxRank: 3, glyph: '⬟', nameKey: 'skill.ironHide.name', descKey: 'skill.ironHide.desc' },
  { id: 'fieldMedic', branch: 'body', maxRank: 3, glyph: '+', nameKey: 'skill.fieldMedic.name', descKey: 'skill.fieldMedic.desc' },
  { id: 'beastOfBurden', branch: 'survival', maxRank: 3, glyph: '▣', nameKey: 'skill.beastOfBurden.name', descKey: 'skill.beastOfBurden.desc' },
  { id: 'ashArtisan', branch: 'survival', maxRank: 3, glyph: '⚒', nameKey: 'skill.ashArtisan.name', descKey: 'skill.ashArtisan.desc' }
]);

// Три ретранслятора ведут от старта через спорные земли к старой радиомачте на востоке.
export const STORY_RELAYS = Object.freeze([
  { id: 'echo1', x: 1740, y: 2580, radius: 58, xp: 120, nameKey: 'story.relay1.name' },
  { id: 'echo2', x: 2860, y: 1760, radius: 62, xp: 165, nameKey: 'story.relay2.name' },
  { id: 'echo3', x: 4100, y: 2460, radius: 66, xp: 210, nameKey: 'story.relay3.name' }
]);

export const STORY_BEACON = Object.freeze({
  id: 'harpy', x: 5320, y: 2260, radius: 82, xp: 420, nameKey: 'story.beacon.name'
});

export function createProgression() {
  const skills = {};
  SKILLS.forEach(function emptySkill(skill) { skills[skill.id] = 0; });
  return {
    xp: 0,
    skillPoints: 0,
    growthLevel: 1,
    skills: skills,
    story: { chapter: 0, foundRelays: [], completedAt: 0 },
    stats: { kills: 0, looted: 0, crafted: 0, damageDealt: 0 }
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
  data.story = Object.assign({}, base.story, data.story || {});
  data.story.chapter = clamp(Math.floor(Number(data.story.chapter) || 0), 0, STORY_TOTAL_RELAYS + 1);
  data.story.foundRelays = Array.isArray(data.story.foundRelays) ? Array.from(new Set(data.story.foundRelays.filter(function knownRelay(id) { return STORY_RELAYS.some(function relay(entry) { return entry.id === id; }); }))) : [];
  data.story.completedAt = Math.max(0, Number(data.story.completedAt) || 0);
  data.stats = Object.assign({}, base.stats, data.stats || {});
  Object.keys(data.stats).forEach(function normalizeStat(key) { data.stats[key] = Math.max(0, Math.floor(Number(data.stats[key]) || 0)); });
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

export function getStoryState(unit) {
  const hero = unit || getHero();
  const data = hero ? ensureProgression(hero) : null;
  return data ? data.story : { chapter: 0, foundRelays: [], completedAt: 0 };
}

export function getActiveObjective(unit) {
  const hero = unit || getHero();
  const story = getStoryState(hero);
  if (story.chapter < STORY_TOTAL_RELAYS) {
    const relay = STORY_RELAYS[story.chapter];
    return { kind: 'relay', id: relay.id, x: relay.x, y: relay.y, radius: relay.radius, nameKey: relay.nameKey, index: story.chapter + 1, total: STORY_TOTAL_RELAYS };
  }
  if (story.chapter === STORY_TOTAL_RELAYS) return { kind: 'beacon', id: STORY_BEACON.id, x: STORY_BEACON.x, y: STORY_BEACON.y, radius: STORY_BEACON.radius, nameKey: STORY_BEACON.nameKey, index: STORY_TOTAL_RELAYS, total: STORY_TOTAL_RELAYS };
  return null;
}

export function getStoryNodes(unit) {
  const hero = unit || getHero();
  const story = getStoryState(hero);
  const nodes = STORY_RELAYS.map(function relayNode(relay, index) {
    return {
      id: relay.id, kind: 'relay', x: relay.x, y: relay.y, radius: relay.radius, nameKey: relay.nameKey,
      state: story.foundRelays.includes(relay.id) ? 'done' : index === story.chapter ? 'active' : 'dormant'
    };
  });
  nodes.push({
    id: STORY_BEACON.id, kind: 'beacon', x: STORY_BEACON.x, y: STORY_BEACON.y, radius: STORY_BEACON.radius, nameKey: STORY_BEACON.nameKey,
    state: story.chapter > STORY_TOTAL_RELAYS ? 'done' : story.chapter === STORY_TOTAL_RELAYS ? 'active' : 'dormant'
  });
  return nodes;
}

export function updateProgression() {
  const hero = getHero();
  if (!hero || hero.state !== 'active') return;
  const data = ensureProgression(hero);
  const chapter = data.story.chapter;
  if (chapter < STORY_TOTAL_RELAYS) {
    const relay = STORY_RELAYS[chapter];
    if (distance(hero.x, hero.y, relay.x, relay.y) > relay.radius) return;
    data.story.foundRelays.push(relay.id);
    data.story.chapter += 1;
    grantXP(hero, relay.xp, 'story');
    pushLog('log.relayFound', { index: chapter + 1, total: STORY_TOTAL_RELAYS, xp: relay.xp }, 'good');
    showToast('story.relayFound', { index: chapter + 1, total: STORY_TOTAL_RELAYS, xp: relay.xp }, 'good');
    S.ui.squadVersion = '';
    S.ui.inspectorVersion = '';
    return;
  }
  if (chapter === STORY_TOTAL_RELAYS && distance(hero.x, hero.y, STORY_BEACON.x, STORY_BEACON.y) <= STORY_BEACON.radius) {
    data.story.chapter = STORY_TOTAL_RELAYS + 1;
    data.story.completedAt = S.simTime;
    grantXP(hero, STORY_BEACON.xp, 'story');
    pushLog('log.beaconAwake', { name: t(hero.nameKey) }, 'good');
    showToast('story.beaconAwake', { name: t(hero.nameKey) }, 'good');
    S.ui.storyModalPending = true;
    S.ui.endMode = 'story';
    S.paused = true;
  }
}
