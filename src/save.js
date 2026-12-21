// Настройки и автосохранение партии в localStorage.
import { S, emptyInventory } from './state.js';
import { WORLD, SAVE_KEY, SETTINGS_KEY, VALID_LANGS, VALID_THEMES, PARTS } from './config.js';
import { replaceArray } from './utils.js';

export function loadSettings() {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { lang: 'ru', theme: 'rust' };
    const parsed = JSON.parse(raw);
    return {
      lang: VALID_LANGS.includes(parsed.lang) ? parsed.lang : 'ru',
      theme: VALID_THEMES.includes(parsed.theme) ? parsed.theme : 'rust'
    };
  } catch (error) {
    return { lang: 'ru', theme: 'rust' };
  }
}

export function saveSettings(settings) {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ lang: settings.lang, theme: settings.theme }));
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
      shacks: S.shacks,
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
  replaceArray(S.units, data.units || []);
  S.units.forEach(function normalizeUnit(unit) {
    unit.inventory = Object.assign(emptyInventory(), unit.inventory || {});
    if (!Array.isArray(unit.inventory.weapons)) unit.inventory.weapons = [];
    if (!Array.isArray(unit.inventory.armors)) unit.inventory.armors = [];
    PARTS.forEach(function ensurePart(part) {
      if (!unit.parts || !unit.parts[part]) {
        unit.parts = unit.parts || {};
        unit.parts[part] = { hp: 1, max: 1, bleed: 0, severed: false, fractured: false, fractureTimer: 0 };
      }
      if (unit.parts[part].bleed === undefined) unit.parts[part].bleed = 0;
      if (unit.parts[part].fractureTimer === undefined) unit.parts[part].fractureTimer = 0;
    });
    if (unit.buildingId === undefined) unit.buildingId = null;
  });
  S.containers.length = 0;
  (data.containers || []).forEach(function addContainer(container) {
    container.kind = 'container';
    container.loot = Object.assign(emptyInventory(), container.loot || {});
    S.containers.push(container);
  });
  replaceArray(S.shacks, data.shacks || []);
  replaceArray(S.limbs, data.limbs || []);
  replaceArray(S.logs, data.logs || []);
  replaceArray(S.decals, data.decals || []);
  Object.keys(S.squads).forEach(function clearSquad(key) { delete S.squads[key]; });
  Object.keys(data.squads || {}).forEach(function addSquad(key) {
    S.squads[key] = data.squads[key];
    if (S.squads[key].morale === undefined) S.squads[key].morale = 100;
    if (S.squads[key].brokenUntil === undefined) S.squads[key].brokenUntil = 0;
  });
  S.simTime = data.simTime || 0;
  S.nextId = data.nextId || 1;
  S.gameEnded = !!data.gameEnded;
  S.worldClearedAnnounced = !!data.worldClearedAnnounced;
  S.aimPart = data.aimPart || 'any';
  S.selection.length = 0;
  (data.selection || []).forEach(function addSelected(id) { S.selection.push(id); });
  S.focusPlayerId = data.focusPlayerId || null;
  S.focusTarget = null;
  S.hovered = null;
  S.activeLoot = data.activeLoot || null;
  S.activeLooterId = data.activeLooterId || null;
  if (data.camera) {
    S.camera.x = data.camera.x;
    S.camera.y = data.camera.y;
    S.camera.zoom = data.camera.zoom || 0.9;
  }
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

