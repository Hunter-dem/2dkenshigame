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
export const ZOOM_MIN = 1.02;
export const ZOOM_MAX = 2.05;
export const CAMERA_START_ZOOM = 1.38;
export const START_POSITION = Object.freeze({ x: 1156 * (6240 / 3600), y: 1322 * (6240 / 3600) });

export const SAVE_KEY = 'ashes.save.v2';
export const SETTINGS_KEY = 'ashes.settings.v2';
export const AUTOSAVE_INTERVAL = 7;

export const THEMES = Object.freeze([
  { id: 'black', nameKey: 'theme.black.name', descKey: 'theme.black.desc', swatches: ['#000000', '#202020', '#e4e0d7'] }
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

// Одежда меняет силуэт и вес, а защиту по-прежнему даёт броня выше.
export const OUTFITS = Object.freeze({
  wraith: { id: 'wraith', nameKey: 'outfit.wraith.name', noteKey: 'outfit.wraith.note', weight: 3.1, starter: true },
  traveler: { id: 'traveler', nameKey: 'outfit.traveler.name', noteKey: 'outfit.traveler.note', weight: 2.8, starter: true },
  rags: { id: 'rags', nameKey: 'outfit.rags.name', noteKey: 'outfit.rags.note', weight: 1.6, starter: true },
  hide: { id: 'hide', nameKey: 'outfit.hide.name', noteKey: 'outfit.hide.note', weight: 3.4, starter: true },
  scrap: { id: 'scrap', nameKey: 'outfit.scrap.name', noteKey: 'outfit.scrap.note', weight: 5.2 },
  raider: { id: 'raider', nameKey: 'outfit.raider.name', noteKey: 'outfit.raider.note', weight: 2.2 },
  brute: { id: 'brute', nameKey: 'outfit.brute.name', noteKey: 'outfit.brute.note', weight: 4.4 },
  leader: { id: 'leader', nameKey: 'outfit.leader.name', noteKey: 'outfit.leader.note', weight: 4.8 }
});
export const OUTFIT_IDS = Object.freeze(Object.keys(OUTFITS));
export const STARTING_OUTFITS = Object.freeze(['wraith', 'traveler', 'rags', 'hide']);

export const HAIRSTYLES = Object.freeze({
  shaved: { id: 'shaved', nameKey: 'hair.shaved.name', swatch: '#2d2622' },
  mohawk: { id: 'mohawk', nameKey: 'hair.mohawk.name', swatch: '#3e2c22' },
  wolf: { id: 'wolf', nameKey: 'hair.wolf.name', swatch: '#171718' },
  knot: { id: 'knot', nameKey: 'hair.knot.name', swatch: '#54372a' },
  dreads: { id: 'dreads', nameKey: 'hair.dreads.name', swatch: '#40332d' },
  raven: { id: 'raven', nameKey: 'hair.raven.name', swatch: '#141516' },
  storm: { id: 'storm', nameKey: 'hair.storm.name', swatch: '#151617' },
  swept: { id: 'swept', nameKey: 'hair.swept.name', swatch: '#161718' }
});
export const HAIR_COLORS = Object.freeze({
  soot: { id: 'soot', nameKey: 'hairColor.soot', swatch: '#171718' },
  umber: { id: 'umber', nameKey: 'hairColor.umber', swatch: '#3e2c22' },
  rust: { id: 'rust', nameKey: 'hairColor.rust', swatch: '#633529' },
  ash: { id: 'ash', nameKey: 'hairColor.ash', swatch: '#716e67' },
  bone: { id: 'bone', nameKey: 'hairColor.bone', swatch: '#b0a48e' }
});
export const SKIN_TONES = Object.freeze({
  ashen: { id: 'ashen', nameKey: 'skin.ashen', swatch: '#c8ae99' },
  weathered: { id: 'weathered', nameKey: 'skin.weathered', swatch: '#b28a6e' },
  swarthy: { id: 'swarthy', nameKey: 'skin.swarthy', swatch: '#8e684f' },
  deep: { id: 'deep', nameKey: 'skin.deep', swatch: '#6d503d' }
});
export const EYE_COLORS = Object.freeze({
  grey: { id: 'grey', nameKey: 'eyes.grey', swatch: '#7c8886' },
  amber: { id: 'amber', nameKey: 'eyes.amber', swatch: '#ad7a3d' },
  green: { id: 'green', nameKey: 'eyes.green', swatch: '#617b5a' },
  brown: { id: 'brown', nameKey: 'eyes.brown', swatch: '#543621' },
  blue: { id: 'blue', nameKey: 'eyes.blue', swatch: '#4a98bd' }
});

export const DEFAULT_APPEARANCE = Object.freeze({ hair: 'raven', hairColor: 'soot', skin: 'weathered', eyes: 'blue' });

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

