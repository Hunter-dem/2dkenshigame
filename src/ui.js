// Главное меню, настройки, справка, HUD, инспектор, журнал и обыск.
import {
  S, findUnit, getLootSource, getWeapon, getArmor, activeSelectedUnits
} from './state.js';
import {
  PARTS, LIMB_PARTS, PART_INFO, ITEM_INFO, WEAPONS, ARMORS, THEMES, LANGUAGES, WORLD,
  OUTFITS, OUTFIT_IDS, STARTING_OUTFITS, HAIRSTYLES, HAIR_COLORS, SKIN_TONES, EYE_COLORS
} from './config.js';
import { normalizeAppearance } from './appearance.js';
import { clamp, formatTime, escapeHtml } from './utils.js';
import { t } from './i18n.js';
import {
  getCarryWeight, getCarryLimit, getCorpseWeight, getLootEntries, canLootAtRange,
  takeLootEntry, takeAllLoot, toggleCarryCorpse, dropCarriedCorpse, closeLoot, equipOwnedOutfit
} from './items.js';
import {
  getTotalBleed, getAverageBodyCondition, getStatusKey, getStatusLabel
} from './body.js';
import { useMedkit, eatFood } from './combat.js';
import { RECIPES, canCraft, craftRecipe, getRecipeBlockReason, getRecipeOutputName } from './crafting.js';
import { pushLog, showToast } from './fx.js';
import {
  SKILLS, getHero, ensureProgression, getLevelInfo, getSkillRank,
  canUpgradeSkill, upgradeSkill
} from './progression.js';
import * as Dialogue from './dialogue.js';
import * as Renderer from './renderer.js';

const $ = function id(value) { return document.getElementById(value); };

let menuRoot = null;
let menuVideo = null;
let inspector = null;
let lootPanel = null;
let eventLog = null;
let squadDock = null;
let cursorTip = null;
let toastEl = null;
let pauseBanner = null;
let helpModal = null;
let settingsModal = null;
let inventoryModal = null;
let inventoryContent = null;
let dialogueModal = null;
let dialogueContent = null;
let endModal = null;
let gameLayer = null;

function unitName(unit) {
  return t(unit.nameKey);
}

function invalidate() {
  S.ui.inspectorVersion = '';
  S.ui.lootVersion = '';
  S.ui.squadVersion = '';
  S.ui.resourceVersion = '';
  S.ui.menuVersion = '';
  S.ui.inventoryVersion = '';
  S.ui.dialogueVersion = '';
  S.ui.renderedLogVersion = -1;
}

export function invalidateUI() {
  invalidate();
}

export function bindUI() {
  menuRoot = $('menuRoot');
  menuVideo = $('menuIntro');
  inspector = $('inspector');
  lootPanel = $('lootPanel');
  eventLog = $('eventLog');
  squadDock = $('squadDock');
  cursorTip = $('cursorTip');
  toastEl = $('toast');
  pauseBanner = $('pauseBanner');
  helpModal = $('helpModal');
  settingsModal = $('settingsModal');
  inventoryModal = $('inventoryModal');
  inventoryContent = $('inventoryContent');
  dialogueModal = $('dialogueModal');
  dialogueContent = $('dialogueContent');
  endModal = $('endModal');
  gameLayer = $('gameLayer');

  $('pauseBtn').addEventListener('click', function () { S.actions.togglePause(); });
  $('speedBtn').addEventListener('click', function () { S.actions.toggleSpeed(); });
  $('settingsBtn').addEventListener('click', openSettings);
  $('helpBtn').addEventListener('click', openHelp);
  $('inventoryBtn').addEventListener('click', openInventory);
  $('restartBtn').addEventListener('click', function () { S.actions.newGame(); });
  $('endToMenuBtn').addEventListener('click', function () { S.actions.toMenu(); });
  window.addEventListener('keydown', function menuEnter(event) {
    if (S.mode !== 'menu' || (event.code !== 'Enter' && event.code !== 'NumpadEnter') || event.repeat) return;
    if (event.target && event.target.closest && event.target.closest('button')) return;
    const newButton = document.querySelector('[data-menu-action="new"]');
    if (newButton && !newButton.disabled) { event.preventDefault(); S.actions.newGame(); }
  });

  menuRoot.addEventListener('click', function (event) {
    const action = event.target.closest('[data-menu-action]');
    if (action) {
      const kind = action.getAttribute('data-menu-action');
      if (kind === 'new') S.actions.newGame();
      else if (kind === 'continue' && !action.disabled) S.actions.continueGame();
      return;
    }
    const lang = event.target.closest('[data-menu-lang]');
    if (lang) { S.actions.setLanguage(lang.getAttribute('data-menu-lang')); return; }
    const outfit = event.target.closest('[data-menu-outfit]');
    if (outfit) { S.actions.setStarterOutfit(outfit.getAttribute('data-menu-outfit')); return; }
  });

  squadDock.addEventListener('click', function (event) {
    const card = event.target.closest('[data-unit-id]');
    if (!card) return;
    const id = card.getAttribute('data-unit-id');
    if (event.shiftKey) {
      if (S.selection.indexOf(id) === -1) S.selection.push(id);
      else if (S.selection.length > 1) S.selection.splice(S.selection.indexOf(id), 1);
    } else { S.selection.length = 0; S.selection.push(id); }
    S.focusPlayerId = id; S.focusTarget = null;
    if (S.activeLooterId && S.selection.indexOf(S.activeLooterId) === -1) closeLoot();
    invalidate(); updateUI();
  });

  inspector.addEventListener('click', function (event) {
    if (event.target.closest('[data-open-progression]')) { S.ui.inventoryView = 'skills'; openInventory(); return; }
    const button = event.target.closest('[data-aim]');
    if (!button) return;
    const part = button.getAttribute('data-aim');
    S.aimPart = part === 'any' || PART_INFO[part] ? part : 'any';
    invalidate(); updateUI();
  });

  lootPanel.addEventListener('click', function (event) {
    const take = event.target.closest('[data-take-key]');
    if (take) { const source = getLootSource(S.activeLoot), taker = findUnit(S.activeLooterId); if (source && taker) takeLootEntry(source, taker, take.getAttribute('data-take-key'), false); updateUI(); return; }
    const action = event.target.closest('[data-loot-action]');
    if (!action) return;
    const type = action.getAttribute('data-loot-action');
    if (type === 'close') closeLoot();
    else if (type === 'takeall') takeAllLoot();
    else if (type === 'carry') { const source = getLootSource(S.activeLoot), taker = findUnit(S.activeLooterId); if (source && source.kind === 'unit' && taker) toggleCarryCorpse(taker, source); }
    invalidate(); updateUI();
  });

  helpModal.addEventListener('click', function (event) { if (event.target === helpModal || (event.target.closest && event.target.closest('[data-close-modal="help"]'))) closeHelp(); });
  settingsModal.addEventListener('click', function (event) {
    if (event.target === settingsModal) { closeSettings(); return; }
    const close = event.target.closest('[data-close-modal="settings"]'); if (close) { closeSettings(); return; }
    const lang = event.target.closest('[data-settings-lang]'); if (lang) { S.actions.setLanguage(lang.getAttribute('data-settings-lang')); return; }
    const action = event.target.closest('[data-settings-action]');
    if (!action) return;
    const kind = action.getAttribute('data-settings-action');
    if (kind === 'resume') closeSettings();
    else if (kind === 'help') { closeSettings(true); openHelp(); }
    else if (kind === 'menu') { closeSettings(true); S.actions.toMenu(); }
  });

  inventoryModal.addEventListener('click', function (event) {
    if (event.target === inventoryModal) { closeInventory(); return; }
    const close = event.target.closest('[data-close-modal="inventory"]'); if (close) { closeInventory(); return; }
    const viewTab = event.target.closest('[data-inv-view]');
    if (viewTab) { const requested = viewTab.getAttribute('data-inv-view'); S.ui.inventoryView = requested === 'skills' || requested === 'appearance' ? requested : 'bag'; S.ui.inventoryVersion = ''; updateUI(); return; }
    const unitTab = event.target.closest('[data-inv-unit]');
    if (unitTab) {
      const id = unitTab.getAttribute('data-inv-unit');
      S.selection.length = 0; S.selection.push(id); S.focusPlayerId = id; S.ui.inventoryVersion = ''; updateUI(); return;
    }
    const unit = getInventoryUnit();
    if (!unit) return;
    const use = event.target.closest('[data-inv-use]');
    if (use) {
      if (use.getAttribute('data-inv-use') === 'medkit') useMedkit(unit, unit);
      else eatFood(unit, false);
      S.ui.inventoryVersion = ''; updateUI(); return;
    }
    const weaponButton = event.target.closest('[data-inv-equip-weapon]');
    if (weaponButton) {
      const index = Number(weaponButton.getAttribute('data-inv-equip-weapon'));
      if (Number.isInteger(index) && index >= 0 && index < unit.inventory.weapons.length) {
        const weaponId = unit.inventory.weapons.splice(index, 1)[0];
        const old = unit.weapon;
        unit.weapon = weaponId;
        if (old) unit.inventory.weapons.push(old);
        showToast('toast.equipped', { item: t(WEAPONS[weaponId].nameKey) }, 'good');
      }
      S.ui.inventoryVersion = ''; updateUI(); return;
    }
    const armorButton = event.target.closest('[data-inv-equip-armor]');
    if (armorButton) {
      const index = Number(armorButton.getAttribute('data-inv-equip-armor'));
      if (Number.isInteger(index) && index >= 0 && index < unit.inventory.armors.length) {
        const armorId = unit.inventory.armors.splice(index, 1)[0];
        const old = unit.armor;
        unit.armor = armorId;
        if (old) unit.inventory.armors.push(old);
        showToast('toast.equipped', { item: t(ARMORS[armorId].nameKey) }, 'good');
      }
      S.ui.inventoryVersion = ''; updateUI(); return;
    }
    const outfitButton = event.target.closest('[data-inv-equip-outfit]');
    if (outfitButton) {
      const index = Number(outfitButton.getAttribute('data-inv-equip-outfit'));
      if (Number.isInteger(index) && index >= 0 && index < unit.inventory.outfits.length) {
        const outfitId = unit.inventory.outfits.splice(index, 1)[0];
        if (OUTFITS[outfitId]) {
          if (unit.outfit) unit.inventory.outfits.push(unit.outfit);
          unit.outfit = outfitId;
          showToast('toast.equipped', { item: t(OUTFITS[outfitId].nameKey) }, 'good');
        }
      }
      S.ui.inventoryVersion = ''; updateUI(); return;
    }
    const outfitIdButton = event.target.closest('[data-inv-equip-outfit-id]');
    if (outfitIdButton) {
      const outfitId = outfitIdButton.getAttribute('data-inv-equip-outfit-id');
      if (equipOwnedOutfit(unit, outfitId)) showToast('toast.equipped', { item: t(OUTFITS[outfitId].nameKey) }, 'good');
      S.ui.inventoryVersion = ''; updateUI(); return;
    }
    const look = unit.appearance = normalizeAppearance(unit.appearance);
    const hairButton = event.target.closest('[data-appearance-hair]');
    if (hairButton) { look.hair = hairButton.getAttribute('data-appearance-hair'); S.ui.inventoryVersion = ''; S.ui.squadVersion = ''; updateUI(); return; }
    const hairColorButton = event.target.closest('[data-appearance-hair-color]');
    if (hairColorButton) { look.hairColor = hairColorButton.getAttribute('data-appearance-hair-color'); S.ui.inventoryVersion = ''; S.ui.squadVersion = ''; updateUI(); return; }
    const skinButton = event.target.closest('[data-appearance-skin]');
    if (skinButton) { look.skin = skinButton.getAttribute('data-appearance-skin'); S.ui.inventoryVersion = ''; S.ui.squadVersion = ''; updateUI(); return; }
    const eyesButton = event.target.closest('[data-appearance-eyes]');
    if (eyesButton) { look.eyes = eyesButton.getAttribute('data-appearance-eyes'); S.ui.inventoryVersion = ''; S.ui.squadVersion = ''; updateUI(); return; }
    const craft = event.target.closest('[data-craft-id]');
    if (craft) { craftRecipe(craft.getAttribute('data-craft-id'), unit); S.ui.inventoryVersion = ''; updateUI(); return; }
    const skill = event.target.closest('[data-skill-id]');
    if (skill) { upgradeSkill(unit, skill.getAttribute('data-skill-id')); S.ui.inventoryVersion = ''; updateUI(); return; }
    const action = event.target.closest('[data-inv-action]');
    if (!action) return;
    if (action.getAttribute('data-inv-action') === 'drop-body') { dropCarriedCorpse(unit); pushLog('log.bodyDropped', { name: unitName(unit) }); }
    S.ui.inventoryVersion = ''; updateUI();
  });

  dialogueModal.addEventListener('click', function (event) {
    if (event.target === dialogueModal || (event.target.closest && event.target.closest('[data-dialogue-action="close"]'))) { S.actions.closeDialogue(); return; }
    const choice = event.target.closest('[data-dialogue-choice]');
    if (!choice || choice.disabled) return;
    S.actions.chooseDialogue(choice.getAttribute('data-dialogue-choice'));
  });
}

export function applyStaticTranslations() {
  document.title = t('meta.title');
  document.querySelectorAll('[data-i18n]').forEach(function translateText(element) { element.textContent = t(element.getAttribute('data-i18n')); });
  document.querySelectorAll('[data-i18n-html]').forEach(function translateHtml(element) { element.innerHTML = t(element.getAttribute('data-i18n-html')); });
  document.querySelectorAll('[data-i18n-aria]').forEach(function translateAria(element) { element.setAttribute('aria-label', t(element.getAttribute('data-i18n-aria'))); });
  document.querySelectorAll('[data-i18n-title]').forEach(function translateTitle(element) { element.title = t(element.getAttribute('data-i18n-title')); });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(function translatePlaceholder(element) { element.placeholder = t(element.getAttribute('data-i18n-placeholder')); });
  invalidate();
}

export function renderMenu() {
  if (!menuRoot) return;
  document.title = t('meta.title');
  const meta = S.save.meta;
  const signature = [S.settings.lang, S.settings.theme, S.settings.starterOutfit, S.save.available ? 1 : 0, meta ? meta.savedAt : 0, meta ? meta.simTime : 0].join('|');
  if (signature === S.ui.menuVersion) return;
  S.ui.menuVersion = signature;
  const saveText = S.save.available && meta
    ? t('menu.saveAt', { date: new Date(meta.savedAt).toLocaleString(S.settings.lang === 'ru' ? 'ru-RU' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }), time: formatTime(meta.simTime) })
    : t('menu.noSave');
  const languageButtons = LANGUAGES.map(function languageButton(language) {
    return '<button type="button" class="segmented-btn' + (S.settings.lang === language.id ? ' active' : '') + '" data-menu-lang="' + language.id + '"><b>' + language.short + '</b><span>' + escapeHtml(language.label) + '</span></button>';
  }).join('');
  const singleTheme = THEMES[0];
  const styleSwatches = singleTheme.swatches.map(function swatch(color) { return '<i style="background:' + color + '"></i>'; }).join('');
  const starterCards = STARTING_OUTFITS.map(function outfitButton(outfitId) {
    const outfit = OUTFITS[outfitId], active = S.settings.starterOutfit === outfitId;
    return '<button type="button" class="menu-outfit-card' + (active ? ' active' : '') + '" data-menu-outfit="' + outfitId + '" aria-pressed="' + active + '"><img src="assets/models/appearance/icons/icon-outfit-' + outfitId + '.png" alt=""><span>' + escapeHtml(t(outfit.nameKey)) + '</span></button>';
  }).join('');
  menuRoot.innerHTML =
    '<div class="menu-shade"></div>' +
    '<div class="menu-inner">' +
      '<header class="menu-header">' +
        '<div class="menu-brand"><div class="brand-sigil menu-sigil" aria-hidden="true"><span></span></div><div><p class="eyebrow">' + escapeHtml(t('menu.kicker')) + '</p><h1>' + escapeHtml(t('menu.heading')) + '</h1><p class="menu-tagline">' + escapeHtml(t('menu.tagline')) + '</p></div></div>' +
        '<span class="menu-build">' + escapeHtml(t('menu.version')) + '</span>' +
      '</header>' +
      '<div class="menu-layout">' +
        '<section class="menu-main">' +
          '<div class="menu-actions">' +
            '<button type="button" class="menu-action primary" data-menu-action="new"><span class="menu-action-index">01</span><span><b>' + escapeHtml(t('menu.new')) + '</b><small>' + escapeHtml(t('menu.newHint')) + '</small></span><i>›</i></button>' +
            '<button type="button" class="menu-action" data-menu-action="continue"' + (S.save.available ? '' : ' disabled') + '><span class="menu-action-index">02</span><span><b>' + escapeHtml(t('menu.continue')) + '</b><small>' + escapeHtml(saveText) + '</small></span><i>›</i></button>' +
          '</div>' +
          '<div class="menu-features">' +
            '<article><span>3×</span><div><b>' + escapeHtml(t('menu.feature.worldTitle')) + '</b><p>' + escapeHtml(t('menu.feature.worldText')) + '</p></div></article>' +
            '<article><span>06</span><div><b>' + escapeHtml(t('menu.feature.bodyTitle')) + '</b><p>' + escapeHtml(t('menu.feature.bodyText')) + '</p></div></article>' +
            '<article><span>03</span><div><b>' + escapeHtml(t('menu.feature.baseTitle')) + '</b><p>' + escapeHtml(t('menu.feature.baseText')) + '</p></div></article>' +
          '</div>' +
        '</section>' +
        '<aside class="menu-config panel">' +
          '<section class="menu-setting"><h2>' + escapeHtml(t('menu.language')) + '</h2><div class="language-switch">' + languageButtons + '</div></section>' +
          '<section class="menu-setting menu-outfit-setting"><h2>' + escapeHtml(t('menu.startOutfit')) + '</h2><div class="menu-outfit-grid">' + starterCards + '</div><p class="menu-outfit-note">' + escapeHtml(t(OUTFITS[S.settings.starterOutfit].noteKey)) + '</p></section>' +
          '<div class="menu-style-plate"><span class="menu-style-label">' + escapeHtml(t('menu.styleLabel')) + '</span><span class="theme-swatch">' + styleSwatches + '</span><span class="theme-copy"><b>' + escapeHtml(t(singleTheme.nameKey)) + '</b><small>' + escapeHtml(t(singleTheme.descKey)) + '</small></span></div>' +
          '<p class="local-save-note">' + escapeHtml(t('menu.localSave')) + '</p>' +
        '</aside>' +
      '</div>' +
      '<footer class="menu-footer"><span><kbd>' + escapeHtml(t('menu.footerSelectKey')) + '</kbd> ' + escapeHtml(t('menu.footerSelect')) + '</span><span><kbd>ENTER</kbd> ' + escapeHtml(t('menu.footerConfirm')) + '</span><span>' + escapeHtml(t('menu.footerSoundOff')) + '</span></footer>' +
    '</div>';
}

function startMenuVideo() {
  if (!menuVideo || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  try {
    menuVideo.muted = true;
    const playback = menuVideo.play();
    if (playback && playback.catch) playback.catch(function ignoreAutoplayBlock() {});
  } catch (error) {
    // Если браузер не разрешил автозапуск, остаётся постер и CSS-фон.
  }
}

export function showMenu() {
  $('mainMenu').hidden = false;
  $('gameLayer').hidden = true;
  $('game').classList.remove('in-game');
  $('game').classList.remove('inventory-open');
  $('game').classList.add('in-menu');
  S.ui.menuVersion = '';
  renderMenu();
  startMenuVideo();
}

export function showGameLayer() {
  if (menuVideo) menuVideo.pause();
  $('mainMenu').hidden = true;
  $('gameLayer').hidden = false;
  $('game').classList.remove('in-menu');
  $('game').classList.add('in-game');
  endModal.hidden = true;
  settingsModal.hidden = true;
  inventoryModal.hidden = true; S.inventoryOpen = false;
  $('game').classList.remove('inventory-open');
  helpModal.hidden = true;
  closeLoot();
  invalidate();
  updateUI();
}

export function openHelp() {
  if (S.helpOpen || S.mode !== 'game' || S.settingsOpen || S.inventoryOpen || S.dialogue) return;
  S.helpOpen = true; S.helpWasPaused = S.paused; S.paused = true;
  $('helpContent').innerHTML =
    '<p class="eyebrow">' + escapeHtml(t('help.eyebrow')) + '</p><h2 id="helpTitle">' + escapeHtml(t('help.title')) + '</h2><div class="help-grid">' +
      '<div><h3>' + escapeHtml(t('help.controlTitle')) + '</h3><p>' + t('help.control1') + '</p><p>' + t('help.control2') + '</p><p>' + t('help.control3') + '</p><p>' + t('help.control4') + '</p><p>' + t('help.control5') + '</p></div>' +
      '<div><h3>' + escapeHtml(t('help.combatTitle')) + '</h3><p>' + t('help.combat1') + '</p><p>' + t('help.combat2') + '</p><p>' + t('help.combat3') + '</p></div>' +
      '<div><h3>' + escapeHtml(t('help.lootTitle')) + '</h3><p>' + t('help.loot1') + '</p><p>' + t('help.loot2') + '</p></div>' +
      '<div><h3>' + escapeHtml(t('help.baseTitle')) + '</h3><p>' + t('help.base1') + '</p><p>' + t('help.base2') + '</p></div>' +
    '</div><button id="closeHelpBtn" class="rough-btn" type="button" data-close-modal="help">' + escapeHtml(t('help.close')) + '</button>';
  $('helpModal').hidden = false;
  updatePauseUi();
  const close = $('closeHelpBtn'); if (close) close.focus({ preventScroll: true });
}

export function closeHelp() {
  if (!S.helpOpen) return;
  S.helpOpen = false; $('helpModal').hidden = true; S.paused = S.gameEnded ? true : S.helpWasPaused; updatePauseUi();
}

function renderSettingsContent() {
  const langs = LANGUAGES.map(function langButton(lang) { return '<button type="button" class="segmented-btn' + (S.settings.lang === lang.id ? ' active' : '') + '" data-settings-lang="' + lang.id + '"><b>' + lang.short + '</b><span>' + escapeHtml(lang.label) + '</span></button>'; }).join('');
  $('settingsContent').innerHTML =
    '<button class="modal-close icon-btn" type="button" data-close-modal="settings" aria-label="' + escapeHtml(t('settings.closeAria')) + '">×</button>' +
    '<p class="eyebrow">' + escapeHtml(t('settings.eyebrow')) + '</p><h2>' + escapeHtml(t('settings.title')) + '</h2>' +
    '<div class="settings-grid settings-grid-single"><section><h3>' + escapeHtml(t('settings.langTitle')) + '</h3><div class="language-switch">' + langs + '</div><p class="setting-note">' + escapeHtml(t('settings.note')) + '</p></section></div>' +
    '<div class="settings-actions"><button type="button" class="rough-btn" data-settings-action="resume">' + escapeHtml(t('settings.resume')) + '</button><button type="button" class="rough-btn secondary" data-settings-action="help">' + escapeHtml(t('settings.help')) + '</button><button type="button" class="rough-btn secondary" data-settings-action="menu">' + escapeHtml(t('settings.toMenu')) + '</button></div>';
}

export function openSettings() {
  if (S.settingsOpen || S.inventoryOpen || S.mode !== 'game' || S.gameEnded || S.dialogue) return;
  S.settingsOpen = true; S.settingsWasPaused = S.paused; S.paused = true; renderSettingsContent(); $('settingsModal').hidden = false; updatePauseUi();
}

export function closeSettings(forceStay) {
  if (!S.settingsOpen) return;
  S.settingsOpen = false; $('settingsModal').hidden = true;
  if (!forceStay) S.paused = S.gameEnded ? true : S.settingsWasPaused;
  updatePauseUi();
}

export function refreshSettingsIfOpen() {
  if (S.settingsOpen) renderSettingsContent();
}

export function refreshInventoryIfOpen() {
  if (S.inventoryOpen) { S.ui.inventoryVersion = ''; updateUI(); }
}

export function handleCommand(action) {
  if (S.mode !== 'game' || S.gameEnded) return;
  const primary = activeSelectedUnits()[0] || null;
  if (action === 'medkit') { if (!primary) showToast('toast.selectFighter', null, 'danger'); else useMedkit(primary, primary); }
  else if (action === 'eat') { if (!primary) showToast('toast.selectFighter', null, 'danger'); else eatFood(primary, false); }
  else if (action === 'lootAll') takeAllLoot();
  else if (action === 'carry') {
    if (!primary) showToast('toast.selectFighter', null, 'danger');
    else if (primary.carriedCorpseId) { dropCarriedCorpse(primary); pushLog('log.bodyDropped', { name: unitName(primary) }); }
    else if (S.activeLoot && S.activeLoot.kind === 'unit') { const corpse = findUnit(S.activeLoot.id); if (corpse) toggleCarryCorpse(primary, corpse); }
    else showToast('toast.needCorpsePanel', null, 'danger');
  }
  invalidate(); updateUI();
}

export function updatePauseUi() {
  if (!$('pauseBtn')) return;
  $('pauseBtn').textContent = S.paused ? '▶' : 'II'; $('pauseBtn').classList.toggle('active', S.paused);
  pauseBanner.hidden = !S.paused || S.helpOpen || S.settingsOpen || S.inventoryOpen || !!S.dialogue || S.gameEnded || S.mode !== 'game';
  if (!$('pauseBannerTitle')) return;
  $('pauseBannerTitle').textContent = t('hud.pauseTitle'); $('pauseBannerHint').textContent = t('hud.pauseHint');
}

function getInventoryUnit() {
  if (S.focusPlayerId) { const focused = findUnit(S.focusPlayerId); if (focused && focused.faction === 'player') return focused; }
  const active = activeSelectedUnits()[0];
  if (active) return active;
  return S.units.find(function player(unit) { return unit.faction === 'player'; }) || null;
}

export function openInventory() {
  if (S.inventoryOpen || S.mode !== 'game' || S.helpOpen || S.settingsOpen || S.gameEnded || S.dialogue) return;
  S.inventoryOpen = true;
  S.inventoryWasPaused = S.paused;
  S.paused = true;
  S.ui.inventoryVersion = '';
  inventoryModal.hidden = false;
  $('game').classList.add('inventory-open');
  updatePauseUi();
  updateInventoryUi();
}

export function closeInventory() {
  if (!S.inventoryOpen) return;
  S.inventoryOpen = false;
  inventoryModal.hidden = true;
  $('game').classList.remove('inventory-open');
  S.paused = S.gameEnded ? true : S.inventoryWasPaused;
  updatePauseUi();
}

function inventoryItemsHtml(unit) {
  return ['food', 'medkit', 'scrap', 'cloth', 'parts'].map(function itemCard(item) {
    const info = ITEM_INFO[item];
    const count = unit.inventory[item] || 0;
    let action = '';
    if (item === 'food' && count > 0) action = '<button type="button" class="inv-small-btn" data-inv-use="food">' + escapeHtml(t('inv.useFood')) + '</button>';
    if (item === 'medkit' && count > 0) action = '<button type="button" class="inv-small-btn" data-inv-use="medkit">' + escapeHtml(t('inv.useMedkit')) + '</button>';
    return '<article class="inv-item-card' + (count <= 0 ? ' is-empty' : '') + '"><div class="inv-item-visual"><img src="assets/models/items/item-' + item + '.png" alt=""><b>' + count + '</b></div><div class="inv-item-copy"><span>' + escapeHtml(t(info.nameKey)) + '</span><small>' + escapeHtml(t(info.noteKey)) + '</small>' + action + '</div></article>';
  }).join('');
}

function inventoryEquipmentHtml(unit) {
  const weapon = getWeapon(unit), armor = getArmor(unit), outfit = OUTFITS[unit.outfit] || OUTFITS.wraith;
  const weapons = unit.inventory.weapons.length ? unit.inventory.weapons.map(function weaponRow(id, index) {
    return '<div class="inv-spare-row"><img class="inv-spare-icon" src="assets/models/items/weapon-' + id + '.png" alt=""><span><b>' + escapeHtml(t(WEAPONS[id].nameKey)) + '</b><small>' + escapeHtml(t(WEAPONS[id].noteKey)) + '</small></span><button type="button" class="inv-small-btn" data-inv-equip-weapon="' + index + '">' + escapeHtml(t('inv.equip')) + '</button></div>';
  }).join('') : '<p class="inv-none">' + escapeHtml(t('inv.noSpareWeapons')) + '</p>';
  const armors = unit.inventory.armors.length ? unit.inventory.armors.map(function armorRow(id, index) {
    return '<div class="inv-spare-row"><img class="inv-spare-icon" src="assets/models/items/armor-' + id + '.png" alt=""><span><b>' + escapeHtml(t(ARMORS[id].nameKey)) + '</b><small>' + escapeHtml(t(ARMORS[id].noteKey)) + '</small></span><button type="button" class="inv-small-btn" data-inv-equip-armor="' + index + '">' + escapeHtml(t('inv.equip')) + '</button></div>';
  }).join('') : '<p class="inv-none">' + escapeHtml(t('inv.noSpareArmor')) + '</p>';
  const outfits = (unit.inventory.outfits || []).length ? unit.inventory.outfits.map(function outfitRow(id, index) {
    const item = OUTFITS[id]; if (!item) return '';
    return '<div class="inv-spare-row inv-outfit-row"><img class="inv-spare-icon inv-outfit-icon" src="assets/models/appearance/icons/icon-outfit-' + id + '.png" alt=""><span><b>' + escapeHtml(t(item.nameKey)) + '</b><small>' + escapeHtml(t(item.noteKey)) + '</small></span><button type="button" class="inv-small-btn" data-inv-equip-outfit="' + index + '">' + escapeHtml(t('inv.equip')) + '</button></div>';
  }).join('') : '<p class="inv-none">' + escapeHtml(t('inv.noSpareOutfits')) + '</p>';
  return '<div class="inv-gear-grid">' +
    '<article class="inv-gear-card"><span class="inv-glyph inv-gear-model"><img src="assets/models/items/weapon-' + weapon.id + '.png" alt=""></span><div><small>' + escapeHtml(t('inv.weapon')) + '</small><b>' + escapeHtml(t(weapon.nameKey)) + '</b><p>' + escapeHtml(t(weapon.noteKey)) + '</p></div></article>' +
    '<article class="inv-gear-card inv-outfit-card"><span class="inv-glyph inv-gear-model inv-outfit-model"><img src="assets/models/appearance/icons/icon-outfit-' + outfit.id + '.png" alt=""></span><div><small>' + escapeHtml(t('inv.outfit')) + '</small><b>' + escapeHtml(t(outfit.nameKey)) + '</b><p>' + escapeHtml(t(outfit.noteKey)) + '</p></div></article>' +
    '<article class="inv-gear-card"><span class="inv-glyph inv-gear-model"><img src="assets/models/items/armor-' + armor.id + '.png" alt=""></span><div><small>' + escapeHtml(t('inv.armor')) + '</small><b>' + escapeHtml(t(armor.nameKey)) + '</b><p>' + escapeHtml(t(armor.noteKey)) + '</p></div></article></div>' +
    '<div class="inv-spare-grid"><div><h4>' + escapeHtml(t('inv.spareWeapons')) + '</h4>' + weapons + '</div><div><h4>' + escapeHtml(t('inv.spareArmor')) + '</h4>' + armors + '</div></div>' +
    '<div class="inv-outfit-bag"><h4>' + escapeHtml(t('inv.spareOutfits')) + '</h4>' + outfits + '</div>';
}

function inventoryAppearanceHtml(unit) {
  const appearance = normalizeAppearance(unit.appearance);
  const hairCards = Object.keys(HAIRSTYLES).map(function hairCard(id) {
    const style = HAIRSTYLES[id], active = appearance.hair === id;
    return '<button type="button" class="appearance-hair-card' + (active ? ' active' : '') + '" data-appearance-hair="' + id + '" aria-pressed="' + active + '"><img src="assets/models/appearance/icons/icon-hair-' + id + '.png" alt=""><span>' + escapeHtml(t(style.nameKey)) + '</span></button>';
  }).join('');
  function swatches(group, table, activeId, attr) {
    return Object.keys(table).map(function swatchButton(id) {
      const item = table[id], active = activeId === id;
      return '<button type="button" class="appearance-swatch' + (active ? ' active' : '') + '" ' + attr + '="' + id + '" style="--swatch:' + item.swatch + '" aria-label="' + escapeHtml(t(item.nameKey)) + '" title="' + escapeHtml(t(item.nameKey)) + '" aria-pressed="' + active + '"><i></i><span>' + escapeHtml(t(item.nameKey)) + '</span></button>';
    }).join('');
  }
  const outfitCards = OUTFIT_IDS.map(function outfitCard(id) {
    const outfit = OUTFITS[id], active = unit.outfit === id, owned = active || (unit.inventory.outfits || []).includes(id);
    const stateText = active ? t('inv.equipped') : owned ? t('inv.owned') : t('inv.locked');
    const action = owned && !active ? ' data-inv-equip-outfit-id="' + id + '"' : ' disabled';
    return '<button type="button" class="appearance-outfit-card' + (active ? ' active' : '') + (owned ? '' : ' is-locked') + '"' + action + '><img src="assets/models/appearance/icons/icon-outfit-' + id + '.png" alt=""><span><b>' + escapeHtml(t(outfit.nameKey)) + '</b><small>' + escapeHtml(stateText) + '</small></span></button>';
  }).join('');
  const currentOutfit = OUTFITS[unit.outfit] || OUTFITS.wraith;
  return '<div class="appearance-layout">' +
    '<div class="appearance-stage"><div class="appearance-preview-frame"><canvas id="appearancePreview" width="320" height="400" aria-label="' + escapeHtml(t('appearance.previewAria')) + '"></canvas></div>' +
      '<div class="appearance-current"><p class="eyebrow">' + escapeHtml(t('appearance.current')) + '</p><b>' + escapeHtml(t(currentOutfit.nameKey)) + '</b><small>' + escapeHtml(t(currentOutfit.noteKey)) + '</small></div></div>' +
    '<div class="appearance-controls">' +
      '<section class="appearance-section"><div class="inv-section-title"><span>' + escapeHtml(t('appearance.hair')) + '</span><small>' + escapeHtml(t('appearance.hairHint')) + '</small></div><div class="appearance-hair-grid">' + hairCards + '</div></section>' +
      '<section class="appearance-section appearance-options-row"><div><div class="inv-section-title"><span>' + escapeHtml(t('appearance.hairColor')) + '</span></div><div class="appearance-swatches">' + swatches('hairColor', HAIR_COLORS, appearance.hairColor, 'data-appearance-hair-color') + '</div></div>' +
      '<div><div class="inv-section-title"><span>' + escapeHtml(t('appearance.skin')) + '</span></div><div class="appearance-swatches">' + swatches('skin', SKIN_TONES, appearance.skin, 'data-appearance-skin') + '</div></div>' +
      '<div><div class="inv-section-title"><span>' + escapeHtml(t('appearance.eyes')) + '</span></div><div class="appearance-swatches">' + swatches('eyes', EYE_COLORS, appearance.eyes, 'data-appearance-eyes') + '</div></div></section>' +
      '<section class="appearance-section"><div class="inv-section-title"><span>' + escapeHtml(t('appearance.outfits')) + '</span><small>' + escapeHtml(t('appearance.outfitsHint')) + '</small></div><div class="appearance-outfit-grid">' + outfitCards + '</div></section>' +
    '</div></div>';
}
function inventoryRecipesHtml(unit) {
  return RECIPES.map(function recipeCard(recipe) {
    const crafts = canCraft(recipe, unit);
    const reasonKey = getRecipeBlockReason(recipe, unit);
    const costs = Object.keys(recipe.cost).map(function costChip(item) {
      const have = unit.inventory[item] || 0;
      const need = recipe.cost[item];
      return '<span class="craft-cost' + (have >= need ? ' is-ok' : ' is-missing') + '">' + escapeHtml(t(ITEM_INFO[item].nameKey)) + ' <b>' + have + '/' + need + '</b></span>';
    }).join('');
    return '<article class="recipe-card' + (crafts ? ' can-craft' : '') + '"><div class="recipe-head"><div><small>' + escapeHtml(t('craft.cat.' + recipe.category)) + '</small><h4>' + escapeHtml(t(recipe.nameKey)) + '</h4></div><span class="recipe-output">→ ' + escapeHtml(getRecipeOutputName(recipe)) + '</span></div><p>' + escapeHtml(t(recipe.descKey)) + '</p><div class="recipe-foot"><div class="craft-costs">' + costs + '</div><button type="button" class="craft-btn" data-craft-id="' + recipe.id + '"' + (crafts ? '' : ' disabled') + '>' + escapeHtml(t('inv.craft')) + '</button></div>' + (reasonKey ? '<small class="recipe-reason">' + escapeHtml(t(reasonKey)) + '</small>' : '') + '</article>';
  }).join('');
}

function inventoryProgressHtml(unit) {
  const info = getLevelInfo(unit), data = ensureProgression(unit);
  return '<section class="hero-progress" aria-label="' + escapeHtml(t('prog.aria')) + '">' +
    '<div class="hero-level"><small>' + escapeHtml(t('prog.levelShort')) + '</small><b>' + info.level + '</b></div>' +
    '<div class="hero-xp"><div class="hero-xp-head"><span>' + escapeHtml(t('prog.xpLabel')) + '</span><b>' + (info.max ? 'MAX' : info.xp + ' / ' + info.next + ' ' + escapeHtml(t('prog.xpUnit'))) + '</b></div><div class="hero-xp-track"><i style="width:' + info.percent.toFixed(1) + '%"></i></div></div>' +
    '<div class="hero-points' + (data.skillPoints > 0 ? ' has-points' : '') + '"><b>' + data.skillPoints + '</b><span>' + escapeHtml(t('prog.pointsShort')) + '</span></div>' +
  '</section>';
}

function inventorySkillsHtml(unit) {
  const data = ensureProgression(unit);
  const intro = '<p class="skill-intro">' + escapeHtml(t(data.skillPoints > 0 ? 'prog.pointsReady' : 'prog.pointsNone')) + '</p>';
  const rows = SKILLS.map(function skillRow(skill) {
    const rank = getSkillRank(unit, skill.id), canLearn = canUpgradeSkill(unit, skill.id), maxed = rank >= skill.maxRank;
    const pips = Array.from({ length: skill.maxRank }, function makePip(_, index) { return '<i class="' + (index < rank ? 'filled' : '') + '"></i>'; }).join('');
    const action = maxed ? '<span class="skill-max">' + escapeHtml(t('prog.maxed')) + '</span>' : '<button type="button" class="skill-learn-btn" data-skill-id="' + skill.id + '"' + (canLearn ? '' : ' disabled') + '>' + escapeHtml(t('prog.learn')) + '</button>';
    return '<article class="skill-card' + (rank > 0 ? ' is-learned' : '') + (canLearn ? ' can-learn' : '') + '"><span class="skill-glyph">' + skill.glyph + '</span><div class="skill-copy"><small>' + escapeHtml(t('skill.branch.' + skill.branch)) + '</small><b>' + escapeHtml(t(skill.nameKey)) + '</b><p>' + escapeHtml(t(skill.descKey)) + '</p></div><div class="skill-side"><span class="skill-pips" aria-label="' + escapeHtml(t('prog.rankAria', { rank: rank, max: skill.maxRank })) + '">' + pips + '</span>' + action + '</div></article>';
  }).join('');
  return intro + '<div class="skill-list">' + rows + '</div>';
}

function updateInventoryUi() {
  if (!S.inventoryOpen || !inventoryContent) return;
  const unit = getInventoryUnit();
  if (!unit) { inventoryContent.innerHTML = '<div class="inv-empty">' + escapeHtml(t('insp.emptyTitle')) + '</div>'; return; }
  const weight = getCarryWeight(unit), limit = getCarryLimit(unit), players = S.units.filter(function player(item) { return item.faction === 'player'; });
  const levelInfo = getLevelInfo(unit), progressionData = ensureProgression(unit);
  const requestedView = S.ui.inventoryView === 'skills' || S.ui.inventoryView === 'appearance' ? S.ui.inventoryView : 'bag';
  const inventoryView = requestedView;
  const appearance = normalizeAppearance(unit.appearance);
  const version = [S.settings.lang, unit.id, inventoryView, players.map(function tab(item) { return item.id + ':' + item.state; }).join(','), Object.keys(ITEM_INFO).map(function count(item) { return item + '=' + (unit.inventory[item] || 0); }).join(','), unit.weapon, unit.armor, unit.outfit, Object.keys(appearance).map(function key(k) { return k + '=' + appearance[k]; }).join(','), unit.inventory.weapons.join(','), unit.inventory.armors.join(','), (unit.inventory.outfits || []).join(','), weight.toFixed(1), unit.carriedCorpseId || '', levelInfo.level, levelInfo.xp, progressionData.skillPoints, SKILLS.map(function rank(skill) { return progressionData.skills[skill.id]; }).join(',')].join('|');
  if (version === S.ui.inventoryVersion) return;
  S.ui.inventoryVersion = version;
  const tabs = players.map(function tabButton(item) {
    return '<button type="button" class="inv-unit-tab' + (item.id === unit.id ? ' active' : '') + '" data-inv-unit="' + item.id + '"><b>' + escapeHtml(unitName(item)) + '</b><small>' + escapeHtml(getStatusLabel(item)) + '</small></button>';
  }).join('');
  const dropBody = unit.carriedCorpseId ? '<button type="button" class="inv-secondary-btn" data-inv-action="drop-body">' + escapeHtml(t('inv.dropBody')) + '</button>' : '';
  const viewTabs = '<div class="inv-view-tabs" role="tablist">' +
    '<button type="button" class="inv-view-tab' + (inventoryView === 'bag' ? ' active' : '') + '" data-inv-view="bag">' + escapeHtml(t('inv.tabBag')) + '</button>' +
    '<button type="button" class="inv-view-tab' + (inventoryView === 'appearance' ? ' active' : '') + '" data-inv-view="appearance">' + escapeHtml(t('inv.tabAppearance')) + '</button>' +
    '<button type="button" class="inv-view-tab' + (inventoryView === 'skills' ? ' active' : '') + '" data-inv-view="skills">' + escapeHtml(t('inv.tabSkills')) + (progressionData.skillPoints > 0 ? '<b>' + progressionData.skillPoints + '</b>' : '') + '</button></div>';
  const bagContent = '<div class="inv-section-title"><span>' + escapeHtml(t('inv.gearTitle')) + '</span></div>' + inventoryEquipmentHtml(unit) + '<div class="inv-section-title"><span>' + escapeHtml(t('inv.itemsTitle')) + '</span></div><div class="inv-items-grid">' + inventoryItemsHtml(unit) + '</div>' + dropBody;
  const skillsContent = '<div class="inv-section-title"><span>' + escapeHtml(t('prog.title')) + '</span><small>' + escapeHtml(t('prog.pointsAvailable', { points: progressionData.skillPoints })) + '</small></div>' + inventorySkillsHtml(unit);
  const appearanceContent = inventoryAppearanceHtml(unit);
  const mainContent = inventoryView === 'skills' ? skillsContent : inventoryView === 'appearance' ? appearanceContent : bagContent;
  const craftColumn = inventoryView === 'appearance' ? '' : '<section class="inventory-column craft-column"><div class="inv-section-title"><span>' + escapeHtml(t('inv.craftTitle')) + '</span><small>' + escapeHtml(t('inv.craftHint')) + '</small></div><div class="recipe-list">' + inventoryRecipesHtml(unit) + '</div></section>';
  inventoryContent.innerHTML =
    '<button class="modal-close icon-btn" type="button" data-close-modal="inventory" aria-label="' + escapeHtml(t('inv.closeAria')) + '">×</button>' +
    '<header class="inventory-head"><div><p class="eyebrow">' + escapeHtml(t('inv.eyebrow')) + '</p><h2 id="inventoryTitle">' + escapeHtml(t('inv.title', { name: unitName(unit) })) + '</h2></div><div class="inv-unit-tabs">' + tabs + '</div></header>' +
    '<div class="inventory-load"><span>' + escapeHtml(t('inv.load', { weight: weight.toFixed(1), limit: limit })) + '</span><div class="inv-load-bar"><i class="' + (weight > limit ? 'over' : '') + '" style="width:' + clamp(weight / limit, 0, 1) * 100 + '%"></i></div></div>' +
    inventoryProgressHtml(unit) + viewTabs +
    '<div class="inventory-grid' + (inventoryView === 'appearance' ? ' is-appearance' : '') + '">' +
      '<section class="inventory-column' + (inventoryView === 'appearance' ? ' appearance-column' : '') + '">' + mainContent + '</section>' + craftColumn +
    '</div>' +
    '<footer class="inventory-foot"><span>' + escapeHtml(t('inv.footHint')) + '</span></footer>';
  const preview = $('appearancePreview');
  if (preview) Renderer.drawUnitPortrait(preview, unit, { padding: 14 });
}

function dialogueChoicesHtml(scene) {
  return scene.choices.map(function choiceButton(choice, index) {
    const label = t(choice.labelKey, choice.vars);
    let detail = choice.hintKey ? t(choice.hintKey) : '';
    if (choice.chance !== undefined) detail += (detail ? ' · ' : '') + t('dialog.chance', { chance: choice.chance });
    if (choice.disabled && choice.reason) detail = choice.reason + (detail ? ' · ' + detail : '');
    const primary = choice.id === 'close' || choice.id === 'leave' || choice.id === 'pass';
    return '<button type="button" class="dialogue-choice' + (primary ? ' primary-choice' : '') + '" data-dialogue-choice="' + choice.id + '"' + (choice.disabled ? ' disabled' : '') + '><kbd>' + (index + 1) + '</kbd><span><b>' + escapeHtml(label) + '</b><small>' + escapeHtml(detail) + '</small></span><i>›</i></button>';
  }).join('');
}

function updateDialogueUi() {
  if (!dialogueModal || !dialogueContent) return;
  if (!S.dialogue) { dialogueModal.hidden = true; return; }
  const scene = Dialogue.getDialogueScene();
  if (!scene) { dialogueModal.hidden = true; return; }
  const banditLook = normalizeAppearance(scene.bandit.appearance);
  const version = [S.settings.lang, S.dialogue.banditId, scene.bandit.outfit, Object.keys(banditLook).map(function key(k) { return banditLook[k]; }).join(','), S.dialogue.node, S.dialogue.resultKey, scene.hero.inventory.scrap, getLevelInfo(scene.hero).level, scene.squad.morale].join('|');
  dialogueModal.hidden = false;
  if (version === S.ui.dialogueVersion) return;
  S.ui.dialogueVersion = version;
  const resultTone = scene.node === 'result' ? ' is-' + scene.tone : '';
  dialogueContent.innerHTML =
    '<button class="modal-close icon-btn" type="button" data-dialogue-action="close" aria-label="' + escapeHtml(t('dialog.closeAria')) + '">×</button>' +
    '<div class="dialogue-layout"><div class="dialogue-portrait"><div class="dialogue-portrait-frame"><canvas id="dialoguePortrait" width="296" height="332" aria-label="' + escapeHtml(unitName(scene.bandit)) + '"></canvas></div><span>' + escapeHtml(t('role.' + scene.bandit.role)) + '</span></div>' +
    '<div class="dialogue-body"><p class="eyebrow">' + escapeHtml(t('dialog.eyebrow')) + '</p><div class="dialogue-speaker"><h2 id="dialogueTitle">' + escapeHtml(unitName(scene.bandit)) + '</h2><span>' + escapeHtml(t('dialog.squadLine', { squad: scene.squadName, morale: scene.morale })) + '</span></div>' +
    '<blockquote class="dialogue-text' + resultTone + '" aria-live="polite">' + escapeHtml(t(scene.textKey)) + '</blockquote>' +
    '<div class="dialogue-choices">' + dialogueChoicesHtml(scene) + '</div><p class="dialogue-foot">' + escapeHtml(t('dialog.footHint')) + '</p></div></div>';
  const portrait = $('dialoguePortrait'); if (portrait) Renderer.drawUnitPortrait(portrait, scene.bandit, { mode: 'bust' });
}

export function tickToast(dt) {
  if (S.ui.toastTimer > 0) {
    S.ui.toastTimer -= dt;
    if (S.ui.toastTimer <= 0) S.ui.toast = null;
  }
  if (!toastEl) return;
  if (!S.ui.toast) { toastEl.hidden = true; return; }
  toastEl.textContent = t(S.ui.toast.key, S.ui.toast.vars);
  toastEl.className = 'toast' + (S.ui.toast.type ? ' ' + S.ui.toast.type : ''); toastEl.hidden = false;
}

export function showEndModal() {
  if (!endModal) return;
  endModal.hidden = false;
  $('endEyebrow').textContent = t('end.eyebrow'); $('endTitle').textContent = t('end.title'); $('endText').textContent = t('end.body');
  $('restartBtn').textContent = t('end.restart'); $('endToMenuBtn').textContent = t('end.toMenu');
}

export function hideEndModal() { if (endModal) endModal.hidden = true; }

function partTone(info) {
  if (info.severed) return '#54231f';
  if (info.fractured) return '#c8b99c';
  const ratio = clamp(info.hp / info.max, 0, 1);
  if (ratio > 0.68) return '#aab2af';
  if (ratio > 0.36) return '#c1baa7';
  return '#a94d44';
}

function drawBodyDiagram(targetCanvas, unit) {
  const g = targetCanvas.getContext('2d');
  g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, 108, 166);

  // Тёмная техническая подложка вместо пустого поля со штрихами.
  const plate = g.createLinearGradient(0, 0, 108, 166);
  plate.addColorStop(0, '#0c0f0f'); plate.addColorStop(0.55, '#070909'); plate.addColorStop(1, '#030404');
  g.fillStyle = plate; g.fillRect(0, 0, 108, 166);
  g.strokeStyle = 'rgba(213, 220, 216, 0.055)'; g.lineWidth = 0.75;
  for (let y = 18; y < 160; y += 18) { g.beginPath(); g.moveTo(8, y + 0.5); g.lineTo(100, y + 0.5); g.stroke(); }
  g.beginPath(); g.moveTo(54.5, 7); g.lineTo(54.5, 159); g.stroke();
  g.strokeStyle = 'rgba(221, 226, 221, 0.2)'; g.lineWidth = 1.1;
  g.beginPath();
  g.moveTo(8, 17); g.lineTo(8, 8); g.lineTo(17, 8); g.moveTo(91, 8); g.lineTo(100, 8); g.lineTo(100, 17);
  g.moveTo(8, 149); g.lineTo(8, 158); g.lineTo(17, 158); g.moveTo(91, 158); g.lineTo(100, 158); g.lineTo(100, 149);
  g.stroke();
  g.strokeStyle = 'rgba(220, 226, 221, 0.34)';
  for (let tick = 0; tick < 5; tick += 1) { g.beginPath(); g.moveTo(51, 14 + tick * 34); g.lineTo(58, 14 + tick * 34); g.stroke(); }

  function trace(points) {
    g.beginPath(); g.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) g.lineTo(points[i][0], points[i][1]);
  }

  function drawJointLine(origin, joint, halfWidth, color, width) {
    const dx = joint[0] - origin[0], dy = joint[1] - origin[1], length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length, ny = dx / length;
    g.strokeStyle = color; g.lineWidth = width || 0.9; g.beginPath();
    g.moveTo(joint[0] - nx * halfWidth, joint[1] - ny * halfWidth);
    g.lineTo(joint[0] + nx * halfWidth, joint[1] + ny * halfWidth); g.stroke();
  }

  function drawSegment(part, points, width, armored) {
    const info = unit.parts[part], tone = partTone(info), ratio = info.severed ? 0 : clamp(info.hp / info.max, 0, 1);
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    if (info.severed) {
      // Призрачный контур показывает, какой части больше нет, а тёмная культя остаётся на схеме.
      g.strokeStyle = 'rgba(158, 166, 163, 0.2)'; g.lineWidth = Math.max(2, width * 0.5); g.setLineDash([2.2, 3.2]); trace(points); g.stroke(); g.setLineDash([]);
      const sx = points[0][0], sy = points[0][1];
      g.fillStyle = '#150c0b'; g.beginPath(); g.arc(sx, sy, width * 0.67, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#6f302b'; g.beginPath(); g.arc(sx, sy, width * 0.45, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#d0a095'; g.lineWidth = 1.15; g.beginPath(); g.arc(sx, sy, width * 0.47, -1.2, 1.35); g.stroke();
      g.strokeStyle = '#3d1614'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(sx - 2.2, sy - 2); g.lineTo(sx + 2.2, sy + 2); g.moveTo(sx + 2, sy - 2); g.lineTo(sx - 2.2, sy + 2); g.stroke();
      g.restore(); return;
    }

    g.strokeStyle = 'rgba(0, 0, 0, 0.9)'; g.lineWidth = width + 4.4; trace(points); g.stroke();
    g.strokeStyle = tone; g.lineWidth = width; trace(points); g.stroke();
    // Узкий холодный блик превращает плоскую линию в объёмную латную конечность.
    g.strokeStyle = 'rgba(242, 244, 237, 0.2)'; g.lineWidth = Math.max(1.2, width * 0.2);
    const highlight = points.map(function lift(point) { return [point[0] - width * 0.17, point[1] - width * 0.13]; });
    trace(highlight); g.stroke();
    drawJointLine(points[0], points[1], width * 0.47, 'rgba(2, 4, 5, 0.68)', 1.25);

    if (armored) {
      const ax = points[1][0] + (points[2][0] - points[1][0]) * 0.54, ay = points[1][1] + (points[2][1] - points[1][1]) * 0.54;
      drawJointLine(points[1], [ax, ay], width * 0.47, 'rgba(4, 6, 7, 0.66)', 1.35);
      drawJointLine(points[1], [ax, ay], width * 0.34, 'rgba(226, 230, 223, 0.25)', 0.65);
    }

    if (ratio < 0.74) {
      const wound = points[2], alpha = clamp((0.74 - ratio) * 1.1, 0.26, 0.78);
      g.fillStyle = 'rgba(128, 43, 37, ' + alpha.toFixed(2) + ')'; g.beginPath();
      g.ellipse(wound[0] + width * 0.08, wound[1] - 2.5, width * 0.42, width * 0.76, 0.28, 0, Math.PI * 2); g.fill();
    }

    if (info.fractured) {
      const fx = points[1][0], fy = points[1][1] + 2.2;
      g.strokeStyle = '#211b18'; g.lineWidth = 2.1; g.beginPath();
      g.moveTo(fx - 4.6, fy - 3.2); g.lineTo(fx - 1.2, fy - 0.7); g.lineTo(fx + 0.8, fy - 2); g.lineTo(fx + 4.5, fy + 2.8); g.stroke();
      g.strokeStyle = '#f1e2c5'; g.lineWidth = 0.8; g.beginPath();
      g.moveTo(fx - 4.2, fy - 3.4); g.lineTo(fx - 1.3, fy - 1); g.lineTo(fx + 0.7, fy - 2.2); g.lineTo(fx + 4, fy + 2.3); g.stroke();
    }
    g.restore();
  }

  drawSegment('lleg', [[46.3, 79], [41.5, 112.5], [38.3, 146]], 8.4, true);
  drawSegment('rleg', [[61.7, 79], [66.5, 112.5], [69.7, 146]], 8.4, true);
  drawSegment('larm', [[42, 44], [31.2, 71], [29.8, 99.5]], 7.1, true);
  drawSegment('rarm', [[66, 44], [76.8, 71], [78.2, 99.5]], 7.1, true);

  function torsoPath() {
    g.beginPath();
    g.moveTo(42.7, 41.4); g.bezierCurveTo(45.5, 36.6, 62.5, 36.6, 65.3, 41.4);
    g.lineTo(63.6, 59.2); g.bezierCurveTo(63.1, 68.5, 61, 77.4, 58.2, 82.4);
    g.quadraticCurveTo(54, 85.7, 49.8, 82.4); g.bezierCurveTo(47, 77.4, 44.9, 68.5, 44.4, 59.2);
    g.closePath();
  }

  const torsoInfo = unit.parts.torso, torsoRatio = clamp(torsoInfo.hp / torsoInfo.max, 0, 1), torsoColor = partTone(torsoInfo);
  g.save(); g.fillStyle = torsoColor; torsoPath(); g.fill();
  const torsoShade = g.createLinearGradient(42, 38, 66, 82);
  torsoShade.addColorStop(0, 'rgba(248, 247, 239, 0.25)'); torsoShade.addColorStop(0.42, 'rgba(255, 255, 255, 0)'); torsoShade.addColorStop(1, 'rgba(0, 0, 0, 0.52)');
  g.fillStyle = torsoShade; torsoPath(); g.fill();
  g.strokeStyle = 'rgba(0, 0, 0, 0.92)'; g.lineWidth = 2.3; g.lineJoin = 'round'; torsoPath(); g.stroke();
  torsoPath(); g.clip();
  // Грудные пластины, центральный шов и сегменты живота.
  g.strokeStyle = 'rgba(5, 7, 8, 0.56)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(45.8, 43.4); g.quadraticCurveTo(49.2, 46.5, 53.6, 45.1); g.quadraticCurveTo(50.6, 51.8, 48.5, 57.2); g.stroke();
  g.beginPath(); g.moveTo(62.2, 43.4); g.quadraticCurveTo(58.8, 46.5, 54.4, 45.1); g.quadraticCurveTo(57.4, 51.8, 59.5, 57.2); g.stroke();
  g.beginPath(); g.moveTo(54, 43); g.lineTo(54, 77.5); g.stroke();
  [60.2, 65.1, 70, 74.8].forEach(function abdomenLine(y, index) { const half = 6.2 - index * 0.35; g.beginPath(); g.moveTo(54 - half, y); g.quadraticCurveTo(54, y + 2.1, 54 + half, y); g.stroke(); });
  g.fillStyle = 'rgba(3, 5, 6, 0.52)'; g.fillRect(43, 78.4, 22, 2.6);
  g.strokeStyle = 'rgba(236, 237, 229, 0.16)'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(46.2, 48.4); g.quadraticCurveTo(49.2, 50.2, 51, 49.3); g.moveTo(61.8, 48.4); g.quadraticCurveTo(58.8, 50.2, 57, 49.3); g.stroke();

  if (torsoRatio < 0.78) {
    const alpha = clamp((0.78 - torsoRatio) * 1.35, 0.25, 0.8);
    g.fillStyle = 'rgba(123, 40, 35, ' + alpha.toFixed(2) + ')'; g.beginPath(); g.ellipse(58.4, 58.8, 5.3, 7.8, 0.45, 0, Math.PI * 2); g.fill();
    if (torsoRatio < 0.4) { g.beginPath(); g.ellipse(49.2, 68.3, 3.5, 5.4, -0.5, 0, Math.PI * 2); g.fill(); }
  }
  if (torsoInfo.hp <= 0) {
    g.strokeStyle = '#1b0908'; g.lineWidth = 2; g.beginPath(); g.moveTo(48.8, 49.2); g.lineTo(56.2, 60.5); g.lineTo(52.7, 65.8); g.lineTo(60.1, 75.8); g.stroke();
    g.strokeStyle = '#e4c4b7'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(49.2, 49); g.lineTo(56.5, 60.4); g.lineTo(53.2, 65.7); g.lineTo(60.4, 75.4); g.stroke();
  }
  g.restore();

  // Наплечники связывают руки с корпусом и читаются как отдельные броневые узлы.
  [['larm', 41.1, 42.5], ['rarm', 66.9, 42.5]].forEach(function shoulder(entry) {
    const part = entry[0], info = unit.parts[part], cx = entry[1], cy = entry[2];
    g.fillStyle = '#050707'; g.beginPath(); g.ellipse(cx, cy, 8.3, 7.4, 0, 0, Math.PI * 2); g.fill();
    const guard = g.createLinearGradient(cx - 6, cy - 6, cx + 6, cy + 6); guard.addColorStop(0, info.severed ? '#3c2220' : partTone(info)); guard.addColorStop(1, info.severed ? '#120c0c' : '#4e5655');
    g.fillStyle = guard; g.beginPath(); g.ellipse(cx, cy, 6.2, 5.3, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(2, 4, 5, 0.82)'; g.lineWidth = 1.25; g.stroke();
    g.strokeStyle = 'rgba(238, 240, 233, 0.34)'; g.lineWidth = 0.8; g.beginPath(); g.arc(cx, cy, 4.4, Math.PI * 1.08, Math.PI * 1.85); g.stroke();
    g.fillStyle = 'rgba(4, 6, 7, 0.74)'; g.beginPath(); g.arc(cx + (cx < 54 ? -2.3 : 2.3), cy + 0.4, 1.15, 0, Math.PI * 2); g.fill();
  });

  // Голова в капюшоне и броневой маске.
  const headInfo = unit.parts.head, headRatio = clamp(headInfo.hp / headInfo.max, 0, 1), headColor = partTone(headInfo);
  g.fillStyle = '#080a0a'; g.fillRect(49.5, 33.3, 9, 7.2);
  g.fillStyle = 'rgba(179, 184, 178, 0.45)'; g.fillRect(51.2, 35, 5.6, 3.2);
  g.fillStyle = '#040606'; g.beginPath(); g.ellipse(54, 23, 13.1, 14.3, 0, 0, Math.PI * 2); g.fill();
  const headGradient = g.createLinearGradient(43, 11, 65, 35); headGradient.addColorStop(0, headRatio > 0.65 ? '#d0d4cf' : headColor); headGradient.addColorStop(0.52, headColor); headGradient.addColorStop(1, '#3e4646');
  g.fillStyle = headGradient; g.beginPath(); g.ellipse(54, 23, 10.5, 11.6, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(2, 4, 5, 0.88)'; g.lineWidth = 1.5; g.stroke();
  g.save(); g.beginPath(); g.ellipse(54, 23, 10.3, 11.3, 0, 0, Math.PI * 2); g.clip();
  g.fillStyle = 'rgba(20, 26, 27, 0.78)'; g.beginPath(); g.moveTo(44.2, 21.4); g.quadraticCurveTo(54, 17.8, 63.8, 21.4); g.lineTo(62.2, 26.4); g.quadraticCurveTo(54, 23.3, 45.8, 26.4); g.closePath(); g.fill();
  g.fillStyle = 'rgba(7, 10, 11, 0.92)'; g.beginPath(); g.ellipse(54, 31.6, 9.5, 4.4, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(232, 236, 230, 0.22)'; g.lineWidth = 0.75; g.beginPath(); g.moveTo(46.2, 20.2); g.quadraticCurveTo(54, 17.5, 61.8, 20.2); g.stroke();
  g.fillStyle = 'rgba(223, 229, 224, 0.62)'; g.fillRect(47.3, 23.6, 4.2, 0.75); g.fillRect(56.5, 23.6, 4.2, 0.75);
  g.strokeStyle = 'rgba(4, 6, 7, 0.72)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(54, 17.7); g.lineTo(54, 34.2); g.stroke();
  if (headRatio < 0.72) {
    const alpha = clamp((0.72 - headRatio) * 1.5, 0.26, 0.82);
    g.fillStyle = 'rgba(131, 42, 36, ' + alpha.toFixed(2) + ')'; g.beginPath(); g.ellipse(59.2, 19.3, 4.4, 6.2, 0.35, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(50.2, 29.1, 3.5, 3.2, -0.3, 0, Math.PI * 2); g.fill();
  }
  if (headRatio < 0.34) { g.strokeStyle = '#2a0b0a'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(57.2, 12.8); g.lineTo(55.4, 18.6); g.lineTo(58.1, 21.2); g.lineTo(56.2, 26.3); g.stroke(); }
  g.restore();

  if (S.aimPart !== 'any' && unit.state === 'active') {
    const centers = { head: [54, 23], torso: [54, 57], larm: [31.4, 72], rarm: [76.6, 72], lleg: [41.7, 113], rleg: [66.3, 113] };
    const radii = { head: 11.8, torso: 16, larm: 8.5, rarm: 8.5, lleg: 9, rleg: 9 };
    const center = centers[S.aimPart], radius = radii[S.aimPart];
    g.save(); g.translate(center[0], center[1]); g.strokeStyle = 'rgba(242, 240, 232, 0.94)'; g.lineWidth = 1.15; g.shadowColor = 'rgba(231, 235, 228, 0.72)'; g.shadowBlur = 5;
    for (let quarter = 0; quarter < 4; quarter += 1) { g.beginPath(); g.arc(0, 0, radius, quarter * Math.PI * 0.5 + 0.24, quarter * Math.PI * 0.5 + 1.04); g.stroke(); }
    g.beginPath(); g.moveTo(-radius - 5, 0); g.lineTo(-radius - 1.5, 0); g.moveTo(radius + 1.5, 0); g.lineTo(radius + 5, 0); g.moveTo(0, -radius - 5); g.lineTo(0, -radius - 1.5); g.moveTo(0, radius + 1.5); g.lineTo(0, radius + 5); g.stroke();
    g.shadowBlur = 0; g.fillStyle = '#f4f1e8'; g.beginPath(); g.arc(0, 0, 1.15, 0, Math.PI * 2); g.fill(); g.restore();
  }
}

function updateTopUi() {
  const players = S.units.filter(function activePlayer(unit) { return unit.faction === 'player' && unit.state === 'active'; });
  let food = 0, medkit = 0, scrap = 0;
  players.forEach(function count(unit) { food += unit.inventory.food; medkit += unit.inventory.medkit; scrap += unit.inventory.scrap; });
  const version = food + ':' + medkit + ':' + scrap;
  if (version !== S.ui.resourceVersion) {
    S.ui.resourceVersion = version;
    $('resourceStrip').innerHTML = '<div class="resource"><b>' + scrap + '</b><span>' + escapeHtml(t('hud.scrap')) + '</span></div><div class="resource"><b>' + medkit + '</b><span>' + escapeHtml(t('hud.medkits')) + '</span></div><div class="resource"><b>' + food + '</b><span>' + escapeHtml(t('hud.food')) + '</span></div>';
  }
  $('clockText').textContent = formatTime(S.simTime); $('speedBtn').textContent = S.timeScale + '×';
  $('pauseBtn').textContent = S.paused ? '▶' : 'II'; $('pauseBtn').classList.toggle('active', S.paused);
  $('pauseBtn').title = t('hud.pauseAria'); $('speedBtn').title = t('hud.speedAria'); $('inventoryBtn').title = t('hud.inventoryAria'); $('settingsBtn').title = t('hud.settingsAria'); $('helpBtn').title = t('hud.helpAria');
  const activeBandits = S.units.filter(function activeBandit(unit) { return unit.faction === 'bandits' && unit.state === 'active'; }).length;
  $('missionLabel').textContent = t('hud.modeLabel'); $('missionText').textContent = t('hud.sandbox'); $('threatText').textContent = t('hud.threat', { count: activeBandits }); $('threatText').classList.toggle('danger', activeBandits > 0);
  $('coordText').textContent = t('hud.coord', { x: String(Math.round(clamp(S.pointer.worldX, 0, WORLD.w))).padStart(4, '0'), y: String(Math.round(clamp(S.pointer.worldY, 0, WORLD.h))).padStart(4, '0') });
}

function updateSquadDock() {
  const players = S.units.filter(function player(unit) { return unit.faction === 'player'; });
  const version = players.map(function info(unit) { const look = normalizeAppearance(unit.appearance); return [S.settings.lang, unit.id, unit.state, unit.outfit, Object.keys(look).map(function key(k) { return look[k]; }).join(','), S.selection.indexOf(unit.id) !== -1 ? 1 : 0, Math.round(getAverageBodyCondition(unit) * 100), Math.round(unit.blood), Math.round(unit.hunger), getCarryWeight(unit).toFixed(1), getStatusKey(unit)].join('|'); }).join(';');
  if (version === S.ui.squadVersion) return;
  S.ui.squadVersion = version;
  squadDock.innerHTML = players.map(function card(unit) {
    const body = clamp(getAverageBodyCondition(unit), 0, 1) * 100, blood = clamp(unit.blood, 0, 100), hunger = clamp(unit.hunger, 0, 100), weight = getCarryWeight(unit), limit = getCarryLimit(unit), selected = S.selection.indexOf(unit.id) !== -1, hurt = body < 68 || blood < 45;
    const className = 'squad-card' + (selected ? ' selected' : '') + (hurt ? ' is-hurt' : '') + (unit.state === 'coma' ? ' is-down' : '') + (unit.state === 'dead' ? ' is-dead' : '');
    return '<button class="' + className + '" type="button" data-unit-id="' + unit.id + '" aria-pressed="' + selected + '"><span class="squad-portrait"><canvas class="squad-portrait-canvas" width="80" height="88" data-squad-portrait="' + unit.id + '"></canvas></span><span class="squad-copy"><span class="squad-name"><b>' + escapeHtml(unitName(unit)) + '</b><span>' + escapeHtml(t('role.' + unit.role)) + ' · ' + escapeHtml(getStatusLabel(unit)) + '</span></span><span class="squad-meters"><span class="meter m-body" title="' + escapeHtml(t('squad.bodyTitle')) + '"><i style="width:' + body.toFixed(1) + '%"></i></span><span class="meter m-blood" title="' + escapeHtml(t('squad.bloodTitle')) + '"><i style="width:' + blood.toFixed(1) + '%"></i></span><span class="meter m-hunger" title="' + escapeHtml(t('squad.hungerTitle')) + '"><i style="width:' + hunger.toFixed(1) + '%"></i></span></span></span><span class="squad-weight"><b>' + weight.toFixed(1) + ' / ' + limit + '</b>' + escapeHtml(t('squad.weightUnit')) + (unit.carriedCorpseId ? ' · ' + escapeHtml(t('cmd.carry')) : '') + '</span></button>';
  }).join('');
  squadDock.querySelectorAll('canvas[data-squad-portrait]').forEach(function drawPortrait(canvas) {
    const unit = findUnit(canvas.getAttribute('data-squad-portrait'));
    if (unit) Renderer.drawUnitPortrait(canvas, unit, { mode: 'bust' });
  });
}

function updateInspector() {
  let unit = S.focusPlayerId ? findUnit(S.focusPlayerId) : null;
  if (!unit || unit.faction !== 'player' || S.selection.indexOf(unit.id) === -1) {
    unit = null; for (let i = S.selection.length - 1; i >= 0; i -= 1) { const candidate = findUnit(S.selection[i]); if (candidate && candidate.faction === 'player') { unit = candidate; S.focusPlayerId = candidate.id; break; } }
  }
  if (!unit) {
    const emptyVersion = 'empty|' + S.settings.lang + '|' + S.aimPart;
    if (emptyVersion === S.ui.inspectorVersion) return; S.ui.inspectorVersion = emptyVersion;
    inspector.innerHTML = '<div class="inspector-empty"><p class="eyebrow">' + escapeHtml(t('insp.emptyEyebrow')) + '</p><h2>' + escapeHtml(t('insp.emptyTitle')) + '</h2><p>' + escapeHtml(t('insp.empty1')) + '</p><p>' + escapeHtml(t('insp.empty2')) + '</p><p>' + escapeHtml(t('insp.empty3')) + '</p></div>';
    return;
  }
  const weight = getCarryWeight(unit), limit = getCarryLimit(unit), bleed = getTotalBleed(unit), spareWeapons = unit.inventory.weapons.length, spareArmors = unit.inventory.armors.length;
  const levelInfo = getLevelInfo(unit), progressData = ensureProgression(unit), pendingPoints = progressData.skillPoints;
  const version = [S.settings.lang, unit.id, unit.state, unit.order ? unit.order.type : '', PARTS.map(function partCode(part) { const info = unit.parts[part]; return Math.round(info.hp) + '/' + info.severed + '/' + info.fractured; }).join(','), Math.round(unit.blood * 10), Math.round(unit.hunger * 10), weight.toFixed(1), limit, unit.weapon, unit.armor, unit.inventory.food, unit.inventory.medkit, unit.inventory.scrap, unit.inventory.cloth || 0, unit.inventory.parts || 0, spareWeapons, spareArmors, S.aimPart, unit.carriedCorpseId || '', unit.comaTimer > 0 ? Math.ceil(unit.comaTimer) : 0, bleed.toFixed(1), levelInfo.level, levelInfo.xp, pendingPoints].join('|');
  if (version === S.ui.inspectorVersion) return; S.ui.inspectorVersion = version;
  let pillClass = '', pillText = getStatusLabel(unit);
  if (unit.state === 'coma' || unit.state === 'dead') pillClass = ' danger'; else if (bleed > 0.05 || weight > limit || unit.hunger < 25 || unit.parts.lleg.hp <= 0 || unit.parts.rleg.hp <= 0) pillClass = ' warn';
  const partRows = PARTS.map(function partRow(part) {
    const info = unit.parts[part], label = t(PART_INFO[part].labelKey), ratio = info.severed ? 0 : clamp(info.hp / info.max, 0, 1) * 100, value = info.severed ? t('insp.partLost') : info.fractured ? t('insp.partBroken') : String(Math.max(0, Math.ceil(info.hp))), tone = partTone(info), stateClass = info.severed ? ' lost' : (info.fractured || info.hp <= 0 ? ' is-broken' : '');
    const statusText = info.severed ? t('insp.partLostLong') : info.fractured ? t('insp.partBrokenLong') : t('insp.partValueLong', { hp: Math.max(0, Math.round(info.hp)), max: info.max, bleed: info.bleed.toFixed(1) });
    return '<div class="part-row' + stateClass + '" title="' + escapeHtml(label + ': ' + statusText) + '"><span class="part-name">' + escapeHtml(label) + '</span><span class="meter' + (info.severed ? ' lost' : '') + '"><i style="width:' + ratio.toFixed(1) + '%;--fill:' + tone + '"></i></span><span class="part-value">' + escapeHtml(value) + '</span></div>';
  }).join('');
  const chips = ['<span class="inv-chip">' + escapeHtml(t('insp.chipFood', { count: unit.inventory.food })) + '</span>', '<span class="inv-chip">' + escapeHtml(t('insp.chipMed', { count: unit.inventory.medkit })) + '</span>', '<span class="inv-chip">' + escapeHtml(t('insp.chipScrap', { count: unit.inventory.scrap })) + '</span>'];
  if (spareWeapons) chips.push('<span class="inv-chip">' + escapeHtml(t('insp.chipSpareWeapons', { count: spareWeapons })) + '</span>');
  if (spareArmors) chips.push('<span class="inv-chip">' + escapeHtml(t('insp.chipSpareArmor', { count: spareArmors })) + '</span>');
  if (bleed > 0.05) chips.push('<span class="inv-chip alert">' + escapeHtml(t('insp.chipBleed', { bleed: bleed.toFixed(1) })) + '</span>');
  if (weight > limit) chips.push('<span class="inv-chip alert">' + escapeHtml(t('insp.chipOverload', { amount: (weight - limit).toFixed(1) })) + '</span>');
  const fractures = LIMB_PARTS.filter(function broken(part) { return unit.parts[part].fractured; }).length; if (fractures) chips.push('<span class="inv-chip alert">' + escapeHtml(t('insp.chipFractures', { count: fractures })) + '</span>');
  if (unit.carriedCorpseId) { const corpse = findUnit(unit.carriedCorpseId); chips.push('<span class="inv-chip alert">' + escapeHtml(t('insp.chipCarrying', { name: corpse ? unitName(corpse) : t('status.dead') })) + '</span>'); }
  const aimOptions = [['any', 'partShort.head'], ['head', 'partShort.head'], ['torso', 'partShort.torso'], ['larm', 'partShort.larm'], ['rarm', 'partShort.rarm'], ['lleg', 'partShort.lleg'], ['rleg', 'partShort.rleg']];
  aimOptions[0][1] = null;
  const aimHtml = aimOptions.map(function aimButton(option) {
    const label = option[0] === 'any' ? t('insp.anyShort') : t(PART_INFO[option[0]].shortKey);
    const title = option[0] === 'any' ? t('insp.aimAnyTitle') : t('insp.aimTitlePart', { part: t(PART_INFO[option[0]].labelKey) });
    return '<button class="aim-btn' + (S.aimPart === option[0] ? ' active' : '') + '" type="button" data-aim="' + option[0] + '" title="' + escapeHtml(title) + '">' + escapeHtml(label) + '</button>';
  }).join('');
  const weapon = getWeapon(unit), armor = getArmor(unit), aimLabel = S.aimPart === 'any' ? t('insp.aimRandom') : t(PART_INFO[S.aimPart].labelKey).toUpperCase();
  inspector.innerHTML =
    '<div class="inspector-head"><div><p class="eyebrow">' + escapeHtml(t('insp.eyebrow', { role: t('role.' + unit.role) })) + '</p><h2>' + escapeHtml(unitName(unit)) + '</h2></div><span class="state-pill' + pillClass + '">' + escapeHtml(pillText) + '</span></div>' +
    '<button class="inspector-progress" type="button" data-open-progression title="' + escapeHtml(t('prog.openHint')) + '"><span class="ip-level"><small>' + escapeHtml(t('prog.levelShort')) + '</small><b>' + levelInfo.level + '</b></span><span class="ip-track"><i style="width:' + levelInfo.percent.toFixed(1) + '%"></i></span><span class="ip-xp">' + (levelInfo.max ? 'MAX' : levelInfo.xp + '/' + levelInfo.next) + '</span><span class="ip-points' + (pendingPoints > 0 ? ' has-points' : '') + '">' + escapeHtml(t('prog.pointsBadge', { points: pendingPoints })) + '</span></button>' +
    '<div class="body-layout"><canvas id="bodyDiagram" class="body-diagram" width="216" height="332" aria-label="' + escapeHtml(t('insp.bodyAria')) + '"></canvas><div class="parts-list">' + partRows + '</div></div>' +
    '<div class="vital-row"><div class="vital blood"><div class="vital-label"><span>' + escapeHtml(t('insp.blood')) + '</span><b>' + Math.round(unit.blood) + '</b></div><div class="meter"><i style="width:' + clamp(unit.blood, 0, 100).toFixed(1) + '%"></i></div></div><div class="vital hunger"><div class="vital-label"><span>' + escapeHtml(t('insp.hunger')) + '</span><b>' + Math.round(unit.hunger) + '</b></div><div class="meter"><i style="width:' + clamp(unit.hunger, 0, 100).toFixed(1) + '%"></i></div></div><div class="vital weight' + (weight > limit ? ' over' : '') + '"><div class="vital-label"><span>' + escapeHtml(t('insp.weight')) + '</span><b>' + weight.toFixed(1) + '</b></div><div class="meter"><i style="width:' + clamp(weight / limit, 0, 1) * 100 + '%"></i></div></div></div>' +
    '<div class="equipment-line"><span>' + escapeHtml(t('insp.weapon')) + '<b title="' + escapeHtml(t(weapon.noteKey)) + '">' + escapeHtml(t(weapon.nameKey)) + '</b></span><span>' + escapeHtml(t('insp.armor')) + '<b title="' + escapeHtml(t(armor.noteKey)) + '">' + escapeHtml(t(armor.nameKey)) + '</b></span></div>' +
    '<div class="inventory-line">' + chips.join('') + '</div>' +
    '<div class="aim-controls"><div class="aim-title"><span>' + escapeHtml(t('insp.aimTitle')) + '</span><b>' + escapeHtml(aimLabel) + '</b></div><div class="aim-buttons">' + aimHtml + '</div></div>';
  const bodyCanvas = $('bodyDiagram'); if (bodyCanvas) drawBodyDiagram(bodyCanvas, unit);
}

function updateLootUi() {
  if (!S.activeLoot) { lootPanel.hidden = true; return; }
  const source = getLootSource(S.activeLoot), taker = findUnit(S.activeLooterId);
  if (!source || !taker) { closeLoot(); return; }
  const entries = getLootEntries(source), weight = getCarryWeight(taker), limit = getCarryLimit(taker), inRange = canLootAtRange(source, taker), carried = source.kind === 'unit' && source.carriedById === taker.id, carriedOther = source.kind === 'unit' && source.carriedById && source.carriedById !== taker.id ? findUnit(source.carriedById) : null;
  const version = [S.settings.lang, source.kind, source.id, taker.id, entries.map(function key(entry) { return entry.key + 'x' + entry.count; }).join(','), weight.toFixed(1), carried ? 1 : 0, carriedOther ? carriedOther.id : '', source.state || '', source.armor || '', source.weapon || '', inRange ? 1 : 0].join('|');
  if (version === S.ui.lootVersion && !lootPanel.hidden) return; S.ui.lootVersion = version; lootPanel.hidden = false;
  const title = source.kind === 'unit' ? unitName(source) : t(source.nameKey), subtitleKey = source.kind === 'unit' ? (source.state === 'dead' ? 'loot.eyebrowDead' : 'loot.eyebrowComa') : (source.type === 'ground' ? 'loot.eyebrowGround' : 'loot.eyebrowContainer');
  const rows = entries.length ? entries.map(function row(entry) { return '<div class="loot-row"><span><b>' + escapeHtml(entry.label) + (entry.count > 1 ? ' ×' + entry.count : '') + '</b><small>' + escapeHtml(entry.note) + '</small></span><button class="loot-take" type="button" data-take-key="' + escapeHtml(entry.key) + '"' + (inRange ? '' : ' disabled') + '>' + escapeHtml(t('loot.take')) + '</button></div>'; }).join('') : '<div class="loot-empty">' + t('loot.empty') + '</div>';
  const summary = t('loot.summary', { name: unitName(taker), weight: weight.toFixed(1), limit: limit }) + (weight > limit ? t('loot.overload', { amount: (weight - limit).toFixed(1) }) : '') + (inRange ? '' : t('loot.tooFar')) + (carriedOther ? t('loot.carriedOther', { name: unitName(carriedOther) }) : '');
  const carryLabel = source.kind === 'unit' ? (carried ? t('loot.dropBody') : t('loot.carry', { weight: Math.round(getCorpseWeight(source)) })) : t('loot.close');
  const carryDisabled = carriedOther || (!inRange && !carried) ? ' disabled' : '';
  const secondAction = source.kind === 'unit' ? '<button class="loot-action" type="button" data-loot-action="carry"' + carryDisabled + '>' + escapeHtml(carryLabel) + '</button>' : '<button class="loot-action" type="button" data-loot-action="close">' + escapeHtml(t('loot.close')) + '</button>';
  lootPanel.innerHTML = '<div class="loot-head"><div><p class="eyebrow">' + escapeHtml(t(subtitleKey)) + '</p><h2>' + escapeHtml(title) + '</h2></div><button class="icon-btn" type="button" data-loot-action="close" aria-label="' + escapeHtml(t('loot.closeAria')) + '">×</button></div><p class="loot-summary">' + summary + '</p><div class="loot-list">' + rows + '</div><div class="loot-actions"><button class="loot-action" type="button" data-loot-action="takeall"' + (entries.length && inRange ? '' : ' disabled') + '>' + escapeHtml(t('loot.takeAll')) + '</button>' + secondAction + '</div>';
}

function updateLogUi() {
  if (S.ui.renderedLogVersion === S.ui.logVersion) return; S.ui.renderedLogVersion = S.ui.logVersion;
  eventLog.innerHTML = S.logs.map(function entry(line) { return '<li class="' + escapeHtml(line.type) + '"><time>' + formatTime(line.time) + '</time>' + escapeHtml(t(line.key, line.vars)) + '</li>'; }).join('');
}

export function updateUI() {
  if (S.mode !== 'game' || !inspector) return;
  if (S.gameEnded && endModal.hidden) { if (S.inventoryOpen) closeInventory(); closeLoot(); showEndModal(); }
  updateTopUi(); updateSquadDock(); updateInspector(); updateLootUi(); updateLogUi(); updateInventoryUi(); updateDialogueUi(); updatePauseUi(); tickToast(0);
}


