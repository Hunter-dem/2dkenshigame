// Процедурная пустыня, статические ориентиры, завалы, лагеря и постоянные следы.
import { S, nextIdValue, inventory } from './state.js';
import { WORLD } from './config.js';
import { rnd, randInt, pick, clamp, mulberry32, distance } from './utils.js';

const LEGACY = WORLD.legacyScale;

function legacy(x, y) {
  return { x: x * LEGACY, y: y * LEGACY };
}

export function addObstacle(type, x, y, radius, extra) {
  const data = extra || {};
  const obstacle = {
    id: nextIdValue('obs'),
    kind: 'obstacle',
    type: type,
    x: x,
    y: y,
    r: radius,
    angle: data.angle === undefined ? rnd(-0.5, 0.5) : data.angle,
    col: data.col === undefined ? radius * (type === 'wall' ? 0.64 : type === 'ribcage' ? 0.7 : 0.84) : data.col,
    seed: randInt(1, 999999),
    variant: data.variant || 0,
    labelKey: data.labelKey || ''
  };
  S.obstacles.push(obstacle);
  return obstacle;
}

function addObstacleLegacy(type, x, y, radius, extra) {
  const point = legacy(x, y);
  return addObstacle(type, point.x, point.y, radius * LEGACY, extra);
}

export function addCamp(options) {
  const camp = {
    id: nextIdValue('camp'),
    kind: 'camp',
    x: options.x,
    y: options.y,
    angle: options.angle || 0,
    seed: randInt(1, 999999),
    squadId: options.squadId,
    variant: options.variant || 0
  };
  S.camps.push(camp);
  return camp;
}

function addContainerRaw(options) {
  const container = {
    id: options.id || nextIdValue('c'),
    kind: 'container',
    type: options.type || 'scrap',
    nameKey: options.nameKey || 'containers.scrap',
    x: options.x,
    y: options.y,
    r: options.r || 25,
    angle: options.angle === undefined ? rnd(-0.7, 0.7) : options.angle,
    seed: randInt(1, 999999),
    loot: options.loot || inventory(0, 0, 5),
    depleted: false
  };
  S.containers.push(container);
  return container;
}

export function addContainer(options) {
  return addContainerRaw(options);
}

function positionIsClearOfObstacles(x, y, radius) {
  for (let i = 0; i < S.obstacles.length; i += 1) {
    const obstacle = S.obstacles[i];
    if (distance(x, y, obstacle.x, obstacle.y) < obstacle.col + radius + 14) return false;
  }
  for (let i = 0; i < S.containers.length; i += 1) {
    const container = S.containers[i];
    if (distance(x, y, container.x, container.y) < container.r + radius + 25) return false;
  }
  return x > 80 && y > 80 && x < WORLD.w - 80 && y < WORLD.h - 80;
}

function addContainerSafe(options) {
  let x = options.x;
  let y = options.y;
  for (let attempt = 0; attempt < 18; attempt += 1) {
    if (positionIsClearOfObstacles(x, y, options.r || 25)) {
      return addContainerRaw(Object.assign({}, options, { x: x, y: y }));
    }
    const angle = attempt * 2.4;
    x = clamp(options.x + Math.cos(angle) * (38 + attempt * 9), 90, WORLD.w - 90);
    y = clamp(options.y + Math.sin(angle) * (38 + attempt * 9), 90, WORLD.h - 90);
  }
  return addContainerRaw(options);
}

const NEW_CAMP_POSITIONS = [
  { id: 'salt_hounds', x: 5480, y: 3540, angle: -0.2 },
  { id: 'ash_crows', x: 3700, y: 3500, angle: 0.15 },
  { id: 'bone_pickers', x: 1040, y: 3500, angle: -0.1 },
  { id: 'smoke_legion', x: 5480, y: 980, angle: 0.25 }
];

export function initializeObstacles() {
  S.obstacles.length = 0;
  S.camps.length = 0;
  S.zones.length = 0;

  // Прежние ориентиры растянуты на всю новую площадь.
  addObstacleLegacy('wreck', 1450, 1515, 72, { angle: -0.38, variant: 1, labelKey: 'obstacle.truck' });
  addObstacleLegacy('wreck', 760, 655, 112, { angle: 0.48, variant: 2, labelKey: 'obstacle.crawler' });
  addObstacleLegacy('wreck', 2265, 1320, 49, { angle: -0.8, variant: 0, labelKey: 'obstacle.buggy' });
  addObstacleLegacy('wreck', 1935, 1780, 58, { angle: 1.1, variant: 1, labelKey: 'obstacle.stack' });
  addObstacleLegacy('ribcage', 2700, 685, 96, { angle: 0.22, labelKey: 'obstacle.ribcage' });
  addObstacleLegacy('wall', 2790, 1490, 76, { angle: 0.05, variant: 1, labelKey: 'obstacle.wall' });
  addObstacleLegacy('wall', 2970, 1510, 72, { angle: -0.04, variant: 2, labelKey: 'obstacle.wall' });
  addObstacleLegacy('wall', 2865, 1375, 66, { angle: 1.52, variant: 3, labelKey: 'obstacle.wall' });
  addObstacleLegacy('wall', 2815, 1720, 68, { angle: 0.32, variant: 1, labelKey: 'obstacle.wall' });
  addObstacleLegacy('wall', 3030, 1710, 64, { angle: -0.45, variant: 2, labelKey: 'obstacle.wall' });
  addObstacleLegacy('mast', 3140, 1260, 31, { angle: -0.6, variant: 1, labelKey: 'obstacle.mast' });
  addObstacleLegacy('mast', 520, 1010, 28, { angle: 0.2, variant: 2, labelKey: 'obstacle.mast' });
  addObstacleLegacy('rock', 903, 1460, 42, { angle: 0.3 });
  addObstacleLegacy('rock', 884, 1118, 36, { angle: -0.4 });
  addObstacleLegacy('rock', 1648, 1030, 51, { angle: 0.1 });
  addObstacleLegacy('rock', 1600, 1640, 34, { angle: -0.2 });
  addObstacleLegacy('rock', 1320, 930, 31, { angle: 0.5 });
  addObstacleLegacy('rock', 570, 1570, 58, { angle: 0.2 });
  addObstacleLegacy('rock', 710, 1660, 35, { angle: -0.3 });
  addObstacleLegacy('rock', 2360, 940, 55, { angle: 0.1 });
  addObstacleLegacy('rock', 2520, 1120, 38, { angle: -0.5 });
  addObstacleLegacy('rock', 3190, 900, 64, { angle: 0.35 });
  addObstacleLegacy('rock', 3270, 1860, 48, { angle: -0.1 });
  addObstacleLegacy('rock', 440, 2020, 62, { angle: 0.25 });
  addObstacleLegacy('rock', 1730, 2110, 44, { angle: -0.35 });

  // Новые зоны: северный конвой, кладбище конвоев, Серый вал и Костяная равнина.
  addObstacle('wreck', 2900, 650, 66, { angle: 0.12, variant: 1, labelKey: 'obstacle.convoyLead' });
  addObstacle('wreck', 3115, 730, 58, { angle: -0.34, variant: 0, labelKey: 'obstacle.buggy' });
  addObstacle('wreck', 3335, 680, 76, { angle: 0.22, variant: 2, labelKey: 'obstacle.convoyTrailer' });
  addObstacle('wreck', 3540, 790, 61, { angle: 0.65, variant: 1, labelKey: 'obstacle.convoyTrailer' });
  addObstacle('wreck', 5060, 2940, 72, { angle: 0.15, variant: 1, labelKey: 'obstacle.convoyLead' });
  addObstacle('wreck', 5250, 3015, 82, { angle: 0.22, variant: 2, labelKey: 'obstacle.convoyTank' });
  addObstacle('wreck', 5450, 3075, 68, { angle: 0.3, variant: 1, labelKey: 'obstacle.convoyTrailer' });
  addObstacle('wreck', 5650, 3140, 86, { angle: 0.4, variant: 2, labelKey: 'obstacle.crawler' });
  addObstacle('ribcage', 5400, 3820, 110, { angle: -0.22, labelKey: 'obstacle.ribcage' });
  addObstacle('ribcage', 3890, 3460, 68, { angle: 0.4, labelKey: 'obstacle.ribcage' });
  addObstacle('wall', 850, 3180, 78, { angle: 0.08, variant: 1, labelKey: 'obstacle.wall' });
  addObstacle('wall', 1035, 3110, 80, { angle: -0.02, variant: 2, labelKey: 'obstacle.wall' });
  addObstacle('wall', 1225, 3185, 76, { angle: 0.04, variant: 3, labelKey: 'obstacle.wall' });
  addObstacle('wall', 810, 3370, 72, { angle: 1.5, variant: 2, labelKey: 'obstacle.wall' });
  addObstacle('wall', 1280, 3380, 78, { angle: 1.57, variant: 1, labelKey: 'obstacle.wall' });
  addObstacle('wall', 905, 3560, 70, { angle: 0.22, variant: 3, labelKey: 'obstacle.wall' });
  addObstacle('mast', 1420, 3470, 37, { angle: -0.7, variant: 1, labelKey: 'obstacle.mast' });
  addObstacle('rock', 2120, 3420, 70, { angle: 0.15 });
  addObstacle('rock', 2380, 3660, 49, { angle: -0.2 });
  addObstacle('rock', 4560, 3360, 62, { angle: 0.3 });
  addObstacle('rock', 5950, 2550, 74, { angle: -0.3 });
  addObstacle('rock', 4780, 1780, 64, { angle: 0.2 });
  addObstacle('rock', 3980, 1880, 54, { angle: -0.4 });

  const protectedZones = [
    { x: 1969, y: 2267, r: 430 },
    { x: 3222, y: 2098, r: 245 },
    { x: 4453, y: 3059, r: 245 },
    { x: 1370, y: 1331, r: 230 },
    { x: 5085, y: 1410, r: 245 },
    { x: 2773, y: 3535, r: 230 },
    { x: 5480, y: 3540, r: 230 },
    { x: 3700, y: 3500, r: 230 },
    { x: 1040, y: 3500, r: 230 },
    { x: 5480, y: 980, r: 230 }
  ];

  let attempts = 0;
  let rocksAdded = 0;
  while (rocksAdded < 64 && attempts < 900) {
    attempts += 1;
    const x = rnd(150, WORLD.w - 150);
    const y = rnd(150, WORLD.h - 150);
    const radius = rnd(25, 65);
    let good = true;
    for (let z = 0; z < protectedZones.length; z += 1) {
      if (distance(x, y, protectedZones[z].x, protectedZones[z].y) < protectedZones[z].r + radius) {
        good = false;
        break;
      }
    }
    if (good) {
      for (let o = 0; o < S.obstacles.length; o += 1) {
        if (distance(x, y, S.obstacles[o].x, S.obstacles[o].y) < S.obstacles[o].r + radius + 44) {
          good = false;
          break;
        }
      }
    }
    if (good) {
      addObstacle('rock', x, y, radius, { angle: rnd(-0.6, 0.6) });
      rocksAdded += 1;
    }
  }

  // Лагеря ставятся у домашних точек банд.
  [
    { id: 'dust_dogs', x: 3225, y: 2080, angle: 0.1 },
    { id: 'rust_fangs', x: 4455, y: 3050, angle: -0.15 },
    { id: 'carrion', x: 1385, y: 1335, angle: 0.25 },
    { id: 'vultures', x: 5180, y: 1420, angle: -0.2 },
    { id: 'quiet_jackals', x: 2775, y: 3535, angle: 0.05 }
  ].concat(NEW_CAMP_POSITIONS).forEach(function addBanditCamp(entry, index) {
    addCamp({ x: entry.x, y: entry.y, angle: entry.angle, squadId: entry.id, variant: index % 3 });
  });

  S.zones = [
    { key: 'zones.oldRoad', x: 1870, y: 2225, angle: -0.02, size: 30 },
    { key: 'zones.boneFord', x: 4965, y: 2720, angle: -0.05, size: 31 },
    { key: 'zones.rustField', x: 1315, y: 1140, angle: 0.08, size: 29 },
    { key: 'zones.dryChannel', x: 3650, y: 2640, angle: -0.07, size: 28 },
    { key: 'zones.ravenRidge', x: 4680, y: 1188, angle: 0.02, size: 28 },
    { key: 'zones.quietSands', x: 2790, y: 3500, angle: -0.05, size: 28 },
    { key: 'zones.caravanWay', x: 3250, y: 715, angle: -0.03, size: 29 },
    { key: 'zones.skeletonPlain', x: 5480, y: 3900, angle: 0.03, size: 30 },
    { key: 'zones.greyRampart', x: 1050, y: 3290, angle: -0.02, size: 30 },
    { key: 'zones.saltFlats', x: 5490, y: 990, angle: 0.03, size: 29 },
    { key: 'zones.convoyGraveyard', x: 5280, y: 2910, angle: 0.04, size: 29 },
    { key: 'zones.ashHollow', x: 3710, y: 3430, angle: -0.04, size: 29 }
  ];

  S.obstacles.sort(function sortByDepth(a, b) { return a.y - b.y; });
}

export function initializeContainers() {
  S.containers.length = 0;

  // Стартовые завалы: их по-прежнему достаточно для первой хибары.
  addContainerSafe({ id: 'c_start_a', nameKey: 'containers.scrap', x: 1036 * LEGACY, y: 1248 * LEGACY, r: 29, loot: inventory(1, 0, 6, ['pipe'], []) });
  addContainerSafe({ id: 'c_start_b', nameKey: 'containers.crate', x: 968 * LEGACY, y: 1392 * LEGACY, r: 27, loot: inventory(0, 1, 7, [], ['rags']) });
  addContainerSafe({ id: 'c_start_c', nameKey: 'containers.wreckage', x: 1284 * LEGACY, y: 1154 * LEGACY, r: 32, loot: inventory(0, 0, 6, ['crowbar'], []) });
  addContainerSafe({ id: 'c_start_d', nameKey: 'containers.bones', x: 1328 * LEGACY, y: 1580 * LEGACY, r: 27, loot: inventory(1, 1, 4, [], []) });

  const legacyNames = ['containers.heap', 'containers.crate', 'containers.caravan', 'containers.scrap', 'containers.box'];
  const legacySpots = [
    [1755, 1425], [2160, 1160], [2400, 1460], [2630, 1860], [2835, 1290],
    [3090, 1660], [2510, 760], [2280, 560], [1840, 620], [1480, 720],
    [960, 780], [610, 1160], [510, 1690], [1380, 1990], [1720, 1980],
    [2120, 2110], [3230, 2120], [3370, 1450], [1040, 2180], [690, 2070]
  ];
  legacySpots.forEach(function addLegacyCache(spot, index) {
    const loot = inventory(
      rnd() < 0.28 ? 1 : 0,
      rnd() < 0.2 ? 1 : 0,
      randInt(4, 9),
      index % 5 === 2 ? [pick(['pipe', 'club', 'crowbar'])] : [],
      index % 7 === 3 ? [pick(['rags', 'hide'])] : []
    );
    addContainerSafe({ nameKey: legacyNames[index % legacyNames.length], x: spot[0] * LEGACY + rnd(-22, 22), y: spot[1] * LEGACY + rnd(-22, 22), r: rnd(25, 34), loot: loot });
  });

  const newSpots = [
    [2670, 600, 'containers.caravan'], [3180, 620, 'containers.convoy'], [3590, 830, 'containers.convoy'],
    [3720, 650, 'containers.convoy'], [4880, 3020, 'containers.convoy'], [5180, 3130, 'containers.convoy'],
    [5550, 3020, 'containers.convoy'], [5810, 3240, 'containers.convoy'], [5200, 3710, 'containers.caravan'],
    [5650, 3940, 'containers.bones'], [700, 3190, 'containers.ruinCache'], [1060, 3240, 'containers.ruinCache'],
    [1370, 3290, 'containers.ruinCache'], [1130, 3530, 'containers.ruinCache'], [760, 3540, 'containers.ruinCache'],
    [5320, 900, 'containers.saltCache'], [5660, 1120, 'containers.saltCache'], [5170, 1160, 'containers.saltCache'],
    [3640, 3290, 'containers.campTrash'], [3910, 3650, 'containers.campTrash'], [3370, 3630, 'containers.campTrash'],
    [5310, 3690, 'containers.campTrash'], [5690, 3400, 'containers.campTrash'], [840, 3690, 'containers.campTrash'],
    [1200, 3710, 'containers.campTrash'], [5250, 770, 'containers.campTrash'], [5700, 810, 'containers.campTrash'],
    [2280, 2950, 'containers.heap'], [3040, 3310, 'containers.crate'], [3650, 1920, 'containers.scrap'],
    [4250, 2350, 'containers.box'], [4620, 3550, 'containers.caravan'], [5800, 2150, 'containers.heap'],
    [4740, 670, 'containers.scrap'], [2700, 1670, 'containers.box']
  ];
  newSpots.forEach(function addNewCache(entry, index) {
    const rich = index < 8 || index === 10 || index === 13 || index === 16;
    addContainerSafe({
      nameKey: entry[2], x: entry[0] + rnd(-18, 18), y: entry[1] + rnd(-18, 18), r: rnd(26, 34),
      loot: inventory(
        rich ? 1 : rnd() < 0.35 ? 1 : 0,
        rich ? 1 : rnd() < 0.28 ? 1 : 0,
        rich ? randInt(7, 12) : randInt(4, 9),
        rich && index % 3 === 0 ? [pick(['pipe', 'club', 'crowbar', 'blade'])] : [],
        rich && index % 4 === 1 ? [pick(['rags', 'hide'])] : []
      )
    });
  });
}

function paintGradientStroke(g, points, width, darkColor, lightColor) {
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) g.lineTo(points[i][0], points[i][1]);
  g.strokeStyle = darkColor;
  g.lineWidth = width;
  g.stroke();
  g.strokeStyle = lightColor;
  g.lineWidth = width * 0.48;
  g.stroke();
  g.restore();
}

function drawDryChannel(g, points, width) {
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) {
    const previous = points[i - 1];
    const current = points[i];
    const midX = (previous[0] + current[0]) * 0.5;
    const midY = (previous[1] + current[1]) * 0.5 + Math.sin((i + 1) * 1.7) * 38;
    g.quadraticCurveTo(midX, midY, current[0], current[1]);
  }
  g.strokeStyle = 'rgba(25, 20, 17, 0.2)';
  g.lineWidth = width;
  g.stroke();
  g.strokeStyle = 'rgba(126, 92, 52, 0.11)';
  g.lineWidth = width * 0.56;
  g.stroke();
  g.strokeStyle = 'rgba(20, 16, 13, 0.18)';
  g.lineWidth = 7;
  g.setLineDash([66, 47, 19, 61]);
  g.stroke();
  g.restore();
}

function drawRoad(g, points) {
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) g.lineTo(points[i][0], points[i][1]);
  g.strokeStyle = 'rgba(25, 19, 14, 0.17)';
  g.lineWidth = 58;
  g.stroke();
  g.strokeStyle = 'rgba(164, 121, 70, 0.075)';
  g.lineWidth = 34;
  g.stroke();
  g.strokeStyle = 'rgba(22, 17, 13, 0.19)';
  g.lineWidth = 3;
  g.setLineDash([17, 13]);
  g.stroke();
  g.restore();
}

// Подложка рисуется один раз в половинном разрешении, поверх неё идут динамические детали.
export function paintTerrain() {
  const physicalW = Math.round(WORLD.w * WORLD.terrainScale);
  const physicalH = Math.round(WORLD.h * WORLD.terrainScale);
  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = physicalW;
  terrainCanvas.height = physicalH;
  const g = terrainCanvas.getContext('2d');
  S.terrain.canvas = terrainCanvas;
  S.terrain.ctx = g;
  S.terrain.scale = WORLD.terrainScale;
  const localRng = mulberry32(WORLD.seed ^ 0x7f4a7c15);
  const lr = function localRandom(min, max) {
    if (max === undefined) return localRng() * min;
    return min + localRng() * (max - min);
  };

  g.save();
  g.scale(WORLD.terrainScale, WORLD.terrainScale);
  const base = g.createLinearGradient(0, 0, WORLD.w, WORLD.h);
  base.addColorStop(0, '#493829');
  base.addColorStop(0.24, '#5c442e');
  base.addColorStop(0.51, '#4d3929');
  base.addColorStop(0.77, '#59402c');
  base.addColorStop(1, '#3b2d23');
  g.fillStyle = base;
  g.fillRect(0, 0, WORLD.w, WORLD.h);

  // Русла и старые колеи делят карту на читаемые районы.
  drawDryChannel(g, [[-100, 3410], [760, 3190], [1540, 3450], [2380, 3260], [3320, 3510], [4210, 3330], [5100, 3650], [6340, 3440]], 142);
  drawDryChannel(g, [[-80, 1580], [770, 1330], [1620, 1510], [2520, 1280], [3470, 1500], [4430, 1180], [5360, 1410], [6350, 1120]], 112);
  drawDryChannel(g, [[370, -100], [690, 760], [1230, 1350], [1730, 2110], [2380, 2810], [3260, 3330]], 88);

  drawRoad(g, [[1968, 2268], [2480, 2360], [3090, 2260], [3750, 2420], [4300, 2630], [4820, 2740], [5100, 2940]]);
  drawRoad(g, [[1970, 2220], [2100, 1690], [2860, 1120], [3500, 840], [4310, 700], [5060, 900], [5520, 1040]]);
  drawRoad(g, [[4970, 2830], [5100, 3250], [5310, 3600], [5480, 3890]]);
  drawRoad(g, [[2460, 2350], [2100, 2950], [1500, 3260], [1080, 3360]]);

  for (let i = 0; i < 180; i += 1) {
    const x = lr(WORLD.w);
    const y = lr(WORLD.h);
    const radius = lr(120, 590);
    const dark = localRng() < 0.62;
    g.save();
    g.translate(x, y);
    g.rotate(lr(-1, 1));
    g.scale(1, lr(0.34, 0.82));
    const blot = g.createRadialGradient(0, 0, 0, 0, 0, radius);
    blot.addColorStop(0, dark ? 'rgba(20, 16, 13, ' + lr(0.06, 0.19) + ')' : 'rgba(165, 119, 66, ' + lr(0.035, 0.11) + ')');
    blot.addColorStop(0.62, dark ? 'rgba(28, 21, 16, 0.065)' : 'rgba(150, 105, 58, 0.04)');
    blot.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = blot;
    g.beginPath();
    g.arc(0, 0, radius, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  for (let i = 0; i < 250; i += 1) {
    const x = lr(-200, WORLD.w);
    const y = lr(0, WORLD.h);
    const length = lr(170, 680);
    const lift = lr(-88, 88);
    const width = lr(5, 25);
    g.save();
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(x + length * 0.28, y - lift, x + length * 0.68, y + lift * 0.8, x + length, y - lift * 0.2);
    g.strokeStyle = 'rgba(177, 130, 73, ' + lr(0.022, 0.075) + ')';
    g.lineWidth = width;
    g.stroke();
    g.translate(2, 6);
    g.strokeStyle = 'rgba(19, 15, 12, ' + lr(0.045, 0.12) + ')';
    g.lineWidth = Math.max(2, width * 0.55);
    g.stroke();
    g.restore();
  }

  // Низкочастотный шум даёт зернистую корку высохшего песка.
  const noiseW = Math.ceil(WORLD.w / 4);
  const noiseH = Math.ceil(WORLD.h / 4);
  const noiseCanvas = document.createElement('canvas');
  noiseCanvas.width = noiseW;
  noiseCanvas.height = noiseH;
  const noiseCtx = noiseCanvas.getContext('2d');
  const noiseImage = noiseCtx.createImageData(noiseW, noiseH);
  const grainRng = mulberry32(WORLD.seed ^ 0x1c9d4b);
  for (let i = 0; i < noiseImage.data.length; i += 4) {
    const value = Math.floor(74 + grainRng() * 148);
    noiseImage.data[i] = value;
    noiseImage.data[i + 1] = value - 6;
    noiseImage.data[i + 2] = value - 18;
    noiseImage.data[i + 3] = 255;
  }
  noiseCtx.putImageData(noiseImage, 0, 0);
  g.save();
  g.globalCompositeOperation = 'overlay';
  g.globalAlpha = 0.23;
  g.imageSmoothingEnabled = true;
  g.drawImage(noiseCanvas, 0, 0, WORLD.w, WORLD.h);
  g.restore();

  for (let i = 0; i < 1500; i += 1) {
    const x = lr(WORLD.w);
    const y = lr(WORLD.h);
    const segments = 2 + Math.floor(lr(0, 4));
    g.beginPath();
    g.moveTo(x, y);
    let px = x;
    let py = y;
    let direction = lr(0, Math.PI * 2);
    for (let s = 0; s < segments; s += 1) {
      direction += lr(-0.75, 0.75);
      px += Math.cos(direction) * lr(4, 15);
      py += Math.sin(direction) * lr(4, 15);
      g.lineTo(px, py);
    }
    g.strokeStyle = 'rgba(20, 16, 13, ' + lr(0.13, 0.34) + ')';
    g.lineWidth = lr(0.7, 1.8);
    g.stroke();
  }

  for (let i = 0; i < 9800; i += 1) {
    const x = lr(WORLD.w);
    const y = lr(WORLD.h);
    const radius = lr(0.35, 1.8);
    g.fillStyle = localRng() < 0.55
      ? 'rgba(24, 19, 15, ' + lr(0.12, 0.32) + ')'
      : 'rgba(174, 132, 80, ' + lr(0.06, 0.17) + ')';
    g.beginPath();
    g.ellipse(x, y, radius * lr(0.7, 1.8), radius, lr(0, Math.PI), 0, Math.PI * 2);
    g.fill();
  }

  for (let i = 0; i < 760; i += 1) {
    const x = lr(WORLD.w);
    const y = lr(WORLD.h);
    const height = lr(5, 16);
    g.strokeStyle = 'rgba(128, 102, 64, ' + lr(0.13, 0.34) + ')';
    g.lineWidth = 1;
    for (let b = 0; b < 3; b += 1) {
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + lr(-8, 8), y - height * 0.5, x + lr(-9, 9), y - height * lr(0.7, 1.1));
      g.stroke();
    }
  }

  const burns = [[1969, 2267], [3225, 2080], [4455, 3050], [1385, 1335], [5180, 1420], [2775, 3535], [5480, 3480], [3700, 3460], [1040, 3460], [5480, 980]];
  burns.forEach(function addBurn(spot) {
    for (let i = 0; i < 11; i += 1) {
      g.fillStyle = 'rgba(15, 12, 10, ' + lr(0.05, 0.15) + ')';
      g.beginPath();
      g.ellipse(spot[0] + lr(-64, 64), spot[1] + lr(-42, 42), lr(13, 38), lr(7, 22), lr(0, 3), 0, Math.PI * 2);
      g.fill();
    }
  });

  function bone(x, y, length, angle, alpha) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.strokeStyle = 'rgba(191, 174, 140, ' + alpha + ')';
    g.lineWidth = 2.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-length * 0.5, 0);
    g.quadraticCurveTo(0, -length * 0.1, length * 0.5, 0);
    g.stroke();
    g.restore();
  }
  for (let i = 0; i < 170; i += 1) bone(lr(WORLD.w), lr(WORLD.h), lr(8, 25), lr(0, Math.PI), lr(0.11, 0.32));

  g.save();
  g.strokeStyle = 'rgba(210, 180, 126, 0.055)';
  g.lineWidth = 1;
  g.setLineDash([3, 11]);
  for (let x = 400; x < WORLD.w; x += 800) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, WORLD.h);
    g.stroke();
  }
  for (let y = 400; y < WORLD.h; y += 800) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(WORLD.w, y);
    g.stroke();
  }
  g.restore();
  g.restore();
}

function saveDecal(decal) {
  if (S.decalReplay) return;
  S.decals.push(decal);
  // Старые следы уже впечатаны в Canvas; журнал храним только для повторного сохранения.
  if (S.decals.length > 18000) S.decals.splice(0, 2000);
}

export function stainBlood(x, y, size, options) {
  const g = S.terrain.ctx;
  if (!g) return;
  const data = options || {};
  const baseAngle = data.angle === undefined ? rnd(0, Math.PI * 2) : data.angle;
  saveDecal({ type: 'blood', x: x, y: y, size: size, options: { alpha: data.alpha, long: !!data.long, small: !!data.small, angle: baseAngle } });
  const baseAlpha = data.alpha === undefined ? 0.48 : data.alpha;
  const count = data.small ? 3 : clamp(Math.floor(size * 0.38), 4, 22);
  g.save();
  g.setTransform(WORLD.terrainScale, 0, 0, WORLD.terrainScale, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = 'rgba(57, 20, 17, ' + (baseAlpha * 0.36).toFixed(3) + ')';
  g.beginPath();
  g.ellipse(x, y, size * 0.78, size * (data.long ? 0.28 : 0.55), baseAngle, 0, Math.PI * 2);
  g.fill();
  g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < count; i += 1) {
    const spread = size * (0.12 + Math.sqrt(rnd()) * 1.35);
    const angle = baseAngle + rnd(-0.95, 0.95);
    const px = x + Math.cos(angle) * spread;
    const py = y + Math.sin(angle) * spread * (data.long ? 0.55 : 0.9);
    const radius = rnd(0.8, Math.max(1.5, size * 0.28));
    g.fillStyle = 'rgba(' + randInt(66, 98) + ', ' + randInt(18, 31) + ', ' + randInt(16, 25) + ', ' + rnd(baseAlpha * 0.42, baseAlpha) + ')';
    g.beginPath();
    g.arc(px, py, radius, 0, Math.PI * 2);
    g.fill();
    if (i % 4 === 0) {
      g.strokeStyle = 'rgba(58, 18, 16, ' + (baseAlpha * 0.52).toFixed(3) + ')';
      g.lineWidth = Math.max(0.7, radius * 0.26);
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + Math.cos(angle) * radius * rnd(2.1, 4.2), py + Math.sin(angle) * radius * rnd(2.1, 4.2));
      g.stroke();
    }
  }
  g.restore();
}

function drawFootprintDecal(x, y, angle, heavy) {
  const g = S.terrain.ctx;
  if (!g) return;
  g.save();
  g.setTransform(WORLD.terrainScale, 0, 0, WORLD.terrainScale, 0, 0);
  g.translate(x, y);
  g.rotate(angle);
  g.fillStyle = 'rgba(18, 14, 11, ' + (0.2 * heavy).toFixed(3) + ')';
  g.beginPath();
  g.ellipse(0, 0, 5.8 * heavy, 2.55 * heavy, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(196, 151, 89, 0.065)';
  g.beginPath();
  g.ellipse(0.6, 2 * heavy, 6.2 * heavy, 1.25, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

export function stampFootprint(unit) {
  const side = unit.footSide;
  const lateral = side * 4.4;
  const px = unit.x + Math.cos(unit.angle) * 4.5 + Math.cos(unit.angle + Math.PI / 2) * lateral;
  const py = unit.y + Math.sin(unit.angle) * 4.5 + Math.sin(unit.angle + Math.PI / 2) * lateral;
  const heavy = unit.weightHeavy ? 1.35 : 1;
  drawFootprintDecal(px, py, unit.angle, heavy);
  saveDecal({ type: 'foot', x: px, y: py, angle: unit.angle, heavy: heavy });
  unit.footSide *= -1;
}

export function stampBloodDrop(unit) {
  const amount = clamp(unit.totalBleedCache / 3.2, 0.2, 1);
  stainBlood(
    unit.x - Math.cos(unit.angle) * rnd(2, 10) + rnd(-5, 5),
    unit.y - Math.sin(unit.angle) * rnd(2, 10) + rnd(-5, 5),
    4 + amount * 7,
    { small: true, alpha: 0.28 + amount * 0.26, angle: unit.angle + Math.PI + rnd(-0.4, 0.4), long: unit.moving }
  );
}

export function replayDecals(list) {
  S.decalReplay = true;
  (list || []).forEach(function replayEntry(entry) {
    if (entry.type === 'blood') stainBlood(entry.x, entry.y, entry.size, entry.options);
    else if (entry.type === 'foot') drawFootprintDecal(entry.x, entry.y, entry.angle, entry.heavy || 1);
  });
  S.decalReplay = false;
}

export function canPlaceShack(x, y) {
  if (S.shacks.length > 0) return false;
  if (x < 112 || y < 105 || x > WORLD.w - 112 || y > WORLD.h - 105) return false;
  for (let i = 0; i < S.obstacles.length; i += 1) {
    if (distance(x, y, S.obstacles[i].x, S.obstacles[i].y) < S.obstacles[i].col + 74) return false;
  }
  for (let i = 0; i < S.containers.length; i += 1) {
    if (distance(x, y, S.containers[i].x, S.containers[i].y) < S.containers[i].r + 58) return false;
  }
  for (let i = 0; i < S.units.length; i += 1) {
    if (S.units[i].state === 'active' && distance(x, y, S.units[i].x, S.units[i].y) < 48) return false;
  }
  return true;
}

