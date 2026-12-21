// Мелкие математические, DOM и процедурные помощники.
export function $(id) {
  return document.getElementById(id);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let randomSource = mulberry32(0x51a7c0de);

export function setRandomSeed(seed) {
  randomSource = mulberry32(seed);
}

export function rnd(min, max) {
  if (max === undefined) {
    if (min === undefined) return randomSource();
    return randomSource() * min;
  }
  return min + randomSource() * (max - min);
}

export function randInt(min, max) {
  return Math.floor(rnd(min, max + 1));
}

export function pick(list) {
  return list[Math.floor(randomSource() * list.length)];
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function distance(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

export function angleDiff(from, to) {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

export function turnToward(current, target, factor) {
  return current + angleDiff(current, target) * clamp(factor, 0, 1);
}

export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return String(minutes).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatNumber(value, digits = 1) {
  return Number(value).toFixed(digits);
}

export function replaceArray(target, source) {
  target.length = 0;
  if (Array.isArray(source)) target.push(...source);
  return target;
}

export function roundedRectPath(g, x, y, w, h, radius) {
  const r = Math.min(radius, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

export function nowSeconds() {
  return performance.now() / 1000;
}

