// Единое изменяемое состояние. Массивы и объекты камеры переиспользуются при загрузке.
import { WEAPONS, ARMORS, WORLD, CAMERA_START_ZOOM } from './config.js';

export const S = {
  mode: 'menu',
  simTime: 0,
  nextId: 1,
  paused: true,
  timeScale: 1,
  gameEnded: false,
  worldClearedAnnounced: false,
  helpOpen: false,
  settingsOpen: false,
  inventoryOpen: false,
  helpWasPaused: false,
  settingsWasPaused: false,
  inventoryWasPaused: false,
  aimPart: 'any',
  selection: [],
  focusPlayerId: null,
  focusTarget: null,
  hovered: null,
  activeLoot: null,
  activeLooterId: null,
  dialogue: null,
  dialogueWasPaused: false,
  decalReplay: false,
  units: [],
  squads: {},
  obstacles: [],
  containers: [],
  limbs: [],
  camps: [],
  zones: [],
  particles: [],
  floaters: [],
  logs: [],
  dustMotes: [],
  decals: [],
  camera: {
    x: 2003,
    y: 2291,
    zoom: CAMERA_START_ZOOM,
    follow: true
  },
  view: {
    w: window.innerWidth,
    h: window.innerHeight,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    realTime: 0
  },
  pointer: {
    x: window.innerWidth * 0.5,
    y: window.innerHeight * 0.5,
    worldX: 2003,
    worldY: 2291,
    inside: false,
    down: false,
    button: -1,
    startX: 0,
    startY: 0,
    dragging: false,
    selecting: false,
    panning: false,
    panStartCamX: 0,
    panStartCamY: 0,
    moved: false,
    shift: false,
    longPress: false,
    box: { x0: 0, y0: 0, x1: 0, y1: 0 }
  },
  keys: Object.create(null),
  settings: {
    lang: 'ru',
    theme: 'black',
    starterOutfit: 'wraith'
  },
  actions: {},
  save: {
    available: false,
    meta: null
  },
  ui: {
    toast: null,
    toastTimer: 0,
    logVersion: 0,
    renderedLogVersion: -1,
    inspectorVersion: '',
    lootVersion: '',
    squadVersion: '',
    resourceVersion: '',
    lastUiUpdate: 0,
    lastMinimapUpdate: 0,
    menuVersion: '',
    inventoryVersion: '',
    inventoryView: 'bag',
    dialogueVersion: '',
    minimapDragging: false
  },
  runtime: {
    realTime: 0,
    accumulator: 0,
    lastFrameTime: 0,
    lastSaveTime: 0,
    booted: false
  },
  renderStats: {
    visibleObstacles: 0,
    visibleContainers: 0,
    visibleUnits: 0,
    visibleCamps: 0,
    visibleLimbs: 0,
    drawnTerrainWidth: WORLD.w,
    drawnTerrainHeight: WORLD.h
  },
  terrain: {
    canvas: null,
    ctx: null,
    scale: WORLD.terrainScale
  }
};

export function nextIdValue(prefix) {
  S.nextId += 1;
  return prefix + '_' + S.nextId;
}

export function emptyInventory() {
  return { food: 0, medkit: 0, scrap: 0, cloth: 0, parts: 0, weapons: [], armors: [], outfits: [] };
}

export function inventory(food, medkit, scrap, weapons, armors, cloth, parts, outfits) {
  return {
    food: food || 0,
    medkit: medkit || 0,
    scrap: scrap || 0,
    cloth: cloth || 0,
    parts: parts || 0,
    weapons: (weapons || []).slice(),
    armors: (armors || []).slice(),
    outfits: (outfits || []).slice()
  };
}

export function findUnit(id) {
  for (let i = 0; i < S.units.length; i += 1) {
    if (S.units[i].id === id) return S.units[i];
  }
  return null;
}

export function findContainer(id) {
  for (let i = 0; i < S.containers.length; i += 1) {
    if (S.containers[i].id === id) return S.containers[i];
  }
  return null;
}

export function findObstacle(id) {
  for (let i = 0; i < S.obstacles.length; i += 1) {
    if (S.obstacles[i].id === id) return S.obstacles[i];
  }
  return null;
}

export function findLimb(id) {
  for (let i = 0; i < S.limbs.length; i += 1) {
    if (S.limbs[i].id === id) return S.limbs[i];
  }
  return null;
}

export function getWeapon(unit) {
  return WEAPONS[unit.weapon] || WEAPONS.fists;
}

export function getArmor(unit) {
  return ARMORS[unit.armor] || ARMORS.none;
}

export function getLootSource(ref) {
  if (!ref) return null;
  if (ref.kind === 'unit') return findUnit(ref.id);
  if (ref.kind === 'container') return findContainer(ref.id);
  return null;
}

export function activeSelectedUnits() {
  const result = [];
  S.selection.forEach(function addSelected(id) {
    const unit = findUnit(id);
    if (unit && unit.faction === 'player' && unit.state === 'active') result.push(unit);
  });
  return result;
}

export function clearCollection(collection) {
  if (Array.isArray(collection)) collection.length = 0;
  else Object.keys(collection).forEach(function remove(key) { delete collection[key]; });
}

export function resetCollections() {
  ['units', 'obstacles', 'containers', 'limbs', 'camps', 'zones', 'particles', 'floaters', 'logs', 'dustMotes', 'decals'].forEach(function clearArray(key) {
    S[key].length = 0;
  });
  Object.keys(S.squads).forEach(function clearSquad(key) { delete S.squads[key]; });
  S.selection.length = 0;
  S.focusPlayerId = null;
  S.focusTarget = null;
  S.hovered = null;
  S.activeLoot = null;
  S.activeLooterId = null;
  S.aimPart = 'any';
}

