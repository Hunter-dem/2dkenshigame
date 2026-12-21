// Журнал, всплывающие сообщения, частицы и физика отрубленных конечностей.
import { S } from './state.js';
import { WORLD } from './config.js';
import { rnd, randInt, pick, clamp } from './utils.js';
import { stainBlood } from './world.js';

export function pushLog(key, vars, type) {
  S.logs.push({ time: S.simTime, key: key, vars: vars || null, type: type || 'normal' });
  if (S.logs.length > 7) S.logs.shift();
  S.ui.logVersion += 1;
}

export function showToast(key, vars, type) {
  S.ui.toast = { key: key, vars: vars || null, type: type || '' };
  S.ui.toastTimer = 3.6;
}

export function clearToast() {
  S.ui.toast = null;
  S.ui.toastTimer = 0;
}

export function addFloater(x, y, key, vars, color, size) {
  S.floaters.push({
    x: x + rnd(-5, 5),
    y: y,
    key: key,
    vars: vars || null,
    color: color || '#c8b58f',
    size: size || 12,
    life: 1.15,
    maxLife: 1.15,
    vy: -24
  });
  if (S.floaters.length > 80) S.floaters.shift();
}

export function spawnBloodBurst(x, y, direction, amount) {
  const count = clamp(Math.floor(amount * 0.8), 3, 16);
  for (let i = 0; i < count; i += 1) {
    const angle = direction + rnd(-0.8, 0.8);
    const speed = rnd(25, 105) * (0.7 + amount / 45);
    S.particles.push({
      type: 'blood',
      x: x,
      y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: rnd(0.28, 0.65),
      maxLife: 0.65,
      size: rnd(1.2, 3.5),
      color: pick(['#5b1c19', '#6a211d', '#451513']),
      drag: 3.8
    });
  }
}

export function spawnDustPuff(x, y, amount, color) {
  const count = amount || 4;
  for (let i = 0; i < count; i += 1) {
    S.particles.push({
      type: 'dust',
      x: x + rnd(-8, 8),
      y: y + rnd(-6, 6),
      vx: rnd(-14, 22),
      vy: rnd(-12, 8),
      life: rnd(0.55, 1.35),
      maxLife: 1.35,
      size: rnd(5, 14),
      color: color || 'rgba(158, 120, 75, 0.22)',
      drag: 1.6
    });
  }
  if (S.particles.length > 460) S.particles.splice(0, S.particles.length - 460);
}

export function spawnSparks(x, y, amount) {
  for (let i = 0; i < amount; i += 1) {
    const angle = rnd(0, Math.PI * 2);
    const speed = rnd(35, 120);
    S.particles.push({
      type: 'spark',
      x: x,
      y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 15,
      life: rnd(0.18, 0.44),
      maxLife: 0.44,
      size: rnd(1, 2.4),
      color: '#c39a55',
      drag: 2.4
    });
  }
}

export function updateEffects(dt) {
  for (let i = S.limbs.length - 1; i >= 0; i -= 1) {
    const limb = S.limbs[i];
    limb.age += dt;
    if (limb.settled) continue;
    limb.x += limb.vx * dt;
    limb.y += limb.vy * dt;
    limb.z += limb.vz * dt;
    limb.vz -= 230 * dt;
    limb.vx *= Math.max(0, 1 - dt * 2.2);
    limb.vy *= Math.max(0, 1 - dt * 2.2);
    limb.angle += limb.spin * dt;
    limb.spin *= Math.max(0, 1 - dt * 1.1);
    if (limb.z <= 0 && limb.vz < 0) {
      limb.x = clamp(limb.x, 24, WORLD.w - 24);
      limb.y = clamp(limb.y, 24, WORLD.h - 24);
      limb.z = 0;
      limb.settled = true;
      if (!limb.poolStamped) {
        limb.poolStamped = true;
        stainBlood(limb.x, limb.y, limb.part.indexOf('leg') !== -1 ? 24 : 18, { alpha: 0.64, angle: limb.angle });
        spawnDustPuff(limb.x, limb.y, 3);
      }
    }
  }

  for (let i = S.particles.length - 1; i >= 0; i -= 1) {
    const particle = S.particles[i];
    particle.life -= dt;
    if (particle.life <= 0) {
      S.particles.splice(i, 1);
      continue;
    }
    const drag = Math.max(0, 1 - (particle.drag || 1) * dt);
    particle.vx *= drag;
    particle.vy *= drag;
    if (particle.type === 'blood' || particle.type === 'spark') particle.vy += (particle.type === 'blood' ? 95 : 42) * dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
  }

  for (let i = S.floaters.length - 1; i >= 0; i -= 1) {
    const floater = S.floaters[i];
    floater.life -= dt;
    floater.y += floater.vy * dt;
    floater.vy *= Math.max(0, 1 - dt * 2.5);
    if (floater.life <= 0) S.floaters.splice(i, 1);
  }
}

