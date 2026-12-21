// Настройки и автосохранение партии в localStorage.
import { S, emptyInventory } from './state.js';
import { WORLD, SAVE_KEY, SETTINGS_KEY, VALID_LANGS, VALID_THEMES, PARTS, STARTING_OUTFITS } from './config.js';
import { replaceArray } from './utils.js';
import { ensureProgression } from './progression.js';
import { normalizeAppearance, normalizeOutfit, defaultOutfitForUnit } from './appearance.js';

export function loadSettings() {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { lang: 'ru', theme: VALID_THEMES[0], starterOutfit: STARTING_OUTFITS[0] };
    const parsed = JSON.parse(raw);
    return {
      lang: VALID_LANGS.includes(parsed.lang) ? parsed.lang : 'ru',
      theme: VALID_THEMES[0],
      starterOutfit: STARTING_OUTFITS.includes(parsed.starterOutfit) ? parsed.starterOutfit : STARTING_OUTFITS[0]
    };
  } catch (error) {
    return { lang: 'ru', theme: VALID_THEMES[0], starterOutfit: STARTING_OUTFITS[0] };
  }
}

export function saveSettings(settings) {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ lang: settings.lang, theme: settings.theme, starterOutfit: settings.starterOutfit }));
  } catch (error) {
    // Приватный режим может запрещать запись, игра продолжает работать без сохранения настроек.
  }
}

export function readSave() {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || data.version !== WORLD.saveVersion || !Array.isArray(data.units) || data.units.length === 0) return null;
    return data;
  } catch (error) {
    return null;
  }
}

export function getSaveMeta() {
  const data = readSave();
  if (!data) return null;
  return { savedAt: data.savedAt || Date.now(), simTime: data.simTime || 0 };
}

export function refreshSaveAvailability() {
  const data = readSave();
  S.save.available = !!data;
  S.save.meta = data ? { savedAt: data.savedAt || Date.now(), simTime: data.simTime || 0 } : null;
  return S.save.available;
}

export function writeSave() {
  if (S.mode !== 'game' || !S.units.length) return false;
  try {
    const data = {
      version: WORLD.saveVersion,
      savedAt: Date.now(),
      simTime: S.simTime,
      nextId: S.nextId,
      gameEnded: S.gameEnded,
      worldClearedAnnounced: S.worldClearedAnnounced,
      aimPart: S.aimPart,
      selection: S.selection.slice(),
      focusPlayerId: S.focusPlayerId,
      activeLoot: S.activeLoot ? { kind: S.activeLoot.kind, id: S.activeLoot.id } : null,
      activeLooterId: S.activeLooterId,
      camera: { x: S.camera.x, y: S.camera.y, zoom: S.camera.zoom },
      units: S.units,
      squads: S.squads,
      containers: S.containers,
      limbs: S.limbs,
      logs: S.logs,
      decals: S.decals.slice(-3500)
    };
    const raw = JSON.stringify(data);
    window.localStorage.setItem(SAVE_KEY, raw);
    S.save.available = true;
    S.save.meta = { savedAt: data.savedAt, simTime: S.simTime };
    S.ui.lastSaveTime = data.savedAt;
    return true;
  } catch (error) {
    return false;
  }
}

export function applySaveData(data) {
  if (!data) return false;
  const savedUnits = data.units || [];
  const keptPlayer = savedUnits.find(function mainHero(unit) { return unit.faction === 'player' && unit.id === 'p_kai'; }) || savedUnits.find(function firstPlayer(unit) { return unit.faction === 'player'; });
  replaceArray(S.units, savedUnits.filter(function keepSingleHero(unit) { return unit.faction !== 'player' || unit === keptPlayer; }));
  if (keptPlayer) ensureProgression(keptPlayer);
  S.units.forEach(function normalizeUnit(unit, unitIndex) {
    unit.inventory = Object.assign(emptyInventory(), unit.inventory || {});
    if (!Array.isArray(unit.inventory.weapons)) unit.inventory.weapons = [];
    if (!Array.isArray(unit.inventory.armors)) unit.inventory.armors = [];
    if (!Array.isArray(unit.inventory.outfits)) unit.inventory.outfits = [];
    unit.outfit = normalizeOutfit(unit.outfit, defaultOutfitForUnit(unit, unitIndex));
    unit.appearance = unit.faction === 'player'
      ? normalizeAppearance(unit.appearance)
      : normalizeAppearance(unit.appearance, unit.paletteSeed || unit.id);
    PARTS.forEach(function ensurePart(part) {
      if (!unit.parts || !unit.parts[part]) {
        unit.parts = unit.parts || {};
        unit.parts[part] = { hp: 1, max: 1, bleed: 0, severed: false, fractured: false, fractureTimer: 0 };
      }
      if (unit.parts[part].bleed === undefined) unit.parts[part].bleed = 0;
      if (unit.parts[part].fractureTimer === undefined) unit.parts[part].fractureTimer = 0;
    });
  });
  S.containers.length = 0;
  (data.containers || []).forEach(function addContainer(container) {
    container.kind = 'container';
    container.loot = Object.assign(emptyInventory(), container.loot || {});
    if (!Array.isArray(container.loot.weapons)) container.loot.weapons = [];
    if (!Array.isArray(container.loot.armors)) container.loot.armors = [];
    if (!Array.isArray(container.loot.outfits)) container.loot.outfits = [];
    S.containers.push(container);
  });
  replaceArray(S.limbs, data.limbs || []);
  replaceArray(S.logs, data.logs || []);
  replaceArray(S.decals, data.decals || []);
  Object.keys(S.squads).forEach(function clearSquad(key) { delete S.squads[key]; });
  Object.keys(data.squads || {}).forEach(function addSquad(key) {
    S.squads[key] = data.squads[key];
    if (S.squads[key].morale === undefined) S.squads[key].morale = 100;
    if (S.squads[key].brokenUntil === undefined) S.squads[key].brokenUntil = 0;
    if (S.squads[key].challengeCooldownUntil === undefined) S.squads[key].challengeCooldownUntil = 0;
    if (S.squads[key].parleyUntil === undefined) S.squads[key].parleyUntil = 0;
    // Диалог не сохраняется вместе с партией: после загрузки банда спокойно продолжает патруль.
    S.squads[key].talkState = null;
    S.squads[key].envoyId = null;
    S.squads[key].challengeUntil = 0;
  });
  if (keptPlayer) S.squads.player = { id: 'player', faction: 'player', memberIds: [keptPlayer.id] };
  S.simTime = data.simTime || 0;
  S.nextId = data.nextId || 1;
  S.gameEnded = !!data.gameEnded;
  S.worldClearedAnnounced = !!data.worldClearedAnnounced;
  S.aimPart = data.aimPart || 'any';
  S.selection.length = 0;
  (data.selection || []).forEach(function addSelected(id) { if (S.selection.indexOf(id) === -1 && S.units.some(function exists(unit) { return unit.id === id; })) S.selection.push(id); });
  if (!S.selection.length && keptPlayer && keptPlayer.state === 'active') S.selection.push(keptPlayer.id);
  S.focusPlayerId = keptPlayer ? keptPlayer.id : (data.focusPlayerId || null);
  S.focusTarget = null;
  S.hovered = null;
  S.activeLoot = data.activeLoot || null;
  S.activeLooterId = data.activeLooterId || null;
  if (data.camera) {
    S.camera.x = data.camera.x;
    S.camera.y = data.camera.y;
    S.camera.zoom = data.camera.zoom || 1.38;
  }
  S.camera.follow = true;
  S.particles.length = 0;
  S.floaters.length = 0;
  S.ui.logVersion = S.logs.length;
  S.ui.renderedLogVersion = -1;
  S.ui.inspectorVersion = '';
  S.ui.lootVersion = '';
  S.ui.squadVersion = '';
  S.ui.resourceVersion = '';
  return true;
}

