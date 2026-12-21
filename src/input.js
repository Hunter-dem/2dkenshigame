// Мышь, касание, клавиатура, выбор бойцов и контекстные приказы.
import {
  S, findUnit, findContainer, findObstacle, findLimb, activeSelectedUnits
} from './state.js';
import { WORLD, PART_INFO, ZOOM_MIN, ZOOM_MAX } from './config.js';
import { clamp, distance, escapeHtml } from './utils.js';
import { t } from './i18n.js';
import { closeLoot, getLootEntries, openLoot } from './items.js';
import {
  issueMoveOrder, issueAttackOrder, issueLootOrder, issueRescueOrder
} from './entities.js';
import { getSquadLabel } from './squads.js';
import {
  getWorldCanvas, screenToWorld, clampCamera
} from './renderer.js';
import { showToast } from './fx.js';

const { camera, view, pointer, keys } = S;
let canvas = null;
let minimap = null;
let cursorTip = null;
let touchHoldTimer = 0;

function unitName(unit) {
  return t(unit.nameKey);
}

export function bindWorldInput(worldCanvas, minimapCanvas, tipElement) {
  canvas = worldCanvas;
  minimap = minimapCanvas;
  cursorTip = tipElement;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onCanvasPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', function blockMenu(event) { event.preventDefault(); });
  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', function loseFocus() {
    Object.keys(keys).forEach(function clearKey(code) { keys[code] = false; });
    onPointerCancel();
  });
  minimap.addEventListener('pointerdown', function mapDown(event) {
    if (S.mode !== 'game' || S.settingsOpen || S.helpOpen || S.gameEnded) return;
    S.ui.minimapDragging = true;
    if (minimap.setPointerCapture) minimap.setPointerCapture(event.pointerId);
    updateCameraFromMinimapEvent(event);
    event.preventDefault();
  });
  minimap.addEventListener('pointermove', function mapMove(event) { if (S.ui.minimapDragging) updateCameraFromMinimapEvent(event); });
  minimap.addEventListener('pointerup', function mapUp() { S.ui.minimapDragging = false; });
  minimap.addEventListener('pointercancel', function mapCancel() { S.ui.minimapDragging = false; });
}

export function pickAtWorld(x, y) {
  const pad = 8 / camera.zoom;
  let bestActive = null, bestActiveDist = Infinity, bestDown = null, bestDownDist = Infinity;
  S.units.forEach(function pickUnit(unit) {
    if (unit.carriedById) return;
    if (unit.state === 'active') {
      const height = unit.role === 'brute' ? 114 : unit.role === 'leader' ? 110 : unit.role === 'scout' ? 97 : 104;
      const halfWidth = (unit.role === 'brute' ? 28 : 24) + pad;
      if (x >= unit.x - halfWidth && x <= unit.x + halfWidth && y >= unit.y - height - pad && y <= unit.y + 10 + pad) {
        const score = Math.abs(y - (unit.y - height * 0.45)) + Math.abs(x - unit.x) * 0.25;
        if (score < bestActiveDist) { bestActive = unit; bestActiveDist = score; }
      }
    } else {
      const dx = x - unit.x, dy = y - unit.y, along = dx * Math.cos(unit.angle) + dy * Math.sin(unit.angle), perp = Math.abs(-dx * Math.sin(unit.angle) + dy * Math.cos(unit.angle));
      if (along >= -12 - pad && along <= 100 + pad && perp <= 26 + pad) {
        const score = perp + Math.max(0, along - 36) * 0.15;
        if (score < bestDownDist) { bestDown = unit; bestDownDist = score; }
      }
    }
  });
  if (bestDown && !bestActive) return { kind: 'unit', id: bestDown.id };
  if (bestActive) return { kind: 'unit', id: bestActive.id };
  let bestContainer = null, bestContainerDist = Infinity;
  S.containers.forEach(function pickContainer(container) {
    const dist = distance(x, y, container.x, container.y);
    if (dist <= container.r + 11 + pad && dist < bestContainerDist) { bestContainer = container; bestContainerDist = dist; }
  });
  if (bestContainer) return { kind: 'container', id: bestContainer.id };
  let bestLimb = null, bestLimbDist = Infinity;
  S.limbs.forEach(function pickLimb(limb) {
    const dist = distance(x, y, limb.x, limb.y);
    if (dist <= 20 && dist < bestLimbDist) { bestLimb = limb; bestLimbDist = dist; }
  });
  if (bestLimb) return { kind: 'limb', id: bestLimb.id };
  let bestObstacle = null, bestObstacleDist = Infinity;
  S.obstacles.forEach(function pickObstacle(obstacle) {
    const dist = distance(x, y, obstacle.x, obstacle.y);
    if (dist <= obstacle.r && dist < bestObstacleDist) { bestObstacle = obstacle; bestObstacleDist = dist; }
  });
  return bestObstacle ? { kind: 'obstacle', id: bestObstacle.id } : null;
}

export function getHitObject(hit) {
  if (!hit) return null;
  if (hit.kind === 'unit') return findUnit(hit.id);
  if (hit.kind === 'container') return findContainer(hit.id);
  if (hit.kind === 'obstacle') return findObstacle(hit.id);
  if (hit.kind === 'limb') return findLimb(hit.id);
  return null;
}

function renderCursorTip() {
  if (!pointer.inside || pointer.panning || pointer.selecting || !S.hovered) { cursorTip.hidden = true; return; }
  const object = getHitObject(S.hovered);
  if (!object) { cursorTip.hidden = true; return; }
  let title = '', note = '';
  if (S.hovered.kind === 'unit') {
    if (object.state === 'active') {
      title = unitName(object) + ' · ' + t('role.' + object.role);
      if (object.faction === 'player') note = t('tip.activeAlly');
      else {
        const squadState = S.squads[object.squadId];
        const morale = squadState ? Math.round(squadState.morale === undefined ? 100 : squadState.morale) : 100;
        note = t('tip.activeEnemy', { squad: getSquadLabel(object) }) + (squadState && squadState.brokenUntil > S.simTime ? ' · ' + t('status.routing') : ' · ' + t('tip.morale', { morale: morale }));
      }
    } else {
      title = t(object.state === 'dead' ? 'tip.downedDead' : 'tip.downedComa', { name: unitName(object) });
      const count = getLootEntries(object).length;
      note = count ? t('tip.lootItems', { count: count }) : t('tip.lootEmpty');
    }
  } else if (S.hovered.kind === 'container') {
    const count = getLootEntries(object).length;
    title = t(object.nameKey);
    note = count ? t('tip.containerItems', { count: count }) : t('tip.containerEmpty');
  } else if (S.hovered.kind === 'limb') {
    title = t('tip.limb', { part: t(PART_INFO[object.part].labelKey).toLowerCase() }); note = t('tip.limbNote');
  } else if (S.hovered.kind === 'obstacle') {
    title = object.labelKey ? t(object.labelKey) : t('obstacle.' + object.type); note = t('tip.obstacleNote');
  }
  cursorTip.innerHTML = '<b>' + escapeHtml(title) + '</b><small>' + escapeHtml(note) + '</small>';
  cursorTip.hidden = false;
  const tipW = 244, tipH = 50;
  let left = pointer.x + 17, top = pointer.y + 18;
  if (left + tipW > view.w - 8) left = pointer.x - tipW - 12;
  if (top + tipH > view.h - 8) top = pointer.y - tipH - 12;
  cursorTip.style.left = Math.max(8, left) + 'px'; cursorTip.style.top = Math.max(8, top) + 'px';
}

export function refreshPointer() {
  if (S.mode !== 'game' || !pointer.inside) { S.hovered = null; if (cursorTip) cursorTip.hidden = true; return; }
  const worldPoint = screenToWorld(pointer.x, pointer.y);
  pointer.worldX = worldPoint.x; pointer.worldY = worldPoint.y;
  S.hovered = !pointer.down && !pointer.panning ? pickAtWorld(pointer.worldX, pointer.worldY) : null;
  renderCursorTip();
  if (!canvas) return;
  if (pointer.panning) canvas.style.cursor = 'grabbing';
  else if (S.hovered && S.hovered.kind === 'unit') { const unit = getHitObject(S.hovered); canvas.style.cursor = unit && unit.state === 'active' && unit.faction === 'bandits' && S.squads[unit.squadId] && S.squads[unit.squadId].alertUntil > S.simTime ? 'crosshair' : 'pointer'; }
  else if (S.hovered) canvas.style.cursor = 'pointer';
  else canvas.style.cursor = pointer.down ? 'crosshair' : 'default';
}

export function setSelection(ids, makePrimary) {
  const clean = [];
  (ids || []).forEach(function add(id) { const unit = findUnit(id); if (unit && unit.faction === 'player' && clean.indexOf(id) === -1) clean.push(id); });
  S.selection.length = 0; clean.forEach(function push(id) { S.selection.push(id); });
  if (makePrimary || !S.focusPlayerId || S.selection.indexOf(S.focusPlayerId) === -1) S.focusPlayerId = S.selection.length ? S.selection[S.selection.length - 1] : null;
  if (S.activeLooterId && S.selection.indexOf(S.activeLooterId) === -1 && S.activeLoot) closeLoot();
  S.ui.inspectorVersion = ''; S.ui.squadVersion = '';
}

function handleSelectClick(hit, shift) {
  if (hit && hit.kind === 'unit') {
    const unit = findUnit(hit.id);
    if (unit && unit.faction === 'player') {
      if (shift) {
        if (S.selection.indexOf(unit.id) === -1) S.selection.push(unit.id);
        else if (S.selection.length > 1) S.selection.splice(S.selection.indexOf(unit.id), 1);
      } else { S.selection.length = 0; S.selection.push(unit.id); }
      S.focusPlayerId = unit.id; S.focusTarget = null;
      if (S.activeLooterId && S.selection.indexOf(S.activeLooterId) === -1) closeLoot();
      S.ui.inspectorVersion = ''; S.ui.squadVersion = '';
      return;
    }
  }
  if (hit) S.focusTarget = { kind: hit.kind, id: hit.id };
  else { S.focusTarget = null; if (!shift) setSelection([], true); }
  S.ui.inspectorVersion = '';
}

export function handleRightClickAt(worldX, worldY) {
  if (S.gameEnded || S.helpOpen || S.settingsOpen || S.inventoryOpen || S.dialogue) return;
  const selected = activeSelectedUnits();
  if (!selected.length) { showToast('toast.noActiveOrder', null, 'danger'); return; }
  const hit = pickAtWorld(worldX, worldY), object = getHitObject(hit);
  if (hit && hit.kind === 'unit' && object && object.faction === 'bandits') {
    S.focusTarget = { kind: 'unit', id: object.id };
    if (object.state === 'active') issueAttackOrder(S.selection, object);
    else if (object.carriedById) {
      const carrier = findUnit(object.carriedById);
      if (carrier && S.selection.indexOf(carrier.id) !== -1) openLoot({ kind: 'unit', id: object.id }, carrier);
      else showToast('toast.bodyAlready', { name: carrier ? unitName(carrier) : t('status.squad') });
    } else issueLootOrder(S.selection, object);
    S.ui.inspectorVersion = ''; return;
  }
  if (hit && hit.kind === 'unit' && object && object.faction === 'player' && object.state === 'coma') {
    issueRescueOrder(S.selection, object); S.focusTarget = { kind: 'unit', id: object.id }; showToast('toast.helpRescue', null, 'danger'); S.ui.inspectorVersion = ''; return;
  }
  if (hit && hit.kind === 'container' && object) {
    S.focusTarget = hit;
    if (getLootEntries(object).length === 0) showToast('toast.lootEmpty', { name: t(object.nameKey) });
    else issueLootOrder(S.selection, object);
    return;
  }
  S.focusTarget = null; issueMoveOrder(S.selection, worldX, worldY); S.ui.inspectorVersion = '';
}

function updatePointerFromEvent(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = event.clientX - rect.left; pointer.y = event.clientY - rect.top;
  pointer.inside = pointer.x >= 0 && pointer.y >= 0 && pointer.x <= rect.width && pointer.y <= rect.height;
  const worldPoint = screenToWorld(pointer.x, pointer.y); pointer.worldX = worldPoint.x; pointer.worldY = worldPoint.y;
}

function onPointerDown(event) {
  if (S.mode !== 'game' || S.settingsOpen || S.helpOpen || S.inventoryOpen || S.gameEnded || S.dialogue) return;
  updatePointerFromEvent(event);
  if (event.pointerType === 'mouse' && event.button === 2) { handleRightClickAt(pointer.worldX, pointer.worldY); event.preventDefault(); return; }
  if (event.pointerType === 'mouse' && event.button === 1) {
    pointer.panning = true; pointer.down = true; pointer.button = 1; pointer.startX = pointer.x; pointer.startY = pointer.y; pointer.panStartCamX = camera.x; pointer.panStartCamY = camera.y; pointer.moved = false;
    if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing'; event.preventDefault(); return;
  }
  if (event.button !== 0) return;
  pointer.down = true; pointer.button = 0; pointer.startX = pointer.x; pointer.startY = pointer.y; pointer.moved = false; pointer.selecting = false; pointer.shift = event.shiftKey; pointer.longPress = false;
  pointer.box.x0 = pointer.x; pointer.box.y0 = pointer.y; pointer.box.x1 = pointer.x; pointer.box.y1 = pointer.y;
  if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
  if (event.pointerType !== 'mouse') {
    window.clearTimeout(touchHoldTimer);
    touchHoldTimer = window.setTimeout(function longPress() { if (!pointer.down || pointer.moved || pointer.button !== 0) return; pointer.longPress = true; pointer.selecting = false; handleRightClickAt(pointer.worldX, pointer.worldY); }, 520);
  }
  event.preventDefault();
}

function onPointerMove(event) {
  updatePointerFromEvent(event);
  if (!pointer.down) return;
    const dx = pointer.x - pointer.startX, dy = pointer.y - pointer.startY;
  if (pointer.panning) { camera.follow = false; camera.x = pointer.panStartCamX - dx / camera.zoom; camera.y = pointer.panStartCamY - dy / camera.zoom; clampCamera(); return; }
  if (pointer.button === 0 && Math.hypot(dx, dy) > 5) {
    if (!pointer.moved) window.clearTimeout(touchHoldTimer);
    pointer.moved = true; pointer.selecting = true; pointer.box.x0 = pointer.startX; pointer.box.y0 = pointer.startY; pointer.box.x1 = pointer.x; pointer.box.y1 = pointer.y;
  }
}

function finalizeSelectionBox() {
  const a = screenToWorld(pointer.box.x0, pointer.box.y0), b = screenToWorld(pointer.box.x1, pointer.box.y1);
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y), found = [];
  S.units.forEach(function inBox(unit) {
    if (unit.faction !== 'player' || unit.carriedById) return;
    const overlapsX = unit.x + 25 >= minX && unit.x - 25 <= maxX;
    const overlapsY = unit.y + 9 >= minY && unit.y - 105 <= maxY;
    if (overlapsX && overlapsY) found.push(unit.id);
  });
  if (pointer.shift) found.forEach(function add(id) { if (S.selection.indexOf(id) === -1) S.selection.push(id); });
  else { S.selection.length = 0; found.forEach(function push(id) { S.selection.push(id); }); }
  if (found.length) S.focusPlayerId = found[found.length - 1];
  S.focusTarget = null; if (S.activeLooterId && S.selection.indexOf(S.activeLooterId) === -1) closeLoot();
  S.ui.inspectorVersion = ''; S.ui.squadVersion = '';
}

function onPointerUp(event) {
  window.clearTimeout(touchHoldTimer);
  if (!pointer.down) return;
  const wasPanning = pointer.panning, wasSelecting = pointer.selecting, wasMoved = pointer.moved, wasLongPress = pointer.longPress, button = pointer.button;
  updatePointerFromEvent(event); pointer.panning = false; pointer.selecting = false; pointer.down = false; pointer.button = -1; pointer.moved = false; pointer.longPress = false;
  if (wasPanning) { if (canvas) canvas.style.cursor = 'default'; return; }
  if (button !== 0 || wasLongPress || !canvas) return;
  if (wasSelecting) { finalizeSelectionBox(); return; }
  if (!wasMoved) handleSelectClick(pickAtWorld(pointer.worldX, pointer.worldY), pointer.shift || event.shiftKey);
}

function onCanvasPointerLeave() { if (!pointer.down) { pointer.inside = false; S.hovered = null; if (cursorTip) cursorTip.hidden = true; } }

function onPointerCancel() { window.clearTimeout(touchHoldTimer); pointer.down = false; pointer.panning = false; pointer.selecting = false; pointer.moved = false; pointer.button = -1; pointer.longPress = false; S.ui.minimapDragging = false; }

function onWheel(event) {
  if (S.mode !== 'game' || S.helpOpen || S.settingsOpen || S.inventoryOpen || S.gameEnded || S.dialogue) return;
  updatePointerFromEvent(event); const before = screenToWorld(pointer.x, pointer.y);
  camera.zoom = clamp(camera.zoom * Math.exp(-event.deltaY * 0.0011), ZOOM_MIN, ZOOM_MAX);
  if (camera.follow) { const hero = activeSelectedUnits()[0] || S.units.find(function player(unit) { return unit.faction === 'player' && unit.state !== 'dead'; }); if (hero) { camera.x = hero.x; camera.y = hero.y - 30; } }
  else { const after = screenToWorld(pointer.x, pointer.y); camera.x += before.x - after.x; camera.y += before.y - after.y; }
  clampCamera(); event.preventDefault();
}

export function focusCameraOnSelection() {
  let list = activeSelectedUnits();
  if (!list.length) list = S.units.filter(function alive(unit) { return unit.faction === 'player' && unit.state !== 'dead'; });
  if (!list.length) return;
  camera.x = list.reduce(function sum(total, unit) { return total + unit.x; }, 0) / list.length;
  camera.y = list.reduce(function sum(total, unit) { return total + unit.y; }, 0) / list.length - 30;
  camera.follow = true;
  clampCamera();
}

export function updateCameraFromKeys(dt) {
  if (S.mode !== 'game' || S.settingsOpen || S.helpOpen || S.inventoryOpen || S.gameEnded || S.dialogue) return;
  let dx = 0, dy = 0;
  if (keys.KeyW || keys.ArrowUp) dy -= 1; if (keys.KeyS || keys.ArrowDown) dy += 1; if (keys.KeyA || keys.ArrowLeft) dx -= 1; if (keys.KeyD || keys.ArrowRight) dx += 1;
  if (!dx && !dy) return;
  camera.follow = false;
  const length = Math.hypot(dx, dy) || 1, speed = 560 / camera.zoom;
  camera.x += dx / length * speed * dt; camera.y += dy / length * speed * dt; clampCamera();
}

function onKeyDown(event) {
  if (S.mode !== 'game') return;
  const code = event.code;
  if (S.dialogue) {
    if (code === 'Escape') { event.preventDefault(); if (!event.repeat) S.actions.closeDialogue(); return; }
    if (/^Digit[1-4]$/.test(code) && !event.repeat) {
      const choices = document.querySelectorAll('[data-dialogue-choice]');
      const target = choices[Number(code.slice(-1)) - 1];
      if (target) { event.preventDefault(); target.click(); }
    }
    return;
  }
  if (S.inventoryOpen) {
    if (code === 'Escape' || code === 'KeyI' || code === 'Tab') { event.preventDefault(); if (!event.repeat) S.actions.closeInventory(); }
    return;
  }
  if (code === 'F1' || code === 'KeyH') { event.preventDefault(); if (!event.repeat) { if (S.settingsOpen) return; if (S.helpOpen) S.actions.closeHelp(); else S.actions.openHelp(); } return; }
  if (S.helpOpen) { if (code === 'Escape') { event.preventDefault(); S.actions.closeHelp(); } return; }
  if (S.settingsOpen) { if (code === 'Escape') { event.preventDefault(); S.actions.closeSettings(); } return; }
  if (S.gameEnded) return;
  if (code === 'Space') { event.preventDefault(); if (!event.repeat) S.actions.togglePause(); return; }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code) || code.indexOf('Arrow') === 0) { keys[code] = true; event.preventDefault(); }
  if (event.repeat) return;
  if (code === 'Escape') {
    if (S.activeLoot) closeLoot();
    else S.actions.openSettings();
    event.preventDefault(); return;
  }
  if (code === 'KeyI' || code === 'Tab') { event.preventDefault(); S.actions.openInventory(); }
  else if (code === 'KeyQ') S.actions.handleCommand('medkit');
  else if (code === 'KeyR') S.actions.handleCommand('eat');
  else if (code === 'KeyG') S.actions.handleCommand('lootAll');
  else if (code === 'KeyC') S.actions.handleCommand('carry');
  else if (code === 'KeyF') focusCameraOnSelection();
  else if (code === 'Digit1') { setSelection(['p_kai'], true); S.focusTarget = null; }
}

function onKeyUp(event) { keys[event.code] = false; }

function updateCameraFromMinimapEvent(event) {
  const rect = minimap.getBoundingClientRect();
  camera.follow = false;
  camera.x = clamp((event.clientX - rect.left) / rect.width, 0, 1) * WORLD.w;
  camera.y = clamp((event.clientY - rect.top) / rect.height, 0, 1) * WORLD.h;
  clampCamera();
}

