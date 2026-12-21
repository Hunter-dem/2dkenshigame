// Отрисовка мира, процедурных персонажей, эффектов, мини-карты и живого превью меню.
import { S } from './state.js';
import { WORLD, PARTS, PART_INFO, ZOOM_MIN, ZOOM_MAX, THEMES } from './config.js';
import {
  clamp, lerp, rnd, mulberry32, roundedRectPath
} from './utils.js';
import { t } from './i18n.js';
import { isArmUsable, getAverageBodyCondition, getTotalBleed } from './body.js';
import { canPlaceShack } from './world.js';

const { camera, view, pointer, units, obstacles, containers, shacks, limbs, camps, zones, particles, floaters, selection } = S;

let canvas = null;
let ctx = null;
let minimap = null;
let mapCtx = null;
let grainPattern = null;

export function configureRenderer(worldCanvas, minimapCanvas) {
  canvas = worldCanvas;
  ctx = canvas.getContext('2d');
  minimap = minimapCanvas;
  mapCtx = minimap.getContext('2d');
  resizeCanvas();
  initializeGrain();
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
  const halfW = view.w / (2 * camera.zoom);
  const halfH = view.h / (2 * camera.zoom);
  if (halfW * 2 >= WORLD.w) camera.x = WORLD.w * 0.5;
  else camera.x = clamp(camera.x, halfW, WORLD.w - halfW);
  if (halfH * 2 >= WORLD.h) camera.y = WORLD.h * 0.5;
  else camera.y = clamp(camera.y, halfH, WORLD.h - halfH);
}

export function screenToWorld(screenX, screenY) {
  return { x: camera.x + (screenX - view.w * 0.5) / camera.zoom, y: camera.y + (screenY - view.h * 0.5) / camera.zoom };
}

export function worldToScreen(worldX, worldY) {
  return { x: (worldX - camera.x) * camera.zoom + view.w * 0.5, y: (worldY - camera.y) * camera.zoom + view.h * 0.5 };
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
    g.strokeStyle = '#704b35'; g.lineWidth = 2.3; g.beginPath(); g.moveTo(-2, -0.4); g.lineTo(29, -0.4); g.lineTo(33, -3.4); g.stroke();
    g.strokeStyle = 'rgba(170, 122, 76, 0.42)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(2, -1.4); g.lineTo(24, -1.4); g.stroke();
  } else if (id === 'club') {
    g.strokeStyle = '#2b211a'; g.lineWidth = 4.6; g.beginPath(); g.moveTo(-3, 0); g.lineTo(22, 0); g.stroke();
    g.fillStyle = '#4d3528'; g.beginPath(); g.moveTo(10, -2.8); g.lineTo(30, -5.6); g.quadraticCurveTo(38, 0, 30, 5.6); g.lineTo(10, 2.8); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(17, 13, 11, 0.72)'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = '#6e4a35'; g.beginPath(); g.arc(29, -3, 1.8, 0, Math.PI * 2); g.arc(32, 1.5, 2.1, 0, Math.PI * 2); g.fill();
  } else if (id === 'blade') {
    g.strokeStyle = '#261e18'; g.lineWidth = 4.2; g.beginPath(); g.moveTo(-5, 0); g.lineTo(8, 0); g.stroke();
    g.strokeStyle = '#8b6a46'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(7, -5); g.lineTo(7, 5); g.stroke();
    g.fillStyle = '#77746b'; g.beginPath(); g.moveTo(8, -2.8); g.lineTo(35, -1.2); g.lineTo(41, 1.2); g.lineTo(31, 3.1); g.lineTo(8, 2.8); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(22, 19, 17, 0.8)'; g.lineWidth = 1.1; g.stroke();
    g.strokeStyle = 'rgba(192, 181, 156, 0.48)'; g.lineWidth = 0.85; g.beginPath(); g.moveTo(11, -1.65); g.lineTo(34, -0.45); g.stroke();
    g.strokeStyle = '#6d281f'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(24, 0); g.lineTo(34, 1.1); g.stroke();
  } else if (id === 'cleaver') {
    g.strokeStyle = '#261d17'; g.lineWidth = 4.6; g.beginPath(); g.moveTo(-4, 0); g.lineTo(10, 0); g.stroke();
    g.fillStyle = '#716e67'; g.beginPath(); g.moveTo(9, -5.5); g.lineTo(34, -7.5); g.lineTo(37, 7.2); g.lineTo(31, 7.2); g.lineTo(29, 4.5); g.lineTo(9, 5.5); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(17, 14, 12, 0.82)'; g.lineWidth = 1.3; g.stroke();
    g.strokeStyle = 'rgba(188, 176, 151, 0.46)'; g.lineWidth = 1; g.beginPath(); g.moveTo(12, -4.2); g.lineTo(32, -5.8); g.stroke();
    g.fillStyle = '#5e251f'; g.beginPath(); g.ellipse(23, 0.5, 6, 3, -0.05, 0, Math.PI * 2); g.fill();
  } else if (id === 'crowbar') {
    g.strokeStyle = 'rgba(13, 11, 9, 0.8)'; g.lineWidth = 4.7; g.beginPath(); g.moveTo(-4, 0); g.lineTo(29, 0); g.quadraticCurveTo(37, 0, 36, -6); g.stroke();
    g.strokeStyle = '#784b33'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-3, -0.6); g.lineTo(28, -0.6); g.quadraticCurveTo(35, -0.4, 35, -6); g.stroke();
    g.strokeStyle = 'rgba(177, 124, 78, 0.42)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(1, -1.5); g.lineTo(24, -1.5); g.stroke();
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

function drawShackBase(shack) {
  const g = ctx;
  const p = clamp(shack.progress, 0, 1), w = 102, h = 82, halfW = w * 0.5, halfH = h * 0.5;
  g.save(); g.translate(shack.x, shack.y);
  g.fillStyle = 'rgba(7, 6, 5, ' + (0.2 + p * 0.28) + ')'; g.beginPath(); g.ellipse(10, 14, 69, 51, -0.04, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(30, 23, 17, ' + (0.22 + p * 0.2) + ')'; roundedRectPath(g, -halfW, -halfH, w, h, 5); g.fill();
  if (p > 0.12) {
    g.save(); g.globalAlpha = clamp((p - 0.1) * 1.4, 0, 0.75);
    for (let py = -halfH + 5; py < halfH - 3; py += 10) { g.fillStyle = '#3a2c20'; g.fillRect(-halfW + 4, py, w - 8, 7); g.fillStyle = 'rgba(130, 92, 52, 0.14)'; g.fillRect(-halfW + 4, py, w - 8, 1); }
    g.restore();
  }
  if (shack.built) {
    const glow = g.createRadialGradient(4, 5, 2, 4, 5, 57); glow.addColorStop(0, 'rgba(193, 129, 68, 0.22)'); glow.addColorStop(0.52, 'rgba(130, 74, 42, 0.1)'); glow.addColorStop(1, 'rgba(40, 26, 18, 0)');
    g.fillStyle = glow; g.fillRect(-halfW, -halfH, w, h);
  }
  if (p >= 0.24) { drawCorrugatedRect(g, halfW - 4, -halfH, 8, h, true, 0.95, '#5a372a'); drawCorrugatedRect(g, -halfW, -halfH, w, 8, false, 0.95, '#50362b'); }
  if (p >= 0.46) { drawCorrugatedRect(g, -halfW, halfH - 8, w, 8, false, 0.95, '#633c2c'); drawCorrugatedRect(g, -halfW, -halfH, 8, 29, true, 0.94, '#4b342b'); drawCorrugatedRect(g, -halfW, 12, 8, halfH - 12, true, 0.94, '#56372b'); }
  if (p >= 0.7) { drawCorrugatedRect(g, halfW - 12, -25, 5, 26, false, 0.85, '#6f4631'); g.fillStyle = 'rgba(10, 8, 7, 0.5)'; g.fillRect(-halfW + 2, -10, 5, 22); }
  g.strokeStyle = '#2a211a'; g.lineCap = 'square'; g.lineWidth = 5; g.strokeRect(-halfW + 2, -halfH + 2, w - 4, h - 4);
  g.strokeStyle = 'rgba(127, 89, 52, 0.5)'; g.lineWidth = 1.3; g.strokeRect(-halfW + 1, -halfH + 1, w - 2, h - 2);
  [[-halfW, -halfH], [halfW, -halfH], [-halfW, halfH], [halfW, halfH]].forEach(function post(point) { g.fillStyle = '#211a15'; g.fillRect(point[0] - 4, point[1] - 5, 8, 9); g.fillStyle = '#4d3627'; g.fillRect(point[0] - 3, point[1] - 4, 6, 6); });
  if (!shack.built && p < 0.86) {
    g.strokeStyle = 'rgba(114, 79, 48, ' + (0.78 - p * 0.35) + ')'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-halfW, halfH); g.lineTo(-halfW + 32, -halfH); g.moveTo(halfW, -halfH); g.lineTo(halfW - 28, halfH); g.stroke();
    g.strokeStyle = 'rgba(191, 144, 78, 0.42)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-halfW + 17, -halfH); g.lineTo(-halfW + 17, -halfH - 9); g.moveTo(halfW - 14, halfH); g.lineTo(halfW - 14, halfH + 8); g.stroke();
  }
  if (shack.built) { g.fillStyle = '#3e3024'; g.beginPath(); g.moveTo(-halfW - 3, -9); g.lineTo(-halfW - 16, 5); g.lineTo(-halfW - 10, 16); g.lineTo(-halfW - 2, 11); g.closePath(); g.fill(); g.strokeStyle = 'rgba(22, 16, 12, 0.55)'; g.lineWidth = 1; g.stroke(); }
  g.restore();
}

function drawShackRoof(shack) {
  const p = clamp(shack.progress, 0, 1);
  if (p < 0.63) return;
  const g = ctx, w = 112, h = 91, halfW = w * 0.5, halfH = h * 0.5, covered = clamp((p - 0.63) / 0.37, 0, 1);
  const occupied = units.some(function occupant(unit) { return unit.sheltering && unit.shelterId === shack.id; });
  g.save(); g.translate(shack.x, shack.y); g.rotate(-0.025);
  const sheets = 5, visibleSheets = shack.built ? sheets : Math.max(1, Math.ceil(covered * sheets)), sheetW = w / sheets;
  const colors = ['#51362b', '#5c3b2c', '#46342c', '#67412f', '#4b3830'];
  for (let i = 0; i < visibleSheets; i += 1) {
    const sx = -halfW + i * sheetW - (i === 0 ? 3 : 0), sw = sheetW + 3, offsetY = i % 2 ? -2 : 2;
    g.save(); g.globalAlpha = shack.built ? (occupied ? 0.7 : 0.94) : 0.92;
    drawCorrugatedRect(g, sx, -halfH + offsetY, sw, h - Math.abs(offsetY) * 1.3, false, 1, colors[i], 'rgba(21, 16, 13, 0.47)'); g.restore();
  }
  if (covered > 0.45) {
    g.save(); g.globalAlpha = shack.built ? (occupied ? 0.48 : 0.85) : 0.75; g.strokeStyle = '#281f19'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(-halfW, -halfH + 4); g.lineTo(halfW, -halfH + 4); g.moveTo(-halfW, halfH - 4); g.lineTo(halfW, halfH - 4); g.moveTo(-halfW, halfH - 4); g.lineTo(halfW, -halfH + 4); g.stroke();
    g.strokeStyle = 'rgba(128, 88, 51, 0.48)'; g.lineWidth = 1.4; g.stroke(); g.restore();
  }
  if (shack.built) {
    g.save(); g.globalAlpha = occupied ? 0.6 : 0.88;
    g.fillStyle = '#75462f'; g.beginPath(); g.moveTo(-halfW + 19, -halfH + 16); g.lineTo(-halfW + 45, -halfH + 13); g.lineTo(-halfW + 42, -halfH + 36); g.lineTo(-halfW + 16, -halfH + 32); g.closePath(); g.fill(); g.strokeStyle = 'rgba(20, 15, 12, 0.6)'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = 'rgba(180, 143, 87, 0.45)'; for (let b = 0; b < 5; b += 1) { g.beginPath(); g.arc(-halfW + 22 + b * 5, -halfH + 18 + (b % 2) * 11, 1.2, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#2b2622'; g.beginPath(); g.arc(halfW - 22, -halfH + 22, 7, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#5e4535'; g.lineWidth = 3; g.stroke(); g.fillStyle = '#171310'; g.beginPath(); g.arc(halfW - 22, -halfH + 22, 3.5, 0, Math.PI * 2); g.fill();
    g.restore();
    if (occupied) { g.save(); g.globalAlpha = 0.5; g.fillStyle = '#1b1511'; g.beginPath(); g.ellipse(-12, 7, 16, 12, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
  }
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
    g.strokeStyle = '#76563f'; g.lineWidth = 5.4; g.beginPath(); g.moveTo(-2, 0); g.lineTo(10, 1); g.stroke();
    g.fillStyle = '#76563f'; g.beginPath(); g.ellipse(13, 1, 4.2, 3.2, 0.2, 0, Math.PI * 2); g.fill();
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
      ? { cloak: '#51432e', tunic: '#74603f', pants: '#302c27', wrap: '#3a3026' }
      : { cloak: '#483d2e', tunic: '#66543a', pants: '#2c2924', wrap: '#3e3328' };
  }
  if (unit.role === 'leader') return { cloak: '#632f28', tunic: '#4e342b', pants: '#292420', wrap: '#482321' };
  if (unit.role === 'scout') return { cloak: '#3c332b', tunic: '#4b342b', pants: '#26231f', wrap: '#442825' };
  return { cloak: '#512d26', tunic: '#5b3b2f', pants: '#2c2723', wrap: '#402522' };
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
  g.strokeStyle = '#76563f'; g.lineWidth = 3.6; g.beginPath(); g.moveTo(elbowX, elbowY); g.lineTo(handX, handY); g.stroke();
  g.fillStyle = '#76563f'; g.beginPath(); g.arc(handX, handY, 2.45, 0, Math.PI * 2); g.fill();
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

function drawUnit(unit) {
  if (unit.carriedById) return;
  if (unit.state !== 'active') { drawDownedUnit(unit); return; }
  const g = ctx, colors = getUnitClothColors(unit);
  const scale = unit.role === 'brute' ? 1.13 : unit.role === 'leader' ? 1.06 : 1;
  const moving = unit.moving, walk = moving ? Math.sin(unit.walkPhase) : 0;
  const bob = moving ? Math.abs(Math.sin(unit.walkPhase)) * 0.7 : Math.sin(view.realTime * 1.8 + unit.paletteSeed) * 0.2;
  const building = unit.order && unit.order.type === 'build';
  let attackArc = 0;
  if (building) attackArc = Math.max(0, Math.sin(unit.buildingAnim));
  else if (unit.attackAnim > 0) attackArc = Math.sin((1 - unit.attackAnim) * Math.PI);
  g.save(); g.translate(unit.x, unit.y);
  g.fillStyle = 'rgba(7, 6, 5, ' + (unit.sheltering ? 0.28 : 0.47) + ')'; g.beginPath(); g.ellipse(3.3, 5.1, 13.6 * scale, 8.2 * scale, 0, 0, Math.PI * 2); g.fill();
  g.rotate(unit.angle); g.scale(scale, scale); g.translate(0, -bob);
  drawUnitLeg(g, unit, 'lleg', -1, colors, -walk * 5.6);
  drawUnitLeg(g, unit, 'rleg', 1, colors, walk * 5.6);
  const sway = Math.sin(view.realTime * 3.2 + unit.walkPhase) * 1.2 + walk * 1.4;
  g.fillStyle = colors.cloak; g.beginPath(); g.moveTo(-1, -7.4); g.lineTo(-10.5, -7.8); g.lineTo(-15.4 + sway, -4.9); g.lineTo(-13.1 + sway, -1.8); g.lineTo(-17.6 + sway, 1.4); g.lineTo(-13.2 + sway, 4.4); g.lineTo(-16 + sway, 8); g.lineTo(-7.5, 7.1); g.lineTo(-1, 7.4); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(13, 10, 8, 0.55)'; g.lineWidth = 1; g.stroke();
  g.strokeStyle = 'rgba(173, 137, 84, 0.18)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-4.5, -5.8); g.lineTo(-12.8 + sway, -2.4); g.moveTo(-4.2, 4.8); g.lineTo(-11.5 + sway, 3.7); g.stroke();
  drawUnitGear(g, unit);
  const larmUsable = isArmUsable(unit, 'larm'), rarmUsable = isArmUsable(unit, 'rarm');
  let leftHandX = 10.2, leftHandY = -5.8;
  if (rarmUsable && unit.weapon && !building && !larmUsable) { leftHandX -= 2.2; leftHandY += 1.2; }
  else if (attackArc > 0 && rarmUsable) { leftHandX = 11.8; leftHandY = -3.4; }
  drawUnitArm(g, unit, 'larm', -1, colors, leftHandX, leftHandY, rarmUsable ? attackArc : 0, false);
  const torsoGradient = g.createLinearGradient(-7, -6, 7, 6); torsoGradient.addColorStop(0, colors.tunic); torsoGradient.addColorStop(1, '#3b2d25');
  g.fillStyle = torsoGradient; g.beginPath(); g.ellipse(-0.8, 0, 8.4, 6.8, 0, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(12, 10, 8, 0.68)'; g.lineWidth = 1.2; g.stroke(); drawTorsoArmor(g, unit);
  g.fillStyle = colors.wrap; g.beginPath(); g.arc(7.7, 0, 5.25, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(12, 10, 8, 0.64)'; g.lineWidth = 1.1; g.stroke();
  g.fillStyle = '#76543c'; g.beginPath(); g.ellipse(9.25, 0, 3.45, 3.85, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = unit.faction === 'player' ? 'rgba(177, 148, 97, 0.75)' : 'rgba(170, 74, 56, 0.72)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(7.1, -3.8); g.lineTo(10.2, 3.4); g.stroke();
  // Яркая нашивка помогает отличать бродяг от налётчиков даже при малом масштабе.
  if (unit.faction === 'player') { g.fillStyle = '#b8904f'; g.beginPath(); g.arc(-4.2, -5.1, 1.8, 0, Math.PI * 2); g.fill(); }
  if (unit.role === 'leader' && unit.faction === 'bandits') { g.strokeStyle = '#7b342a'; g.lineWidth = 2.1; g.beginPath(); g.moveTo(4.4, -4.6); g.lineTo(2.6, -9.4); g.moveTo(4.2, 4.6); g.lineTo(1.6, 8.8); g.stroke(); }
  let rightHandX = 10.6 + attackArc * 6.3, rightHandY = 6.1 - attackArc * 4.2;
  if (building) { rightHandY = 5.8 - attackArc * 2.8; rightHandX = 11.4 + attackArc * 5.2; }
  const activeWeapon = building && rarmUsable ? 'crowbar' : (rarmUsable && unit.weapon ? unit.weapon : null);
  let weaponAngle = 0.08;
  if (building) weaponAngle = lerp(0.72, -0.58, attackArc);
  else if (unit.attackAnim > 0) weaponAngle = lerp(0.88, -0.92, 1 - unit.attackAnim);
  else if (moving) weaponAngle = 0.06 + Math.sin(unit.walkPhase) * 0.035;
  if (activeWeapon && rarmUsable) { g.save(); g.translate(rightHandX - (unit.attackAnim > 0 ? 2.2 * attackArc : 0), rightHandY); g.rotate(weaponAngle); drawWeaponShape(g, activeWeapon, 1.06); g.restore(); }
  drawUnitArm(g, unit, 'rarm', 1, colors, rightHandX, rightHandY, activeWeapon ? attackArc : 0, !!activeWeapon);
  if (!activeWeapon && rarmUsable) { g.fillStyle = '#6d4d38'; g.beginPath(); g.arc(rightHandX + 0.8, rightHandY, 2.15, 0, Math.PI * 2); g.fill(); if (!larmUsable) { g.beginPath(); g.arc(leftHandX + 0.8, leftHandY, 2.15, 0, Math.PI * 2); g.fill(); } }
  const headRatio = unit.parts.head.hp / unit.parts.head.max, torsoRatio = unit.parts.torso.hp / unit.parts.torso.max;
  if (headRatio < 0.7) { g.fillStyle = 'rgba(87, 26, 23, ' + clamp((0.7 - headRatio) * 1.5, 0.25, 0.72) + ')'; g.beginPath(); g.ellipse(8, 2.2, 2.6, 1.7, 0.4, 0, Math.PI * 2); g.fill(); }
  if (torsoRatio < 0.72) { g.fillStyle = 'rgba(83, 25, 22, ' + clamp((0.72 - torsoRatio) * 1.4, 0.26, 0.68) + ')'; g.beginPath(); g.ellipse(-1, 2.6, 4.2, 2.2, -0.2, 0, Math.PI * 2); g.fill(); }
  if (unit.hitFlash > 0) { g.fillStyle = 'rgba(142, 52, 40, ' + unit.hitFlash * 0.38 + ')'; g.beginPath(); g.ellipse(0, 0, 13, 10, 0, 0, Math.PI * 2); g.fill(); }
  if (unit.carriedCorpseId) drawCarriedOnBack(g, unit, colors, walk);
  g.restore();
}

function drawDownedUnit(unit) {
  const g = ctx, colors = getUnitClothColors(unit), scale = unit.role === 'brute' ? 1.12 : 1;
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

function getOrderDestination(unit) {
  const order = unit.order;
  if (!order) return null;
  if (order.type === 'move') return { x: order.x, y: order.y, hostile: false, kind: 'move' };
  if (order.type === 'attack') { const target = units.find(function find(id) { return id.id === order.targetId; }); return target ? { x: target.x, y: target.y, hostile: true, kind: 'attack' } : null; }
  if (order.type === 'loot') { const source = order.targetKind === 'unit' ? units.find(function find(id) { return id.id === order.targetId; }) : containers.find(function find(id) { return id.id === order.targetId; }); return source ? { x: source.x, y: source.y, hostile: false, kind: 'loot' } : null; }
  if (order.type === 'rescue') { const target = units.find(function find(id) { return id.id === order.targetId; }); return target ? { x: target.x, y: target.y, hostile: false, kind: 'rescue' } : null; }
  if (order.type === 'shelter' || order.type === 'build') { const shack = shacks.find(function find(id) { return id.id === order.targetId; }); return shack ? { x: shack.x, y: shack.y, hostile: false, kind: order.type } : null; }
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
    if (['attack', 'loot', 'shelter', 'rescue', 'build'].indexOf(destination.kind) !== -1) {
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

function drawBuildGhost() {
  if (!S.buildMode || !pointer.inside) return;
  const g = ctx, x = clamp(pointer.worldX, 0, WORLD.w), y = clamp(pointer.worldY, 0, WORLD.h), valid = canPlaceShack(x, y);
  g.save(); g.translate(x, y);
  g.fillStyle = valid ? 'rgba(169, 132, 73, 0.13)' : 'rgba(135, 53, 43, 0.16)'; g.strokeStyle = valid ? 'rgba(207, 166, 96, 0.74)' : 'rgba(182, 76, 62, 0.8)'; g.lineWidth = 1.7; g.setLineDash([8, 6]);
  g.beginPath(); g.arc(0, 0, 67, 0, Math.PI * 2); g.fill(); g.stroke(); g.setLineDash([]); g.rotate(-0.025); g.globalAlpha = valid ? 0.72 : 0.48;
  g.fillStyle = valid ? '#5a3a2b' : '#4c2925'; g.fillRect(-51, -41, 102, 82); g.strokeStyle = 'rgba(211, 172, 104, 0.62)'; g.lineWidth = 3; g.strokeRect(-51, -41, 102, 82);
  g.strokeStyle = 'rgba(24, 18, 14, 0.58)'; g.lineWidth = 1.2;
  for (let px = -43; px < 49; px += 14) { g.beginPath(); g.moveTo(px, -39); g.lineTo(px, 39); g.stroke(); }
  g.beginPath(); g.moveTo(-49, -39); g.lineTo(49, 39); g.moveTo(49, -39); g.lineTo(-49, 39); g.stroke();
  g.globalAlpha = 1; g.font = '700 12px "Courier New", monospace'; g.textAlign = 'center'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(10, 8, 6, 0.82)'; g.fillStyle = valid ? '#d0b176' : '#cf8d7a';
  const label = t(valid ? 'build.can' : 'build.blocked'); g.strokeText(label, 0, -80); g.fillText(label, 0, -80);
  g.restore();
}

function drawUnitBar(unit, scale, labeled) {
  const g = ctx, width = 38, x = unit.x - width * 0.5, y = unit.y - 25 * scale - (labeled ? 11 : 0);
  const torsoRatio = clamp(unit.parts.torso.hp / unit.parts.torso.max, 0, 1), headRatio = clamp(unit.parts.head.hp / unit.parts.head.max, 0, 1), body = torsoRatio * 0.6 + headRatio * 0.4, blood = clamp(unit.blood / 100, 0, 1);
  g.save(); g.fillStyle = 'rgba(9, 8, 6, 0.8)'; g.fillRect(x - 1.5, y - 1.5, width + 3, 8.5);
  g.fillStyle = 'rgba(3, 3, 2, 0.76)'; g.fillRect(x, y, width, 2.6); g.fillRect(x, y + 3.5, width, 1.9);
  g.fillStyle = body > 0.5 ? '#928c64' : body > 0.25 ? '#a67b42' : '#8a4133'; g.fillRect(x, y, width * body, 2.6);
  g.fillStyle = blood > 0.35 ? '#78302a' : '#8e4438'; g.fillRect(x, y + 3.5, width * blood, 1.9);
  if (unit.sheltering) { g.fillStyle = '#c3a568'; g.beginPath(); g.moveTo(x - 6, y + 4.5); g.lineTo(x - 10.5, y + 1); g.lineTo(x - 6, y - 2.5); g.closePath(); g.fill(); }
  if (unit.carriedCorpseId) { g.fillStyle = '#b8a379'; g.fillRect(x + width + 3, y, 2.2, 5.2); g.fillRect(x + width + 6, y + 1, 1.8, 4.2); }
  if (labeled) {
    g.font = '700 10px "Courier New", monospace'; g.textAlign = 'center'; g.lineWidth = 3.4; g.strokeStyle = 'rgba(9, 7, 6, 0.9)';
    g.fillStyle = unit.faction === 'player' ? '#e0cfa8' : '#d39b88'; const name = t(unit.nameKey); g.strokeText(name, unit.x, y - 5); g.fillText(name, unit.x, y - 5);
  }
  g.restore();
}

function drawUnitOverlays() {
  const g = ctx, targetAttackIds = {};
  units.forEach(function mark(unit) { if (selection.indexOf(unit.id) !== -1 && unit.state === 'active' && unit.order && unit.order.type === 'attack') targetAttackIds[unit.order.targetId] = true; });
  units.forEach(function overlay(unit) {
    const isSelected = selection.indexOf(unit.id) !== -1;
    const isHovered = S.hovered && S.hovered.kind === 'unit' && S.hovered.id === unit.id;
    const isFocus = S.focusTarget && S.focusTarget.kind === 'unit' && S.focusTarget.id === unit.id;
    const isAttackTarget = !!targetAttackIds[unit.id], scale = unit.role === 'brute' ? 1.13 : unit.role === 'leader' ? 1.06 : 1;
    if (unit.state === 'active') {
      const radius = 16.2 * scale;
      if (isSelected) {
        g.save(); g.translate(unit.x, unit.y); g.rotate(view.realTime * 0.16 + unit.paletteSeed); g.strokeStyle = unit.sheltering ? 'rgba(211, 170, 94, 0.88)' : 'rgba(190, 149, 83, 0.84)'; g.lineWidth = 1.6;
        for (let a = 0; a < 4; a += 1) { g.beginPath(); g.arc(0, 0, radius, a * Math.PI * 0.5 + 0.18, a * Math.PI * 0.5 + 1.2); g.stroke(); }
        g.rotate(-view.realTime * 0.16 - unit.paletteSeed); g.fillStyle = 'rgba(200, 158, 86, 0.78)'; g.beginPath(); g.moveTo(0, -radius - 5); g.lineTo(-3.2, -radius - 10); g.lineTo(3.2, -radius - 10); g.closePath(); g.fill(); g.restore();
      }
      if (isAttackTarget || (isFocus && unit.faction === 'bandits')) {
        g.save(); g.translate(unit.x, unit.y); g.strokeStyle = isAttackTarget ? 'rgba(172, 73, 59, 0.86)' : 'rgba(164, 98, 76, 0.54)'; g.lineWidth = isAttackTarget ? 1.6 : 1.15; g.setLineDash([4, 3]); g.beginPath(); g.arc(0, 0, radius + 3, 0, Math.PI * 2); g.stroke(); g.restore();
      } else if (isHovered) {
        g.save(); g.translate(unit.x, unit.y); g.strokeStyle = 'rgba(191, 173, 139, 0.55)'; g.lineWidth = 1.1; g.setLineDash([2, 3]); g.beginPath(); g.arc(0, 0, radius + 2, 0, Math.PI * 2); g.stroke(); g.restore();
      }
      const damaged = getAverageBodyCondition(unit) < 0.98 || unit.blood < 99 || getTotalBleed(unit) > 0.02;
      if (isSelected || isHovered || isFocus || isAttackTarget || damaged) drawUnitBar(unit, scale, isSelected || isHovered || isFocus);
      if (unit.faction === 'bandits' && S.squads[unit.squadId] && S.squads[unit.squadId].brokenUntil > S.simTime) {
        g.save(); g.font = '700 10px "Courier New", monospace'; g.textAlign = 'center'; g.lineWidth = 3.4; g.strokeStyle = 'rgba(9, 7, 6, 0.9)'; g.fillStyle = '#e0b56f'; const routeLabel = t('status.routing'); g.strokeText(routeLabel, unit.x, unit.y - 35); g.fillText(routeLabel, unit.x, unit.y - 35); g.restore();
      }
    } else {
      if (unit.carriedById) return;
      if (isSelected || isHovered || isFocus) {
        g.save(); g.translate(unit.x, unit.y); g.strokeStyle = unit.state === 'dead' ? 'rgba(128, 56, 48, 0.62)' : 'rgba(187, 139, 78, 0.64)'; g.lineWidth = 1.15; g.setLineDash(unit.state === 'dead' ? [2, 4] : [5, 3]); g.beginPath(); g.ellipse(0, 2, 25, 17, unit.angle * 0.35, 0, Math.PI * 2); g.stroke(); g.restore();
      }
      if (unit.faction === 'player' || isHovered || isFocus || (S.activeLoot && S.activeLoot.kind === 'unit' && S.activeLoot.id === unit.id)) {
        const label = unit.state === 'dead' ? t('status.dead').toUpperCase() : t('status.coma').toUpperCase() + ' ' + Math.max(0, Math.ceil(unit.comaTimer)) + 's';
        g.save(); g.font = '700 10px "Courier New", monospace'; g.textAlign = 'center'; g.lineWidth = 3.4; g.strokeStyle = 'rgba(10, 8, 6, 0.88)'; g.fillStyle = unit.state === 'dead' ? 'rgba(190, 113, 96, 0.92)' : 'rgba(218, 165, 97, 0.94)'; g.strokeText(label, unit.x, unit.y - 24); g.fillText(label, unit.x, unit.y - 24); g.restore();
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
    g.globalAlpha = alpha; g.font = '700 ' + f.size + 'px "Courier New", monospace'; g.lineWidth = 3.2; g.strokeStyle = 'rgba(10, 8, 6, 0.9)'; g.fillStyle = f.color;
    const text = floaterText(f); g.strokeText(text, f.x, f.y); g.fillText(text, f.x, f.y);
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
    g.globalAlpha = m.alpha * blink; g.strokeStyle = '#c5a16a'; g.lineWidth = Math.max(0.6, m.size * 0.55); g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + wind * (0.45 + m.speed * 0.55), y - 2.5 * m.speed); g.stroke();
    if (m.size > 1.45) { g.fillStyle = '#bfa06e'; g.beginPath(); g.arc(x, y, m.size * 0.48, 0, Math.PI * 2); g.fill(); }
  });
  g.restore();
  g.save();
  const vignette = g.createRadialGradient(view.w * 0.5, view.h * 0.48, Math.min(view.w, view.h) * 0.2, view.w * 0.5, view.h * 0.48, Math.max(view.w, view.h) * 0.72);
  vignette.addColorStop(0, 'rgba(8, 6, 5, 0)'); vignette.addColorStop(0.58, 'rgba(8, 6, 5, 0.12)'); vignette.addColorStop(0.86, 'rgba(7, 6, 5, 0.43)'); vignette.addColorStop(1, 'rgba(5, 4, 3, 0.68)');
  g.fillStyle = vignette; g.fillRect(0, 0, view.w, view.h);
  if (document.body.dataset.theme === 'radar') {
    g.strokeStyle = 'rgba(164, 204, 137, 0.055)'; g.lineWidth = 1;
    for (let x = (view.w * 0.5 - camera.x * camera.zoom) % 52; x < view.w; x += 52) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, view.h); g.stroke(); }
    for (let y = (view.h * 0.5 - camera.y * camera.zoom) % 52; y < view.h; y += 52) { g.beginPath(); g.moveTo(0, y); g.lineTo(view.w, y); g.stroke(); }
  }
  g.restore();
  if (grainPattern && document.body.dataset.theme !== 'ash') {
    g.save(); const tick = Math.floor(view.realTime * 11), ox = (tick * 37) % 180, oy = (tick * 71) % 180; g.translate(-ox, -oy); g.globalAlpha = 0.32; g.fillStyle = grainPattern; g.fillRect(ox, oy, view.w, view.h); g.restore();
  }
}

function drawSelectionBox() {
  if (!pointer.selecting) return;
  const g = ctx, x = Math.min(pointer.box.x0, pointer.box.x1), y = Math.min(pointer.box.y0, pointer.box.y1), w = Math.abs(pointer.box.x1 - pointer.box.x0), h = Math.abs(pointer.box.y1 - pointer.box.y0);
  g.save(); g.fillStyle = 'rgba(175, 138, 77, 0.075)'; g.strokeStyle = 'rgba(210, 169, 99, 0.83)'; g.lineWidth = 1; g.setLineDash([5, 4]); g.fillRect(x, y, w, h); g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h)); g.setLineDash([]);
  g.fillStyle = 'rgba(210, 169, 99, 0.85)'; const c = 8; g.fillRect(x - 1, y - 1, c, 2); g.fillRect(x - 1, y - 1, 2, c); g.fillRect(x + w - c + 1, y + h - 1, c, 2); g.fillRect(x + w - 1, y + h - c + 1, 2, c); g.restore();
}

function drawWorldLabels(left, top, right, bottom) {
  const g = ctx;
  g.save(); g.fillStyle = document.body.dataset.theme === 'radar' ? 'rgba(178, 212, 156, 0.105)' : 'rgba(218, 195, 150, 0.09)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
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
  g.fillStyle = '#1c1712'; g.fillRect(0, 0, view.w, view.h);
  g.save(); g.translate(view.w * 0.5, view.h * 0.5); g.scale(camera.zoom, camera.zoom); g.translate(-camera.x, -camera.y);
  const halfW = view.w / (2 * camera.zoom), halfH = view.h / (2 * camera.zoom);
  const left = Math.max(0, camera.x - halfW - 8), top = Math.max(0, camera.y - halfH - 8), right = Math.min(WORLD.w, camera.x + halfW + 8), bottom = Math.min(WORLD.h, camera.y + halfH + 8);
  S.viewLeft = camera.x - halfW; S.viewRight = camera.x + halfW; S.viewTop = camera.y - halfH; S.viewBottom = camera.y + halfH;
  if (S.terrain.canvas && right > left && bottom > top) {
    const scale = S.terrain.scale;
    g.imageSmoothingEnabled = true;
    g.drawImage(S.terrain.canvas, left * scale, top * scale, (right - left) * scale, (bottom - top) * scale, left, top, right - left, bottom - top);
  }
  drawWorldLabels(left, top, right, bottom);
  drawOrderIndicators();
  drawBuildGhost();

  const drawables = [];
  let visibleObstacles = 0, visibleContainers = 0, visibleUnits = 0, visibleCamps = 0, visibleShacks = 0, visibleLimbs = 0;
  obstacles.forEach(function addObstacleDrawable(obstacle) { if (inView(obstacle, 35, obstacle.r)) { drawables.push({ y: obstacle.y, kind: 'obstacle', item: obstacle }); visibleObstacles += 1; } });
  containers.forEach(function addContainerDrawable(container) { if (inView(container, 25, container.r)) { drawables.push({ y: container.y, kind: 'container', item: container }); visibleContainers += 1; } });
  limbs.forEach(function addLimbDrawable(limb) { if (inView(limb, 30, 24)) { drawables.push({ y: limb.y + 1, kind: 'limb', item: limb }); visibleLimbs += 1; } });
  shacks.forEach(function addShackDrawable(shack) { if (inView(shack, 30, 75)) { drawables.push({ y: shack.y - 4, kind: 'shack', item: shack }); visibleShacks += 1; } });
  camps.forEach(function addCampDrawable(camp) { if (inView(camp, 30, 125)) { drawables.push({ y: camp.y - 8, kind: 'camp', item: camp }); visibleCamps += 1; } });
  units.forEach(function addUnitDrawable(unit) { if (!unit.carriedById && inView(unit, 15, 24)) { drawables.push({ y: unit.y, kind: 'unit', item: unit }); visibleUnits += 1; } });
  Object.assign(S.renderStats, { visibleObstacles: visibleObstacles, visibleContainers: visibleContainers, visibleUnits: visibleUnits, visibleCamps: visibleCamps, visibleShacks: visibleShacks, visibleLimbs: visibleLimbs, drawnTerrainWidth: Math.round(right - left), drawnTerrainHeight: Math.round(bottom - top) });
  drawables.sort(function sortDepth(a, b) { return a.y - b.y; });
  drawables.forEach(function drawEntry(entry) {
    if (entry.kind === 'obstacle') drawObstacle(entry.item);
    else if (entry.kind === 'container') drawContainer(entry.item);
    else if (entry.kind === 'limb') drawSeveredLimbObject(entry.item);
    else if (entry.kind === 'unit') drawUnit(entry.item);
    else if (entry.kind === 'camp') drawCamp(entry.item);
    else drawShackBase(entry.item);
  });
  shacks.forEach(function roof(shack) { if (inView(shack, 30, 75)) drawShackRoof(shack); });
  drawParticles(); drawFloaters(); drawUnitOverlays();
  g.restore();
  drawScreenEffects(); drawSelectionBox();
}

export function drawMinimap() {
  if (!mapCtx) return;
  const g = mapCtx, w = 226, h = 146, sx = w / WORLD.w, sy = h / WORLD.h;
  g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, w, h);
  const base = g.createLinearGradient(0, 0, w, h); base.addColorStop(0, document.body.dataset.theme === 'radar' ? '#253126' : '#433326'); base.addColorStop(0.55, document.body.dataset.theme === 'radar' ? '#18231b' : '#30251d'); base.addColorStop(1, '#1d1814');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  if (document.body.dataset.theme === 'radar') { g.strokeStyle = 'rgba(170, 204, 144, 0.12)'; g.lineWidth = 0.6; for (let x = 0; x <= w; x += 22.6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += 18.25) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } }
  g.fillStyle = 'rgba(24, 18, 14, 0.24)';
  obstacles.forEach(function dot(obstacle) { const size = Math.max(1.1, obstacle.r * sx * 0.48); g.beginPath(); g.arc(obstacle.x * sx, obstacle.y * sy, size, 0, Math.PI * 2); g.fill(); });
  camps.forEach(function camp(campItem) { g.fillStyle = 'rgba(104, 59, 43, 0.45)'; g.beginPath(); g.arc(campItem.x * sx, campItem.y * sy, 3.2, 0, Math.PI * 2); g.fill(); });
  containers.forEach(function cache(container) { if (container.depleted) return; g.fillStyle = 'rgba(166, 146, 112, 0.68)'; g.fillRect(container.x * sx - 0.8, container.y * sy - 0.8, 1.6, 1.6); });
  shacks.forEach(function marker(shack) { g.fillStyle = shack.built ? '#bd8952' : 'rgba(188, 139, 79, 0.68)'; g.fillRect(shack.x * sx - 2.8, shack.y * sy - 2.3, 5.6, 4.6); g.strokeStyle = 'rgba(19, 14, 11, 0.8)'; g.lineWidth = 0.7; g.strokeRect(shack.x * sx - 2.8, shack.y * sy - 2.3, 5.6, 4.6); });
  units.forEach(function bandit(unit) { if (unit.faction !== 'bandits' || unit.carriedById) return; const broken = S.squads[unit.squadId] && S.squads[unit.squadId].brokenUntil > S.simTime; g.fillStyle = unit.state === 'active' ? (broken ? '#d0a05e' : '#c65346') : 'rgba(106, 55, 48, 0.52)'; g.beginPath(); g.arc(unit.x * sx, unit.y * sy, unit.state === 'active' ? 1.9 : 1.2, 0, Math.PI * 2); g.fill(); });
  units.forEach(function player(unit) {
    if (unit.faction !== 'player' || unit.carriedById) return; const x = unit.x * sx, y = unit.y * sy;
    g.fillStyle = unit.state === 'active' ? '#e0b568' : unit.state === 'coma' ? '#c5894b' : '#743a32'; g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill();
    if (selection.indexOf(unit.id) !== -1) { g.strokeStyle = '#f0d49a'; g.lineWidth = 0.9; g.beginPath(); g.arc(x, y, 4.4, 0, Math.PI * 2); g.stroke(); }
  });
  const viewLeft = camera.x - view.w / (2 * camera.zoom), viewTop = camera.y - view.h / (2 * camera.zoom), viewW = view.w / camera.zoom, viewH = view.h / camera.zoom;
  g.fillStyle = 'rgba(216, 188, 133, 0.05)'; g.strokeStyle = document.body.dataset.theme === 'radar' ? 'rgba(181, 220, 151, 0.8)' : 'rgba(216, 183, 122, 0.72)'; g.lineWidth = 0.9; g.fillRect(viewLeft * sx, viewTop * sy, viewW * sx, viewH * sy); g.strokeRect(viewLeft * sx, viewTop * sy, viewW * sx, viewH * sy);
}

function previewPalette(theme) {
  if (theme === 'radar') return { skyTop: '#09110d', skyMid: '#18281e', horizon: '#758b62', sun: '#b5cf96', far: '#1c2b21', mid: '#152219', ground: '#0d1510', black: '#050907', rim: '#b8d294', dust: '182, 207, 154', road: '#26372a' };
  if (theme === 'ash') return { skyTop: '#171310', skyMid: '#35291f', horizon: '#8a6948', sun: '#caa16b', far: '#2a211a', mid: '#211914', ground: '#17120f', black: '#090705', rim: '#d0a66e', dust: '190, 151, 101', road: '#31251d' };
  return { skyTop: '#100e0c', skyMid: '#3e261c', horizon: '#9b5b30', sun: '#d09550', far: '#2a1d18', mid: '#201712', ground: '#16120f', black: '#080706', rim: '#d59e59', dust: '194, 145, 86', road: '#30231b' };
}

function preparePreviewCanvas(target, width, height) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelW = Math.max(1, Math.round(width * dpr));
  const pixelH = Math.max(1, Math.round(height * dpr));
  if (target.width !== pixelW || target.height !== pixelH) { target.width = pixelW; target.height = pixelH; }
  const g = target.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, width, height);
  return g;
}

function drawDuneLayer(g, w, h, baseY, amplitude, color, offset, seed) {
  const local = mulberry32(seed);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(-80, h);
  g.lineTo(-80, baseY);
  for (let x = -80; x <= w + 100; x += 34) {
    const y = baseY + Math.sin((x + offset) * 0.0062 + seed) * amplitude + Math.sin((x + offset) * 0.014 + local() * 2) * amplitude * 0.28;
    g.lineTo(x, y);
  }
  g.lineTo(w + 100, h);
  g.closePath();
  g.fill();
}

function drawRuinedSkyline(g, w, h, horizon, pal, time) {
  g.save();
  g.fillStyle = pal.far;
  const base = horizon + 6;
  const sway = Math.sin(time * 0.11) * 12;
  // Дальние руины и наклонённая радиовышка.
  const towers = [[0.4, 64, 23, 78], [0.46, 42, 17, 110], [0.53, 86, 27, 58], [0.79, 52, 22, 96], [0.86, 104, 31, 68]];
  towers.forEach(function tower(entry, index) {
    const x = w * entry[0] + sway * (0.3 + index * 0.08), tw = entry[2], th = entry[3];
    g.fillRect(x, base - th, tw, th);
    g.beginPath(); g.moveTo(x, base - th); g.lineTo(x + tw * 0.25, base - th - 10); g.lineTo(x + tw * 0.52, base - th + 3); g.lineTo(x + tw * 0.78, base - th - 7); g.lineTo(x + tw, base - th + 2); g.lineTo(x + tw, base - th + 14); g.lineTo(x, base); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x + tw * 0.25, base - th + 18, tw * 0.5, 3); g.fillRect(x + tw * 0.22, base - th * 0.52, tw * 0.56, 4); g.fillStyle = pal.far;
  });
  const mastX = w * 0.62 + sway * 0.5, mastBase = base - 6;
  g.strokeStyle = pal.far; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(mastX, mastBase); g.lineTo(mastX + 16, base - 126); g.stroke();
  g.lineWidth = 2; g.beginPath(); g.moveTo(mastX - 22, mastBase - 4); g.lineTo(mastX + 26, base - 96); g.moveTo(mastX + 18, mastBase - 2); g.lineTo(mastX + 1, base - 93); g.stroke();
  g.beginPath(); g.moveTo(mastX + 16, base - 126); g.quadraticCurveTo(mastX + 46, base - 112, mastX + 42 + Math.sin(time * 0.8) * 4, base - 91); g.stroke();
  g.fillStyle = 'rgba(126, 67, 43, 0.65)'; g.beginPath(); g.moveTo(mastX + 14, base - 121); g.lineTo(mastX + 35, base - 112); g.lineTo(mastX + 24, base - 104); g.lineTo(mastX + 40 + Math.sin(time * 0.8) * 4, base - 92); g.lineTo(mastX + 9, base - 101); g.closePath(); g.fill();
  g.restore();
}

function drawCrawlerSilhouette(g, x, y, scale, pal, time) {
  g.save(); g.translate(x, y); g.scale(scale, scale);
  g.fillStyle = 'rgba(0, 0, 0, 0.42)'; g.beginPath(); g.ellipse(6, 20, 152, 25, 0, 0, Math.PI * 2); g.fill();
  // Гусеницы и катки.
  g.fillStyle = pal.black; roundedRectPath(g, -151, -3, 302, 34, 16); g.fill();
  for (let wx = -126; wx <= 126; wx += 42) { g.fillStyle = '#171411'; g.beginPath(); g.arc(wx, 15, 15, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(124, 91, 57, 0.42)'; g.lineWidth = 2; g.beginPath(); g.arc(wx, 15, 7, 0, Math.PI * 2); g.stroke(); }
  // Корпус и кабина.
  g.fillStyle = pal.black; g.beginPath(); g.moveTo(-134, -2); g.lineTo(-112, -43); g.lineTo(-28, -48); g.lineTo(22, -67); g.lineTo(80, -62); g.lineTo(112, -32); g.lineTo(143, -24); g.lineTo(151, 0); g.closePath(); g.fill();
  g.fillStyle = 'rgba(100, 57, 36, 0.72)'; g.beginPath(); g.moveTo(-104, -36); g.lineTo(-24, -41); g.lineTo(-18, -4); g.lineTo(-127, -4); g.closePath(); g.fill();
  g.fillStyle = 'rgba(74, 45, 31, 0.78)'; g.beginPath(); g.moveTo(31, -59); g.lineTo(74, -55); g.lineTo(92, -32); g.lineTo(31, -32); g.closePath(); g.fill();
  g.fillStyle = '#161311'; g.beginPath(); g.moveTo(38, -54); g.lineTo(58, -52); g.lineTo(66, -35); g.lineTo(38, -35); g.closePath(); g.fill(); g.beginPath(); g.moveTo(62, -52); g.lineTo(75, -51); g.lineTo(86, -35); g.lineTo(70, -35); g.closePath(); g.fill();
  // Открытые рёбра и ржавые заплаты.
  g.strokeStyle = pal.rim; g.globalAlpha = 0.36; g.lineWidth = 2;
  for (let rx = -72; rx < 18; rx += 17) { g.beginPath(); g.moveTo(rx, -37); g.quadraticCurveTo(rx + 7, -15, rx - 2, -4); g.stroke(); }
  g.globalAlpha = 0.7; g.fillStyle = '#7b472e'; g.fillRect(-95, -31, 26, 13); g.fillStyle = '#513126'; g.fillRect(64, -27, 34, 15);
  g.fillStyle = pal.rim; g.beginPath(); g.arc(122, -10, 3, 0, Math.PI * 2); g.fill(); g.globalAlpha = 0.3; g.beginPath(); g.arc(122, -10, 14 + Math.sin(time * 2.2) * 2, 0, Math.PI * 2); g.fill();
  g.restore();
}

function drawDrifterSilhouette(g, x, y, scale, pal, time, phase, hasBlade) {
  g.save(); g.translate(x, y + Math.sin(time * 1.4 + phase) * 2.2); g.scale(scale, scale);
  const cloth = pal.black, rim = pal.rim, sway = Math.sin(time * 2.1 + phase) * 5;
  g.fillStyle = 'rgba(0, 0, 0, 0.46)'; g.beginPath(); g.ellipse(5, 4, 37, 10, 0, 0, Math.PI * 2); g.fill();
  // Ноги.
  g.strokeStyle = cloth; g.lineWidth = 10; g.lineCap = 'round'; g.beginPath(); g.moveTo(-5, -55); g.lineTo(-12 + Math.sin(time * 2 + phase) * 4, -27); g.lineTo(-18, -2); g.moveTo(4, -55); g.lineTo(10 - Math.sin(time * 2 + phase) * 4, -27); g.lineTo(18, -2); g.stroke();
  // Рваный плащ.
  g.fillStyle = cloth; g.beginPath(); g.moveTo(-15, -117); g.lineTo(18, -116); g.lineTo(31, -76); g.lineTo(17 + sway, -34); g.lineTo(6, -48); g.lineTo(-5 + sway, -25); g.lineTo(-15, -51); g.lineTo(-30 + sway * 0.5, -34); g.lineTo(-19, -78); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(199, 144, 82, 0.22)'; g.lineWidth = 2; g.beginPath(); g.moveTo(12, -111); g.lineTo(20, -76); g.lineTo(12 + sway, -40); g.stroke();
  // Капюшон, плечо, рука с оружием.
  g.fillStyle = cloth; g.beginPath(); g.arc(1, -129, 16, 0, Math.PI * 2); g.fill();
  g.fillStyle = pal.rim; g.globalAlpha = 0.28; g.beginPath(); g.arc(7, -132, 8, -1.2, 0.9); g.fill(); g.globalAlpha = 1;
  g.strokeStyle = cloth; g.lineWidth = 9; g.beginPath(); g.moveTo(13, -108); g.lineTo(34, -86); g.lineTo(54, -93); g.stroke();
  if (hasBlade) { g.strokeStyle = '#171411'; g.lineWidth = 4; g.beginPath(); g.moveTo(51, -91); g.lineTo(98, -132); g.stroke(); g.strokeStyle = pal.rim; g.globalAlpha = 0.32; g.lineWidth = 1.5; g.beginPath(); g.moveTo(57, -96); g.lineTo(97, -131); g.stroke(); g.globalAlpha = 1; }
  else { g.strokeStyle = '#4b3225'; g.lineWidth = 4; g.beginPath(); g.moveTo(50, -92); g.lineTo(95, -118); g.stroke(); g.strokeStyle = pal.rim; g.globalAlpha = 0.28; g.lineWidth = 1.3; g.beginPath(); g.moveTo(53, -96); g.lineTo(92, -119); g.stroke(); g.globalAlpha = 1; }
  g.restore();
}

export function renderMenuBackdrop(target, time, theme) {
  const w = window.innerWidth, h = window.innerHeight;
  const g = preparePreviewCanvas(target, w, h);
  const pal = previewPalette(theme);
  const horizon = h * 0.58;
  const sky = g.createLinearGradient(0, 0, 0, horizon + 60);
  sky.addColorStop(0, pal.skyTop); sky.addColorStop(0.55, pal.skyMid); sky.addColorStop(1, pal.horizon);
  g.fillStyle = sky; g.fillRect(0, 0, w, h);

  // Тусклое солнце в пыльной дымке.
  const sunX = w * 0.72 + Math.sin(time * 0.045) * 22, sunY = h * 0.34;
  const glow = g.createRadialGradient(sunX, sunY, 4, sunX, sunY, Math.max(190, w * 0.23));
  glow.addColorStop(0, pal.sun + 'cc'); glow.addColorStop(0.12, pal.sun + '55'); glow.addColorStop(0.46, pal.sun + '16'); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow; g.fillRect(0, 0, w, horizon + 100);
  g.globalAlpha = 0.38; g.fillStyle = pal.sun; g.beginPath(); g.arc(sunX, sunY, Math.max(28, h * 0.052), 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;

  for (let i = 0; i < 9; i += 1) {
    const cy = h * (0.12 + i * 0.045), offset = Math.sin(time * 0.05 + i) * 28;
    const cloud = g.createLinearGradient(0, cy - 18, 0, cy + 20); cloud.addColorStop(0, 'rgba(12,10,9,0)'); cloud.addColorStop(0.5, i % 2 ? 'rgba(15,12,10,0.22)' : 'rgba(38,25,18,0.24)'); cloud.addColorStop(1, 'rgba(12,10,9,0)');
    g.fillStyle = cloud; g.fillRect(-60 + offset, cy - 18, w + 120, 40);
  }

  drawDuneLayer(g, w, h, horizon - 22, 34, pal.far, time * 6, 1.7);
  drawRuinedSkyline(g, w, h, horizon - 6, pal, time);
  drawDuneLayer(g, w, h, horizon + 8, 28, pal.mid, time * 9, 3.1);
  // Тягач стоит на среднем плане, а отряд идёт по гребню ниже.
  drawCrawlerSilhouette(g, w * 0.73 + Math.sin(time * 0.09) * 18, horizon + 25, Math.min(1.15, Math.max(0.7, w / 1320)), pal, time);
  drawDuneLayer(g, w, h, horizon + 67, 24, pal.ground, time * 12, 5.3);
  const figureScale = clamp(Math.min(w, h) / 500, 0.68, 1.18);
  drawDrifterSilhouette(g, w * 0.55 + Math.sin(time * 0.08) * 8, horizon + 132, figureScale, pal, time, 0, true);
  drawDrifterSilhouette(g, w * 0.64 + Math.sin(time * 0.08) * 8, horizon + 158, figureScale * 0.92, pal, time, 1.8, false);
  drawDuneLayer(g, w, h, h - 38, 16, pal.black, time * 14, 8.3);

  // Ветер несёт пыль, пепел и редкие искры.
  const local = mulberry32(0x1d0a7a11);
  for (let i = 0; i < 110; i += 1) {
    const depth = 0.35 + local() * 0.9, speed = (18 + local() * 45) * depth;
    let x = (local() * (w + 180) + time * speed) % (w + 180) - 90;
    const y = horizon * 0.35 + local() * (h * 0.62) + Math.sin(time * 0.8 + i) * 9 * depth;
    const len = 5 + local() * 28 * depth;
    g.strokeStyle = 'rgba(' + pal.dust + ', ' + (0.035 + local() * 0.11) + ')'; g.lineWidth = 0.6 + depth * 1.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y - len * 0.15); g.stroke();
  }
  for (let i = 0; i < 24; i += 1) {
    const x = (local() * w + Math.sin(time * (0.25 + local() * 0.3) + i) * 35 + time * (3 + local() * 6)) % w;
    const y = h * 0.42 + local() * h * 0.45 - ((time * (4 + local() * 8) + i * 41) % (h * 0.2));
    g.fillStyle = 'rgba(' + pal.dust + ', ' + (0.14 + local() * 0.32) + ')'; g.beginPath(); g.arc(x, y, 0.7 + local() * 1.4, 0, Math.PI * 2); g.fill();
  }

  if (theme === 'radar') {
    g.save(); g.strokeStyle = 'rgba(182, 218, 154, 0.075)'; g.lineWidth = 1;
    for (let x = 0; x <= w; x += 58) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 58) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.translate(w * 0.73, horizon - 34); g.rotate(time * 0.035); g.strokeStyle = 'rgba(190, 225, 164, 0.14)'; g.setLineDash([8, 11]); g.beginPath(); g.arc(0, 0, 160, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, 0, 95, 0, Math.PI * 2); g.stroke(); g.restore();
  }

  const shade = g.createLinearGradient(0, 0, w, 0); shade.addColorStop(0, 'rgba(8,7,6,0.86)'); shade.addColorStop(0.38, 'rgba(8,7,6,0.55)'); shade.addColorStop(0.68, 'rgba(8,7,6,0.08)'); shade.addColorStop(1, 'rgba(8,7,6,0.22)');
  g.fillStyle = shade; g.fillRect(0, 0, w, h);
  const bottom = g.createLinearGradient(0, h * 0.62, 0, h); bottom.addColorStop(0, 'rgba(6,5,4,0)'); bottom.addColorStop(1, 'rgba(6,5,4,0.84)'); g.fillStyle = bottom; g.fillRect(0, 0, w, h);
  const vig = g.createRadialGradient(w * 0.55, h * 0.48, Math.min(w, h) * 0.18, w * 0.55, h * 0.48, Math.max(w, h) * 0.75); vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.68)'); g.fillStyle = vig; g.fillRect(0, 0, w, h);
  const noise = mulberry32(Math.floor(time * 9)); for (let i = 0; i < 260; i += 1) { g.fillStyle = noise() > 0.5 ? 'rgba(255,238,204,0.045)' : 'rgba(0,0,0,0.07)'; g.fillRect(noise() * w, noise() * h, 1 + noise() * 1.5, 1 + noise() * 1.5); }
}

export function renderMenuPreviewCard(target, time, theme) {
  const width = 360, height = 202, g = preparePreviewCanvas(target, width, height), pal = previewPalette(theme);
  const bg = g.createLinearGradient(0, 0, width, height); bg.addColorStop(0, theme === 'radar' ? '#2d3b2c' : '#5b432d'); bg.addColorStop(0.5, theme === 'radar' ? '#202c22' : '#493727'); bg.addColorStop(1, '#2b221b'); g.fillStyle = bg; g.fillRect(0, 0, width, height);
  const panX = Math.sin(time * 0.22) * 10, panY = Math.cos(time * 0.17) * 4;
  g.save(); g.translate(panX, panY);
  g.fillStyle = 'rgba(27,21,16,0.23)'; g.beginPath(); g.moveTo(-30, 80); g.bezierCurveTo(80, 55, 150, 112, 230, 84); g.bezierCurveTo(300, 60, 340, 78, 400, 56); g.lineTo(400, 104); g.bezierCurveTo(330, 120, 290, 102, 225, 130); g.bezierCurveTo(150, 156, 80, 104, -30, 128); g.closePath(); g.fill();
  const local = mulberry32(0x51a7); for (let i = 0; i < 150; i += 1) { g.fillStyle = local() > 0.5 ? 'rgba(20,15,12,0.16)' : 'rgba(190,144,84,0.09)'; g.beginPath(); g.arc(local() * width, local() * height, 0.5 + local() * 1.8, 0, Math.PI * 2); g.fill(); }
  // Камни, ржавый тягач и хибара.
  [[38, 48, 20], [292, 40, 15], [326, 154, 19], [70, 162, 14]].forEach(function rock(item) { g.fillStyle = 'rgba(8,7,6,0.38)'; g.beginPath(); g.ellipse(item[0] + 5, item[1] + 6, item[2] * 1.1, item[2] * 0.62, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#43382f'; g.beginPath(); g.moveTo(item[0] - item[2], item[1]); g.lineTo(item[0] - item[2] * 0.5, item[1] - item[2] * 0.7); g.lineTo(item[0] + item[2] * 0.55, item[1] - item[2] * 0.55); g.lineTo(item[0] + item[2], item[1] + item[2] * 0.2); g.lineTo(item[0], item[1] + item[2] * 0.65); g.closePath(); g.fill(); });
  g.save(); g.translate(266 + Math.sin(time * 0.3) * 2, 104); g.rotate(-0.35); g.fillStyle = 'rgba(7,6,5,0.38)'; g.beginPath(); g.ellipse(5, 8, 42, 20, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#4d3025'; roundedRectPath(g, -34, -18, 68, 36, 6); g.fill(); g.fillStyle = '#2a2420'; g.fillRect(-20, -13, 22, 26); g.fillStyle = '#1a1714'; g.beginPath(); g.arc(-19, 17, 8, 0, Math.PI * 2); g.arc(20, 17, 8, 0, Math.PI * 2); g.arc(-19, -17, 8, 0, Math.PI * 2); g.arc(20, -17, 8, 0, Math.PI * 2); g.fill(); g.restore();
  g.save(); g.translate(103, 142); g.fillStyle = '#51372a'; g.fillRect(-24, -19, 48, 38); g.strokeStyle = '#281f19'; g.lineWidth = 3; g.strokeRect(-24, -19, 48, 38); g.strokeStyle = 'rgba(20,15,12,.45)'; g.lineWidth = 1; for (let x = -18; x < 23; x += 7) { g.beginPath(); g.moveTo(x, -17); g.lineTo(x, 17); g.stroke(); } g.fillStyle = 'rgba(190,126,63,0.22)'; g.beginPath(); g.arc(0, 0, 28, 0, Math.PI * 2); g.fill(); g.restore();
  // Два выделенных бродяги и бандитский разъезд.
  function tinyUnit(x, y, faction, selected, angle) { g.save(); g.translate(x, y); if (selected) { g.strokeStyle = pal.rim; g.lineWidth = 1.3; g.setLineDash([4, 3]); g.beginPath(); g.arc(0, 0, 13, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); } g.fillStyle = 'rgba(6,5,4,0.42)'; g.beginPath(); g.ellipse(3, 5, 12, 7, 0, 0, Math.PI * 2); g.fill(); g.rotate(angle); g.fillStyle = faction === 'player' ? '#75603f' : '#5a342d'; g.beginPath(); g.ellipse(-2, 0, 8, 6, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = faction === 'player' ? '#b08a4f' : '#71392f'; g.beginPath(); g.arc(7, 0, 4.2, 0, Math.PI * 2); g.fill(); g.strokeStyle = faction === 'player' ? '#9a927d' : '#6d5647'; g.lineWidth = 2; g.beginPath(); g.moveTo(8, faction === 'player' ? 5 : -5); g.lineTo(27, faction === 'player' ? 5 : -5); g.stroke(); g.restore(); }
  const playerBob = Math.sin(time * 1.8) * 2;
  tinyUnit(167 + playerBob, 96, 'player', true, -0.25); tinyUnit(186 - playerBob * 0.7, 118, 'player', true, -0.1);
  tinyUnit(243 + Math.sin(time * 0.9) * 6, 156, 'bandit', false, 2.7); tinyUnit(262 + Math.sin(time * 0.9 + 0.8) * 6, 169, 'bandit', false, 2.8); tinyUnit(226 + Math.sin(time * 0.9 + 1.6) * 6, 176, 'bandit', false, 2.6);
  for (let i = 0; i < 10; i += 1) { const px = (local() * width + time * (16 + local() * 22)) % width, py = 35 + local() * 150; g.strokeStyle = 'rgba(' + pal.dust + ', 0.16)'; g.lineWidth = 1; g.beginPath(); g.moveTo(px, py); g.lineTo(px + 10 + local() * 18, py - 2); g.stroke(); }
  g.restore();
  if (theme === 'radar') { g.strokeStyle = 'rgba(183, 219, 154, 0.13)'; g.lineWidth = 1; for (let x = 0; x < width; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, height); g.stroke(); } for (let y = 0; y < height; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(width, y); g.stroke(); } }
  const vignette = g.createRadialGradient(width * 0.5, height * 0.48, 45, width * 0.5, height * 0.48, 235); vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,0.63)'); g.fillStyle = vignette; g.fillRect(0, 0, width, height);
}

// Прозрачный атмосферный слой поверх статичного арта главного меню.
export function renderMenuAtmosphere(target, time, theme) {
  const w = window.innerWidth, h = window.innerHeight;
  const g = preparePreviewCanvas(target, w, h);
  const pal = previewPalette(theme);
  const local = mulberry32(0x7c1d4e91);
  g.save();
  if (theme === 'radar') {
    g.strokeStyle = 'rgba(176, 214, 149, 0.075)'; g.lineWidth = 1;
    for (let x = 0; x <= w; x += 58) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 58) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.translate(w * 0.68, h * 0.34); g.rotate(time * 0.025); g.strokeStyle = 'rgba(188, 226, 158, 0.11)'; g.setLineDash([9, 12]); g.beginPath(); g.arc(0, 0, Math.min(w, h) * 0.21, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, 0, Math.min(w, h) * 0.12, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  }
  g.restore();
  for (let i = 0; i < 54; i += 1) {
    const depth = 0.35 + local() * 0.9, speed = (12 + local() * 38) * depth;
    const x = (local() * (w + 160) + time * speed) % (w + 160) - 80;
    const y = h * 0.18 + local() * h * 0.72 + Math.sin(time * 0.7 + i) * 8 * depth;
    const length = 5 + local() * 24 * depth;
    g.strokeStyle = 'rgba(' + pal.dust + ', ' + (0.025 + local() * 0.075) + ')'; g.lineWidth = 0.55 + depth * 1.25; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + length, y - length * 0.14); g.stroke();
  }
  for (let i = 0; i < (theme === 'ash' ? 12 : 24); i += 1) {
    const x = (local() * w + Math.sin(time * (0.25 + local() * 0.3) + i) * 28 + time * (2 + local() * 5)) % w;
    const y = h * 0.32 + local() * h * 0.55 - ((time * (3 + local() * 6) + i * 37) % (h * 0.14));
    g.fillStyle = 'rgba(' + pal.dust + ', ' + (0.12 + local() * 0.28) + ')'; g.beginPath(); g.arc(x, y, 0.65 + local() * 1.25, 0, Math.PI * 2); g.fill();
  }
}





