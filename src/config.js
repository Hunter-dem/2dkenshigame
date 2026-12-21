// Общие константы мира, баланс и неизменяемые справочники.
export const WORLD = Object.freeze({
  w: 6240,
  h: 4160,
  seed: 0x51a7c0de,
  terrainScale: 0.5,
  legacyScale: 6240 / 3600,
  saveVersion: 2
});

export const FIXED_DT = 1 / 60;
export const MAX_STEP_COUNT = 8;
export const BASE_CARRY_LIMIT = 24;
export const COMA_DURATION = 85;
export const ZOOM_MIN = 0.55;
export const ZOOM_MAX = 1.45;
export const START_POSITION = Object.freeze({ x: 1156 * (6240 / 3600), y: 1322 * (6240 / 3600) });

export const SAVE_KEY = 'ashes.save.v2';
export const SETTINGS_KEY = 'ashes.settings.v2';
export const AUTOSAVE_INTERVAL = 7;

export const THEMES = Object.freeze([
  { id: 'rust', nameKey: 'theme.rust.name', descKey: 'theme.rust.desc', swatches: ['#17130f', '#a17e43', '#8b482e'] },
  { id: 'radar', nameKey: 'theme.radar.name', descKey: 'theme.radar.desc', swatches: ['#0e1611', '#a9c784', '#57745f'] },
  { id: 'ash', nameKey: 'theme.ash.name', descKey: 'theme.ash.desc', swatches: ['#17120e', '#c1a06a', '#66533d'] }
]);

export const LANGUAGES = Object.freeze([
  { id: 'ru', label: 'Русский', short: 'RU' },
  { id: 'en', label: 'English', short: 'EN' },
  { id: 'pl', label: 'Polski', short: 'PL' }
]);

export const PARTS = Object.freeze(['head', 'torso', 'larm', 'rarm', 'lleg', 'rleg']);
export const LIMB_PARTS = Object.freeze(['larm', 'rarm', 'lleg', 'rleg']);
export const PART_INFO = Object.freeze({
  head: { labelKey: 'part.head', shortKey: 'partShort.head' },
  torso: { labelKey: 'part.torso', shortKey: 'partShort.torso' },
  larm: { labelKey: 'part.larm', shortKey: 'partShort.larm' },
  rarm: { labelKey: 'part.rarm', shortKey: 'partShort.rarm' },
  lleg: { labelKey: 'part.lleg', shortKey: 'partShort.lleg' },
  rleg: { labelKey: 'part.rleg', shortKey: 'partShort.rleg' }
});

export const ITEM_INFO = Object.freeze({
  food: { weight: 0.55, nameKey: 'item.food', noteKey: 'loot.noteFood' },
  medkit: { weight: 0.8, nameKey: 'item.medkit', noteKey: 'loot.noteMedkit' },
  scrap: { weight: 0.9, nameKey: 'item.scrap', noteKey: 'loot.noteScrap' },
  cloth: { weight: 0.2, nameKey: 'item.cloth', noteKey: 'loot.noteCloth' },
  parts: { weight: 0.6, nameKey: 'item.parts', noteKey: 'loot.noteParts' }
});

export const WEAPONS = Object.freeze({
  fists: {
    id: 'fists', nameKey: 'weapon.fists.name', noteKey: 'weapon.fists.note',
    minDmg: 4, maxDmg: 8, reach: 25, cooldown: 0.86,
    weight: 0, bleed: 0.22, sever: 0.02, fracture: 0.06, armorPierce: 0
  },
  pipe: {
    id: 'pipe', nameKey: 'weapon.pipe.name', noteKey: 'weapon.pipe.note',
    minDmg: 9, maxDmg: 17, reach: 45, cooldown: 1.05,
    weight: 2.4, bleed: 0.72, sever: 0.12, fracture: 0.24, armorPierce: 0.08
  },
  club: {
    id: 'club', nameKey: 'weapon.club.name', noteKey: 'weapon.club.note',
    minDmg: 11, maxDmg: 21, reach: 42, cooldown: 1.22,
    weight: 2.8, bleed: 0.5, sever: 0.08, fracture: 0.38, armorPierce: 0.05
  },
  blade: {
    id: 'blade', nameKey: 'weapon.blade.name', noteKey: 'weapon.blade.note',
    minDmg: 11, maxDmg: 22, reach: 50, cooldown: 0.94,
    weight: 1.9, bleed: 1.35, sever: 0.29, fracture: 0.1, armorPierce: 0.16
  },
  crowbar: {
    id: 'crowbar', nameKey: 'weapon.crowbar.name', noteKey: 'weapon.crowbar.note',
    minDmg: 12, maxDmg: 20, reach: 48, cooldown: 1.12,
    weight: 2.1, bleed: 0.78, sever: 0.15, fracture: 0.34, armorPierce: 0.22
  },
  cleaver: {
    id: 'cleaver', nameKey: 'weapon.cleaver.name', noteKey: 'weapon.cleaver.note',
    minDmg: 14, maxDmg: 25, reach: 43, cooldown: 1.18,
    weight: 3.1, bleed: 1.65, sever: 0.38, fracture: 0.12, armorPierce: 0.12
  }
});

export const ARMORS = Object.freeze({
  none: {
    id: 'none', nameKey: 'armor.none.name', noteKey: 'armor.none.note', weight: 0,
    armor: { head: 0, torso: 0, larm: 0, rarm: 0, lleg: 0, rleg: 0 }
  },
  rags: {
    id: 'rags', nameKey: 'armor.rags.name', noteKey: 'armor.rags.note', weight: 2.6,
    armor: { head: 0.05, torso: 0.13, larm: 0.05, rarm: 0.05, lleg: 0.07, rleg: 0.07 }
  },
  hide: {
    id: 'hide', nameKey: 'armor.hide.name', noteKey: 'armor.hide.note', weight: 5.8,
    armor: { head: 0.13, torso: 0.27, larm: 0.12, rarm: 0.12, lleg: 0.16, rleg: 0.16 }
  },
  scrap: {
    id: 'scrap', nameKey: 'armor.scrap.name', noteKey: 'armor.scrap.note', weight: 10.4,
    armor: { head: 0.2, torso: 0.39, larm: 0.2, rarm: 0.2, lleg: 0.2, rleg: 0.2 }
  }
});

export const ROLE_BODIES = Object.freeze({
  drifter: { head: 64, torso: 118, larm: 80, rarm: 80, lleg: 94, rleg: 94 },
  scout: { head: 55, torso: 96, larm: 64, rarm: 64, lleg: 78, rleg: 78 },
  raider: { head: 61, torso: 112, larm: 74, rarm: 74, lleg: 86, rleg: 86 },
  brute: { head: 73, torso: 144, larm: 95, rarm: 95, lleg: 104, rleg: 104 },
  leader: { head: 69, torso: 128, larm: 86, rarm: 86, lleg: 96, rleg: 96 }
});

export const ROLE_INFO = Object.freeze({
  drifter: { nameKey: 'role.drifter' },
  scout: { nameKey: 'role.scout' },
  raider: { nameKey: 'role.raider' },
  brute: { nameKey: 'role.brute' },
  leader: { nameKey: 'role.leader' }
});

export const BANDIT_NAME_KEYS = Object.freeze([
  'names.voron', 'names.krysa', 'names.odnouhiy', 'names.suhoy', 'names.pila', 'names.gnil',
  'names.kremen', 'names.smola', 'names.shram', 'names.ogarok', 'names.klesh', 'names.zhila',
  'names.kryuk', 'names.ugol', 'names.pyl', 'names.rzha', 'names.klyk', 'names.gad',
  'names.dym', 'names.soleniy', 'names.kost', 'names.cherv', 'names.tuman', 'names.sazha',
  'names.zub', 'names.terp', 'names.drob', 'names.syro'
]);

export const BODY_PART_META = Object.freeze({
  head: { isLimb: false, vital: true, weightFallback: 1 },
  torso: { isLimb: false, vital: true, weightFallback: 1 },
  larm: { isLimb: true, vital: false, name: 'larm' },
  rarm: { isLimb: true, vital: false, name: 'rarm' },
  lleg: { isLimb: true, vital: false, name: 'lleg' },
  rleg: { isLimb: true, vital: false, name: 'rleg' }
});

export const VALID_LANGS = Object.freeze(['ru', 'en', 'pl']);
export const VALID_THEMES = Object.freeze(THEMES.map((theme) => theme.id));

