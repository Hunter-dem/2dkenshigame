// Главное меню, настройки, справка, HUD, инспектор, журнал и обыск.
import {
  S, findUnit, getLootSource, getWeapon, getArmor, activeSelectedUnits
} from './state.js';
import {
  PARTS, LIMB_PARTS, PART_INFO, ITEM_INFO, WEAPONS, ARMORS, THEMES, LANGUAGES, WORLD
} from './config.js';
import { clamp, formatTime, escapeHtml } from './utils.js';
import { t } from './i18n.js';
import {
  getCarryWeight, getCarryLimit, getCorpseWeight, getLootEntries, canLootAtRange,
  takeLootEntry, takeAllLoot, toggleCarryCorpse, dropCarriedCorpse, closeLoot
} from './items.js';
import {
  getTotalBleed, getAverageBodyCondition, getStatusKey, getStatusLabel
} from './body.js';
import { useMedkit, eatFood } from './combat.js';
import { RECIPES, canCraft, craftRecipe, getRecipeBlockReason, getRecipeOutputName } from './crafting.js';
import { pushLog, showToast } from './fx.js';

const $ = function id(value) { return document.getElementById(value); };

let menuRoot = null;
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
let endModal = null;
let gameLayer = null;
let menuPreview = null;
let previewCard = null;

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
  S.ui.renderedLogVersion = -1;
}

export function invalidateUI() {
  invalidate();
}

export function bindUI() {
  menuRoot = $('menuRoot');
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
  endModal = $('endModal');
  gameLayer = $('gameLayer');
  menuPreview = $('menuPreview');
  previewCard = $('previewCard');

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
    const theme = event.target.closest('[data-menu-theme]');
    if (theme) S.actions.setTheme(theme.getAttribute('data-menu-theme'));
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
    const theme = event.target.closest('[data-settings-theme]'); if (theme) { S.actions.setTheme(theme.getAttribute('data-settings-theme')); return; }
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
    const craft = event.target.closest('[data-craft-id]');
    if (craft) { craftRecipe(craft.getAttribute('data-craft-id'), unit); S.ui.inventoryVersion = ''; updateUI(); return; }
    const action = event.target.closest('[data-inv-action]');
    if (!action) return;
    if (action.getAttribute('data-inv-action') === 'drop-body') { dropCarriedCorpse(unit); pushLog('log.bodyDropped', { name: unitName(unit) }); }
    S.ui.inventoryVersion = ''; updateUI();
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
  const meta = S.save.meta;
  const signature = [S.settings.lang, S.settings.theme, S.save.available ? 1 : 0, meta ? meta.savedAt : 0, meta ? meta.simTime : 0].join('|');
  if (signature === S.ui.menuVersion) return;
  S.ui.menuVersion = signature;
  const saveText = S.save.available && meta
    ? t('menu.saveAt', { date: new Date(meta.savedAt).toLocaleString(S.settings.lang === 'ru' ? 'ru-RU' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }), time: formatTime(meta.simTime) })
    : t('menu.noSave');
  const languageButtons = LANGUAGES.map(function languageButton(language) {
    return '<button type="button" class="segmented-btn' + (S.settings.lang === language.id ? ' active' : '') + '" data-menu-lang="' + language.id + '"><b>' + language.short + '</b><span>' + escapeHtml(language.label) + '</span></button>';
  }).join('');
  const themeButtons = THEMES.map(function themeButton(theme, index) {
    const swatches = theme.swatches.map(function swatch(color) { return '<i style="background:' + color + '"></i>'; }).join('');
    return '<button type="button" class="theme-card' + (S.settings.theme === theme.id ? ' active' : '') + '" data-menu-theme="' + theme.id + '" aria-pressed="' + (S.settings.theme === theme.id) + '"><span class="theme-number">0' + (index + 1) + '</span><span class="theme-swatch">' + swatches + '</span><span class="theme-copy"><b>' + escapeHtml(t(theme.nameKey)) + '</b><small>' + escapeHtml(t(theme.descKey)) + '</small></span></button>';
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
          '<div class="preview-frame"><div class="preview-label"><i></i>' + escapeHtml(t('menu.preview')) + '</div><canvas id="previewCard" width="720" height="404" aria-label="' + escapeHtml(t('menu.preview')) + '"></canvas><div class="preview-scan"></div></div>' +
          '<section class="menu-setting"><h2>' + escapeHtml(t('menu.language')) + '</h2><div class="language-switch">' + languageButtons + '</div></section>' +
          '<section class="menu-setting"><h2>' + escapeHtml(t('menu.theme')) + '</h2><div class="theme-list">' + themeButtons + '</div><p class="setting-note">' + escapeHtml(t('menu.themeHint')) + '</p></section>' +
          '<p class="local-save-note">' + escapeHtml(t('menu.localSave')) + '</p>' +
        '</aside>' +
      '</div>' +
      '<footer class="menu-footer"><span><kbd>' + escapeHtml(t('menu.footerSelectKey')) + '</kbd> ' + escapeHtml(t('menu.footerSelect')) + '</span><span><kbd>ENTER</kbd> ' + escapeHtml(t('menu.footerConfirm')) + '</span><span>' + escapeHtml(t('menu.footerSoundOff')) + '</span></footer>' +
    '</div>';
  previewCard = $('previewCard');
}

export function showMenu() {
  $('mainMenu').hidden = false;
  $('gameLayer').hidden = true;
  $('game').classList.remove('in-game');
  $('game').classList.remove('inventory-open');
  $('game').classList.add('in-menu');
  S.ui.menuVersion = '';
  renderMenu();
}

export function showGameLayer() {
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
  if (S.helpOpen || S.mode !== 'game' || S.settingsOpen || S.inventoryOpen) return;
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
  const themes = THEMES.map(function themeCard(theme, index) { return '<button type="button" class="theme-card' + (S.settings.theme === theme.id ? ' active' : '') + '" data-settings-theme="' + theme.id + '" aria-pressed="' + (S.settings.theme === theme.id) + '"><span class="theme-number">0' + (index + 1) + '</span><span class="theme-swatch">' + theme.swatches.map(function swatch(color) { return '<i style="background:' + color + '"></i>'; }).join('') + '</span><span class="theme-copy"><b>' + escapeHtml(t(theme.nameKey)) + '</b><small>' + escapeHtml(t(theme.descKey)) + '</small></span></button>'; }).join('');
  $('settingsContent').innerHTML =
    '<button class="modal-close icon-btn" type="button" data-close-modal="settings" aria-label="' + escapeHtml(t('settings.closeAria')) + '">×</button>' +
    '<p class="eyebrow">' + escapeHtml(t('settings.eyebrow')) + '</p><h2>' + escapeHtml(t('settings.title')) + '</h2>' +
    '<div class="settings-grid"><section><h3>' + escapeHtml(t('settings.themeTitle')) + '</h3><div class="theme-list">' + themes + '</div></section>' +
    '<section><h3>' + escapeHtml(t('settings.langTitle')) + '</h3><div class="language-switch">' + langs + '</div><p class="setting-note">' + escapeHtml(t('settings.note')) + '</p></section></div>' +
    '<div class="settings-actions"><button type="button" class="rough-btn" data-settings-action="resume">' + escapeHtml(t('settings.resume')) + '</button><button type="button" class="rough-btn secondary" data-settings-action="help">' + escapeHtml(t('settings.help')) + '</button><button type="button" class="rough-btn secondary" data-settings-action="menu">' + escapeHtml(t('settings.toMenu')) + '</button></div>';
}

export function openSettings() {
  if (S.settingsOpen || S.inventoryOpen || S.mode !== 'game' || S.gameEnded) return;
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
  pauseBanner.hidden = !S.paused || S.helpOpen || S.settingsOpen || S.inventoryOpen || S.gameEnded || S.mode !== 'game';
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
  if (S.inventoryOpen || S.mode !== 'game' || S.helpOpen || S.settingsOpen || S.gameEnded) return;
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
  const glyphs = { food: '▤', medkit: '+', scrap: '▰', cloth: '≈', parts: '⚙' };
  return ['food', 'medkit', 'scrap', 'cloth', 'parts'].map(function itemCard(item) {
    const info = ITEM_INFO[item];
    const count = unit.inventory[item] || 0;
    let action = '';
    if (item === 'food' && count > 0) action = '<button type="button" class="inv-small-btn" data-inv-use="food">' + escapeHtml(t('inv.useFood')) + '</button>';
    if (item === 'medkit' && count > 0) action = '<button type="button" class="inv-small-btn" data-inv-use="medkit">' + escapeHtml(t('inv.useMedkit')) + '</button>';
    return '<article class="inv-item-card' + (count <= 0 ? ' is-empty' : '') + '"><span class="inv-glyph glyph-' + item + '">' + glyphs[item] + '</span><div class="inv-item-copy"><span>' + escapeHtml(t(info.nameKey)) + '</span><b>' + count + '</b><small>' + escapeHtml(t(info.noteKey)) + '</small></div>' + action + '</article>';
  }).join('');
}

function inventoryEquipmentHtml(unit) {
  const weapon = getWeapon(unit), armor = getArmor(unit);
  const weapons = unit.inventory.weapons.length ? unit.inventory.weapons.map(function weaponRow(id, index) {
    return '<div class="inv-spare-row"><span><b>' + escapeHtml(t(WEAPONS[id].nameKey)) + '</b><small>' + escapeHtml(t(WEAPONS[id].noteKey)) + '</small></span><button type="button" class="inv-small-btn" data-inv-equip-weapon="' + index + '">' + escapeHtml(t('inv.equip')) + '</button></div>';
  }).join('') : '<p class="inv-none">' + escapeHtml(t('inv.noSpareWeapons')) + '</p>';
  const armors = unit.inventory.armors.length ? unit.inventory.armors.map(function armorRow(id, index) {
    return '<div class="inv-spare-row"><span><b>' + escapeHtml(t(ARMORS[id].nameKey)) + '</b><small>' + escapeHtml(t(ARMORS[id].noteKey)) + '</small></span><button type="button" class="inv-small-btn" data-inv-equip-armor="' + index + '">' + escapeHtml(t('inv.equip')) + '</button></div>';
  }).join('') : '<p class="inv-none">' + escapeHtml(t('inv.noSpareArmor')) + '</p>';
  return '<div class="inv-gear-grid"><article class="inv-gear-card"><span class="inv-glyph">⚔</span><div><small>' + escapeHtml(t('inv.weapon')) + '</small><b>' + escapeHtml(t(weapon.nameKey)) + '</b><p>' + escapeHtml(t(weapon.noteKey)) + '</p></div></article><article class="inv-gear-card"><span class="inv-glyph">⬟</span><div><small>' + escapeHtml(t('inv.armor')) + '</small><b>' + escapeHtml(t(armor.nameKey)) + '</b><p>' + escapeHtml(t(armor.noteKey)) + '</p></div></article></div><div class="inv-spare-grid"><div><h4>' + escapeHtml(t('inv.spareWeapons')) + '</h4>' + weapons + '</div><div><h4>' + escapeHtml(t('inv.spareArmor')) + '</h4>' + armors + '</div></div>';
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

function updateInventoryUi() {
  if (!S.inventoryOpen || !inventoryContent) return;
  const unit = getInventoryUnit();
  if (!unit) { inventoryContent.innerHTML = '<div class="inv-empty">' + escapeHtml(t('insp.emptyTitle')) + '</div>'; return; }
  const weight = getCarryWeight(unit), limit = getCarryLimit(unit), players = S.units.filter(function player(item) { return item.faction === 'player'; });
  const version = [S.settings.lang, unit.id, players.map(function tab(item) { return item.id + ':' + item.state; }).join(','), Object.keys(ITEM_INFO).map(function count(item) { return item + '=' + (unit.inventory[item] || 0); }).join(','), unit.weapon, unit.armor, unit.inventory.weapons.join(','), unit.inventory.armors.join(','), weight.toFixed(1), unit.carriedCorpseId || ''].join('|');
  if (version === S.ui.inventoryVersion) return;
  S.ui.inventoryVersion = version;
  const tabs = players.map(function tabButton(item) {
    return '<button type="button" class="inv-unit-tab' + (item.id === unit.id ? ' active' : '') + '" data-inv-unit="' + item.id + '"><b>' + escapeHtml(unitName(item)) + '</b><small>' + escapeHtml(getStatusLabel(item)) + '</small></button>';
  }).join('');
  const dropBody = unit.carriedCorpseId ? '<button type="button" class="inv-secondary-btn" data-inv-action="drop-body">' + escapeHtml(t('inv.dropBody')) + '</button>' : '';
  inventoryContent.innerHTML =
    '<button class="modal-close icon-btn" type="button" data-close-modal="inventory" aria-label="' + escapeHtml(t('inv.closeAria')) + '">×</button>' +
    '<header class="inventory-head"><div><p class="eyebrow">' + escapeHtml(t('inv.eyebrow')) + '</p><h2 id="inventoryTitle">' + escapeHtml(t('inv.title', { name: unitName(unit) })) + '</h2></div><div class="inv-unit-tabs">' + tabs + '</div></header>' +
    '<div class="inventory-load"><span>' + escapeHtml(t('inv.load', { weight: weight.toFixed(1), limit: limit })) + '</span><div class="inv-load-bar"><i class="' + (weight > limit ? 'over' : '') + '" style="width:' + clamp(weight / limit, 0, 1) * 100 + '%"></i></div></div>' +
    '<div class="inventory-grid">' +
      '<section class="inventory-column"><div class="inv-section-title"><span>' + escapeHtml(t('inv.gearTitle')) + '</span></div>' + inventoryEquipmentHtml(unit) + '<div class="inv-section-title"><span>' + escapeHtml(t('inv.itemsTitle')) + '</span></div><div class="inv-items-grid">' + inventoryItemsHtml(unit) + '</div>' + dropBody + '</section>' +
      '<section class="inventory-column craft-column"><div class="inv-section-title"><span>' + escapeHtml(t('inv.craftTitle')) + '</span><small>' + escapeHtml(t('inv.craftHint')) + '</small></div><div class="recipe-list">' + inventoryRecipesHtml(unit) + '</div></section>' +
    '</div>' +
    '<footer class="inventory-foot"><span>' + escapeHtml(t('inv.footHint')) + '</span></footer>';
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

export function getMenuCanvas() { return menuPreview; }
export function getPreviewCardCanvas() { return previewCard || $('previewCard'); }

function partTone(info) {
  if (info.severed) return '#4d2422';
  if (info.fractured) return '#a47a40';
  const ratio = clamp(info.hp / info.max, 0, 1);
  if (ratio > 0.62) return '#87815d';
  if (ratio > 0.32) return '#9a7945';
  return '#914737';
}

function drawBodyDiagram(targetCanvas, unit) {
  const g = targetCanvas.getContext('2d');
  g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, 108, 166);
  g.strokeStyle = 'rgba(174, 143, 88, 0.11)'; g.lineWidth = 1; g.beginPath(); g.moveTo(54, 8); g.lineTo(54, 158); g.moveTo(16, 84); g.lineTo(92, 84); g.stroke();
  g.strokeStyle = 'rgba(174, 143, 88, 0.19)';
  for (let tick = 0; tick < 4; tick += 1) { g.beginPath(); g.moveTo(51, 12 + tick * 44); g.lineTo(57, 12 + tick * 44); g.stroke(); }
  function limb(part, points) {
    const info = unit.parts[part];
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    if (info.severed) {
      g.strokeStyle = 'rgba(128, 64, 53, 0.34)'; g.lineWidth = 7; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(points[0][0], points[0][1]); for (let i = 1; i < points.length; i += 1) g.lineTo(points[i][0], points[i][1]); g.stroke(); g.setLineDash([]);
      const end = points[points.length - 1]; g.strokeStyle = '#874434'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(end[0] - 4, end[1] - 4); g.lineTo(end[0] + 4, end[1] + 4); g.moveTo(end[0] + 4, end[1] - 4); g.lineTo(end[0] - 4, end[1] + 4); g.stroke(); g.restore(); return;
    }
    g.strokeStyle = 'rgba(7, 6, 5, 0.78)'; g.lineWidth = 12; g.beginPath(); g.moveTo(points[0][0], points[0][1]); for (let i = 1; i < points.length; i += 1) g.lineTo(points[i][0], points[i][1]); g.stroke();
    g.strokeStyle = partTone(info); g.lineWidth = 8; g.beginPath(); g.moveTo(points[0][0], points[0][1]); for (let i = 1; i < points.length; i += 1) g.lineTo(points[i][0], points[i][1]); g.stroke();
    if (info.fractured) { const mid = points[1]; g.strokeStyle = '#33271e'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(mid[0] - 5, mid[1] - 2); g.lineTo(mid[0] + 5, mid[1] + 2); g.moveTo(mid[0] + 3, mid[1] - 5); g.lineTo(mid[0] - 3, mid[1] + 5); g.stroke(); }
    g.restore();
  }
  limb('lleg', [[46, 78], [41, 114], [38, 147]]); limb('rleg', [[62, 78], [67, 114], [70, 147]]); limb('larm', [[42, 44], [29, 73], [30, 101]]); limb('rarm', [[66, 44], [79, 73], [78, 101]]);
  g.fillStyle = 'rgba(7, 6, 5, 0.8)'; g.beginPath(); g.moveTo(40, 38); g.quadraticCurveTo(54, 33, 68, 38); g.lineTo(65, 80); g.quadraticCurveTo(54, 86, 43, 80); g.closePath(); g.fill();
  const torsoGradient = g.createLinearGradient(43, 40, 65, 82); torsoGradient.addColorStop(0, partTone(unit.parts.torso)); torsoGradient.addColorStop(1, unit.parts.torso.hp > 0 ? '#4d4938' : '#5a2a26'); g.fillStyle = torsoGradient;
  g.beginPath(); g.moveTo(43, 40); g.quadraticCurveTo(54, 36, 65, 40); g.lineTo(62, 77); g.quadraticCurveTo(54, 82, 46, 77); g.closePath(); g.fill(); g.strokeStyle = 'rgba(18, 14, 11, 0.68)'; g.lineWidth = 1.2; g.stroke();
  g.strokeStyle = 'rgba(20, 16, 13, 0.36)'; g.lineWidth = 1; g.beginPath(); g.moveTo(54, 42); g.lineTo(54, 74); g.moveTo(47, 51); g.quadraticCurveTo(54, 55, 61, 51); g.moveTo(47, 61); g.quadraticCurveTo(54, 65, 61, 61); g.stroke();
  if (unit.parts.torso.hp < unit.parts.torso.max * 0.35) { g.fillStyle = 'rgba(114, 43, 34, 0.6)'; g.beginPath(); g.ellipse(58, 60, 6, 4, 0.4, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(7, 6, 5, 0.82)'; g.beginPath(); g.arc(54, 25, 13.2, 0, Math.PI * 2); g.fill(); g.fillStyle = partTone(unit.parts.head); g.beginPath(); g.arc(54, 25, 10.8, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(19, 15, 12, 0.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(54, 15); g.lineTo(54, 35); g.moveTo(44, 25); g.lineTo(64, 25); g.stroke();
  if (unit.parts.head.hp < unit.parts.head.max * 0.45) { g.fillStyle = 'rgba(101, 37, 31, 0.68)'; g.beginPath(); g.ellipse(59, 21, 5, 4, 0.3, 0, Math.PI * 2); g.fill(); }
  if (S.aimPart !== 'any' && unit.state === 'active') {
    const centers = { head: [54, 25], torso: [54, 59], larm: [30, 73], rarm: [78, 73], lleg: [41, 114], rleg: [67, 114] }, center = centers[S.aimPart];
    g.strokeStyle = 'rgba(222, 181, 105, 0.9)'; g.lineWidth = 1.4; g.setLineDash([3, 2]); g.beginPath(); g.arc(center[0], center[1], 10.5, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.beginPath(); g.moveTo(center[0] - 14, center[1]); g.lineTo(center[0] - 9, center[1]); g.moveTo(center[0] + 9, center[1]); g.lineTo(center[0] + 14, center[1]); g.moveTo(center[0], center[1] - 14); g.lineTo(center[0], center[1] - 9); g.moveTo(center[0], center[1] + 9); g.lineTo(center[0], center[1] + 14); g.stroke();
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
  const mission = activeBandits > 0 ? t('hud.missionSurvive') : t('hud.missionQuiet');
  $('missionLabel').textContent = t('hud.mission'); $('missionText').textContent = mission; $('threatText').textContent = t('hud.threat', { count: activeBandits }); $('threatText').classList.toggle('danger', activeBandits > 0);
  $('coordText').textContent = t('hud.coord', { x: String(Math.round(clamp(S.pointer.worldX, 0, WORLD.w))).padStart(4, '0'), y: String(Math.round(clamp(S.pointer.worldY, 0, WORLD.h))).padStart(4, '0') });
}

function updateSquadDock() {
  const players = S.units.filter(function player(unit) { return unit.faction === 'player'; });
  const version = players.map(function info(unit) { return [S.settings.lang, unit.id, unit.state, S.selection.indexOf(unit.id) !== -1 ? 1 : 0, Math.round(getAverageBodyCondition(unit) * 100), Math.round(unit.blood), Math.round(unit.hunger), getCarryWeight(unit).toFixed(1), getStatusKey(unit)].join('|'); }).join(';');
  if (version === S.ui.squadVersion) return;
  S.ui.squadVersion = version;
  squadDock.innerHTML = players.map(function card(unit) {
    const body = clamp(getAverageBodyCondition(unit), 0, 1) * 100, blood = clamp(unit.blood, 0, 100), hunger = clamp(unit.hunger, 0, 100), weight = getCarryWeight(unit), limit = getCarryLimit(unit), selected = S.selection.indexOf(unit.id) !== -1, hurt = body < 68 || blood < 45;
    const className = 'squad-card' + (selected ? ' selected' : '') + (hurt ? ' is-hurt' : '') + (unit.state === 'coma' ? ' is-down' : '') + (unit.state === 'dead' ? ' is-dead' : '');
    return '<button class="' + className + '" type="button" data-unit-id="' + unit.id + '" aria-pressed="' + selected + '"><span class="squad-portrait">' + escapeHtml(unitName(unit).charAt(0)) + '</span><span class="squad-copy"><span class="squad-name"><b>' + escapeHtml(unitName(unit)) + '</b><span>' + escapeHtml(t('role.' + unit.role)) + ' · ' + escapeHtml(getStatusLabel(unit)) + '</span></span><span class="squad-meters"><span class="meter m-body" title="' + escapeHtml(t('squad.bodyTitle')) + '"><i style="width:' + body.toFixed(1) + '%"></i></span><span class="meter m-blood" title="' + escapeHtml(t('squad.bloodTitle')) + '"><i style="width:' + blood.toFixed(1) + '%"></i></span><span class="meter m-hunger" title="' + escapeHtml(t('squad.hungerTitle')) + '"><i style="width:' + hunger.toFixed(1) + '%"></i></span></span></span><span class="squad-weight"><b>' + weight.toFixed(1) + ' / ' + limit + '</b>' + escapeHtml(t('squad.weightUnit')) + (unit.carriedCorpseId ? ' · ' + escapeHtml(t('cmd.carry')) : '') + '</span></button>';
  }).join('');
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
  const version = [S.settings.lang, unit.id, unit.state, unit.order ? unit.order.type : '', PARTS.map(function partCode(part) { const info = unit.parts[part]; return Math.round(info.hp) + '/' + info.severed + '/' + info.fractured; }).join(','), Math.round(unit.blood * 10), Math.round(unit.hunger * 10), weight.toFixed(1), limit, unit.weapon, unit.armor, unit.inventory.food, unit.inventory.medkit, unit.inventory.scrap, unit.inventory.cloth || 0, unit.inventory.parts || 0, spareWeapons, spareArmors, S.aimPart, unit.carriedCorpseId || '', unit.comaTimer > 0 ? Math.ceil(unit.comaTimer) : 0, bleed.toFixed(1)].join('|');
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
  updateTopUi(); updateSquadDock(); updateInspector(); updateLootUi(); updateLogUi(); updateInventoryUi(); updatePauseUi(); tickToast(0);
}


