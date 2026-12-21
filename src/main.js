// Точка входа: меню, запуск партии, игровой цикл и публичный мост для проверок.
import { S, findUnit, getLootSource, resetCollections, activeSelectedUnits } from './state.js';
import {
  WORLD, FIXED_DT, MAX_STEP_COUNT, PARTS, PART_INFO, LIMB_PARTS, WEAPONS,
  VALID_LANGS, VALID_THEMES, AUTOSAVE_INTERVAL, START_POSITION, ZOOM_MIN, ZOOM_MAX, SAVE_KEY, CAMERA_START_ZOOM, STARTING_OUTFITS
} from './config.js';
import { rnd, clamp, setRandomSeed, formatTime } from './utils.js';
import { setLanguage, getLanguage, t } from './i18n.js';
import * as SAVE from './save.js';
import * as World from './world.js';
import * as Items from './items.js';
import * as Entities from './entities.js';
import * as Combat from './combat.js';
import * as Crafting from './crafting.js';
import * as FX from './fx.js';
import * as Renderer from './renderer.js';
import * as Input from './input.js';
import * as UI from './ui.js';
import { getMoveSpeedFactor, getUsableLegs } from './body.js';
import * as Progression from './progression.js';
import * as Dialogue from './dialogue.js';
import { normalizeAppearance } from './appearance.js';

let lastFrameTime = 0;
let accumulator = 0;
let lastUiTime = 0;
let lastMapTime = 0;
let lastSaveTime = 0;

function applySettingsToDocument() {
  S.settings.lang = VALID_LANGS.includes(S.settings.lang) ? S.settings.lang : 'ru';
  S.settings.theme = VALID_THEMES.includes(S.settings.theme) ? S.settings.theme : VALID_THEMES[0];
  setLanguage(S.settings.lang);
  document.body.dataset.lang = S.settings.lang;
  document.body.dataset.theme = S.settings.theme;
  document.documentElement.lang = S.settings.lang;
}

function initializeDust() {
  S.dustMotes.length = 0;
  for (let i = 0; i < 115; i += 1) {
    S.dustMotes.push({ x: rnd(0, 1), y: rnd(0, 1), speed: rnd(0.6, 1.7), size: rnd(0.5, 2.1), alpha: rnd(0.05, 0.22), phase: rnd(0, Math.PI * 2) });
  }
}

function resetTransientUi() {
  S.ui.logVersion = S.logs.length;
  S.ui.renderedLogVersion = -1;
  S.ui.inspectorVersion = ''; S.ui.lootVersion = ''; S.ui.squadVersion = ''; S.ui.resourceVersion = ''; S.ui.menuVersion = '';
  S.ui.toast = null; S.ui.toastTimer = 0; S.ui.minimapDragging = false; S.ui.inventoryView = 'bag';
  S.dialogue = null; S.dialogueWasPaused = false;
  S.helpOpen = false; S.settingsOpen = false; S.inventoryOpen = false; S.helpWasPaused = false; S.settingsWasPaused = false; S.inventoryWasPaused = false;
  S.pointer.down = false; S.pointer.panning = false; S.pointer.selecting = false; S.pointer.moved = false; S.pointer.button = -1; S.pointer.inside = false; S.pointer.longPress = false;
  Object.keys(S.keys).forEach(function clearKey(code) { S.keys[code] = false; });
}

export function newGame() {
  resetCollections();
  resetTransientUi();
  S.mode = 'game'; S.simTime = 0; S.nextId = 1; S.paused = false; S.timeScale = 1; S.gameEnded = false; S.worldClearedAnnounced = false;
  S.runtime.accumulator = 0; S.runtime.lastSaveTime = performance.now();
  setRandomSeed(WORLD.seed ^ 0x6a09e667);
  World.initializeObstacles();
  World.initializeContainers();
  Entities.initializeSquadsAndUnits();
  World.paintTerrain();
  S.decalReplay = false;
  initializeDust();
  S.selection.push('p_kai'); S.focusPlayerId = 'p_kai'; S.focusTarget = null; S.aimPart = 'any';
  S.camera.zoom = CAMERA_START_ZOOM; S.camera.x = START_POSITION.x; S.camera.y = START_POSITION.y - 30; S.camera.follow = true;
  Renderer.snapFollowCamera();
  UI.showGameLayer();
  UI.applyStaticTranslations();
  FX.pushLog('log.initial1', null, 'normal');
  FX.pushLog('log.initial2', null, 'good');
  UI.updateUI(); Renderer.drawMinimap();
  lastFrameTime = performance.now(); accumulator = 0; lastUiTime = 0; lastMapTime = 0; lastSaveTime = performance.now();
  SAVE.writeSave();
  SAVE.refreshSaveAvailability();
}

export function continueGame() {
  const data = SAVE.readSave();
  if (!data) { SAVE.refreshSaveAvailability(); UI.renderMenu(); return false; }
  resetCollections(); resetTransientUi();
  setRandomSeed(WORLD.seed ^ 0x6a09e667);
  World.initializeObstacles();
  World.paintTerrain();
  S.mode = 'game'; S.paused = false; S.timeScale = 1;
  SAVE.applySaveData(data);
  const savedLoot = S.activeLoot ? { kind: S.activeLoot.kind, id: S.activeLoot.id } : null;
  const savedLooter = S.activeLooterId;
  initializeDust();
  World.replayDecals(S.decals);
  S.mode = 'game';
  UI.showGameLayer();
  UI.applyStaticTranslations();
  if (savedLoot && savedLooter && getLootSource(savedLoot) && findUnit(savedLooter)) {
    S.activeLoot = savedLoot; S.activeLooterId = savedLooter; document.getElementById('game').classList.add('looting');
  } else { S.activeLoot = null; S.activeLooterId = null; }
  Renderer.clampCamera();
  Renderer.snapFollowCamera();
  S.ui.logVersion = S.logs.length; S.ui.renderedLogVersion = -1; S.ui.inspectorVersion = ''; S.ui.lootVersion = ''; S.ui.squadVersion = ''; S.ui.resourceVersion = '';
  UI.updateUI(); Renderer.drawMinimap();
  FX.showToast('save.loaded', null, 'good');
  lastFrameTime = performance.now(); accumulator = 0; lastUiTime = 0; lastMapTime = 0; lastSaveTime = performance.now();
  return true;
}

export function toMenu() {
  if (S.mode === 'game') SAVE.writeSave();
  S.mode = 'menu'; S.paused = true; S.helpOpen = false; S.settingsOpen = false; S.inventoryOpen = false;
  SAVE.refreshSaveAvailability();
  UI.showMenu();
  if (document.getElementById('settingsModal')) document.getElementById('settingsModal').hidden = true;
  if (document.getElementById('helpModal')) document.getElementById('helpModal').hidden = true;
  resetCollections();
  accumulator = 0;
}

function togglePause() {
  if (S.mode !== 'game' || S.helpOpen || S.settingsOpen || S.inventoryOpen || S.gameEnded || S.dialogue) return;
  S.paused = !S.paused; UI.updatePauseUi();
  if (S.paused) { SAVE.writeSave(); SAVE.refreshSaveAvailability(); }
}

function toggleSpeed() { if (S.mode === 'game') S.timeScale = S.timeScale === 1 ? 2 : 1; }

function talkNearest(unitId) {
  if (S.mode !== 'game' || S.gameEnded || S.helpOpen || S.settingsOpen || S.inventoryOpen) return false;
  const target = unitId ? findUnit(unitId) : Dialogue.findTalkTarget();
  if (!target) { FX.showToast('toast.noTalkTarget', null); UI.updateUI(); return false; }
  const opened = Dialogue.startDialogue(target);
  UI.updateUI();
  return opened;
}

function chooseDialogue(choiceId) {
  if (!S.dialogue) return false;
  const result = Dialogue.chooseDialogue(choiceId);
  if (result.close) Dialogue.closeDialogue();
  UI.updateUI();
  return true;
}

function closeDialogueAction() {
  if (!S.dialogue) return false;
  Dialogue.closeDialogue();
  UI.updateUI();
  return true;
}

function setTheme(themeId) {
  const unifiedTheme = VALID_THEMES[0];
  if (S.settings.theme === unifiedTheme && document.body.dataset.theme === unifiedTheme) return unifiedTheme;
  S.settings.theme = unifiedTheme; document.body.dataset.theme = unifiedTheme; SAVE.saveSettings(S.settings); UI.invalidateUI();
  if (S.mode === 'menu') UI.renderMenu(); else { UI.refreshSettingsIfOpen(); UI.updateUI(); }
  return unifiedTheme;
}

function setLanguageAction(lang) {
  if (!VALID_LANGS.includes(lang) || S.settings.lang === lang) return;
  S.settings.lang = lang; applySettingsToDocument(); SAVE.saveSettings(S.settings); UI.invalidateUI();
  if (S.mode === 'menu') UI.renderMenu(); else {
    UI.applyStaticTranslations(); UI.refreshSettingsIfOpen();
    if (S.helpOpen) { UI.closeHelp(); UI.openHelp(); }
    UI.updateUI();
  }
}

function setStarterOutfitAction(outfitId) {
  if (!STARTING_OUTFITS.includes(outfitId) || S.settings.starterOutfit === outfitId) return S.settings.starterOutfit;
  S.settings.starterOutfit = outfitId;
  SAVE.saveSettings(S.settings);
  if (S.mode === 'menu') { S.ui.menuVersion = ''; UI.renderMenu(); }
  return S.settings.starterOutfit;
}

function onResize() {
  Renderer.resizeCanvas();
  S.ui.menuVersion = '';
  if (S.mode === 'menu') UI.renderMenu();
}

function onBeforeUnload() { if (S.mode === 'game') SAVE.writeSave(); }

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
  lastFrameTime = now;
  S.runtime.realTime = now / 1000;
  S.view.realTime += dt;

  if (S.mode === 'menu') {
    accumulator = 0;
    window.requestAnimationFrame(frame);
    return;
  }

  Input.updateCameraFromKeys(dt);
  Renderer.updateFollowCamera(dt);
  if (!S.paused && !S.gameEnded && !S.helpOpen && !S.settingsOpen && !S.inventoryOpen) {
    accumulator += dt * S.timeScale;
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < MAX_STEP_COUNT) { Entities.stepSimulation(FIXED_DT); accumulator -= FIXED_DT; steps += 1; }
    if (steps >= MAX_STEP_COUNT) accumulator = 0;
  } else accumulator = 0;

  UI.tickToast(dt);
  Input.refreshPointer();
  Renderer.renderWorld();
  if (now - lastMapTime >= 100) { Renderer.drawMinimap(); lastMapTime = now; }
  if (now - lastUiTime >= 110) { UI.updateUI(); lastUiTime = now; }
  if (S.gameEnded && document.getElementById('endModal').hidden) UI.updateUI();
  if (now - lastSaveTime >= AUTOSAVE_INTERVAL * 1000 && !S.gameEnded) { SAVE.writeSave(); lastSaveTime = now; }
  window.requestAnimationFrame(frame);
}

function snapshotState() {
  return {
    mode: S.mode, simTime: S.simTime, paused: S.paused, timeScale: S.timeScale, inventoryOpen: S.inventoryOpen, gameEnded: S.gameEnded,
    language: getLanguage(), theme: S.settings.theme, starterOutfit: S.settings.starterOutfit, aimPart: S.aimPart, selection: S.selection.slice(), focusPlayerId: S.focusPlayerId,
    activeLoot: S.activeLoot ? { kind: S.activeLoot.kind, id: S.activeLoot.id } : null, activeLooterId: S.activeLooterId,
    camera: { x: S.camera.x, y: S.camera.y, zoom: S.camera.zoom, follow: S.camera.follow }, map: { w: WORLD.w, h: WORLD.h },
    renderStats: Object.assign({}, S.renderStats),
    saveAvailable: S.save.available,
    squads: Object.keys(S.squads).reduce(function copySquads(result, id) {
      const squad = S.squads[id];
      result[id] = { morale: squad.morale === undefined ? 100 : squad.morale, brokenUntil: squad.brokenUntil || 0, alertUntil: squad.alertUntil || 0, targetId: squad.targetId || null };
      return result;
    }, {}),
    logs: S.logs.map(function entry(line) { return { time: line.time, text: t(line.key, line.vars), key: line.key, type: line.type }; }),
    units: S.units.map(function unitSnapshot(unit) {
      const parts = {}; PARTS.forEach(function partCopy(part) { const info = unit.parts[part]; parts[part] = { hp: info.hp, max: info.max, bleed: info.bleed, severed: info.severed, fractured: info.fractured, fractureTimer: info.fractureTimer }; });
      return {
        id: unit.id, name: t(unit.nameKey), nameKey: unit.nameKey, faction: unit.faction, squadId: unit.squadId, role: unit.role,
        x: unit.x, y: unit.y, state: unit.state, comaTimer: unit.comaTimer, blood: unit.blood, hunger: unit.hunger,
        weight: Items.getCarryWeight(unit), carryLimit: Items.getCarryLimit(unit), moveSpeed: unit.baseSpeed * getMoveSpeedFactor(unit), moveFactor: getMoveSpeedFactor(unit), usableLegs: getUsableLegs(unit),
        weapon: unit.weapon, armor: unit.armor, outfit: unit.outfit, appearance: JSON.parse(JSON.stringify(normalizeAppearance(unit.appearance))),
        inventory: { food: unit.inventory.food, medkit: unit.inventory.medkit, scrap: unit.inventory.scrap, cloth: unit.inventory.cloth || 0, parts: unit.inventory.parts || 0, weapons: unit.inventory.weapons.slice(), armors: unit.inventory.armors.slice(), outfits: (unit.inventory.outfits || []).slice() },
        parts: parts, order: unit.order ? JSON.parse(JSON.stringify(unit.order)) : null,
        carriedCorpseId: unit.carriedCorpseId, carriedById: unit.carriedById, attackCd: unit.attackCd,
        progression: unit.progression ? JSON.parse(JSON.stringify(unit.progression)) : null
      };
    }),
    containers: S.containers.map(function containerSnapshot(container) { return { id: container.id, name: t(container.nameKey), type: container.type, x: container.x, y: container.y, depleted: container.depleted, entries: Items.getLootEntries(container).length }; }),
    limbs: S.limbs.map(function limbSnapshot(limb) { return { id: limb.id, part: limb.part, x: limb.x, y: limb.y, settled: limb.settled, age: limb.age }; }),
    activeEntries: Items.getLootEntries(getLootSource(S.activeLoot)).map(function entryKey(entry) { return entry.key + ':' + entry.count; }),
    totals: {
      scrap: S.units.reduce(function sum(total, unit) { return total + (unit.faction === 'player' && unit.state === 'active' ? unit.inventory.scrap : 0); }, 0),
      cloth: S.units.reduce(function sum(total, unit) { return total + (unit.faction === 'player' && unit.state === 'active' ? (unit.inventory.cloth || 0) : 0); }, 0),
      parts: S.units.reduce(function sum(total, unit) { return total + (unit.faction === 'player' && unit.state === 'active' ? (unit.inventory.parts || 0) : 0); }, 0),
      banditsActive: S.units.filter(function activeBandit(unit) { return unit.faction === 'bandits' && unit.state === 'active'; }).length,
      playersStanding: S.units.filter(function standing(unit) { return unit.faction === 'player' && (unit.state === 'active' || unit.state === 'coma'); }).length,
      units: S.units.length, containers: S.containers.length, camps: S.camps.length, obstacles: S.obstacles.length
    }
  };
}

function buildDebugBridge() {
  window.__ASHES__ = {
    snapshot: snapshotState,
    newGame: newGame,
    continueGame: continueGame,
    toMenu: toMenu,
    reset: newGame,
    save: function saveDebug() { const ok = SAVE.writeSave(); SAVE.refreshSaveAvailability(); return ok; },
    hasSave: function hasSaveDebug() { return !!SAVE.readSave(); },
    setTheme: setTheme,
    setLanguage: setLanguageAction,
    setStarterOutfit: setStarterOutfitAction,
    openSettings: UI.openSettings,
    closeSettings: UI.closeSettings,
    openHelp: UI.openHelp,
    closeHelp: UI.closeHelp,
    openInventory: UI.openInventory,
    closeInventory: UI.closeInventory,
    togglePause: togglePause,
    setPaused: function setPaused(value) { S.paused = !!value; UI.updatePauseUi(); return S.paused; },
    setTimeScale: function setScale(value) { S.timeScale = value === 2 ? 2 : 1; return S.timeScale; },
    step: function stepDebug(seconds) {
      if (S.mode !== 'game') return null;
      const wasPaused = S.paused; S.paused = false;
      const count = Math.max(1, Math.round(seconds / FIXED_DT));
      for (let i = 0; i < count; i += 1) { if (S.gameEnded) break; Entities.stepSimulation(FIXED_DT); }
      S.paused = S.dialogue ? true : wasPaused; UI.updateUI(); Renderer.drawMinimap(); return snapshotState();
    },
    select: function selectDebug(ids, primary) { Input.setSelection(Array.isArray(ids) ? ids : [ids], true); if (primary) S.focusPlayerId = primary; UI.updateUI(); return S.selection.slice(); },
    aim: function aimDebug(part) { S.aimPart = part && PART_INFO[part] ? part : 'any'; S.ui.inspectorVersion = ''; UI.updateUI(); return S.aimPart; },
    move: function moveDebug(x, y) { return Entities.issueMoveOrder(S.selection, x, y); },
    attack: function attackDebug(targetId) { return Entities.issueAttackOrder(S.selection, findUnit(targetId)); },
    interact: function interactDebug(kind, id) {
      if (kind === 'unit') { const target = findUnit(id); if (target && target.state === 'active') return Entities.issueAttackOrder(S.selection, target); if (target && target.faction === 'player' && target.state === 'coma') return Entities.issueRescueOrder(S.selection, target); }
      return Entities.issueLootOrder(S.selection, getLootSource({ kind: kind, id: id }));
    },
    takeAll: function takeAllDebug() { const count = Items.takeAllLoot(); UI.updateUI(); return count; },
    carry: function carryDebug(corpseId) { const corpse = findUnit(corpseId), carrier = activeSelectedUnits()[0]; return corpse && carrier ? Items.toggleCarryCorpse(carrier, corpse) : false; },
    carryCurrent: function carryCurrentDebug() { UI.handleCommand('carry'); return snapshotState(); },
    heal: function healDebug(sourceId, targetId) { const ok = Combat.useMedkit(findUnit(sourceId), findUnit(targetId), false); UI.updateUI(); return ok; },
    eat: function eatDebug(unitId) { const ok = Combat.eatFood(findUnit(unitId), false); UI.updateUI(); return ok; },
    craft: function craftDebug(recipeId, unitId) { const ok = Crafting.craftRecipe(recipeId, findUnit(unitId || S.focusPlayerId)); UI.updateUI(); return ok; },
    progress: function progressDebug(unitId) { const unit = findUnit(unitId || 'p_kai'); return unit ? Object.assign({ level: Progression.getLevelInfo(unit) }, JSON.parse(JSON.stringify(Progression.ensureProgression(unit)))) : null; },
    grantXp: function grantXpDebug(amount, unitId) { const unit = findUnit(unitId || 'p_kai'); const gained = Progression.grantXP(unit, Number(amount) || 0, 'debug'); UI.updateUI(); return gained; },
    upgradeSkill: function upgradeSkillDebug(skillId, unitId) { const ok = Progression.upgradeSkill(findUnit(unitId || 'p_kai'), skillId); UI.updateUI(); return ok; },
    talk: function talkDebug(unitId) { return talkNearest(unitId || undefined); },
    dialogueChoice: function dialogueChoiceDebug(choiceId) { const ok = chooseDialogue(choiceId); const scene = Dialogue.getDialogueScene(); return { ok: ok, active: !!S.dialogue, node: S.dialogue ? S.dialogue.node : null, resultKey: S.dialogue ? S.dialogue.resultKey : null, paused: S.paused, textKey: scene ? scene.textKey : null, choices: scene ? scene.choices : [] }; },
    closeDialogue: closeDialogueAction,
    dialogueState: function dialogueStateDebug() { const scene = Dialogue.getDialogueScene(); if (scene) return { active: true, banditId: scene.bandit.id, squadId: scene.squad.id, node: scene.node, textKey: scene.textKey, choices: scene.choices, parleyUntil: scene.squad.parleyUntil || 0, alertUntil: scene.squad.alertUntil || 0, challengeUntil: scene.squad.challengeUntil || 0 }; const target = Dialogue.findTalkTarget(); const hero = Progression.getHero(); const nearby = target || S.units.filter(function bandit(u) { return u.faction === 'bandits' && u.state === 'active'; }).sort(function(a,b){ return Math.hypot(a.x-hero.x,a.y-hero.y)-Math.hypot(b.x-hero.x,b.y-hero.y); })[0]; const squad = nearby ? S.squads[nearby.squadId] : null; return { active: false, targetId: target ? target.id : null, simTime: S.simTime, nearbySquad: nearby ? nearby.squadId : null, nearbyId: nearby ? nearby.id : null, nearbyDist: nearby ? Math.round(Math.hypot(nearby.x-hero.x,nearby.y-hero.y)) : -1, nearbyThink: nearby && nearby.ai ? nearby.ai.think : null, nearbyMoving: nearby ? nearby.moving : null, parleyUntil: squad ? squad.parleyUntil || 0 : 0, alertUntil: squad ? squad.alertUntil || 0 : 0, challengeUntil: squad ? squad.challengeUntil || 0 : 0, cooldown: squad ? squad.challengeCooldownUntil || 0 : 0 }; },
    recipes: function recipesDebug() { return Crafting.RECIPES.map(function recipe(recipeItem) { return { id: recipeItem.id, cost: Object.assign({}, recipeItem.cost), output: Object.assign({}, recipeItem.output) }; }); },
    damage: function damageDebug(unitId, part, amount, sourceId, weaponId) { const target = findUnit(unitId), source = sourceId ? findUnit(sourceId) : null; if (!target || !PART_INFO[part]) return null; const result = Combat.applyDamage(target, part, amount, source, WEAPONS[weaponId] || WEAPONS.club, {}); UI.updateUI(); return result; },
    collapse: function collapseDebug(unitId, withMedkit) { const target = findUnit(unitId); if (!target) return false; if (withMedkit === false) target.inventory.medkit = 0; Combat.sendToComa(target, 'cause.bloodLoss', null); UI.updateUI(); return true; },
    sever: function severDebug(unitId, part, sourceId) { const target = findUnit(unitId); if (!target || !LIMB_PARTS.includes(part)) return false; Combat.severLimb(target, part, sourceId ? findUnit(sourceId) : null, 'debug'); UI.updateUI(); return true; },
    fracture: function fractureDebug(unitId, part) { const target = findUnit(unitId); if (!target || !LIMB_PARTS.includes(part)) return false; Combat.fractureLimb(target, part); UI.updateUI(); return true; },
    kill: function killDebug(unitId) { const target = findUnit(unitId); if (!target) return false; Combat.killUnit(target, 'cause.exam', null, {}); UI.updateUI(); return true; },
    setPosition: function positionDebug(unitId, x, y) { const unit = findUnit(unitId); if (!unit) return false; unit.x = clamp(x, 20, WORLD.w - 20); unit.y = clamp(y, 20, WORLD.h - 20); Entities.resolveObstacleCollisions(unit); return true; },
    appearance: function appearanceDebug(unitId, changes) { const unit = findUnit(unitId || 'p_kai'); if (!unit) return null; unit.appearance = normalizeAppearance(Object.assign({}, unit.appearance, changes || {})); S.ui.inventoryVersion = ''; S.ui.dialogueVersion = ''; S.ui.squadVersion = ''; UI.updateUI(); return Object.assign({}, unit.appearance); },
    giveOutfit: function giveOutfitDebug(outfitId, unitId) { const unit = findUnit(unitId || 'p_kai'); const ok = Items.giveOutfitToUnit(unit, outfitId); UI.updateUI(); return ok; },
    equipOutfit: function equipOutfitDebug(outfitId, unitId) { const ok = Items.equipOwnedOutfit(findUnit(unitId || 'p_kai'), outfitId); S.ui.inventoryVersion = ''; UI.updateUI(); return ok; },
    cameraTo: function cameraDebug(x, y, zoom) { S.camera.follow = false; S.camera.x = clamp(x, 0, WORLD.w); S.camera.y = clamp(y, 0, WORLD.h); if (zoom) S.camera.zoom = clamp(zoom, ZOOM_MIN, ZOOM_MAX); Renderer.clampCamera(); return { x: S.camera.x, y: S.camera.y, zoom: S.camera.zoom }; },
    cameraFollow: function cameraFollowDebug() { Renderer.snapFollowCamera(); return { x: S.camera.x, y: S.camera.y, zoom: S.camera.zoom, follow: S.camera.follow }; },
    lootEntries: function lootDebug(kind, id) { return Items.getLootEntries(getLootSource({ kind: kind, id: id })).map(function entryCopy(entry) { return { key: entry.key, label: entry.label, count: entry.count, weight: entry.weight }; }); },
    closeLoot: Items.closeLoot,
    formatTime: formatTime
  };
}

function boot() {
  try {
    const settings = SAVE.loadSettings(); S.settings.lang = settings.lang; S.settings.theme = settings.theme;
    applySettingsToDocument();
    Renderer.configureRenderer(document.getElementById('world'), document.getElementById('minimap'));
    UI.bindUI();
    S.actions = {
      newGame: newGame, continueGame: continueGame, toMenu: toMenu, togglePause: togglePause, toggleSpeed: toggleSpeed,
      setTheme: setTheme, setLanguage: setLanguageAction, openHelp: UI.openHelp, closeHelp: UI.closeHelp,
      setStarterOutfit: setStarterOutfitAction,
      openSettings: UI.openSettings, closeSettings: UI.closeSettings, openInventory: UI.openInventory, closeInventory: UI.closeInventory, handleCommand: UI.handleCommand,
      talkNearest: talkNearest, chooseDialogue: chooseDialogue, closeDialogue: closeDialogueAction
    };
    Input.bindWorldInput(Renderer.getWorldCanvas(), document.getElementById('minimap'), document.getElementById('cursorTip'));
    window.addEventListener('resize', onResize);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', function saveWhenHidden() { if (document.visibilityState === 'hidden' && S.mode === 'game') SAVE.writeSave(); });
    SAVE.refreshSaveAvailability();
    const fileWarning = document.getElementById('fileWarning');
    if (fileWarning) fileWarning.hidden = true;
    UI.applyStaticTranslations();
    UI.showMenu();
    buildDebugBridge();
    lastFrameTime = performance.now();
    window.requestAnimationFrame(frame);
  } catch (error) {
    const errorBox = document.getElementById('bootError');
    if (errorBox) { errorBox.hidden = false; errorBox.textContent = t('boot.failed', { error: error && error.message ? error.message : String(error) }); }
    if (window.console && console.error) console.error(error);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

