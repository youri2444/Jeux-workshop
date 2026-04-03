const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

const timerEl = document.getElementById('timer');
const timerWaterEl = document.getElementById('timer-water');
const heightOneEl = document.getElementById('height-1');
const heightTwoEl = document.getElementById('height-2');
const membersOneEl = document.getElementById('members-1');
const membersTwoEl = document.getElementById('members-2');
const feedbackOneEl = document.getElementById('feedback-1');
const feedbackTwoEl = document.getElementById('feedback-2');
const inputsOneEl = document.getElementById('inputs-1');
const inputsTwoEl = document.getElementById('inputs-2');
const statusEl = document.getElementById('connection-status');
const endOverlayEl = document.getElementById('end-overlay');
const endHeightEl = document.getElementById('end-height');
const winnerCardEl = document.getElementById('winner-card');
const winnerScoreEl = document.getElementById('winner-score');

const COLS = 13;
const VISIBLE_ROWS = 18;
const CAMERA_TOP_PADDING = 4;
const SIDE_MARGIN = 76;
const TOP_MARGIN = 92;
const BOTTOM_MARGIN = 56;
const BOARD_GAP_COLS = 6;
const GAME_DURATION_MS = 300000;
const DECISION_MS = 10000;
const DROP_MS = 1800;
const MAX_MOVE = 12;
const LOCAL_TESTER = 'Desktop';
const RANDOM_SPAWN_MIN = -6;
const RANDOM_SPAWN_MAX = 6;
const TOWER_IDS = [1, 2];

const SHAPE_MATRICES = {
  O: ['11', '11'],
  T: ['111', '010'],
  L: ['10', '10', '11'],
  J: ['01', '01', '11'],
  I: ['1', '1', '1', '1'],
  S: ['011', '110'],
  Z: ['110', '011']
};

const ROTATION_LABELS = ['0°', '90°', '180°', '270°'];

const SHAPE_IMAGE_PATHS = {
  1: {
    O: '/assets/images/team1/O.png',
    T: '/assets/images/team1/T.png',
    L: '/assets/images/team1/L.png',
    J: '/assets/images/team1/J.png',
    I: '/assets/images/team1/I.png',
    S: '/assets/images/team1/S.png',
    Z: '/assets/images/team1/Z.png'
  },
  2: {
    O: '/assets/images/team2/O.png',
    T: '/assets/images/team2/T.png',
    L: '/assets/images/team2/L.png',
    J: '/assets/images/team2/J.png',
    I: '/assets/images/team2/I.png',
    S: '/assets/images/team2/S.png',
    Z: '/assets/images/team2/Z.png'
  }
};

const shapeImagesByTower = { 1: {}, 2: {} };

const teamPlayers = { 1: new Map(), 2: new Map() };

function loadShapeImages() {
  for (const [towerId, shapeMap] of Object.entries(SHAPE_IMAGE_PATHS)) {
    for (const [shapeKey, src] of Object.entries(shapeMap)) {
      const img = new Image();
      img.src = src;
      shapeImagesByTower[towerId][shapeKey] = img;
    }
  }
}

function getShapeImageForTower(towerId, shapeKey) {
  const img = shapeImagesByTower[towerId]?.[shapeKey];
  return img && img.complete ? img : null;
}

let ws;
let canvasWidth = 0;
let canvasHeight = 0;
let lastFrameTime = performance.now();
let lastStateBroadcast = 0;
let gameStartedAt = performance.now();
let gameEnded = false;
let phase = 'decision';
let phaseStartedAt = performance.now();
let towers = [];
let localTesterTowerId = 1;
let cameraBottomRow = 0;

function matrixToGrid(matrixRows) {
  return matrixRows.map((row) => row.split(''));
}

function rotateMatrixCW(matrix) {
  const h = matrix.length;
  const w = matrix[0].length;
  const out = Array.from({ length: w }, () => Array(h).fill('0'));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[x][h - 1 - y] = matrix[y][x];
    }
  }
  return out;
}

function matrixToCells(matrix) {
  const cells = [];
  const height = matrix.length;
  const width = matrix[0].length;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (matrix[row][col] === '1') {
        cells.push({ x: col, y: height - 1 - row });
      }
    }
  }
  return { cells, width, height };
}

function buildShapeRotations() {
  const result = {};
  for (const [name, rows] of Object.entries(SHAPE_MATRICES)) {
    const rotations = [];
    let matrix = matrixToGrid(rows);
    for (let i = 0; i < 4; i++) {
      rotations.push(matrixToCells(matrix));
      matrix = rotateMatrixCW(matrix);
    }
    result[name] = rotations;
  }
  return result;
}

const SHAPES = buildShapeRotations();
const SHAPE_KEYS = Object.keys(SHAPES);

function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onopen = () => setConnectionStatus(true);
  ws.onclose = () => {
    setConnectionStatus(false);
    setTimeout(connectWebSocket, 1200);
  };
  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    receiveMessage(msg);
  };
}

function setConnectionStatus(connected) {
  statusEl.textContent = connected ? 'Connecté' : 'Déconnecté';
  statusEl.className = connected ? 'status connected' : 'status disconnected';
}

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function keyFor(x, y) {
  return `${x},${y}`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createTower(id) {
  return {
    id,
    settledCells: new Map(),
    fallingChunks: [],
    activePiece: null,
    pieceCounter: 0,
    latestResultText: 'En attente…',
    latestVoteText: 'Aucune validation'
  };
}

function getTowerById(id) {
  return towers.find((tower) => tower.id === Number(id));
}

function getCell(tower, x, y) {
  return tower.settledCells.get(keyFor(x, y));
}

function setCell(tower, x, y, value) {
  tower.settledCells.set(keyFor(x, y), value);
}

function removeCell(tower, x, y) {
  tower.settledCells.delete(keyFor(x, y));
}

function clearState() {
  towers = TOWER_IDS.map((id) => createTower(id));
  gameStartedAt = performance.now();
  gameEnded = false;
  phase = 'decision';
  phaseStartedAt = performance.now();
  endOverlayEl.hidden = true;
  if (winnerCardEl) winnerCardEl.className = 'winner-card winner-single';
  if (winnerScoreEl) winnerScoreEl.textContent = '0 m';
  spawnNewPieces();
  cameraBottomRow = 0;
  renderPlayerHud();
  updateHud('Décision', `${(DECISION_MS / 1000).toFixed(1)} s`, buildHudResultText(), buildHudVoteText());
}

function formatClock(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function getTowerHeight(tower) {
  let maxY = -1;
  for (const cell of tower.settledCells.values()) {
    if (cell.y > maxY) maxY = cell.y;
  }
  return maxY + 1;
}

function getGlobalMaxHeight() {
  return towers.reduce((max, tower) => Math.max(max, getTowerHeight(tower)), 0);
}

function getVisibleRows() {
  return VISIBLE_ROWS;
}

function getCameraTargetBottomRow() {
  const maxHeight = getGlobalMaxHeight();
  return Math.max(0, maxHeight - (VISIBLE_ROWS - CAMERA_TOP_PADDING));
}

function updateCamera(deltaMs) {
  const target = getCameraTargetBottomRow();
  const ease = Math.min(1, deltaMs * 0.008);
  cameraBottomRow += (target - cameraBottomRow) * ease;
  if (Math.abs(target - cameraBottomRow) < 0.01) {
    cameraBottomRow = target;
  }
}

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvasWidth = window.innerWidth;
  canvasHeight = window.innerHeight;
  canvas.width = Math.floor(canvasWidth * dpr);
  canvas.height = Math.floor(canvasHeight * dpr);
  canvas.style.width = `${canvasWidth}px`;
  canvas.style.height = `${canvasHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function randomShapeKey() {
  return SHAPE_KEYS[Math.floor(Math.random() * SHAPE_KEYS.length)];
}

function randomSpawnOffset() {
  return Math.floor(Math.random() * (RANDOM_SPAWN_MAX - RANDOM_SPAWN_MIN + 1)) + RANDOM_SPAWN_MIN;
}

function createPiece(tower) {
  const shapeKey = randomShapeKey();
  return {
    id: ++tower.pieceCounter,
    shapeKey,
    rotations: SHAPES[shapeKey],
    rotationIndex: 0,
    spawnOffset: randomSpawnOffset(),
    movementSum: 0,
    submissions: new Map(),
    rotationWinner: 0,
    lockedCount: 0,
    dropStarted: false,
    landed: false,
    dropStartTime: 0,
    dropStartY: 0,
    worldY: 0,
    targetY: 0,
    leftX: 0
  };
}

function currentRotation(piece) {
  return piece.rotations[((piece.rotationIndex % 4) + 4) % 4];
}

function getPreviewTopRow(piece) {
  const visibleRows = getVisibleRows();
  return cameraBottomRow + visibleRows - currentRotation(piece).height - 2;
}

function getLeftXForPiece(piece) {
  const rotation = currentRotation(piece);
  const centerColumn = Math.floor(COLS / 2);
  const offset = (piece.spawnOffset || 0) + piece.movementSum;
  const leftX = centerColumn + offset - Math.floor((rotation.width - 1) / 2);
  return clamp(leftX, 0, COLS - rotation.width);
}

function canPlaceCells(tower, leftX, bottomY, rotation) {
  for (const cell of rotation.cells) {
    const x = leftX + cell.x;
    const y = bottomY + cell.y;
    if (x < 0 || x >= COLS) return false;
    if (y < 0) return false;
    if (getCell(tower, x, y)) return false;
  }
  return true;
}

function computeLandingY(tower, piece) {
  const rotation = currentRotation(piece);
  const leftX = getLeftXForPiece(piece);
  let y = getTowerHeight(tower) + 8;
  while (!canPlaceCells(tower, leftX, y, rotation)) {
    y += 1;
  }
  while (y > 0 && canPlaceCells(tower, leftX, y - 1, rotation)) {
    y -= 1;
  }
  return { leftX, y };
}

function spawnNewPieceForTower(tower) {
  tower.activePiece = createPiece(tower);
  tower.activePiece.leftX = getLeftXForPiece(tower.activePiece);
  tower.activePiece.worldY = getPreviewTopRow(tower.activePiece);
  tower.latestResultText = `Départ : ${(tower.activePiece.spawnOffset >= 0 ? '+' : '') + tower.activePiece.spawnOffset} · Les joueurs choisissent.`;
  tower.latestVoteText = 'Aucune validation';
}

function spawnNewPieces() {
  for (const tower of towers) {
    spawnNewPieceForTower(tower);
  }
  phase = 'decision';
  phaseStartedAt = performance.now();
}

function beginDropForTower(tower, now) {
  const piece = tower.activePiece;
  if (!piece || piece.dropStarted) return;
  piece.dropStarted = true;
  piece.dropStartTime = now;
  piece.dropStartY = getPreviewTopRow(piece);
  piece.worldY = piece.dropStartY;
  const landing = computeLandingY(tower, piece);
  piece.leftX = landing.leftX;
  piece.targetY = landing.y;
}

function tallyRotationFromLocked(submissions) {
  const counts = [0, 0, 0, 0];
  let locked = 0;
  for (const selection of submissions.values()) {
    if (!selection.locked) continue;
    const turns = ((selection.rotationTurns % 4) + 4) % 4;
    counts[turns] += 1;
    locked += 1;
  }
  return { counts, locked };
}

function pickRotationWinner(counts) {
  let winner = 0;
  let best = -1;
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] > best) {
      best = counts[i];
      winner = i;
    }
  }
  return winner;
}

function finalizeDecisionForTower(tower) {
  const piece = tower.activePiece;
  if (!piece) return;

  const { counts, locked } = tallyRotationFromLocked(piece.submissions);
  let movementSum = 0;
  for (const selection of piece.submissions.values()) {
    if (!selection.locked) continue;
    movementSum += selection.movement;
  }

  piece.lockedCount = locked;
  piece.rotationWinner = pickRotationWinner(counts);
  piece.rotationIndex = piece.rotationWinner;
  piece.movementSum = clamp(movementSum, -MAX_MOVE, MAX_MOVE);
  piece.leftX = getLeftXForPiece(piece);
  piece.worldY = getPreviewTopRow(piece);

  tower.latestResultText = `Départ ${(piece.spawnOffset >= 0 ? '+' : '') + piece.spawnOffset} · Rot. ${ROTATION_LABELS[piece.rotationWinner]} · Dépl. ${piece.movementSum >= 0 ? '+' : ''}${piece.movementSum}`;
  tower.latestVoteText = `${locked} joueur(s) ont validé`;
}

function finalizeDecisions(now) {
  for (const tower of towers) {
    finalizeDecisionForTower(tower);
    beginDropForTower(tower, now);
  }
  phase = 'drop';
  phaseStartedAt = now;
}

function landActivePiece(tower) {
  const piece = tower.activePiece;
  if (!piece || piece.landed) return;
  const rotation = currentRotation(piece);
  for (const cell of rotation.cells) {
    const x = piece.leftX + cell.x;
    const y = piece.targetY + cell.y;
    setCell(tower, x, y, {
      x,
      y,
      pieceId: piece.id,
      shapeKey: piece.shapeKey,
      towerId: tower.id
    });
  }
  piece.landed = true;
  resolveCrumbles(tower);
}

function getNeighbours(x, y) {
  return [
    { x: x + 1, y },
    { x: x - 1, y },
    { x, y: y + 1 },
    { x, y: y - 1 }
  ];
}

function findTopComponents(tower, cut) {
  const keys = [];
  for (const cell of tower.settledCells.values()) {
    if (cell.y >= cut) keys.push(keyFor(cell.x, cell.y));
  }
  const available = new Set(keys);
  const components = [];

  while (available.size) {
    const firstKey = available.values().next().value;
    const [sx, sy] = firstKey.split(',').map(Number);
    const queue = [{ x: sx, y: sy }];
    const cells = [];
    available.delete(firstKey);

    while (queue.length) {
      const node = queue.shift();
      cells.push(node);
      for (const next of getNeighbours(node.x, node.y)) {
        if (next.y < cut) continue;
        const nextKey = keyFor(next.x, next.y);
        if (available.has(nextKey)) {
          available.delete(nextKey);
          queue.push(next);
        }
      }
    }

    components.push(cells);
  }

  return components;
}

function spawnFallingChunk(tower, cells, direction = 0) {
  if (!cells.length) return;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const cell of cells) {
    if (cell.x < minX) minX = cell.x;
    if (cell.x > maxX) maxX = cell.x;
    if (cell.y < minY) minY = cell.y;
    if (cell.y > maxY) maxY = cell.y;
  }

  const centerX = (minX + maxX + 1) / 2;
  const centerY = (minY + maxY + 1) / 2;
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const driftDir = direction === 0 ? (centerX < COLS / 2 ? -1 : 1) : Math.sign(direction);

  const pivotX = driftDir > 0 ? minX + 0.15 : maxX + 0.85;
  const pivotY = minY + 0.1;
  const pivotOffsetX = pivotX - centerX;
  const pivotOffsetY = pivotY - centerY;

  tower.fallingChunks.push({
    x: centerX,
    y: centerY,
    angle: 0,
    angularVelocity: driftDir * 0.028,
    angularAcceleration: driftDir * 0.006,
    detachAngle: 0.95 + Math.min(0.35, height * 0.03),
    mode: 'pivot',
    pivotWorldX: pivotX,
    pivotWorldY: pivotY,
    pivotOffsetX,
    pivotOffsetY,
    vx: 0,
    vy: 0,
    spin: 0,
    gravity: 0.22,
    cells: cells.map((cell) => ({
      dx: cell.x + 0.5 - centerX,
      dy: cell.y + 0.5 - centerY,
      shapeKey: cell.shapeKey || null,
      towerId: cell.towerId || tower.id
    })),
    minDx: minX + 0.5 - centerX,
    maxDx: maxX + 0.5 - centerX,
    minDy: minY + 0.5 - centerY,
    maxDy: maxY + 0.5 - centerY,
    alpha: 1,
    width,
    height
  });
}

function resolveCrumbles(tower) {
  let changed = true;
  while (changed) {
    changed = false;
    const towerHeight = getTowerHeight(tower);
    let unstableGroup = null;
    let unstableDirection = 0;

    for (let cut = 1; cut < towerHeight; cut++) {
      const components = findTopComponents(tower, cut);

      for (const component of components) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        const supportXs = [];
        const componentSet = new Set(component.map((cell) => keyFor(cell.x, cell.y)));

        for (const cell of component) {
          if (cell.x < minX) minX = cell.x;
          if (cell.x > maxX) maxX = cell.x;
          if (cell.y < minY) minY = cell.y;
          if (cell.y > maxY) maxY = cell.y;

          const belowKey = keyFor(cell.x, cell.y - 1);
          if (cell.y > 0 && tower.settledCells.has(belowKey) && !componentSet.has(belowKey)) {
            supportXs.push(cell.x);
          }
        }

        const height = maxY - minY + 1;
        if (height < 3) continue;

        if (supportXs.length === 0) {
          unstableGroup = component;
          unstableDirection = ((minX + maxX + 1) / 2) < COLS / 2 ? -1 : 1;
          break;
        }

        const supportMinX = Math.min(...supportXs);
        const supportMaxX = Math.max(...supportXs);
        const leftOverhang = supportMinX - minX;
        const rightOverhang = maxX - supportMaxX;
        const imbalance = Math.abs(rightOverhang - leftOverhang);
        const strongestOverhang = Math.max(leftOverhang, rightOverhang);

        if (strongestOverhang >= 2 && imbalance >= 2) {
          unstableGroup = component;
          unstableDirection = rightOverhang > leftOverhang ? 1 : -1;
          break;
        }
      }

      if (unstableGroup) break;
    }

    if (unstableGroup && unstableGroup.length) {
      changed = true;
      const fallingCells = unstableGroup.map((cell) => getCell(tower, cell.x, cell.y) || { ...cell, towerId: tower.id });
      unstableGroup.forEach((cell) => removeCell(tower, cell.x, cell.y));
      spawnFallingChunk(tower, fallingCells, unstableDirection);
    }
  }
}

function updateFallingChunks(tower, deltaMs) {
  const delta = deltaMs / 16.6667;
  tower.fallingChunks = tower.fallingChunks.filter((chunk) => {
    if (chunk.mode === 'pivot') {
      chunk.angularVelocity += chunk.angularAcceleration * delta;
      chunk.angle += chunk.angularVelocity * delta;
      chunk.pivotWorldX += Math.sign(chunk.angularAcceleration || 1) * 0.01 * delta;
      chunk.pivotWorldY -= 0.03 * delta;

      const relX = -chunk.pivotOffsetX;
      const relY = -chunk.pivotOffsetY;
      const cos = Math.cos(chunk.angle);
      const sin = Math.sin(chunk.angle);
      chunk.x = chunk.pivotWorldX + relX * cos - relY * sin;
      chunk.y = chunk.pivotWorldY + relX * sin + relY * cos;

      if (Math.abs(chunk.angle) >= chunk.detachAngle) {
        const rX = chunk.x - chunk.pivotWorldX;
        const rY = chunk.y - chunk.pivotWorldY;
        chunk.mode = 'free';
        chunk.vx = (-rY * chunk.angularVelocity) + Math.sign(chunk.angularAcceleration || 1) * 0.12;
        chunk.vy = (rX * chunk.angularVelocity) - 0.35;
        chunk.spin = chunk.angularVelocity * 1.35;
      }
    } else {
      chunk.x += chunk.vx * delta;
      chunk.y += chunk.vy * delta;
      chunk.vx += Math.sign(chunk.vx || 1) * 0.008 * delta;
      chunk.vy -= chunk.gravity * delta;
      chunk.angle += chunk.spin * delta;
      chunk.spin *= Math.pow(0.996, delta);
    }

    chunk.alpha = Math.max(0.35, chunk.alpha - 0.0015 * delta);
    return chunk.y + chunk.maxDy > -16 && chunk.x + chunk.maxDx > -8 && chunk.x + chunk.minDx < COLS + 8;
  });
}

function receiveJoin(msg) {
  const pseudo = (msg.pseudo || '').trim();
  const towerId = Number(msg.towerId);
  if (!pseudo || !TOWER_IDS.includes(towerId)) return;

  for (const id of TOWER_IDS) {
    if (id !== towerId) {
      teamPlayers[id].delete(pseudo);
    }
  }

  teamPlayers[towerId].set(pseudo, { pseudo, towerId });
  renderPlayerHud();
}

function formatMovementText(value) {
  const movement = Number(value) || 0;
  if (movement === 0) return 'Reste';
  return movement > 0 ? `Droite ${movement}` : `Gauche ${Math.abs(movement)}`;
}

function formatRotationText(turns) {
  const normalized = ((Number(turns) || 0) % 4 + 4) % 4;
  if (normalized === 0) return 'Aucune rotation';
  if (normalized === 1) return '90°';
  if (normalized === 2) return '180°';
  return '270°';
}

function getPlayerChoiceSummary(towerId, pseudo) {
  const tower = getTowerById(towerId);
  const submission = tower?.activePiece?.submissions?.get(pseudo);
  if (!submission) return 'Aucune entrée';
  const lockText = submission.locked ? ' · validé' : ' · en cours';
  return `${formatRotationText(submission.rotationTurns)} · ${formatMovementText(submission.movement)}${lockText}`;
}

function getTowerFeedbackSummary(towerId) {
  const tower = getTowerById(towerId);
  const submissions = tower?.activePiece ? [...tower.activePiece.submissions.values()] : [];
  if (!submissions.length) {
    return { rotation: '—', movement: '—' };
  }

  const counts = [0, 0, 0, 0];
  let movementTotal = 0;
  let movementCount = 0;
  for (const selection of submissions) {
    const turns = ((Number(selection.rotationTurns) || 0) % 4 + 4) % 4;
    counts[turns] += 1;
    movementTotal += Number(selection.movement) || 0;
    movementCount += 1;
  }

  const rotationIndex = pickRotationWinner(counts);
  const movementAvg = movementCount ? Math.round((movementTotal / movementCount) * 10) / 10 : 0;
  let movementText = '0';
  if (movementAvg > 0) movementText = `+${movementAvg}`;
  else if (movementAvg < 0) movementText = `${movementAvg}`;

  return {
    rotation: ROTATION_LABELS[rotationIndex],
    movement: movementText
  };
}

function renderFeedback(targetEl, towerId) {
  if (!targetEl) return;
  const showValues = phase === 'drop' || gameEnded;
  const summary = getTowerFeedbackSummary(towerId);
  targetEl.innerHTML = `
    <div class="feedback-pill"><span class="feedback-label">Rotation</span><span class="feedback-value">${showValues ? escapeHtml(summary.rotation) : ''}</span></div>
    <div class="feedback-pill"><span class="feedback-label">Dépl.</span><span class="feedback-value">${showValues ? escapeHtml(summary.movement) : ''}</span></div>
  `;
}

function renderMemberPills(targetEl, towerId) {
  const players = [...teamPlayers[towerId].keys()].sort((a, b) => a.localeCompare(b, 'fr'));
  if (!players.length) {
    targetEl.innerHTML = '<div class="member-pill">Aucun joueur</div>'; // styled placeholder
    return;
  }
  targetEl.innerHTML = players.map((name) => `<div class="member-pill">${escapeHtml(name)}</div>`).join('');
}

function renderInputsList(targetEl, towerId, rightAligned = false) {
  const players = [...teamPlayers[towerId].keys()].sort((a, b) => a.localeCompare(b, 'fr'));
  if (!players.length) {
    targetEl.innerHTML = '<div class="input-empty">Aucun joueur connecté</div>';
    return;
  }

  targetEl.innerHTML = players.map((name) => {
    const summary = getPlayerChoiceSummary(towerId, name);
    return `<div class="input-row${rightAligned ? ' input-row-right' : ''}">
      <div class="input-name">${escapeHtml(name)}</div>
      <div class="input-choice">${escapeHtml(summary)}</div>
    </div>`;
  }).join('');
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderPlayerHud() {
  renderMemberPills(membersOneEl, 1);
  renderMemberPills(membersTwoEl, 2);
  renderFeedback(feedbackOneEl, 1);
  renderFeedback(feedbackTwoEl, 2);
  if (inputsOneEl) renderInputsList(inputsOneEl, 1, false);
  if (inputsTwoEl) renderInputsList(inputsTwoEl, 2, true);
}

function receiveSelection(msg) {
  if (gameEnded || phase !== 'decision') return;
  const tower = getTowerById(msg.towerId);
  if (!tower || !tower.activePiece) return;
  if (!msg.pseudo || msg.pieceId !== tower.activePiece.id) return;

  const rotationTurns = ((Number(msg.rotationTurns) || 0) % 4 + 4) % 4;
  const movement = clamp(Number(msg.movement) || 0, -MAX_MOVE, MAX_MOVE);
  const locked = Boolean(msg.locked);
  const existing = tower.activePiece.submissions.get(msg.pseudo);

  if (existing?.locked && !locked) return;

  tower.activePiece.submissions.set(msg.pseudo, {
    rotationTurns,
    movement,
    locked
  });

  renderPlayerHud();
}


function receiveMessage(msg) {
  if (msg.type === 'join') {
    receiveJoin(msg);
  }
  if (msg.type === 'selection') {
    receiveSelection(msg);
  }
  if (msg.type === 'restart') {
    clearState();
  }
}

function buildHudResultText() {
  return towers.map((tower) => `Tour ${tower.id} · ${tower.latestResultText}`).join('\n');
}

function buildHudVoteText() {
  return towers.map((tower) => `Tour ${tower.id} · ${tower.latestVoteText}`).join('\n');
}

function updateHud() {
  const towerOne = getTowerById(1);
  const towerTwo = getTowerById(2);
  heightOneEl.textContent = `${getTowerHeight(towerOne)} mètres`;
  heightTwoEl.textContent = `${getTowerHeight(towerTwo)} mètres`;
  renderPlayerHud();
}

function buildStatePayload(remainingMs, phaseTimeMs) {
  return {
    type: 'state',
    phase,
    phaseLabel: phase === 'decision' ? 'Décision' : (phase === 'drop' ? 'Chute' : 'Partie terminée'),
    phaseTimeLeft: `${Math.max(0, phaseTimeMs / 1000).toFixed(1)} s`,
    phaseTimeLeftMs: Math.max(0, phaseTimeMs),
    phaseDurationMs: phase === 'decision' ? DECISION_MS : DROP_MS,
    timeLeft: formatClock(remainingMs),
    towers: towers.map((tower) => ({
      id: tower.id,
      pieceId: tower.activePiece ? tower.activePiece.id : null,
      shapeKey: tower.activePiece ? tower.activePiece.shapeKey : null,
      towerHeight: getTowerHeight(tower),
      lockedCount: tower.activePiece ? [...tower.activePiece.submissions.values()].filter((s) => s.locked).length : 0,
      maxMove: MAX_MOVE,
      spawnOffset: tower.activePiece ? tower.activePiece.spawnOffset : 0,
      resultText: tower.latestResultText,
      voteText: tower.latestVoteText
    }))
  };
}

function maybeBroadcastState(now, remainingMs, phaseTimeMs) {
  if (now - lastStateBroadcast < 180) return;
  lastStateBroadcast = now;
  send(buildStatePayload(remainingMs, phaseTimeMs));
}

function drawTower(tower, originX, originY, boardWidth, boardHeight, cellSize, viewBottomRow, visibleRows, previewScreenY) {
  ctx.fillStyle = '#52ABC1';
  ctx.fillRect(originX, originY + boardHeight, boardWidth, Math.max(8, cellSize * 0.32));

  function drawCell(cellX, worldY, fill = '#111', cellData = null) {
    if (worldY < viewBottomRow || worldY >= viewBottomRow + visibleRows) return;
    const px = originX + cellX * cellSize;
    const py = originY + boardHeight - ((worldY - viewBottomRow) + 1) * cellSize;
    const rx = Math.round(px);
    const ry = Math.round(py);
    const rw = Math.ceil(cellSize);
    const rh = Math.ceil(cellSize);

    const texture = cellData && cellData.shapeKey && cellData.towerId
      ? getShapeImageForTower(cellData.towerId, cellData.shapeKey)
      : null;

    if (texture) {
      ctx.drawImage(texture, rx, ry, rw, rh);
    } else {
      ctx.fillStyle = fill;
      ctx.fillRect(rx, ry, rw, rh);
    }
  }

  for (const cell of tower.settledCells.values()) {
    drawCell(cell.x, cell.y, '#111', cell);
  }

  for (const chunk of tower.fallingChunks) {
    const cos = Math.cos(chunk.angle);
    const sin = Math.sin(chunk.angle);
    ctx.save();
    ctx.globalAlpha = chunk.alpha;
    for (const cell of chunk.cells) {
      const rotatedX = cell.dx * cos - cell.dy * sin;
      const rotatedY = cell.dx * sin + cell.dy * cos;
      const centerX = chunk.x + rotatedX;
      const centerY = chunk.y + rotatedY;
      if (centerY < viewBottomRow - 2 || centerY > viewBottomRow + visibleRows + 2) continue;
      const px = originX + centerX * cellSize - cellSize / 2;
      const py = originY + boardHeight - (centerY - viewBottomRow) * cellSize - cellSize / 2;
      const texture = cell.shapeKey && cell.towerId ? getShapeImageForTower(cell.towerId, cell.shapeKey) : null;
      if (texture) {
        ctx.drawImage(texture, px, py, cellSize, cellSize);
      } else {
        ctx.fillStyle = '#52ABC1';
        ctx.fillRect(px, py, cellSize, cellSize);
      }
    }
    ctx.restore();
  }

  if (tower.activePiece) {
    const rotation = currentRotation(tower.activePiece);
    let previewTopY = null;
    if (!tower.activePiece.dropStarted) {
      const pieceHeightPx = rotation.height * cellSize;
      const previewGap = Math.max(12, cellSize * 0.55);
      const timerClearTop = previewScreenY + Math.max(10, cellSize * 0.25);
      const targetTop = previewScreenY - pieceHeightPx / 2;
      const maxTop = originY - pieceHeightPx - previewGap;
      previewTopY = Math.round(Math.min(maxTop, Math.max(timerClearTop, targetTop)));
    }

    for (const cell of rotation.cells) {
      if (tower.activePiece.dropStarted) {
        drawCell(
          tower.activePiece.leftX + cell.x,
          tower.activePiece.worldY + cell.y,
          '#111',
          { shapeKey: tower.activePiece.shapeKey, towerId: tower.id }
        );
      } else {
        const rx = Math.round(originX + (tower.activePiece.leftX + cell.x) * cellSize);
        const ry = Math.round(previewTopY + (rotation.height - 1 - cell.y) * cellSize);
        const texture = getShapeImageForTower(tower.id, tower.activePiece.shapeKey);
        if (texture) {
          ctx.drawImage(texture, rx, ry, Math.ceil(cellSize), Math.ceil(cellSize));
        } else {
          ctx.fillStyle = '#52ABC1';
          ctx.fillRect(rx, ry, Math.ceil(cellSize), Math.ceil(cellSize));
        }
      }
    }
  }
}

function renderBoard() {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  const visibleRows = getVisibleRows();
  const viewBottomRow = cameraBottomRow;
  const totalCols = COLS * 2 + BOARD_GAP_COLS;
  const usableHeight = Math.max(260, canvasHeight - TOP_MARGIN - BOTTOM_MARGIN);
  const usableWidth = Math.max(320, canvasWidth - SIDE_MARGIN * 2);
  const cellSize = Math.min(usableHeight / visibleRows, usableWidth / totalCols) * 0.92;
  const boardWidth = COLS * cellSize;
  const boardHeight = visibleRows * cellSize;
  const gapWidth = BOARD_GAP_COLS * cellSize;
  const totalWidth = boardWidth * 2 + gapWidth;
  const startX = Math.round((canvasWidth - totalWidth) / 2);
  const originY = Math.round(canvasHeight - BOTTOM_MARGIN - boardHeight);


  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  for (let i = 0; i < 10; i++) {
    const bx = (canvasWidth / 10) * i + 28;
    const by = 28 + (i % 3) * 16;
    ctx.beginPath();
    ctx.arc(bx, by, 12 + (i % 4) * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  const seabed = ctx.createLinearGradient(0, originY + boardHeight - cellSize * 0.4, 0, canvasHeight);
  seabed.addColorStop(0, 'rgba(82,171,193,0.02)');
  seabed.addColorStop(1, 'rgba(82,171,193,0.24)');
  ctx.fillStyle = seabed;
  ctx.fillRect(0, originY + boardHeight - cellSize * 0.4, canvasWidth, canvasHeight - originY - boardHeight + cellSize * 0.5);

  const panelRadius = Math.max(18, cellSize * 0.7);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.roundRect(startX - cellSize * 0.9, originY - cellSize * 0.5, boardWidth + cellSize * 1.8, boardHeight + cellSize * 0.9, panelRadius);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(startX + boardWidth + gapWidth - cellSize * 0.9, originY - cellSize * 0.5, boardWidth + cellSize * 1.8, boardHeight + cellSize * 0.9, panelRadius);
  ctx.fill();

  const timerCircle = document.querySelector('.timer-circle');
  let previewCenterY = originY - cellSize * 2.2;
  if (timerCircle) {
    const rect = timerCircle.getBoundingClientRect();
    previewCenterY = rect.bottom + Math.max(8, cellSize * 0.2);
  }

  drawTower(getTowerById(1), startX, originY, boardWidth, boardHeight, cellSize, viewBottomRow, visibleRows, previewCenterY);
  drawTower(getTowerById(2), startX + boardWidth + gapWidth, originY, boardWidth, boardHeight, cellSize, viewBottomRow, visibleRows, previewCenterY);
}

function finishGame() {
  gameEnded = true;
  phase = 'ended';
  for (const tower of towers) {
    tower.activePiece = null;
    tower.latestVoteText = 'La partie est terminée.';
  }
  const height1 = getTowerHeight(getTowerById(1));
  const height2 = getTowerHeight(getTowerById(2));
  const winnerText = height1 === height2
    ? 'Égalité parfaite.'
    : (height1 > height2 ? 'Équipe A gagne.' : 'Équipe B gagne.');
  endHeightEl.textContent = `Équipe A : ${height1} m · Équipe B : ${height2} m · ${winnerText}`;

  if (winnerCardEl) {
    let winnerClass = 'winner-card ';
    let scoreText = '';
    if (height1 === height2) {
      winnerClass += 'winner-tie';
      scoreText = `${height1}m · ${height2}m`;
    } else if (height1 > height2) {
      winnerClass += 'winner-a';
      scoreText = `${height1}m`;
    } else {
      winnerClass += 'winner-b';
      scoreText = `${height2}m`;
    }
    winnerCardEl.className = winnerClass;
    if (winnerScoreEl) winnerScoreEl.textContent = scoreText;
  }

  endOverlayEl.hidden = false;
}

function update(now) {
  const delta = now - lastFrameTime;
  lastFrameTime = now;

  for (const tower of towers) {
    updateFallingChunks(tower, delta);
  }
  updateCamera(delta);

  const elapsed = now - gameStartedAt;
  const remainingMs = Math.max(0, GAME_DURATION_MS - elapsed);
  timerEl.textContent = formatClock(remainingMs);
  if (timerWaterEl) {
    const ratio = Math.max(0, Math.min(1, remainingMs / GAME_DURATION_MS));
    timerWaterEl.style.transform = `translateY(${(1 - ratio) * 100}%)`;
  }

  if (!gameEnded && elapsed >= GAME_DURATION_MS) {
    finishGame();
  }

  let phaseTimeMs = 0;

  if (!gameEnded) {
    phaseTimeMs = phase === 'decision'
      ? DECISION_MS - (now - phaseStartedAt)
      : DROP_MS - (now - phaseStartedAt);

    if (phase === 'decision') {
      for (const tower of towers) {
        const piece = tower.activePiece;
        if (!piece) continue;
        piece.leftX = getLeftXForPiece(piece);
        piece.worldY = getPreviewTopRow(piece);
        const lockedCount = [...piece.submissions.values()].filter((s) => s.locked).length;
        tower.latestResultText = 'Rotation majoritaire + déplacement total';
        tower.latestVoteText = `${lockedCount} joueur(s) ont validé`;
      }

      if (phaseTimeMs <= 0) {
        finalizeDecisions(now);
        phaseTimeMs = DROP_MS;
      }

      updateHud('Décision', `${Math.max(0, phaseTimeMs / 1000).toFixed(1)} s`, buildHudResultText(), buildHudVoteText());
    } else if (phase === 'drop') {
      let allLanded = true;
      for (const tower of towers) {
        const piece = tower.activePiece;
        if (!piece) continue;
        const t = clamp((now - piece.dropStartTime) / DROP_MS, 0, 1);
        const eased = 1 - Math.pow(1 - t, 3);
        piece.worldY = piece.dropStartY + (piece.targetY - piece.dropStartY) * eased;
        if (t >= 1) {
          piece.worldY = piece.targetY;
          if (!piece.landed) {
            landActivePiece(tower);
          }
        } else {
          allLanded = false;
        }
      }

      if (allLanded && remainingMs > 0) {
        spawnNewPieces();
        phaseTimeMs = DECISION_MS;
      }

      updateHud('Chute', `${Math.max(0, phaseTimeMs / 1000).toFixed(1)} s`, buildHudResultText(), buildHudVoteText());
    }
  } else {
    updateHud('Partie terminée', '0.0 s', buildHudResultText(), buildHudVoteText());
  }

  renderBoard();
  maybeBroadcastState(now, remainingMs, phase === 'ended' ? 0 : phaseTimeMs);
  requestAnimationFrame(update);
}

window.addEventListener('resize', resizeCanvas);

document.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (key === 'r') {
    clearState();
    return;
  }
  if (key === '1') {
    localTesterTowerId = 1;
    return;
  }
  if (key === '2') {
    localTesterTowerId = 2;
    return;
  }

  const tower = getTowerById(localTesterTowerId);
  if (gameEnded || !tower?.activePiece || phase !== 'decision') return;

  const current = tower.activePiece.submissions.get(LOCAL_TESTER) || { rotationTurns: 0, movement: 0, locked: false };
  if (current.locked) return;

  let changed = false;
  if (event.key === 'ArrowUp') {
    current.rotationTurns = (current.rotationTurns + 1) % 4;
    changed = true;
  }
  if (event.key === 'ArrowLeft') {
    current.movement = clamp(current.movement - 1, -MAX_MOVE, MAX_MOVE);
    changed = true;
  }
  if (event.key === 'ArrowRight') {
    current.movement = clamp(current.movement + 1, -MAX_MOVE, MAX_MOVE);
    changed = true;
  }
  if (event.key === 'Enter') {
    current.locked = true;
    changed = true;
  }

  if (changed) {
    receiveSelection({
      type: 'selection',
      pseudo: LOCAL_TESTER,
      towerId: localTesterTowerId,
      pieceId: tower.activePiece.id,
      rotationTurns: current.rotationTurns,
      movement: current.movement,
      locked: current.locked
    });
  }
});

async function renderControllerQrCode() {
  const qrBox = document.getElementById('qr-controller-code');
  if (!qrBox) return;

  try {
    const response = await fetch('/controller-url', { cache: 'no-store' });
    const data = await response.json();

    if (!data || !data.controllerUrl) return;

    qrBox.innerHTML = '';

    new QRCode(qrBox, {
      text: data.controllerUrl,
      width: 90,
      height: 90
    });
  } catch (error) {
    console.error('QR code error:', error);
  }
}

resizeCanvas();
loadShapeImages();
connectWebSocket();
clearState();
requestAnimationFrame(update);
renderControllerQrCode();