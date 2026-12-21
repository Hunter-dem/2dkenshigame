// Отрисовка мира, процедурных персонажей, эффектов, мини-карты и живого превью меню.
import { S } from './state.js';
import {
  WORLD, PARTS, PART_INFO, ZOOM_MIN, ZOOM_MAX, OUTFITS, OUTFIT_IDS,
  HAIRSTYLES, HAIR_COLORS, SKIN_TONES, EYE_COLORS
} from './config.js';
import {
  clamp, lerp, rnd, mulberry32, roundedRectPath
} from './utils.js';
import { t } from './i18n.js';
import { isArmUsable, getAverageBodyCondition, getTotalBleed } from './body.js';
import { normalizeAppearance } from './appearance.js';

const { camera, view, pointer, units, obstacles, containers, limbs, camps, zones, particles, floaters, selection } = S;

// Наклонный тактический ракурс: небольшой доворот и сжатие глубины дают объём вместо вида строго сверху.
const CAMERA_YAW = -0.14;
const CAMERA_PITCH = 0.82;

let canvas = null;
let ctx = null;
let minimap = null;
let mapCtx = null;
let grainPattern = null;
const worldSprites = new Map();
const AP_FRAME_W = 256;
const AP_FRAME_H = 320;
const AP_DIRECTIONS = 5;
const AP_GROUND_Y = 0.9172;
const baseSprites = new Map();
const hairSprites = new Map();
const outfitSprites = new Map();
const unitSpriteBuffers = new Map();

// Нормализованные точки суставов из ортографической камеры Blender.
const FRAME_JOINTS = Object.freeze([
  { larm: [[0.6176,0.3752],[0.6721,0.4756],[0.6706,0.5714],[0.6706,0.5917]], rarm: [[0.3824,0.3752],[0.3279,0.4756],[0.3294,0.5714],[0.3294,0.5917]], lleg: [[0.5546,0.577],[0.5768,0.7175],[0.5847,0.8423],[0.5847,0.9075]], rleg: [[0.4454,0.577],[0.4232,0.7175],[0.4153,0.8423],[0.4153,0.9075]], head: [0.5,0.2564], torso: [0.5,0.4324] },
  { larm: [[0.5831,0.3557],[0.6311,0.4461],[0.661,0.5391],[0.6712,0.5585]], rarm: [[0.4169,0.3948],[0.3876,0.5032],[0.4199,0.5957],[0.43,0.6151]], lleg: [[0.5386,0.5679],[0.5566,0.7045],[0.5599,0.8282],[0.6161,0.888]], rleg: [[0.4614,0.586],[0.4479,0.73],[0.4401,0.8563],[0.4963,0.9161]], head: [0.5045,0.256], torso: [0.5037,0.432] },
  { larm: [[0.5,0.3476],[0.5132,0.432],[0.5572,0.5179],[0.5715,0.5349]], rarm: [[0.5,0.4029],[0.5132,0.5129],[0.5572,0.598],[0.5715,0.615]], lleg: [[0.5,0.5641],[0.5032,0.6987],[0.5,0.8224],[0.5794,0.8689]], rleg: [[0.5,0.5898],[0.5032,0.7347],[0.5,0.8622],[0.5794,0.9088]], head: [0.5064,0.2549], torso: [0.5053,0.4311] },
  { larm: [[0.4169,0.3557],[0.3876,0.4417],[0.4199,0.5201],[0.43,0.5347]], rarm: [[0.5831,0.3948],[0.6311,0.4988],[0.661,0.5767],[0.6712,0.5914]], lleg: [[0.4614,0.5679],[0.4479,0.7034],[0.4401,0.8282],[0.4963,0.8616]], rleg: [[0.5386,0.586],[0.5566,0.7289],[0.5599,0.8563],[0.6161,0.8897]], head: [0.5045,0.2539], torso: [0.5037,0.4303] },
  { larm: [[0.3824,0.3752],[0.3279,0.4693],[0.3294,0.5445],[0.3294,0.5581]], rarm: [[0.6176,0.3752],[0.6721,0.4693],[0.6706,0.5445],[0.6706,0.5581]], lleg: [[0.4454,0.577],[0.4232,0.716],[0.4153,0.8423],[0.4153,0.8702]], rleg: [[0.5546,0.577],[0.5768,0.716],[0.5847,0.8423],[0.5847,0.8702]], head: [0.5,0.2534], torso: [0.5,0.4299] }
]);
const WORLD_SPRITE_KEYS = Object.freeze([
  'rock-0', 'rock-1', 'rock-2', 'wreck-0', 'wreck-1', 'wreck-2', 'wall-0', 'wall-1',
  'mast-0', 'ribcage-0', 'camp-0', 'camp-1', 'camp-2'
]);

function loadAppearanceImage(map, key, src) {
  if (map.has(key)) return;
  const image = new Image();
  image.decoding = 'async';
  image.onload = function appearanceReady() {
    S.ui.inventoryVersion = ''; S.ui.dialogueVersion = ''; S.ui.squadVersion = '';
  };
  image.src = src;
  map.set(key, image);
}

function loadAppearanceSprites() {
  Object.keys(SKIN_TONES).forEach(function skin(skinId) {
    Object.keys(EYE_COLORS).forEach(function eyes(eyeId) {
      loadAppearanceImage(baseSprites, skinId + '|' + eyeId, 'assets/models/appearance/base_' + skinId + '_' + eyeId + '.png');
    });
  });
  Object.keys(HAIRSTYLES).forEach(function hair(styleId) {
    Object.keys(HAIR_COLORS).forEach(function color(colorId) {
      loadAppearanceImage(hairSprites, styleId + '|' + colorId, 'assets/models/appearance/hair_' + styleId + '_' + colorId + '.png');
    });
  });
  OUTFIT_IDS.forEach(function outfit(outfitId) {
    loadAppearanceImage(outfitSprites, outfitId, 'assets/models/appearance/outfit_' + outfitId + '.png');
  });
}

function imageReady(image) {
  return !!(image && image.complete && image.naturalWidth > 0);
}

function loadWorldSprites() {
  WORLD_SPRITE_KEYS.forEach(function loadWorldSprite(key) {
    if (worldSprites.has(key)) return;
    const image = new Image();
    image.decoding = 'async';
    image.src = 'assets/models/world/' + key + '.png';
    worldSprites.set(key, image);
  });
}

function getWorldSprite(key) {
  const image = worldSprites.get(key);
  return image && image.complete && image.naturalWidth > 0 ? image : null;
}

export function configureRenderer(worldCanvas, minimapCanvas) {
  canvas = worldCanvas;
  ctx = canvas.getContext('2d');
  minimap = minimapCanvas;
  mapCtx = minimap.getContext('2d');
  resizeCanvas();
  initializeGrain();
  loadWorldSprites();
  loadAppearanceSprites();
}

export function getWorldCanvas() {
  return canvas;
}

export function resizeCanvas() {
  view.w = window.innerWidth;
  view.h = window.innerHeight;
  view.dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (!canvas) return;
  canvas.width = Math.max(1, Math.floor(view.w * view.dpr));
  canvas.height = Math.max(1, Math.floor(view.h * view.dpr));
  clampCamera();
}

export function clampCamera() {
  const half = getViewHalfExtents(), halfW = half.x, halfH = half.y;
  if (halfW * 2 >= WORLD.w) camera.x = WORLD.w * 0.5;
  else camera.x = clamp(camera.x, halfW, WORLD.w - halfW);
  if (halfH * 2 >= WORLD.h) camera.y = WORLD.h * 0.5;
  else camera.y = clamp(camera.y, halfH, WORLD.h - halfH);
}

export function screenToWorld(screenX, screenY) {
  const dx = (screenX - view.w * 0.5) / camera.zoom, dy = (screenY - view.h * 0.5) / camera.zoom;
  const c = Math.cos(CAMERA_YAW), s = Math.sin(CAMERA_YAW);
  return { x: camera.x + c * dx + s * dy, y: camera.y + (-s * dx + c * dy) / CAMERA_PITCH };
}

export function worldToScreen(worldX, worldY) {
  const dx = worldX - camera.x, dy = (worldY - camera.y) * CAMERA_PITCH;
  const c = Math.cos(CAMERA_YAW), s = Math.sin(CAMERA_YAW);
  return { x: (c * dx - s * dy) * camera.zoom + view.w * 0.5, y: (s * dx + c * dy) * camera.zoom + view.h * 0.5 };
}

function getViewHalfExtents() {
  const hw = view.w / (2 * camera.zoom), hh = view.h / (2 * camera.zoom);
  const c = Math.abs(Math.cos(CAMERA_YAW)), s = Math.abs(Math.sin(CAMERA_YAW));
  return { x: hw * c + hh * s, y: (hw * s + hh * c) / CAMERA_PITCH };
}

// Локальная система координат, в которой подписи и полоски остаются ровными при наклонной камере.
function applyScreenSpaceAtWorld(g, worldX, worldY) {
  g.translate(worldX, worldY);
  g.scale(1, 1 / CAMERA_PITCH);
  g.rotate(-CAMERA_YAW);
  g.scale(1 / camera.zoom, 1 / camera.zoom);
}

function getCameraHero() {
  return S.units.find(function playerHero(unit) { return unit.faction === 'player' && unit.state !== 'dead'; }) || null;
}

export function snapFollowCamera() {
  const hero = getCameraHero();
  if (!hero) return;
  camera.x = hero.x + Math.cos(hero.angle) * 10;
  camera.y = hero.y - 30;
  camera.follow = true;
  clampCamera();
}

// Плавная камера ведёт героя и чуть заглядывает в сторону курсора.
export function updateFollowCamera(dt) {
  if (!camera.follow) return;
  const hero = getCameraHero();
  if (!hero) return;
  const mouseX = S.pointer.inside ? clamp((S.pointer.x - view.w * 0.5) / (view.w * 0.5), -1, 1) : 0;
  const mouseY = S.pointer.inside ? clamp((S.pointer.y - view.h * 0.5) / (view.h * 0.5), -1, 1) : 0;
  const lead = hero.moving ? 13 : 4;
  const targetX = hero.x + Math.cos(hero.angle) * lead + mouseX * 28;
  const targetY = hero.y + Math.sin(hero.angle) * lead + mouseY * 22 - 30;
  const blend = 1 - Math.exp(-Math.max(0, dt) * 5.4);
  camera.x += (targetX - camera.x) * blend;
  camera.y += (targetY - camera.y) * blend;
  clampCamera();
}

// Рисует тот же многослойный образ в портретах меню, сумки и диалога.
export function drawUnitPortrait(targetCanvas, unit, options) {
  if (!targetCanvas || !unit) return false;
  const g = targetCanvas.getContext('2d'), w = targetCanvas.width, h = targetCanvas.height;
  if (!g) return false;
  g.clearRect(0, 0, w, h);
  const buffer = getUnitSpriteBuffer(unit, { frame: 0, flip: false });
  if (!buffer) return false;
  g.save();
  g.imageSmoothingEnabled = true;
  if (options && options.mode === 'bust') {
    g.drawImage(buffer, 52, 38, 152, 171, 0, 0, w, h);
  } else {
    const pad = options && options.padding !== undefined ? options.padding : Math.round(w * 0.045);
    const scale = Math.min((w - pad * 2) / AP_FRAME_W, (h - pad * 2) / AP_FRAME_H);
    const dw = AP_FRAME_W * scale, dh = AP_FRAME_H * scale;
    g.drawImage(buffer, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
  }
  g.restore();
  return true;
}

function getRockGeometry(obstacle) {
  if (obstacle.geometry) return obstacle.geometry;
  const local = mulberry32(obstacle.seed);
  const points = [];
  const count = 9;
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + (local() - 0.5) * 0.26;
    const radius = obstacle.r * (0.8 + local() * 0.27);
    points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius * (0.72 + local() * 0.14) });
  }
  const inner = [];
  for (let i = 0; i < count; i += 1) {
    const source = points[(i + 3) % count];
    inner.push({ x: source.x * 0.7 - obstacle.r * 0.1, y: source.y * 0.7 - obstacle.r * 0.16 });
  }
  obstacle.geometry = { points: points, inner: inner, tone: local(), crack: 1 + Math.floor(local() * 3) };
  return obstacle.geometry;
}

function drawRock(obstacle) {
  const g = ctx;
  const geo = getRockGeometry(obstacle);
  const r = obstacle.r;
  g.save();
  g.translate(obstacle.x, obstacle.y);
  g.fillStyle = 'rgba(8, 7, 6, 0.43)';
  g.beginPath();
  g.ellipse(r * 0.18, r * 0.24, r * 1.04, r * 0.61, 0, 0, Math.PI * 2);
  g.fill();
  g.rotate(obstacle.angle);
  const gradient = g.createLinearGradient(-r * 0.65, -r * 0.7, r * 0.55, r * 0.65);
  if (geo.tone > 0.55) {
    gradient.addColorStop(0, '#625346'); gradient.addColorStop(0.42, '#463b32'); gradient.addColorStop(1, '#27221e');
  } else {
    gradient.addColorStop(0, '#5a4a3d'); gradient.addColorStop(0.5, '#3e342c'); gradient.addColorStop(1, '#211d1a');
  }
  g.fillStyle = gradient;
  g.beginPath();
  geo.points.forEach(function point(p, index) { if (index === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y); });
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(15, 12, 10, 0.55)';
  g.lineWidth = 1.5;
  g.stroke();
  g.fillStyle = geo.tone > 0.55 ? 'rgba(132, 111, 86, 0.24)' : 'rgba(118, 96, 72, 0.2)';
  g.beginPath();
  geo.inner.forEach(function point(p, index) { if (index === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y); });
  g.closePath();
  g.fill();
  const crackLocal = mulberry32(obstacle.seed ^ 0xaa31);
  g.strokeStyle = 'rgba(16, 13, 11, 0.42)';
  g.lineWidth = Math.max(1, r * 0.025);
  for (let c = 0; c < geo.crack; c += 1) {
    let cx = (crackLocal() - 0.5) * r * 0.9;
    let cy = (crackLocal() - 0.65) * r * 0.65;
    g.beginPath(); g.moveTo(cx, cy);
    for (let s = 0; s < 3; s += 1) { cx += (crackLocal() - 0.5) * r * 0.34; cy += (crackLocal() - 0.35) * r * 0.23; g.lineTo(cx, cy); }
    g.stroke();
  }
  g.restore();
}

function drawWreck(obstacle) {
  const g = ctx;
  const r = obstacle.r;
  const variant = obstacle.variant;
  g.save();
  g.translate(obstacle.x, obstacle.y);
  g.fillStyle = 'rgba(7, 6, 5, 0.48)';
  g.beginPath(); g.ellipse(r * 0.14, r * 0.25, r * 1.1, r * 0.62, obstacle.angle, 0, Math.PI * 2); g.fill();
  g.rotate(obstacle.angle);
  if (variant === 2) {
    g.fillStyle = '#211e1a';
    roundedRectPath(g, -r * 0.83, -r * 0.5, r * 1.66, r * 0.25, r * 0.1); g.fill();
    roundedRectPath(g, -r * 0.83, r * 0.25, r * 1.66, r * 0.25, r * 0.1); g.fill();
    g.strokeStyle = 'rgba(120, 91, 56, 0.32)'; g.lineWidth = 1;
    for (let x = -r * 0.72; x < r * 0.78; x += r * 0.13) { g.beginPath(); g.moveTo(x, -r * 0.49); g.lineTo(x, -r * 0.27); g.moveTo(x, r * 0.27); g.lineTo(x, r * 0.49); g.stroke(); }
  } else {
    const wheelR = variant === 1 ? r * 0.19 : r * 0.22;
    const wheelXs = variant === 1 ? [-r * 0.55, -r * 0.12, r * 0.43] : [-r * 0.46, r * 0.42];
    wheelXs.forEach(function wheel(wx) {
      [-1, 1].forEach(function side(sideSign) {
        g.fillStyle = '#1c1916'; g.beginPath(); g.ellipse(wx, sideSign * r * 0.43, wheelR, wheelR * 0.58, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#4c392b'; g.beginPath(); g.arc(wx, sideSign * r * 0.43, wheelR * 0.42, 0, Math.PI * 2); g.fill();
      });
    });
  }
  const bodyGradient = g.createLinearGradient(-r, -r * 0.5, r, r * 0.55);
  bodyGradient.addColorStop(0, variant === 2 ? '#4b4840' : '#67402d');
  bodyGradient.addColorStop(0.48, variant === 2 ? '#34322e' : '#513326');
  bodyGradient.addColorStop(1, '#2a2420');
  g.fillStyle = bodyGradient;
  roundedRectPath(g, -r * 0.86, -r * (variant === 2 ? 0.4 : 0.37), r * 1.72, r * (variant === 2 ? 0.8 : 0.74), r * 0.12); g.fill();
  g.strokeStyle = 'rgba(15, 12, 10, 0.68)'; g.lineWidth = Math.max(1.5, r * 0.025); g.stroke();
  if (variant === 2) {
    g.fillStyle = '#1d1916'; roundedRectPath(g, -r * 0.34, -r * 0.27, r * 0.74, r * 0.54, r * 0.08); g.fill();
    g.strokeStyle = '#78523a'; g.lineWidth = Math.max(3, r * 0.055);
    for (let i = 0; i < 5; i += 1) { const rx = -r * 0.36 + i * r * 0.18; g.beginPath(); g.moveTo(rx, -r * 0.38); g.lineTo(rx + r * 0.06, r * 0.37); g.stroke(); }
    g.strokeStyle = '#7e5a3d'; g.lineWidth = Math.max(2, r * 0.04); g.beginPath(); g.moveTo(r * 0.42, -r * 0.22); g.quadraticCurveTo(r * 0.7, -r * 0.7, r * 0.86, -r * 0.2); g.stroke();
  } else {
    const cabW = variant === 1 ? r * 0.56 : r * 0.48;
    const cabX = variant === 1 ? -r * 0.64 : -r * 0.38;
    g.fillStyle = '#29231f'; roundedRectPath(g, cabX, -r * 0.3, cabW, r * 0.6, r * 0.08); g.fill();
    g.fillStyle = '#151513'; roundedRectPath(g, cabX + r * 0.09, -r * 0.21, cabW * 0.38, r * 0.42, r * 0.03); g.fill();
    g.strokeStyle = 'rgba(157, 126, 78, 0.28)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(cabX + cabW * 0.62, -r * 0.29); g.lineTo(cabX + cabW * 0.62, r * 0.29); g.stroke();
    if (variant === 1) {
      g.fillStyle = '#4f3327'; g.fillRect(-r * 0.02, -r * 0.32, r * 0.72, r * 0.64);
      g.strokeStyle = 'rgba(22, 17, 14, 0.6)';
      for (let x = r * 0.06; x < r * 0.7; x += r * 0.12) { g.beginPath(); g.moveTo(x, -r * 0.31); g.lineTo(x, r * 0.31); g.stroke(); }
    }
  }
  const local = mulberry32(obstacle.seed);
  for (let i = 0; i < 9; i += 1) {
    const px = (local() - 0.5) * r * 1.45, py = (local() - 0.5) * r * 0.56;
    g.fillStyle = local() < 0.5 ? 'rgba(130, 70, 40, 0.42)' : 'rgba(24, 20, 17, 0.38)';
    g.beginPath(); g.ellipse(px, py, r * (0.03 + local() * 0.09), r * (0.02 + local() * 0.075), local() * 3, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(170, 145, 104, 0.28)';
  for (let i = 0; i < 7; i += 1) { g.beginPath(); g.arc((local() - 0.5) * r * 1.45, (local() - 0.5) * r * 0.52, Math.max(1, r * 0.015), 0, Math.PI * 2); g.fill(); }
  g.restore();
}

function drawWall(obstacle) {
  const g = ctx;
  const r = obstacle.r;
  g.save();
  g.translate(obstacle.x, obstacle.y);
  g.fillStyle = 'rgba(8, 7, 6, 0.4)'; g.beginPath(); g.ellipse(r * 0.13, r * 0.23, r * 1.03, r * 0.35, obstacle.angle, 0, Math.PI * 2); g.fill();
  g.rotate(obstacle.angle);
  const length = r * 1.9;
  const thickness = Math.max(13, r * 0.22);
  const gradient = g.createLinearGradient(0, -thickness, 0, thickness);
  gradient.addColorStop(0, '#6c5d4b'); gradient.addColorStop(0.36, '#51463a'); gradient.addColorStop(1, '#2e2924');
  g.fillStyle = gradient;
  g.beginPath();
  g.moveTo(-length * 0.5, -thickness * 0.5); g.lineTo(-length * 0.32, -thickness * 0.62); g.lineTo(-length * 0.25, -thickness * 0.38);
  g.lineTo(-length * 0.15, -thickness * 0.52); g.lineTo(length * 0.08, -thickness * 0.37); g.lineTo(length * 0.17, -thickness * 0.66);
  g.lineTo(length * 0.34, -thickness * 0.43); g.lineTo(length * 0.5, -thickness * 0.54); g.lineTo(length * 0.5, thickness * 0.55); g.lineTo(-length * 0.5, thickness * 0.55);
  g.closePath(); g.fill();
  g.strokeStyle = 'rgba(14, 11, 9, 0.67)'; g.lineWidth = 1.5; g.stroke();
  g.strokeStyle = 'rgba(20, 16, 13, 0.45)'; g.lineWidth = 1;
  for (let row = 1; row < 3; row += 1) { const y = -thickness * 0.5 + (thickness * 1.05 * row) / 3; g.beginPath(); g.moveTo(-length * 0.5, y); g.lineTo(length * 0.5, y); g.stroke(); }
  for (let row = 0; row < 3; row += 1) {
    const y0 = -thickness * 0.5 + (thickness * 1.05 * row) / 3, y1 = -thickness * 0.5 + (thickness * 1.05 * (row + 1)) / 3, shift = row % 2 ? length * 0.07 : 0;
    for (let x = -length * 0.58 + shift; x < length * 0.55; x += length * 0.14) { g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); }
  }
  g.fillStyle = 'rgba(137, 105, 66, 0.26)'; g.beginPath(); g.ellipse(-length * 0.12, thickness * 0.58, length * 0.34, thickness * 0.18, 0, 0, Math.PI * 2); g.fill();
  g.restore();
}

function drawMast(obstacle) {
  const g = ctx;
  const r = obstacle.r;
  g.save(); g.translate(obstacle.x, obstacle.y); g.rotate(obstacle.angle);
  g.fillStyle = 'rgba(7, 6, 5, 0.4)'; g.beginPath(); g.ellipse(7, 10, r * 1.2, r * 0.55, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#39332d'; g.lineWidth = Math.max(4, r * 0.2); g.lineCap = 'round'; g.beginPath(); g.moveTo(-r * 1.05, r * 0.34); g.lineTo(r * 0.85, -r * 0.28); g.stroke();
  g.strokeStyle = '#725039'; g.lineWidth = Math.max(2, r * 0.08); g.beginPath(); g.moveTo(-r * 0.85, r * 0.28); g.lineTo(r * 0.7, -r * 0.22); g.stroke();
  [-0.62, -0.08, 0.45].forEach(function brace(bx) {
    g.strokeStyle = 'rgba(82, 72, 61, 0.85)'; g.lineWidth = Math.max(1.5, r * 0.055);
    g.beginPath(); g.moveTo(r * (bx - 0.18), r * 0.34 - bx * r * 0.25); g.lineTo(r * (bx + 0.16), r * (0.34 - 0.25 * (bx + 0.35)) + r * 0.42); g.stroke();
    g.beginPath(); g.moveTo(r * (bx + 0.18), r * 0.34 - bx * r * 0.25); g.lineTo(r * (bx - 0.16), r * (0.34 - 0.25 * (bx - 0.35)) + r * 0.42); g.stroke();
  });
  g.strokeStyle = 'rgba(23, 19, 16, 0.72)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(r * 0.72, -r * 0.22); g.bezierCurveTo(r * 0.45, r * 0.35, r * 0.22, r * 0.5, -r * 0.08, r * 0.33); g.stroke();
  g.fillStyle = obstacle.variant === 1 ? '#6e4a32' : '#7f633f'; g.beginPath(); g.moveTo(r * 0.52, -r * 0.25); g.lineTo(r * 0.36, r * 0.12); g.lineTo(r * 0.17, r * 0.02); g.lineTo(r * 0.31, -r * 0.31); g.closePath(); g.fill();
  g.restore();
}

function drawRibcage(obstacle) {
  const g = ctx;
  const r = obstacle.r;
  g.save(); g.translate(obstacle.x, obstacle.y); g.rotate(obstacle.angle);
  g.fillStyle = 'rgba(7, 6, 5, 0.4)'; g.beginPath(); g.ellipse(10, 16, r * 1.22, r * 0.6, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#93846c'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = r * 0.095;
  g.beginPath(); g.moveTo(-r * 0.98, r * 0.1); g.bezierCurveTo(-r * 0.36, -r * 0.15, r * 0.38, r * 0.1, r * 1.0, -r * 0.08); g.stroke();
  for (let i = 0; i < 8; i += 1) {
    const x = -r * 0.68 + i * r * 0.17, ribLength = r * (0.51 + Math.sin((i / 7) * Math.PI) * 0.25);
    [-1, 1].forEach(function rib(side) {
      if ((i + (side > 0 ? 1 : 0)) % 5 === 0) return;
      g.strokeStyle = 'rgba(23, 18, 15, 0.45)'; g.lineWidth = r * 0.105; g.beginPath(); g.moveTo(x + 3, side * 4 + 5); g.quadraticCurveTo(x + r * 0.16 + 3, side * ribLength * 0.7 + 5, x - r * 0.1 + 3, side * ribLength + 5); g.stroke();
      g.strokeStyle = side > 0 ? '#a09076' : '#897b66'; g.lineWidth = r * 0.075; g.beginPath(); g.moveTo(x, side * 4); g.quadraticCurveTo(x + r * 0.16, side * ribLength * 0.7, x - r * 0.1, side * ribLength); g.stroke();
      g.fillStyle = 'rgba(196, 180, 148, 0.34)'; g.beginPath(); g.arc(x - r * 0.1, side * ribLength, r * 0.05, 0, Math.PI * 2); g.fill();
    });
  }
  g.fillStyle = 'rgba(64, 48, 34, 0.52)'; g.beginPath(); g.ellipse(0, r * 0.46, r * 0.85, r * 0.2, 0, 0, Math.PI * 2); g.fill();
  g.restore();
}

function drawObstacle(obstacle) {
  let spriteKey = '';
  if (obstacle.type === 'rock') spriteKey = 'rock-' + (Math.abs(obstacle.seed || 0) % 3);
  else if (obstacle.type === 'wreck') spriteKey = 'wreck-' + ([0, 1, 2].includes(obstacle.variant) ? obstacle.variant : 0);
  else if (obstacle.type === 'wall') spriteKey = 'wall-' + (obstacle.variant % 2);
  else if (obstacle.type === 'mast') spriteKey = 'mast-0';
  else if (obstacle.type === 'ribcage') spriteKey = 'ribcage-0';
  const sprite = getWorldSprite(spriteKey);
  if (sprite) {
    const factor = obstacle.type === 'rock' ? 3.35 : obstacle.type === 'wreck' ? 2.55 : obstacle.type === 'wall' ? 2.55 : obstacle.type === 'mast' ? 2.45 : 3.15;
    const size = obstacle.r * factor;
    const g = ctx;
    g.save(); g.translate(obstacle.x, obstacle.y);
    g.fillStyle = 'rgba(2, 4, 5, 0.48)'; g.beginPath(); g.ellipse(obstacle.r * 0.16, obstacle.r * 0.22, size * 0.35, size * 0.22, obstacle.angle, 0, Math.PI * 2); g.fill();
    g.rotate(obstacle.angle); g.imageSmoothingEnabled = true; g.drawImage(sprite, -size * 0.5, -size * 0.5, size, size); g.restore();
    return;
  }
  switch (obstacle.type) {
    case 'wreck': drawWreck(obstacle); break;
    case 'wall': drawWall(obstacle); break;
    case 'mast': drawMast(obstacle); break;
    case 'ribcage': drawRibcage(obstacle); break;
    default: drawRock(obstacle); break;
  }
}

function drawCamp(camp) {
  const g = ctx;
  const campSprite = getWorldSprite('camp-' + (camp.variant % 3));
  if (campSprite) {
    g.save(); g.translate(camp.x, camp.y);
    g.fillStyle = 'rgba(2, 4, 5, 0.46)'; g.beginPath(); g.ellipse(8, 12, 112, 66, camp.angle, 0, Math.PI * 2); g.fill();
    g.rotate(camp.angle); g.imageSmoothingEnabled = true; g.drawImage(campSprite, -143, -143, 286, 286); g.restore();
    return;
  }
  g.save();
  g.translate(camp.x, camp.y);
  g.rotate(camp.angle);
  g.fillStyle = 'rgba(7, 6, 5, 0.36)';
  g.beginPath(); g.ellipse(8, 12, 104, 63, 0, 0, Math.PI * 2); g.fill();

  // Два рваных тента, шест и цепь с флягами обозначают стоянку банды.
  const cloth = camp.variant === 1 ? '#4a3b2d' : camp.variant === 2 ? '#4f2d29' : '#40332b';
  g.fillStyle = cloth;
  g.beginPath(); g.moveTo(-74, -34); g.lineTo(-26, -48); g.lineTo(3, -25); g.lineTo(-37, -17); g.lineTo(-50, -2); g.lineTo(-70, -10); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(15, 12, 10, 0.72)'; g.lineWidth = 1.6; g.stroke();
  g.strokeStyle = 'rgba(172, 132, 79, 0.35)'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(-68, -32); g.lineTo(-37, -41); g.lineTo(-3, -25); g.moveTo(-51, -40); g.lineTo(-43, -21); g.stroke();

  g.fillStyle = camp.variant === 2 ? '#57352e' : '#49372c';
  g.beginPath(); g.moveTo(14, 20); g.lineTo(39, -29); g.lineTo(84, 12); g.lineTo(58, 29); g.lineTo(40, 17); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(15, 12, 10, 0.72)'; g.lineWidth = 1.6; g.stroke();
  g.strokeStyle = 'rgba(174, 132, 79, 0.32)'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(39, -29); g.lineTo(43, 17); g.moveTo(39, -29); g.lineTo(65, 24); g.stroke();

  // Шест с выцветшим знаком отряда.
  g.strokeStyle = '#2a211a'; g.lineWidth = 4.5; g.lineCap = 'round'; g.beginPath(); g.moveTo(-12, 28); g.lineTo(-10, -56); g.stroke();
  g.fillStyle = camp.variant === 2 ? '#743b30' : '#715737'; g.beginPath(); g.moveTo(-9, -55); g.lineTo(24, -47); g.lineTo(12, -36); g.lineTo(25, -25); g.lineTo(-8, -30); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(15, 12, 10, 0.6)'; g.lineWidth = 1.2; g.stroke();

  // Потухший костёр и ржавые банки вокруг.
  g.fillStyle = 'rgba(19, 15, 12, 0.7)'; g.beginPath(); g.ellipse(4, 24, 15, 9, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#6d4b33'; g.lineWidth = 3; g.beginPath(); g.moveTo(-9, 27); g.lineTo(15, 21); g.moveTo(-3, 19); g.lineTo(10, 30); g.stroke();
  g.fillStyle = 'rgba(110, 80, 52, 0.62)';
  [[-24, 12], [27, 4], [17, 38], [-35, 29]].forEach(function can(position) { g.beginPath(); g.arc(position[0], position[1], 4.2, 0, Math.PI * 2); g.fill(); });
  g.restore();
}

function drawWeaponShape(g, weaponId, scale) {
  const s = scale || 1;
  const id = weaponId || 'fists';
  g.save();
  g.scale(s, s);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (id === 'pipe') {
    g.strokeStyle = 'rgba(12, 10, 8, 0.8)'; g.lineWidth = 4.2; g.beginPath(); g.moveTo(-3, 0); g.lineTo(30, 0); g.lineTo(34, -3); g.stroke();
    g.strokeStyle = '#606768'; g.lineWidth = 2.3; g.beginPath(); g.moveTo(-2, -0.4); g.lineTo(29, -0.4); g.lineTo(33, -3.4); g.stroke();
    g.strokeStyle = 'rgba(198, 205, 203, 0.44)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(2, -1.4); g.lineTo(24, -1.4); g.stroke();
  } else if (id === 'club') {
    g.strokeStyle = '#2b211a'; g.lineWidth = 4.6; g.beginPath(); g.moveTo(-3, 0); g.lineTo(22, 0); g.stroke();
    g.fillStyle = '#453f3c'; g.beginPath(); g.moveTo(10, -2.8); g.lineTo(30, -5.6); g.quadraticCurveTo(38, 0, 30, 5.6); g.lineTo(10, 2.8); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(17, 13, 11, 0.72)'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = '#746c64'; g.beginPath(); g.arc(29, -3, 1.8, 0, Math.PI * 2); g.arc(32, 1.5, 2.1, 0, Math.PI * 2); g.fill();
  } else if (id === 'blade') {
    g.strokeStyle = '#261e18'; g.lineWidth = 4.2; g.beginPath(); g.moveTo(-5, 0); g.lineTo(8, 0); g.stroke();
    g.strokeStyle = '#8b6a46'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(7, -5); g.lineTo(7, 5); g.stroke();
    g.fillStyle = '#8d9493'; g.beginPath(); g.moveTo(8, -2.8); g.lineTo(35, -1.2); g.lineTo(41, 1.2); g.lineTo(31, 3.1); g.lineTo(8, 2.8); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(22, 19, 17, 0.8)'; g.lineWidth = 1.1; g.stroke();
    g.strokeStyle = 'rgba(192, 181, 156, 0.48)'; g.lineWidth = 0.85; g.beginPath(); g.moveTo(11, -1.65); g.lineTo(34, -0.45); g.stroke();
    g.strokeStyle = '#6d281f'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(24, 0); g.lineTo(34, 1.1); g.stroke();
  } else if (id === 'cleaver') {
    g.strokeStyle = '#261d17'; g.lineWidth = 4.6; g.beginPath(); g.moveTo(-4, 0); g.lineTo(10, 0); g.stroke();
    g.fillStyle = '#8a9190'; g.beginPath(); g.moveTo(9, -5.5); g.lineTo(34, -7.5); g.lineTo(37, 7.2); g.lineTo(31, 7.2); g.lineTo(29, 4.5); g.lineTo(9, 5.5); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(17, 14, 12, 0.82)'; g.lineWidth = 1.3; g.stroke();
    g.strokeStyle = 'rgba(188, 176, 151, 0.46)'; g.lineWidth = 1; g.beginPath(); g.moveTo(12, -4.2); g.lineTo(32, -5.8); g.stroke();
    g.fillStyle = '#5e251f'; g.beginPath(); g.ellipse(23, 0.5, 6, 3, -0.05, 0, Math.PI * 2); g.fill();
  } else if (id === 'crowbar') {
    g.strokeStyle = 'rgba(13, 11, 9, 0.8)'; g.lineWidth = 4.7; g.beginPath(); g.moveTo(-4, 0); g.lineTo(29, 0); g.quadraticCurveTo(37, 0, 36, -6); g.stroke();
    g.strokeStyle = '#656d6e'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-3, -0.6); g.lineTo(28, -0.6); g.quadraticCurveTo(35, -0.4, 35, -6); g.stroke();
    g.strokeStyle = 'rgba(198, 205, 203, 0.42)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(1, -1.5); g.lineTo(24, -1.5); g.stroke();
  }
  g.restore();
}

function drawContainer(container) {
  const g = ctx;
  const r = container.r;
  g.save();
  g.translate(container.x, container.y);
  g.globalAlpha = container.depleted ? 0.58 : 1;
  if (container.type === 'ground') {
    g.fillStyle = 'rgba(8, 7, 6, 0.38)'; g.beginPath(); g.ellipse(4, 6, 22, 8, container.angle, 0, Math.PI * 2); g.fill();
    g.rotate(container.angle);
    const weaponId = container.loot.weapons[0] || container.loot.armors[0] || null;
    if (weaponId && WEAPON_IDS.has(weaponId)) { g.save(); g.translate(-10, 0); drawWeaponShape(g, weaponId, 0.92); g.restore(); }
    else if (weaponId) { g.fillStyle = '#65503b'; roundedRectPath(g, -14, -11, 28, 22, 5); g.fill(); g.strokeStyle = 'rgba(18, 14, 11, 0.7)'; g.stroke(); }
    else { g.fillStyle = '#5a3d2b'; g.beginPath(); g.ellipse(0, 0, 12, 7, 0, 0, Math.PI * 2); g.fill(); }
    g.restore();
    return;
  }
  g.rotate(container.angle);
  g.fillStyle = 'rgba(7, 6, 5, 0.43)'; g.beginPath(); g.ellipse(r * 0.13, r * 0.26, r * 1.07, r * 0.58, 0, 0, Math.PI * 2); g.fill();
  const local = mulberry32(container.seed);
  const scale = r / 25;
  const pieces = container.depleted ? 3 : 9;
  for (let i = 0; i < pieces; i += 1) {
    const px = (local() - 0.5) * r * 1.25;
    const py = (local() - 0.5) * r * 0.82;
    const pieceAngle = (local() - 0.5) * 1.8;
    const kind = i % 4;
    g.save(); g.translate(px, py); g.rotate(pieceAngle);
    if (kind === 0) {
      g.fillStyle = i % 8 === 0 ? '#75452e' : '#4d3a2e'; g.fillRect(-r * 0.7, -3.2 * scale, r * 1.4, 6.4 * scale);
      g.fillStyle = 'rgba(19, 15, 12, 0.55)'; g.fillRect(-r * 0.7, 1.2 * scale, r * 1.4, 2.2 * scale);
      g.fillStyle = 'rgba(182, 141, 85, 0.24)'; g.fillRect(-r * 0.62, -2.8 * scale, r * 0.35, 1.3 * scale);
    } else if (kind === 1) {
      g.fillStyle = i % 8 === 1 ? '#5f3e2d' : '#39342f'; g.beginPath(); g.moveTo(-r * 0.5, -r * 0.24); g.lineTo(r * 0.38, -r * 0.31); g.lineTo(r * 0.55, r * 0.19); g.lineTo(-r * 0.32, r * 0.29); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(18, 14, 11, 0.65)'; g.lineWidth = 1.3; g.stroke();
      g.strokeStyle = 'rgba(150, 106, 68, 0.34)'; g.lineWidth = 1;
      for (let x = -r * 0.3; x < r * 0.42; x += r * 0.18) { g.beginPath(); g.moveTo(x, -r * 0.2); g.lineTo(x + r * 0.07, r * 0.22); g.stroke(); }
    } else if (kind === 2) {
      g.strokeStyle = '#6d4732'; g.lineWidth = 5.2 * scale; g.beginPath(); g.ellipse(0, 0, r * 0.35, r * 0.22, 0, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(20, 15, 12, 0.55)'; g.lineWidth = 1.6 * scale; g.beginPath(); g.ellipse(1.5 * scale, 2 * scale, r * 0.35, r * 0.22, 0, 0.2, Math.PI * 1.4); g.stroke();
    } else {
      g.fillStyle = '#4c4137'; g.beginPath();
      for (let a = 0; a < 8; a += 1) { const angle = (a / 8) * Math.PI * 2, radius = a % 2 === 0 ? r * 0.28 : r * 0.2, gx = Math.cos(angle) * radius, gy = Math.sin(angle) * radius; if (a === 0) g.moveTo(gx, gy); else g.lineTo(gx, gy); }
      g.closePath(); g.fill(); g.fillStyle = '#1e1a17'; g.beginPath(); g.arc(0, 0, r * 0.09, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  if (!container.depleted) {
    g.fillStyle = 'rgba(132, 103, 62, 0.7)'; g.beginPath(); g.moveTo(-r * 0.35, -r * 0.1); g.lineTo(r * 0.1, -r * 0.28); g.lineTo(r * 0.27, r * 0.05); g.lineTo(-r * 0.12, r * 0.16); g.closePath(); g.fill();
  }
  g.restore();
}

const WEAPON_IDS = new Set(['pipe', 'club', 'blade', 'cleaver', 'crowbar', 'fists']);

function drawCorrugatedRect(g, x, y, w, h, vertical, alpha, baseColor, lineColor) {
  g.save();
  g.globalAlpha *= alpha === undefined ? 1 : alpha;
  g.fillStyle = baseColor || '#56372a'; g.fillRect(x, y, w, h);
  g.strokeStyle = lineColor || 'rgba(22, 16, 13, 0.48)'; g.lineWidth = 1;
  if (vertical) {
    for (let px = x + 3; px < x + w; px += 4) { g.beginPath(); g.moveTo(px, y); g.lineTo(px, y + h); g.stroke(); }
  } else {
    for (let py = y + 3; py < y + h; py += 4) { g.beginPath(); g.moveTo(x, py); g.lineTo(x + w, py); g.stroke(); }
  }
  g.strokeStyle = 'rgba(15, 12, 10, 0.62)'; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  g.restore();
}

function drawSeveredLimbObject(limb) {
  const g = ctx, scale = limb.part === 'lleg' || limb.part === 'rleg' ? 1.16 : 1;
  g.save(); g.translate(limb.x, limb.y);
  g.fillStyle = 'rgba(7, 6, 5, ' + (limb.settled ? 0.4 : 0.26) + ')'; g.beginPath(); g.ellipse(4, 5, 19 * scale, 7 * scale, limb.angle, 0, Math.PI * 2); g.fill();
  g.translate(0, -limb.z); g.rotate(limb.angle); g.scale(scale, scale);
  const isArm = limb.part === 'larm' || limb.part === 'rarm';
  g.lineCap = 'round';
  if (isArm) {
    g.strokeStyle = '#5c3025'; g.lineWidth = 8; g.beginPath(); g.moveTo(-13, 0); g.lineTo(-2, 0); g.stroke();
    g.strokeStyle = '#716860'; g.lineWidth = 5.4; g.beginPath(); g.moveTo(-2, 0); g.lineTo(10, 1); g.stroke();
    g.fillStyle = '#82766b'; g.beginPath(); g.ellipse(13, 1, 4.2, 3.2, 0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#4c1b18'; g.beginPath(); g.ellipse(-14, 0, 3.3, 4.3, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(190, 166, 132, 0.46)'; g.fillRect(-5, -4, 3, 8);
  } else {
    g.strokeStyle = '#302b26'; g.lineWidth = 9; g.beginPath(); g.moveTo(-15, 0); g.lineTo(5, 0); g.stroke();
    g.fillStyle = '#79604a'; g.beginPath(); g.moveTo(-11, -5); g.lineTo(8, -5); g.lineTo(11, 4); g.lineTo(-12, 4); g.closePath(); g.fill(); g.strokeStyle = 'rgba(20, 15, 12, 0.65)'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = '#211b17'; roundedRectPath(g, 8, -4.5, 11, 9, 3); g.fill();
    g.fillStyle = '#4c1b18'; g.beginPath(); g.ellipse(-16, 0, 3.6, 4.8, 0, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

function getUnitClothColors(unit) {
  if (unit.faction === 'player') {
    return Math.floor(unit.paletteSeed) % 2 === 0
      ? { cloak: '#292b2b', tunic: '#555850', pants: '#252727', wrap: '#3b3d3b' }
      : { cloak: '#303230', tunic: '#66655c', pants: '#282929', wrap: '#414340' };
  }
  if (unit.role === 'leader') return { cloak: '#2c2526', tunic: '#4a3434', pants: '#232324', wrap: '#3b2829' };
  if (unit.role === 'scout') return { cloak: '#252727', tunic: '#3d3b38', pants: '#232525', wrap: '#322b2b' };
  return { cloak: '#252627', tunic: '#443231', pants: '#242526', wrap: '#35282a' };
}

function drawUnitArm(g, unit, part, side, colors, handX, handY, attackArc, isWeaponArm) {
  const sx = 2.6, sy = side * 6.3, info = unit.parts[part];
  if (info.severed) {
    g.fillStyle = '#4c1b18'; g.beginPath(); g.arc(sx, sy, 3.1, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(177, 157, 125, 0.7)'; g.lineWidth = 1.6; g.beginPath(); g.arc(sx + 0.4, sy, 2.3, -1.2, 1.2); g.stroke();
    return;
  }
  if (info.fractured) {
    const ex = 6.3, ey = side * 10.4, hx = 2.2, hy = side * 11.7;
    g.lineCap = 'round'; g.strokeStyle = colors.tunic; g.lineWidth = 5.6; g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
    g.strokeStyle = '#8a806d'; g.lineWidth = 4.3; g.beginPath(); g.moveTo(ex, ey); g.lineTo(hx, hy); g.stroke();
    g.strokeStyle = '#8f6b3f'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(ex - 1.4, ey - side * 1.3); g.lineTo(hx + 0.4, hy + side * 1.6); g.stroke();
    g.strokeStyle = 'rgba(34, 26, 20, 0.76)'; g.lineWidth = 1;
    for (let i = 0; i < 3; i += 1) { const k = 0.2 + i * 0.28, wx = lerp(ex, hx, k), wy = lerp(ey, hy, k); g.beginPath(); g.moveTo(wx - 2, wy - 2.2); g.lineTo(wx + 2.4, wy + 2.2); g.stroke(); }
    return;
  }
  const elbowX = lerp(sx, handX, 0.48) + 1.8, elbowY = lerp(sy, handY, 0.48) + side * 1.8;
  g.lineCap = 'round'; g.strokeStyle = 'rgba(12, 10, 8, 0.62)'; g.lineWidth = 6.2; g.beginPath(); g.moveTo(sx, sy); g.lineTo(elbowX, elbowY); g.lineTo(handX, handY); g.stroke();
  g.strokeStyle = colors.tunic; g.lineWidth = 4.5; g.beginPath(); g.moveTo(sx, sy); g.lineTo(elbowX, elbowY); g.stroke();
  g.strokeStyle = '#716860'; g.lineWidth = 3.6; g.beginPath(); g.moveTo(elbowX, elbowY); g.lineTo(handX, handY); g.stroke();
  g.fillStyle = '#82766b'; g.beginPath(); g.arc(handX, handY, 2.45, 0, Math.PI * 2); g.fill();
  if (!isWeaponArm || attackArc < 0.08) { g.strokeStyle = 'rgba(165, 146, 112, 0.62)'; g.lineWidth = 1.35; g.beginPath(); g.moveTo(elbowX - 0.7, elbowY - 1.8); g.lineTo(elbowX + 1.4, elbowY + 1.8); g.stroke(); }
}

function drawUnitLeg(g, unit, part, side, colors, swing) {
  const info = unit.parts[part], hipX = -4.2, hipY = side * 3.45;
  if (info.severed) {
    g.fillStyle = '#4b1a18'; g.beginPath(); g.arc(hipX, hipY, 2.8, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(176, 156, 124, 0.68)'; g.lineWidth = 1.4; g.beginPath(); g.arc(hipX - 0.4, hipY, 2.1, 1.4, 3.8); g.stroke(); return;
  }
  if (info.fractured) {
    const footX = -11.8, footY = side * 6.3;
    g.lineCap = 'round'; g.strokeStyle = 'rgba(12, 10, 8, 0.62)'; g.lineWidth = 6.6; g.beginPath(); g.moveTo(hipX, hipY); g.lineTo(footX, footY); g.stroke();
    g.strokeStyle = colors.pants; g.lineWidth = 4.8; g.beginPath(); g.moveTo(hipX, hipY); g.lineTo(footX, footY); g.stroke();
    g.strokeStyle = '#8e8068'; g.lineWidth = 1.7; g.setLineDash([2.6, 1.7]); g.beginPath(); g.moveTo(-6.1, side * 4.2); g.lineTo(-9.8, side * 5.6); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#1f1b17'; g.beginPath(); g.ellipse(footX - 1.3, footY, 3.9, 2.3, side * 0.1, 0, Math.PI * 2); g.fill(); return;
  }
  const kneeX = -1.5 + swing * 0.55, kneeY = side * 4.1, footX = -4.2 + swing + 4, footY = side * 4.5;
  g.lineCap = 'round'; g.strokeStyle = 'rgba(12, 10, 8, 0.62)'; g.lineWidth = 6.8; g.beginPath(); g.moveTo(hipX, hipY); g.lineTo(kneeX, kneeY); g.lineTo(footX, footY); g.stroke();
  g.strokeStyle = colors.pants; g.lineWidth = 4.9; g.beginPath(); g.moveTo(hipX, hipY); g.lineTo(kneeX, kneeY); g.lineTo(footX, footY); g.stroke();
  g.fillStyle = '#211c18'; g.beginPath(); g.ellipse(footX + 1.2, footY, 4.1, 2.5, side * 0.08, 0, Math.PI * 2); g.fill();
}

function drawTorsoArmor(g, unit) {
  const armorId = unit.armor;
  if (!armorId || armorId === 'none') return;
  if (armorId === 'rags') {
    g.strokeStyle = 'rgba(165, 139, 98, 0.44)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-6, -5.5); g.lineTo(5, 4); g.moveTo(-5, 5); g.lineTo(4, -4); g.stroke();
    g.fillStyle = 'rgba(144, 107, 66, 0.52)'; g.beginPath(); g.arc(2.8, -5.2, 2.7, 0, Math.PI * 2); g.fill();
  } else if (armorId === 'hide') {
    g.fillStyle = '#67452f'; roundedRectPath(g, -5.8, -5.8, 11.2, 11.6, 2.2); g.fill(); g.strokeStyle = 'rgba(20, 15, 12, 0.72)'; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = 'rgba(155, 112, 72, 0.46)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-4.2, -4.8); g.lineTo(3.6, 4.8); g.stroke();
    g.fillStyle = 'rgba(182, 144, 90, 0.45)'; g.beginPath(); g.arc(-3.6, -3.5, 0.8, 0, Math.PI * 2); g.arc(2.6, 3.5, 0.8, 0, Math.PI * 2); g.fill();
  } else if (armorId === 'scrap') {
    g.fillStyle = '#5c453d'; roundedRectPath(g, -6.2, -6.6, 12, 13.2, 1.6); g.fill(); g.strokeStyle = 'rgba(17, 14, 12, 0.78)'; g.lineWidth = 1.3; g.stroke();
    g.fillStyle = '#7a4935'; g.fillRect(-3.8, -5.4, 7.3, 10.8); g.strokeStyle = 'rgba(20, 15, 12, 0.54)'; g.lineWidth = 0.9;
    for (let x = -2.6; x <= 2.5; x += 1.8) { g.beginPath(); g.moveTo(x, -5.2); g.lineTo(x, 5.2); g.stroke(); }
    g.fillStyle = 'rgba(188, 149, 92, 0.47)'; [[-4.7, -4.8], [4.1, -4.8], [-4.7, 4.8], [4.1, 4.8]].forEach(function bolt(p) { g.beginPath(); g.arc(p[0], p[1], 0.85, 0, Math.PI * 2); g.fill(); });
  }
}

function drawCarriedOnBack(g, unit, colors, walkSway) {
  const corpse = units.find(function findCorpse(candidate) { return candidate.id === unit.carriedCorpseId; });
  if (!corpse) return;
  g.save(); g.translate(-8.8, 0); g.rotate(Math.PI / 2 + walkSway * 0.025);
  g.fillStyle = 'rgba(10, 8, 7, 0.44)'; g.beginPath(); g.ellipse(-4, 4, 17, 8, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = corpse.faction === 'player' ? '#493d2d' : '#4a2a25'; g.beginPath(); g.moveTo(-6, -6); g.lineTo(-19, -4); g.lineTo(-16, 0); g.lineTo(-20, 4); g.lineTo(-7, 6); g.closePath(); g.fill();
  g.fillStyle = '#3b2d25'; g.beginPath(); g.ellipse(-4, 0, 9, 6.3, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = corpse.armor === 'scrap' ? '#65443a' : corpse.armor === 'hide' ? '#5c402e' : '#49352b'; g.fillRect(-9, -4.5, 8, 9);
  g.strokeStyle = colors.tunic; g.lineWidth = 4.2; g.lineCap = 'round'; g.beginPath(); g.moveTo(-1, -5); g.lineTo(2, -13); g.lineTo(-2, -18); g.moveTo(-1, 5); g.lineTo(3, 13); g.lineTo(0, 18); g.stroke();
  g.fillStyle = '#6c4e3a'; g.beginPath(); g.arc(6, 0, 4.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = corpse.faction === 'player' ? '#302820' : '#37211e'; g.beginPath(); g.arc(5, 0, 5, Math.PI * 0.35, Math.PI * 1.65); g.fill();
  g.restore();
}

function drawUnitGear(g, unit) {
  // Скатка и сумка на спине читаются сверху и различают роли даже в гуще боя.
  g.fillStyle = 'rgba(13, 10, 8, 0.62)';
  roundedRectPath(g, -12, -7.2, 6.2, 14.4, 2.6);
  g.fill();
  const roll = unit.faction === 'player' ? '#6b573b' : unit.role === 'leader' ? '#5a2d28' : '#46382d';
  g.fillStyle = roll;
  roundedRectPath(g, -11.4, -6.6, 4.8, 13.2, 2.1);
  g.fill();
  g.strokeStyle = unit.faction === 'player' ? 'rgba(210, 166, 94, 0.78)' : 'rgba(154, 115, 78, 0.42)';
  g.lineWidth = 1.15;
  g.beginPath(); g.moveTo(-11, -3.3); g.lineTo(-6.8, -3.3); g.moveTo(-11, 3.1); g.lineTo(-6.8, 3.1); g.stroke();

  if (unit.faction === 'player') {
    // Тёплая нашивка и походный фонарь отличают бродяг от налётчиков.
    g.fillStyle = '#b98f4c';
    g.beginPath(); g.moveTo(-1.4, -6.8); g.lineTo(-4.6, -10.2 + Math.sin(view.realTime * 2.4 + unit.paletteSeed) * 0.8); g.lineTo(-2.1, -10.8); g.lineTo(1.3, -6.5); g.closePath(); g.fill();
    if (unit.id === 'p_kai') {
      const lx = -4.8, ly = 8.2, flicker = 0.78 + Math.sin(view.realTime * 6.2) * 0.12;
      const glow = g.createRadialGradient(lx, ly, 0.5, lx, ly, 15); glow.addColorStop(0, 'rgba(236, 166, 78, ' + (0.24 * flicker) + ')'); glow.addColorStop(0.45, 'rgba(187, 112, 49, 0.1)'); glow.addColorStop(1, 'rgba(187, 112, 49, 0)');
      g.fillStyle = glow; g.beginPath(); g.arc(lx, ly, 15, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#2a2119'; roundedRectPath(g, lx - 2.2, ly - 2.8, 4.4, 6.2, 1.2); g.fill();
      g.fillStyle = '#e0a858'; g.beginPath(); g.arc(lx, ly + 0.2, 1.5 * flicker, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#8a633e'; g.lineWidth = 0.8; g.beginPath(); g.arc(lx, ly - 0.4, 3.1, Math.PI, 0); g.stroke();
    } else {
      g.strokeStyle = '#a98756'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(1, 6.8); g.quadraticCurveTo(2.6, 9.3, 0.4, 10.5); g.stroke();
      g.fillStyle = '#c09a5d'; g.beginPath(); g.arc(0.2, 10.6, 1.45, 0, Math.PI * 2); g.fill();
    }
  } else if (unit.role === 'brute') {
    // Тяжёлые железные наплечники громилы.
    [ -1, 1 ].forEach(function pauldron(side) {
      g.fillStyle = '#241f1c'; g.beginPath(); g.arc(2.1, side * 7.1, 4.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#6d4939'; g.beginPath(); g.arc(2.1, side * 7.1, 3.1, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(196, 151, 92, 0.52)'; g.beginPath(); g.arc(1.2, side * 6.4, 0.85, 0, Math.PI * 2); g.fill();
    });
  } else if (unit.role === 'leader') {
    // Костяной гребень и красная мантия выделяют главаря.
    g.strokeStyle = '#bfad8b'; g.lineWidth = 1.8; g.lineCap = 'round';
    g.beginPath(); g.moveTo(6.2, -4.5); g.quadraticCurveTo(2.5, -8.7, 1.4, -11.3); g.moveTo(6.2, 4.5); g.quadraticCurveTo(2.5, 8.7, 1.4, 11.3); g.stroke();
    g.strokeStyle = 'rgba(36, 25, 21, 0.72)'; g.lineWidth = 0.8; g.stroke();
    g.fillStyle = '#7a352c'; g.beginPath(); g.moveTo(-6.5, -6.6); g.lineTo(-13.8, -8.2); g.lineTo(-10.8, -2.9); g.closePath(); g.fill();
  } else if (unit.role === 'scout') {
    // Лёгкий разведчик носит связку костяных оберегов сбоку.
    g.strokeStyle = '#b5a17d'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(-3.8, -7.2); g.lineTo(-5.6, -7.2); g.moveTo(-4.6, -7.2); g.lineTo(-4.6, -9.2); g.stroke();
    g.fillStyle = '#866754'; g.beginPath(); g.arc(-5.7, -9.4, 1.3, 0, Math.PI * 2); g.arc(-3.8, -9.8, 1.15, 0, Math.PI * 2); g.fill();
  } else {
    // У рядового налётчика поверх скатки висит украденная фляга.
    g.fillStyle = '#51483c'; g.beginPath(); g.arc(-8.9, 5.8, 2.4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#8b785c'; g.lineWidth = 0.9; g.stroke();
  }
}

// Процедурный резерв, если PNG-слои ещё не успели загрузиться.
function drawLegacyUnit(unit) {
  if (unit.carriedById) return;
  if (unit.state !== 'active') { drawDownedUnit(unit); return; }
  const g = ctx, colors = getUnitClothColors(unit);
  const sprite = null;
  const scale = getUnitVisualScale(unit);
  const moving = unit.moving, walk = moving ? Math.sin(unit.walkPhase) : 0;
  const bob = moving ? Math.abs(Math.sin(unit.walkPhase)) * 0.7 : Math.sin(view.realTime * 1.8 + unit.paletteSeed) * 0.2;
  const attackArc = unit.attackAnim > 0 ? Math.sin((1 - unit.attackAnim) * Math.PI) : 0;
  g.save(); g.translate(unit.x, unit.y);
  // Световое пятно отделяет силуэт от тёмного пепла даже при минимальном зуме.
  const squadState = unit.squadId ? S.squads[unit.squadId] : null;
  const parleyUnit = unit.faction === 'bandits' && squadState && squadState.parleyUntil > S.simTime;
  const factionGlow = unit.faction === 'player' ? '226, 232, 227' : parleyUnit ? '177, 198, 192' : '191, 96, 79';
  const aura = g.createRadialGradient(0, 1, 2, 0, 1, 31 * scale);
  aura.addColorStop(0, 'rgba(' + factionGlow + ', 0.2)'); aura.addColorStop(0.46, 'rgba(' + factionGlow + ', 0.085)'); aura.addColorStop(1, 'rgba(' + factionGlow + ', 0)');
  g.fillStyle = aura; g.beginPath(); g.arc(0, 1, 31 * scale, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(2, 3, 4, 0.62)'; g.beginPath(); g.ellipse(3.3, 5.1, (sprite ? 19 : 15.5) * scale, (sprite ? 11 : 9.3) * scale, 0, 0, Math.PI * 2); g.fill();
  g.rotate(unit.angle); g.scale(scale, scale); g.translate(0, -bob);
  drawUnitLeg(g, unit, 'lleg', -1, colors, -walk * 5.6);
  drawUnitLeg(g, unit, 'rleg', 1, colors, walk * 5.6);
  const sway = Math.sin(view.realTime * 3.2 + unit.walkPhase) * 1.2 + walk * 1.4;
  if (sprite) {
    // Объёмная модель Blender задаёт силуэт, броню и детали роли; конечности и оружие остаются живыми.
    g.save(); g.globalAlpha = unit.hitFlash > 0 ? 0.9 : 1; g.rotate(sway * 0.008);
    g.shadowColor = unit.faction === 'player' ? 'rgba(238, 242, 235, 0.8)' : parleyUnit ? 'rgba(191, 213, 206, 0.72)' : 'rgba(213, 119, 101, 0.68)'; g.shadowBlur = unit.faction === 'player' ? 8 : 6;
    g.drawImage(sprite, -27, -27, 54, 54); g.shadowBlur = 0; g.shadowColor = 'transparent'; g.restore();
  } else {
    g.fillStyle = colors.cloak; g.beginPath(); g.moveTo(-1, -7.4); g.lineTo(-10.5, -7.8); g.lineTo(-15.4 + sway, -4.9); g.lineTo(-13.1 + sway, -1.8); g.lineTo(-17.6 + sway, 1.4); g.lineTo(-13.2 + sway, 4.4); g.lineTo(-16 + sway, 8); g.lineTo(-7.5, 7.1); g.lineTo(-1, 7.4); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(13, 10, 8, 0.55)'; g.lineWidth = 1; g.stroke();
    g.strokeStyle = 'rgba(173, 137, 84, 0.18)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-4.5, -5.8); g.lineTo(-12.8 + sway, -2.4); g.moveTo(-4.2, 4.8); g.lineTo(-11.5 + sway, 3.7); g.stroke();
    drawUnitGear(g, unit);
  }
  const larmUsable = isArmUsable(unit, 'larm'), rarmUsable = isArmUsable(unit, 'rarm');
  let leftHandX = 10.2, leftHandY = -5.8;
  if (rarmUsable && unit.weapon && !larmUsable) { leftHandX -= 2.2; leftHandY += 1.2; }
  else if (attackArc > 0 && rarmUsable) { leftHandX = 11.8; leftHandY = -3.4; }
  drawUnitArm(g, unit, 'larm', -1, colors, leftHandX, leftHandY, rarmUsable ? attackArc : 0, false);
  if (!sprite) {
    const torsoGradient = g.createLinearGradient(-7, -6, 7, 6); torsoGradient.addColorStop(0, colors.tunic); torsoGradient.addColorStop(1, '#3b2d25');
    g.fillStyle = torsoGradient; g.beginPath(); g.ellipse(-0.8, 0, 8.4, 6.8, 0, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(12, 10, 8, 0.68)'; g.lineWidth = 1.2; g.stroke(); drawTorsoArmor(g, unit);
    g.fillStyle = colors.wrap; g.beginPath(); g.arc(7.7, 0, 5.25, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(12, 10, 8, 0.64)'; g.lineWidth = 1.1; g.stroke();
    g.fillStyle = '#817368'; g.beginPath(); g.ellipse(9.25, 0, 3.45, 3.85, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = unit.faction === 'player' ? 'rgba(177, 148, 97, 0.75)' : 'rgba(170, 74, 56, 0.72)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(7.1, -3.8); g.lineTo(10.2, 3.4); g.stroke();
    if (unit.faction === 'player') { g.fillStyle = '#b8904f'; g.beginPath(); g.arc(-4.2, -5.1, 1.8, 0, Math.PI * 2); g.fill(); }
    if (unit.role === 'leader' && unit.faction === 'bandits') { g.strokeStyle = '#7b342a'; g.lineWidth = 2.1; g.beginPath(); g.moveTo(4.4, -4.6); g.lineTo(2.6, -9.4); g.moveTo(4.2, 4.6); g.lineTo(1.6, 8.8); g.stroke(); }
  }
  let rightHandX = 10.6 + attackArc * 6.3, rightHandY = 6.1 - attackArc * 4.2;
  const activeWeapon = rarmUsable && unit.weapon ? unit.weapon : null;
  let weaponAngle = 0.08;
  if (unit.attackAnim > 0) weaponAngle = lerp(0.88, -0.92, 1 - unit.attackAnim);
  else if (moving) weaponAngle = 0.06 + Math.sin(unit.walkPhase) * 0.035;
  if (activeWeapon && rarmUsable) { g.save(); g.translate(rightHandX - (unit.attackAnim > 0 ? 2.2 * attackArc : 0), rightHandY); g.rotate(weaponAngle); drawWeaponShape(g, activeWeapon, 1.06); g.restore(); }
  drawUnitArm(g, unit, 'rarm', 1, colors, rightHandX, rightHandY, activeWeapon ? attackArc : 0, !!activeWeapon);
  if (!activeWeapon && rarmUsable) { g.fillStyle = '#7d7268'; g.beginPath(); g.arc(rightHandX + 0.8, rightHandY, 2.15, 0, Math.PI * 2); g.fill(); if (!larmUsable) { g.beginPath(); g.arc(leftHandX + 0.8, leftHandY, 2.15, 0, Math.PI * 2); g.fill(); } }
  const headRatio = unit.parts.head.hp / unit.parts.head.max, torsoRatio = unit.parts.torso.hp / unit.parts.torso.max;
  if (headRatio < 0.7) { g.fillStyle = 'rgba(87, 26, 23, ' + clamp((0.7 - headRatio) * 1.5, 0.25, 0.72) + ')'; g.beginPath(); g.ellipse(8, 2.2, 2.6, 1.7, 0.4, 0, Math.PI * 2); g.fill(); }
  if (torsoRatio < 0.72) { g.fillStyle = 'rgba(83, 25, 22, ' + clamp((0.72 - torsoRatio) * 1.4, 0.26, 0.68) + ')'; g.beginPath(); g.ellipse(-1, 2.6, 4.2, 2.2, -0.2, 0, Math.PI * 2); g.fill(); }
  if (unit.hitFlash > 0) { g.fillStyle = 'rgba(142, 52, 40, ' + unit.hitFlash * 0.38 + ')'; g.beginPath(); g.ellipse(0, 0, 13, 10, 0, 0, Math.PI * 2); g.fill(); }
  if (unit.carriedCorpseId) drawCarriedOnBack(g, unit, colors, walk);
  g.restore();
}

function drawLegacyDownedUnit(unit) {
  const g = ctx, colors = getUnitClothColors(unit), scale = getUnitVisualScale(unit);
  const breathe = unit.state === 'coma' ? Math.sin(view.realTime * 2.1 + unit.paletteSeed) * 0.35 : 0;
  g.save(); g.translate(unit.x, unit.y);
  g.fillStyle = 'rgba(7, 6, 5, 0.43)'; g.beginPath(); g.ellipse(4, 6, 18 * scale, 9.5 * scale, unit.angle, 0, Math.PI * 2); g.fill();
  g.rotate(unit.angle); g.scale(scale, scale);
  g.fillStyle = colors.cloak; g.beginPath(); g.moveTo(1, -7); g.lineTo(-7, -12); g.lineTo(-15, -8); g.lineTo(-12, -2); g.lineTo(-18, 4); g.lineTo(-11, 9); g.lineTo(-3, 7); g.closePath(); g.fill(); g.strokeStyle = 'rgba(12, 10, 8, 0.62)'; g.lineWidth = 1.1; g.stroke();
  function limb(part, hx, hy, fx, fy, width, color) {
    const info = unit.parts[part]; if (info.severed) { g.fillStyle = '#4b1a18'; g.beginPath(); g.arc(hx, hy, 2.7, 0, Math.PI * 2); g.fill(); return; }
    g.strokeStyle = 'rgba(11, 9, 8, 0.62)'; g.lineWidth = width + 1.7; g.lineCap = 'round'; g.beginPath(); g.moveTo(hx, hy); g.lineTo(fx, fy); g.stroke();
    g.strokeStyle = info.fractured ? '#8b7f6b' : color; g.lineWidth = width; g.beginPath(); g.moveTo(hx, hy); g.lineTo(fx, fy); g.stroke();
  }
  limb('lleg', -5, -3.4, -18, -6.5, 4.8, colors.pants); limb('rleg', -5, 3.4, -18, 7.5, 4.8, colors.pants);
  limb('larm', 1.5, -6, 2.5, -15.5, 4.2, colors.tunic); limb('rarm', 1.5, 6, 4.5, 15.5, 4.2, colors.tunic);
  g.fillStyle = colors.tunic; g.beginPath(); g.ellipse(-1.4, breathe, 9, 6.9, 0, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(12, 10, 8, 0.68)'; g.lineWidth = 1.2; g.stroke(); drawTorsoArmor(g, unit);
  g.fillStyle = colors.wrap; g.beginPath(); g.arc(8.4, 0.5, 5.3, 0, Math.PI * 2); g.fill(); g.fillStyle = '#74523b'; g.beginPath(); g.ellipse(10, 0.8, 3.5, 3.9, 0.1, 0, Math.PI * 2); g.fill();
  g.strokeStyle = unit.faction === 'player' ? 'rgba(171, 143, 96, 0.62)' : 'rgba(163, 70, 54, 0.65)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(7.5, -3.7); g.lineTo(10.8, 3.8); g.stroke();
  if (unit.weapon && WEAPON_IDS.has(unit.weapon)) { g.save(); g.translate(-3, 12); g.rotate(0.16); g.globalAlpha = 0.9; drawWeaponShape(g, unit.weapon, 0.95); g.restore(); }
  if (unit.faction === 'player') { g.fillStyle = '#b8904f'; g.beginPath(); g.arc(-4.2, -5.1, 1.8, 0, Math.PI * 2); g.fill(); }
  g.restore();
}

function getSpriteDirection(unit) {
  const raw = Math.round((Math.PI * 0.5 - unit.angle) / (Math.PI * 0.25));
  const index = ((raw % 8) + 8) % 8;
  return index <= 4 ? { frame: index, flip: false } : { frame: 8 - index, flip: true };
}

function getUnitSpriteHeight(unit) {
  return 102 * getUnitVisualScale(unit);
}

function getWoundSignature(unit) {
  const limbState = ['larm', 'rarm', 'lleg', 'rleg'].map(function partCode(part) {
    const info = unit.parts[part];
    return info.severed ? '2' : info.fractured ? '1' : '0';
  }).join('');
  const head = unit.parts.head, torso = unit.parts.torso;
  const headTier = head.hp / head.max < 0.38 ? 2 : head.hp / head.max < 0.72 ? 1 : 0;
  const torsoTier = torso.hp / torso.max < 0.38 ? 2 : torso.hp / torso.max < 0.72 ? 1 : 0;
  return limbState + headTier + torsoTier;
}

function drawAtlasLayer(g, image, frame) {
  g.drawImage(image, frame * AP_FRAME_W, 0, AP_FRAME_W, AP_FRAME_H, 0, 0, AP_FRAME_W, AP_FRAME_H);
}

function frameJoint(frame, part, index) {
  const point = FRAME_JOINTS[frame][part][index];
  return { x: point[0] * AP_FRAME_W, y: point[1] * AP_FRAME_H };
}

function applySeveredMasks(g, unit, frame, outfitId) {
  const armWidth = outfitId === 'brute' ? 33 : outfitId === 'leader' || outfitId === 'scrap' ? 30 : 27;
  const legWidth = outfitId === 'brute' ? 41 : outfitId === 'leader' ? 39 : outfitId === 'traveler' ? 35 : 34;
  g.save();
  g.globalCompositeOperation = 'destination-out';
  g.lineCap = 'round'; g.lineJoin = 'round';
  ['larm', 'rarm', 'lleg', 'rleg'].forEach(function eraseLimb(part) {
    if (!unit.parts[part].severed) return;
    const points = FRAME_JOINTS[frame][part];
    g.lineWidth = part === 'larm' || part === 'rarm' ? armWidth : legWidth;
    g.beginPath();
    g.moveTo(points[0][0] * AP_FRAME_W, points[0][1] * AP_FRAME_H);
    for (let i = 1; i < points.length; i += 1) g.lineTo(points[i][0] * AP_FRAME_W, points[i][1] * AP_FRAME_H);
    g.stroke();
  });
  g.restore();
}

function drawWoundDetails(g, unit, frame) {
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  ['larm', 'rarm', 'lleg', 'rleg'].forEach(function woundLimb(part) {
    const info = unit.parts[part], arm = part === 'larm' || part === 'rarm';
    if (info.severed) {
      const stump = frameJoint(frame, part, 0);
      const radius = arm ? 9.5 : 11;
      g.fillStyle = '#541b19'; g.beginPath(); g.arc(stump.x, stump.y, radius, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#230a09'; g.beginPath(); g.arc(stump.x + 1, stump.y + 0.5, radius * 0.58, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(172, 72, 58, 0.8)'; g.lineWidth = 2;
      g.beginPath(); g.arc(stump.x - 1, stump.y - 1, radius * 0.78, -1.2, 1.4); g.stroke();
    } else if (info.fractured) {
      const a = frameJoint(frame, part, 1), b = frameJoint(frame, part, 2);
      g.strokeStyle = 'rgba(190, 171, 136, 0.84)'; g.lineWidth = arm ? 8 : 10;
      g.beginPath(); g.moveTo(lerp(a.x, b.x, 0.28), lerp(a.y, b.y, 0.28)); g.lineTo(lerp(a.x, b.x, 0.72), lerp(a.y, b.y, 0.72)); g.stroke();
      g.strokeStyle = 'rgba(56, 43, 32, 0.88)'; g.lineWidth = 1.6;
      for (let i = 0; i < 3; i += 1) {
        const t = 0.38 + i * 0.12;
        const x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t);
        g.beginPath(); g.moveTo(x - 5, y - 4); g.lineTo(x + 5, y + 4); g.stroke();
      }
    }
  });
  const headRatio = unit.parts.head.hp / unit.parts.head.max, torsoRatio = unit.parts.torso.hp / unit.parts.torso.max;
  if (headRatio < 0.72) {
    const head = frameJoint(frame, 'head', 0), alpha = clamp((0.72 - headRatio) * 1.25, 0.28, 0.72), radius = 13 + (0.72 - headRatio) * 12;
    g.fillStyle = 'rgba(117, 31, 27, ' + alpha.toFixed(2) + ')'; g.beginPath(); g.ellipse(head.x + 6, head.y + 4, radius, radius * 0.56, 0.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(156, 49, 41, 0.72)'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(head.x + 1, head.y - 2); g.lineTo(head.x + 13, head.y + 10); g.stroke();
  }
  if (torsoRatio < 0.72) {
    const torso = frameJoint(frame, 'torso', 0), alpha = clamp((0.72 - torsoRatio) * 1.1, 0.24, 0.64), radius = 22 + (0.72 - torsoRatio) * 15;
    g.fillStyle = 'rgba(105, 28, 25, ' + alpha.toFixed(2) + ')'; g.beginPath(); g.ellipse(torso.x + 4, torso.y + 3, radius, radius * 0.58, -0.35, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

function getUnitSpriteBuffer(unit, direction) {
  const appearance = normalizeAppearance(unit.appearance);
  const outfitId = OUTFITS[unit.outfit] ? unit.outfit : 'wraith';
  const base = baseSprites.get(appearance.skin + '|' + appearance.eyes);
  const outfit = outfitSprites.get(outfitId);
  const hair = hairSprites.get(appearance.hair + '|' + appearance.hairColor);
  if (!imageReady(base) || !imageReady(outfit) || !imageReady(hair)) return null;
  const wounds = getWoundSignature(unit);
  const key = [unit.id, direction.frame, direction.flip ? 1 : 0, appearance.skin, appearance.eyes, appearance.hair, appearance.hairColor, outfitId, wounds].join('|');
  const cached = unitSpriteBuffers.get(key);
  if (cached) return cached;
  if (unitSpriteBuffers.size > 180) unitSpriteBuffers.clear();
  const buffer = document.createElement('canvas');
  buffer.width = AP_FRAME_W; buffer.height = AP_FRAME_H;
  const g = buffer.getContext('2d');
  drawAtlasLayer(g, base, direction.frame);
  drawAtlasLayer(g, outfit, direction.frame);
  drawAtlasLayer(g, hair, direction.frame);
  applySeveredMasks(g, unit, direction.frame, outfitId);
  drawWoundDetails(g, unit, direction.frame);
  unitSpriteBuffers.set(key, buffer);
  return buffer;
}

function drawSoftGroundShadow(g, x, y, radiiX, radiiY, alpha) {
  g.save();
  g.translate(x, y); g.scale(1, radiiY / radiiX);
  const shade = g.createRadialGradient(0, 0, radiiX * 0.12, 0, 0, radiiX);
  shade.addColorStop(0, 'rgba(0, 0, 0, ' + alpha + ')');
  shade.addColorStop(0.62, 'rgba(0, 0, 0, ' + (alpha * 0.58) + ')');
  shade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = shade; g.beginPath(); g.arc(0, 0, radiiX, 0, Math.PI * 2); g.fill();
  g.restore();
}

function drawUnitWeaponNew(g, unit, frame, width, height, attackArc) {
  if (!unit.weapon || unit.weapon === 'fists') return;
  const rightUsable = isArmUsable(unit, 'rarm'), leftUsable = isArmUsable(unit, 'larm');
  if (!rightUsable && !leftUsable) return;
  const hand = frameJoint(frame, rightUsable ? 'rarm' : 'larm', 3);
  const handX = (hand.x / AP_FRAME_W - 0.5) * width;
  const handY = (hand.y / AP_FRAME_H - AP_GROUND_Y) * height;
  const baseAngles = [2.72, 2.5, 0.65, 0.15, 0.45];
  let angle = baseAngles[frame] === undefined ? 0.3 : baseAngles[frame];
  if (unit.attackAnim > 0) angle += lerp(-0.9, 0.95, clamp(1 - unit.attackAnim, 0, 1));
  else if (unit.moving) angle += Math.sin(unit.walkPhase) * 0.035;
  g.save();
  g.translate(handX, handY); g.rotate(angle); drawWeaponShape(g, unit.weapon, 0.9);
  g.restore();
}

function drawCarriedBodyBehind(g, unit, direction) {
  if (!unit.carriedCorpseId) return;
  const corpse = units.find(function findCarried(candidate) { return candidate.id === unit.carriedCorpseId; });
  if (!corpse) return;
  const buffer = getUnitSpriteBuffer(corpse, direction);
  if (!buffer) return;
  const scale = getUnitVisualScale(corpse), width = getUnitSpriteHeight(corpse) * 0.8, height = getUnitSpriteHeight(corpse);
  g.save();
  g.translate(unit.x - Math.cos(unit.angle) * 8, unit.y - 17);
  g.rotate(unit.angle + Math.PI * 0.5);
  g.globalAlpha = 0.86;
  g.drawImage(buffer, -width * 0.5, -height * AP_GROUND_Y, width, height);
  g.restore();
}

function drawUnit(unit) {
  if (unit.carriedById) return;
  if (unit.state !== 'active') { drawDownedUnit(unit); return; }
  const direction = getSpriteDirection(unit);
  const buffer = getUnitSpriteBuffer(unit, direction);
  if (!buffer) { drawLegacyUnit(unit); return; }
  const g = ctx, scale = getUnitVisualScale(unit), height = getUnitSpriteHeight(unit), width = height * 0.8;
  if (unit.faction === 'player') {
    g.save(); g.translate(unit.x, unit.y - height * 0.42); g.scale(1, 1.28);
    const halo = g.createRadialGradient(0, 0, 2, 0, 0, 34 * scale);
    halo.addColorStop(0, 'rgba(156, 199, 214, 0.15)'); halo.addColorStop(0.52, 'rgba(112, 153, 168, 0.065)'); halo.addColorStop(1, 'rgba(90, 128, 142, 0)');
    g.fillStyle = halo; g.beginPath(); g.arc(0, 0, 34 * scale, 0, Math.PI * 2); g.fill(); g.restore();
  }
  drawSoftGroundShadow(g, unit.x + 2.5, unit.y + 1.5, 25 * scale, 8.2 * scale, 0.62);
  drawCarriedBodyBehind(g, unit, direction);
  const moving = unit.moving, walk = moving ? Math.sin(unit.walkPhase) : 0;
  const bob = moving ? -Math.abs(Math.sin(unit.walkPhase)) * 1.45 : Math.sin(view.realTime * 1.75 + unit.paletteSeed) * 0.32;
  const sway = moving ? walk * 0.022 : Math.sin(view.realTime * 1.15 + unit.paletteSeed) * 0.008;
  const attackArc = unit.attackAnim > 0 ? Math.sin((1 - unit.attackAnim) * Math.PI) : 0;
  const lunge = attackArc * 4.4;
  g.save();
  g.translate(unit.x + Math.cos(unit.angle) * lunge, unit.y + Math.sin(unit.angle) * lunge);
  g.rotate(sway);
  if (direction.flip) g.scale(-1, 1);
  g.translate(0, bob);
  g.drawImage(buffer, -width * 0.5, -height * AP_GROUND_Y, width, height);
  drawUnitWeaponNew(g, unit, direction.frame, width, height, attackArc);
  if (unit.hitFlash > 0) {
    const torso = frameJoint(direction.frame, 'torso', 0);
    const tx = (torso.x / AP_FRAME_W - 0.5) * width, ty = (torso.y / AP_FRAME_H - AP_GROUND_Y) * height;
    const flash = g.createRadialGradient(tx, ty, 2, tx, ty, 26 * scale);
    flash.addColorStop(0, 'rgba(172, 60, 46, ' + (unit.hitFlash * 0.42).toFixed(2) + ')');
    flash.addColorStop(1, 'rgba(172, 60, 46, 0)');
    g.fillStyle = flash; g.beginPath(); g.arc(tx, ty, 26 * scale, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

function drawDownedUnit(unit) {
  const direction = getSpriteDirection(unit);
  const buffer = getUnitSpriteBuffer(unit, direction);
  if (!buffer) { drawLegacyDownedUnit(unit); return; }
  const g = ctx, scale = getUnitVisualScale(unit), height = getUnitSpriteHeight(unit), width = height * 0.8;
  const centerX = unit.x + Math.cos(unit.angle) * height * 0.32, centerY = unit.y + Math.sin(unit.angle) * height * 0.32;
  drawSoftGroundShadow(g, centerX + 1.5, centerY + 2, height * 0.4, height * 0.18, 0.56);
  g.save();
  g.translate(unit.x, unit.y);
  g.rotate(unit.angle + Math.PI * 0.5);
  g.globalAlpha = unit.state === 'dead' ? 0.88 : 0.94;
  g.drawImage(buffer, -width * 0.5, -height * AP_GROUND_Y, width, height);
  g.restore();
}

function getOrderDestination(unit) {
  const order = unit.order;
  if (!order) return null;
  if (order.type === 'move') return { x: order.x, y: order.y, hostile: false, kind: 'move' };
  if (order.type === 'attack') { const target = units.find(function find(id) { return id.id === order.targetId; }); return target ? { x: target.x, y: target.y, hostile: true, kind: 'attack' } : null; }
  if (order.type === 'loot') { const source = order.targetKind === 'unit' ? units.find(function find(id) { return id.id === order.targetId; }) : containers.find(function find(id) { return id.id === order.targetId; }); return source ? { x: source.x, y: source.y, hostile: false, kind: 'loot' } : null; }
  if (order.type === 'rescue') { const target = units.find(function find(id) { return id.id === order.targetId; }); return target ? { x: target.x, y: target.y, hostile: false, kind: 'rescue' } : null; }
  return null;
}

function drawOrderIndicators() {
  const g = ctx;
  const selected = units.filter(function activeSelected(unit) { return selection.indexOf(unit.id) !== -1 && unit.state === 'active'; });
  if (!selected.length) return;
  g.save(); g.lineWidth = 1.25; g.setLineDash([4, 7]);
  selected.forEach(function line(unit) {
    const destination = getOrderDestination(unit);
    if (!destination) return;
    if (destination.kind === 'move' && unit.order && unit.order.moveId) {
      const first = selected.find(function same(other) { return other.order && other.order.type === 'move' && other.order.moveId === unit.order.moveId; });
      if (first !== unit) return;
    }
    if (['attack', 'loot', 'rescue'].indexOf(destination.kind) !== -1) {
      const first = selected.find(function same(other) { return other.order && other.order.type === destination.kind && other.order.targetId === unit.order.targetId; });
      if (first !== unit) return;
    }
    g.strokeStyle = destination.hostile ? 'rgba(158, 65, 52, 0.36)' : 'rgba(191, 151, 83, 0.3)';
    g.beginPath(); g.moveTo(unit.x, unit.y); g.lineTo(destination.x, destination.y); g.stroke();
    g.setLineDash([]); g.strokeStyle = destination.hostile ? 'rgba(180, 81, 66, 0.68)' : 'rgba(205, 163, 92, 0.63)'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(destination.x, destination.y, destination.hostile ? 21 : 12, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(destination.x - 5, destination.y - 5); g.lineTo(destination.x + 5, destination.y + 5); g.moveTo(destination.x + 5, destination.y - 5); g.lineTo(destination.x - 5, destination.y + 5); g.stroke();
    g.setLineDash([4, 7]); g.lineWidth = 1.25;
  });
  g.restore();
}

function drawUnitBar(unit, scale, labeled) {
  const g = ctx, width = 58, x = -width * 0.5, y = 0;
  const torsoRatio = clamp(unit.parts.torso.hp / unit.parts.torso.max, 0, 1), headRatio = clamp(unit.parts.head.hp / unit.parts.head.max, 0, 1), body = torsoRatio * 0.6 + headRatio * 0.4, blood = clamp(unit.blood / 100, 0, 1);
  g.save();
  applyScreenSpaceAtWorld(g, unit.x, unit.y - getUnitSpriteHeight(unit) - (labeled ? 14 : 4));
  g.fillStyle = 'rgba(2, 3, 4, 0.9)'; g.fillRect(x - 3, y - 3, width + 6, 12);
  g.fillStyle = 'rgba(0, 0, 0, 0.82)'; g.fillRect(x, y, width, 3.5); g.fillRect(x, y + 5, width, 2.5);
  g.fillStyle = body > 0.5 ? (unit.faction === 'player' ? '#e0e4df' : '#c3aaa0') : body > 0.25 ? '#c8b792' : '#b74f45'; g.fillRect(x, y, width * body, 3.5);
  g.fillStyle = blood > 0.35 ? '#9d453d' : '#bd5850'; g.fillRect(x, y + 5, width * blood, 2.5);
  if (unit.carriedCorpseId) { g.fillStyle = '#b8a379'; g.fillRect(x + width + 4, y, 3, 6); g.fillRect(x + width + 8, y + 1, 2.5, 5); }
  if (labeled) {
    g.font = '700 14px "Consolas", "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; g.lineWidth = 4.5; g.strokeStyle = 'rgba(1, 2, 3, 0.95)';
    const squadState = unit.squadId ? S.squads[unit.squadId] : null;
    g.fillStyle = unit.faction === 'player' ? '#f7f3e8' : squadState && squadState.parleyUntil > S.simTime ? '#c8dbd4' : '#edb8aa'; const name = t(unit.nameKey); g.strokeText(name, 0, y - 8); g.fillText(name, 0, y - 8);
  }
  g.restore();
}

function getUnitVisualScale(unit) {
  const roleScale = unit.role === 'brute' ? 1.12 : unit.role === 'leader' ? 1.075 : unit.role === 'drifter' ? 1.04 : unit.role === 'scout' ? 0.965 : 1.02;
  return roleScale * (1 + clamp((0.86 - S.camera.zoom) * 0.22, 0, 0.08));
}

function drawUnitOverlays() {
  const g = ctx, targetAttackIds = {};
  units.forEach(function mark(unit) { if (selection.indexOf(unit.id) !== -1 && unit.state === 'active' && unit.order && unit.order.type === 'attack') targetAttackIds[unit.order.targetId] = true; });
  units.forEach(function overlay(unit) {
    const isSelected = selection.indexOf(unit.id) !== -1;
    const isHovered = S.hovered && S.hovered.kind === 'unit' && S.hovered.id === unit.id;
    const isFocus = S.focusTarget && S.focusTarget.kind === 'unit' && S.focusTarget.id === unit.id;
    const isAttackTarget = !!targetAttackIds[unit.id], scale = getUnitVisualScale(unit);
    if (unit.state === 'active') {
      if (isAttackTarget || (isFocus && unit.faction === 'bandits')) {
        g.save(); g.strokeStyle = isAttackTarget ? 'rgba(184, 77, 62, 0.92)' : 'rgba(164, 98, 76, 0.62)'; g.lineWidth = isAttackTarget ? 1.6 : 1.15; g.setLineDash([4, 3]); g.beginPath(); g.ellipse(unit.x, unit.y + 1, 27 * scale, 9.5 * scale, 0, 0, Math.PI * 2); g.stroke(); g.restore();
      }
      const damaged = getAverageBodyCondition(unit) < 0.98 || unit.blood < 99 || getTotalBleed(unit) > 0.02;
      // Полоски видны у всех бойцов, а имена раскрываются при выборе, наведении или дальнем плане.
      drawUnitBar(unit, scale, isSelected || isHovered || isFocus || isAttackTarget || damaged || S.camera.zoom < 0.74);
      if (unit.faction === 'bandits' && S.squads[unit.squadId] && S.squads[unit.squadId].brokenUntil > S.simTime) {
        const routeY = unit.y - getUnitSpriteHeight(unit) - 24;
        g.save(); applyScreenSpaceAtWorld(g, unit.x, routeY); g.font = '700 12px "Courier New", monospace'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = 'rgba(9, 7, 6, 0.92)'; g.fillStyle = '#e0b56f'; const routeLabel = t('status.routing'); g.strokeText(routeLabel, 0, 0); g.fillText(routeLabel, 0, 0); g.restore();
      }
    } else {
      if (unit.carriedById) return;
      if (unit.faction === 'player' || isHovered || isFocus || (S.activeLoot && S.activeLoot.kind === 'unit' && S.activeLoot.id === unit.id)) {
        const label = unit.state === 'dead' ? t('status.dead').toUpperCase() : t('status.coma').toUpperCase() + ' ' + Math.max(0, Math.ceil(unit.comaTimer)) + 's';
        g.save(); applyScreenSpaceAtWorld(g, unit.x, unit.y - 30); g.font = '700 13px "Courier New", monospace'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = 'rgba(10, 8, 6, 0.9)'; g.fillStyle = unit.state === 'dead' ? 'rgba(204, 127, 110, 0.96)' : 'rgba(228, 177, 109, 0.98)'; g.strokeText(label, 0, 0); g.fillText(label, 0, 0); g.restore();
      }
    }
  });
}

function drawParticles() {
  const g = ctx;
  particles.forEach(function particle(p) {
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    if (p.type === 'dust') { g.globalAlpha = alpha * 0.72; g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, p.size * (1.4 - alpha * 0.4), 0, Math.PI * 2); g.fill(); }
    else if (p.type === 'spark') { g.globalAlpha = alpha; g.strokeStyle = p.color; g.lineWidth = p.size; g.lineCap = 'round'; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); g.stroke(); }
    else { g.globalAlpha = Math.min(1, alpha * 1.25); g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, p.size * (0.7 + alpha * 0.4), 0, Math.PI * 2); g.fill(); }
  });
  g.globalAlpha = 1;
}

function floaterText(floater) {
  return floater.key && floater.key.charAt(0) === '@' ? floater.key.slice(1) : t(floater.key, floater.vars);
}

function drawFloaters() {
  const g = ctx;
  g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  floaters.forEach(function floater(f) {
    const alpha = clamp(f.life / 0.32, 0, 1);
    g.save(); g.globalAlpha = alpha; applyScreenSpaceAtWorld(g, f.x, f.y); g.font = '700 ' + Math.max(13, f.size + 4) + 'px "Courier New", monospace'; g.lineWidth = 4; g.strokeStyle = 'rgba(10, 8, 6, 0.92)'; g.fillStyle = f.color;
    const text = floaterText(f); g.strokeText(text, 0, 0); g.fillText(text, 0, 0); g.restore();
  });
  g.restore();
}

function initializeGrain() {
  const tile = document.createElement('canvas'); tile.width = 180; tile.height = 180;
  const tileCtx = tile.getContext('2d'), image = tileCtx.createImageData(180, 180), local = mulberry32(0x9a11c0de);
  for (let i = 0; i < image.data.length; i += 4) {
    const bright = local() > 0.5, value = bright ? 225 : 5;
    image.data[i] = value; image.data[i + 1] = value - 7; image.data[i + 2] = value - 16; image.data[i + 3] = Math.floor(local() * 42);
  }
  tileCtx.putImageData(image, 0, 0);
  grainPattern = ctx.createPattern(tile, 'repeat');
}

function drawScreenEffects() {
  const g = ctx;
  g.save();
  const wind = 12 + Math.sin(view.realTime * 0.23) * 5;
  S.dustMotes.forEach(function mote(m) {
    let nx = (m.x + view.realTime * 0.0075 * m.speed) % 1; if (nx < 0) nx += 1;
    const x = nx * (view.w + 80) - 40, wave = Math.sin(view.realTime * 0.7 + m.phase) * 0.014;
    let ny = m.y + wave - view.realTime * 0.0009 * m.speed; ny = ((ny % 1) + 1) % 1;
    const y = ny * view.h, blink = 0.72 + Math.sin(view.realTime * 1.3 + m.phase) * 0.28;
    g.globalAlpha = m.alpha * blink; g.strokeStyle = '#abb0ad'; g.lineWidth = Math.max(0.6, m.size * 0.55); g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + wind * (0.45 + m.speed * 0.55), y - 2.5 * m.speed); g.stroke();
    if (m.size > 1.45) { g.fillStyle = '#b7bbb5'; g.beginPath(); g.arc(x, y, m.size * 0.48, 0, Math.PI * 2); g.fill(); }
  });
  g.restore();
  g.save();
  const vignette = g.createRadialGradient(view.w * 0.5, view.h * 0.48, Math.min(view.w, view.h) * 0.2, view.w * 0.5, view.h * 0.48, Math.max(view.w, view.h) * 0.72);
  vignette.addColorStop(0, 'rgba(3, 5, 6, 0)'); vignette.addColorStop(0.58, 'rgba(3, 5, 6, 0.14)'); vignette.addColorStop(0.86, 'rgba(2, 4, 5, 0.48)'); vignette.addColorStop(1, 'rgba(1, 2, 3, 0.74)');
  g.fillStyle = vignette; g.fillRect(0, 0, view.w, view.h);
  g.restore();
  if (grainPattern) {
    g.save(); const tick = Math.floor(view.realTime * 11), ox = (tick * 37) % 180, oy = (tick * 71) % 180; g.translate(-ox, -oy); g.globalAlpha = 0.32; g.fillStyle = grainPattern; g.fillRect(ox, oy, view.w, view.h); g.restore();
  }
}

function drawSelectionBox() {
  if (!pointer.selecting) return;
  const g = ctx, x = Math.min(pointer.box.x0, pointer.box.x1), y = Math.min(pointer.box.y0, pointer.box.y1), w = Math.abs(pointer.box.x1 - pointer.box.x0), h = Math.abs(pointer.box.y1 - pointer.box.y0);
  g.save(); g.fillStyle = 'rgba(177, 187, 185, 0.075)'; g.strokeStyle = 'rgba(202, 211, 208, 0.84)'; g.lineWidth = 1; g.setLineDash([5, 4]); g.fillRect(x, y, w, h); g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h)); g.setLineDash([]);
  g.fillStyle = 'rgba(221, 226, 222, 0.86)'; const c = 8; g.fillRect(x - 1, y - 1, c, 2); g.fillRect(x - 1, y - 1, 2, c); g.fillRect(x + w - c + 1, y + h - 1, c, 2); g.fillRect(x + w - 1, y + h - c + 1, 2, c); g.restore();
}

function drawWorldLabels(left, top, right, bottom) {
  const g = ctx;
  g.save(); g.fillStyle = 'rgba(207, 214, 211, 0.09)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  zones.forEach(function label(zone) {
    if (zone.x < left - 500 || zone.x > right + 500 || zone.y < top - 100 || zone.y > bottom + 100) return;
    g.save(); g.translate(zone.x, zone.y); g.rotate(zone.angle); g.font = '700 ' + zone.size + 'px "Arial Narrow", sans-serif'; if ('letterSpacing' in g) g.letterSpacing = '8px'; g.fillText(t(zone.key), 0, 0); g.restore();
  });
  g.restore();
}

function inView(item, margin, radius) {
  return item.x + radius + margin >= S.viewLeft && item.x - radius - margin <= S.viewRight && item.y + radius + margin >= S.viewTop && item.y - radius - margin <= S.viewBottom;
}

export function renderWorld() {
  const g = ctx;
  g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  g.clearRect(0, 0, view.w, view.h);
  g.fillStyle = '#090a0a'; g.fillRect(0, 0, view.w, view.h);
  g.save(); g.translate(view.w * 0.5, view.h * 0.5); g.scale(camera.zoom, camera.zoom); g.rotate(CAMERA_YAW); g.scale(1, CAMERA_PITCH); g.translate(-camera.x, -camera.y);
  const corners = [screenToWorld(0, 0), screenToWorld(view.w, 0), screenToWorld(0, view.h), screenToWorld(view.w, view.h)];
  const rawLeft = Math.min.apply(null, corners.map(function p(point) { return point.x; })), rawRight = Math.max.apply(null, corners.map(function p(point) { return point.x; }));
  const rawTop = Math.min.apply(null, corners.map(function p(point) { return point.y; })), rawBottom = Math.max.apply(null, corners.map(function p(point) { return point.y; }));
  const left = Math.max(0, rawLeft - 10), top = Math.max(0, rawTop - 10), right = Math.min(WORLD.w, rawRight + 10), bottom = Math.min(WORLD.h, rawBottom + 10);
  S.viewLeft = rawLeft; S.viewRight = rawRight; S.viewTop = rawTop; S.viewBottom = rawBottom;
  if (S.terrain.canvas && right > left && bottom > top) {
    const scale = S.terrain.scale;
    g.imageSmoothingEnabled = true;
    g.drawImage(S.terrain.canvas, left * scale, top * scale, (right - left) * scale, (bottom - top) * scale, left, top, right - left, bottom - top);
  }
  drawWorldLabels(left, top, right, bottom);
  drawOrderIndicators();

  const drawables = [];
  let visibleObstacles = 0, visibleContainers = 0, visibleUnits = 0, visibleCamps = 0, visibleLimbs = 0;
  obstacles.forEach(function addObstacleDrawable(obstacle) { if (inView(obstacle, 35, obstacle.r)) { drawables.push({ y: obstacle.y, kind: 'obstacle', item: obstacle }); visibleObstacles += 1; } });
  containers.forEach(function addContainerDrawable(container) { if (inView(container, 25, container.r)) { drawables.push({ y: container.y, kind: 'container', item: container }); visibleContainers += 1; } });
  limbs.forEach(function addLimbDrawable(limb) { if (inView(limb, 30, 24)) { drawables.push({ y: limb.y + 1, kind: 'limb', item: limb }); visibleLimbs += 1; } });
  camps.forEach(function addCampDrawable(camp) { if (inView(camp, 30, 125)) { drawables.push({ y: camp.y - 8, kind: 'camp', item: camp }); visibleCamps += 1; } });
  units.forEach(function addUnitDrawable(unit) { if (!unit.carriedById && inView(unit, 26, 94)) { drawables.push({ y: unit.y, kind: 'unit', item: unit }); visibleUnits += 1; } });
  Object.assign(S.renderStats, { visibleObstacles: visibleObstacles, visibleContainers: visibleContainers, visibleUnits: visibleUnits, visibleCamps: visibleCamps, visibleLimbs: visibleLimbs, drawnTerrainWidth: Math.round(right - left), drawnTerrainHeight: Math.round(bottom - top) });
  drawables.sort(function sortDepth(a, b) { return a.y - b.y; });
  drawables.forEach(function drawEntry(entry) {
    if (entry.kind === 'obstacle') drawObstacle(entry.item);
    else if (entry.kind === 'container') drawContainer(entry.item);
    else if (entry.kind === 'limb') drawSeveredLimbObject(entry.item);
    else if (entry.kind === 'unit') drawUnit(entry.item);
    else drawCamp(entry.item);
  });
  // Лёгкое затемнение остаётся только у краёв кадра: одежда и лица сохраняют цвет.
  g.save();
  g.fillStyle = 'rgba(2, 4, 5, 0.055)';
  g.fillRect(left - 40, top - 40, right - left + 80, bottom - top + 80);
  g.restore();
  drawParticles(); drawFloaters(); drawUnitOverlays();
  g.restore();
  drawScreenEffects(); drawSelectionBox();
}

export function drawMinimap() {
  if (!mapCtx) return;
  const g = mapCtx, w = 226, h = 146, sx = w / WORLD.w, sy = h / WORLD.h;
  g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, w, h);
  const base = g.createLinearGradient(0, 0, w, h); base.addColorStop(0, '#242626'); base.addColorStop(0.55, '#171919'); base.addColorStop(1, '#0c0e0e');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(2, 3, 4, 0.34)';
  obstacles.forEach(function dot(obstacle) { const size = Math.max(1.1, obstacle.r * sx * 0.48); g.beginPath(); g.arc(obstacle.x * sx, obstacle.y * sy, size, 0, Math.PI * 2); g.fill(); });
  camps.forEach(function camp(campItem) { g.fillStyle = 'rgba(112, 78, 72, 0.45)'; g.beginPath(); g.arc(campItem.x * sx, campItem.y * sy, 3.2, 0, Math.PI * 2); g.fill(); });
  containers.forEach(function cache(container) { if (container.depleted) return; g.fillStyle = 'rgba(174, 178, 168, 0.68)'; g.fillRect(container.x * sx - 0.8, container.y * sy - 0.8, 1.6, 1.6); });
  units.forEach(function bandit(unit) { if (unit.faction !== 'bandits' || unit.carriedById) return; const squad = S.squads[unit.squadId], broken = squad && squad.brokenUntil > S.simTime, parley = squad && squad.parleyUntil > S.simTime; g.fillStyle = unit.state === 'active' ? (broken ? '#d0a05e' : parley ? '#a9c2bb' : '#c65346') : 'rgba(106, 55, 48, 0.52)'; g.beginPath(); g.arc(unit.x * sx, unit.y * sy, unit.state === 'active' ? 1.9 : 1.2, 0, Math.PI * 2); g.fill(); });
  units.forEach(function player(unit) {
    if (unit.faction !== 'player' || unit.carriedById) return; const x = unit.x * sx, y = unit.y * sy;
    g.fillStyle = unit.state === 'active' ? '#e5e2d8' : unit.state === 'coma' ? '#b9bbb4' : '#743a32'; g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill();
    if (selection.indexOf(unit.id) !== -1) { g.strokeStyle = '#f5f2e9'; g.lineWidth = 0.9; g.beginPath(); g.arc(x, y, 4.4, 0, Math.PI * 2); g.stroke(); }
  });
  const mapCorners = [screenToWorld(0, 0), screenToWorld(view.w, 0), screenToWorld(view.w, view.h), screenToWorld(0, view.h)];
  const viewLeft = Math.min.apply(null, mapCorners.map(function p(point) { return point.x; })), viewRight = Math.max.apply(null, mapCorners.map(function p(point) { return point.x; }));
  const viewTop = Math.min.apply(null, mapCorners.map(function p(point) { return point.y; })), viewBottom = Math.max.apply(null, mapCorners.map(function p(point) { return point.y; }));
  g.fillStyle = 'rgba(207, 214, 211, 0.05)'; g.strokeStyle = 'rgba(218, 222, 218, 0.76)'; g.lineWidth = 0.9; g.fillRect(viewLeft * sx, viewTop * sy, (viewRight - viewLeft) * sx, (viewBottom - viewTop) * sy); g.strokeRect(viewLeft * sx, viewTop * sy, (viewRight - viewLeft) * sx, (viewBottom - viewTop) * sy);
}
