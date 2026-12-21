// Внешность бойцов: проверка значений, стартовые образы и одежда ролей.
import {
  DEFAULT_APPEARANCE, HAIRSTYLES, HAIR_COLORS, SKIN_TONES, EYE_COLORS,
  OUTFITS, STARTING_OUTFITS
} from './config.js';

const HAIR_KEYS = Object.keys(HAIRSTYLES);
const HAIR_COLOR_KEYS = Object.keys(HAIR_COLORS);
const SKIN_KEYS = Object.keys(SKIN_TONES);
const EYE_KEYS = Object.keys(EYE_COLORS);

function pick(value, table, fallback) {
  return value && Object.prototype.hasOwnProperty.call(table, value) ? value : fallback;
}

function seedNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.abs(Math.floor(value));
  const text = String(value || 'kai');
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function normalizeOutfit(outfitId, fallback) {
  return pick(outfitId, OUTFITS, fallback || 'wraith');
}

export function isStartingOutfit(outfitId) {
  return STARTING_OUTFITS.includes(outfitId);
}

export function normalizeAppearance(input, fallbackSeed) {
  const source = input && typeof input === 'object' ? input : {};
  const fallback = fallbackSeed === undefined ? DEFAULT_APPEARANCE : appearanceFromSeed(fallbackSeed);
  return {
    hair: pick(source.hair, HAIRSTYLES, fallback.hair),
    hairColor: pick(source.hairColor, HAIR_COLORS, fallback.hairColor),
    skin: pick(source.skin, SKIN_TONES, fallback.skin),
    eyes: pick(source.eyes, EYE_COLORS, fallback.eyes)
  };
}

export function appearanceFromSeed(seedValue) {
  if (seedValue === undefined || seedValue === null) return Object.assign({}, DEFAULT_APPEARANCE);
  const seed = seedNumber(seedValue);
  return {
    hair: HAIR_KEYS[(seed * 3 + 1) % HAIR_KEYS.length],
    hairColor: HAIR_COLOR_KEYS[(seed * 2 + 2) % HAIR_COLOR_KEYS.length],
    skin: SKIN_KEYS[(seed * 3 + 1) % SKIN_KEYS.length],
    eyes: EYE_KEYS[(seed + 2) % EYE_KEYS.length]
  };
}

export function appearanceForBandit(role, index) {
  const salt = role === 'leader' ? 2 : role === 'brute' ? 4 : role === 'scout' ? 1 : 0;
  const n = (Number(index) || 0) + salt;
  return {
    hair: HAIR_KEYS[(n * 2 + salt) % HAIR_KEYS.length],
    hairColor: HAIR_COLOR_KEYS[(n * 2 + 1 + salt) % HAIR_COLOR_KEYS.length],
    skin: SKIN_KEYS[(n + salt * 2) % SKIN_KEYS.length],
    eyes: EYE_KEYS[(n * 3 + salt) % EYE_KEYS.length]
  };
}

export function outfitForBandit(role, index) {
  if (role === 'leader') return 'leader';
  if (role === 'brute') return 'brute';
  if (role === 'scout') return 'rags';
  return (Number(index) || 0) % 3 === 0 ? 'hide' : 'raider';
}

export function defaultOutfitForUnit(unit, index) {
  if (!unit) return 'wraith';
  if (unit.faction === 'player' || unit.role === 'drifter') return 'wraith';
  return outfitForBandit(unit.role, index === undefined ? seedNumber(unit.paletteSeed || unit.id) : index);
}

export function defaultAppearanceForUnit(unit) {
  if (!unit) return Object.assign({}, DEFAULT_APPEARANCE);
  if (unit.faction === 'player' || unit.role === 'drifter') return Object.assign({}, DEFAULT_APPEARANCE);
  return appearanceForBandit(unit.role, seedNumber(unit.paletteSeed || unit.id));
}

