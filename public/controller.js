let ws;
let pseudo = '';
let selectedTowerId = 1;
let currentState = null;
let currentPhase = 'decision';
let localSelection = {
  pieceId: null,
  shapeKey: null,
  rotationTurns: 0,
  movement: 0,
  spawnOffset: 0,
  locked: false
};

let onboardStep = 1;
let onboardWaitingForLandscape = false;
let onboardAdvanceLock = false;
let onboardLastAdvance = 0;
const ONBOARD_ADVANCE_COOLDOWN = 700;

const loginScreen = document.getElementById('login-screen');
const onboardScreen = document.getElementById('onboard-screen');
const onboardImage = document.getElementById('onboard-image');
const onboardFrame = document.getElementById('onboard-frame');
const onboardStartBtn = document.getElementById('onboard-start-btn');
const onboardNextBtn = document.getElementById('onboard-next-btn');
const onboardRotateOverlay = document.getElementById('onboard-rotate-overlay');
const controlScreen = document.getElementById('control-screen');
const pseudoInput = document.getElementById('pseudo-input');
const progressFill = document.getElementById('phase-progress-fill');
const previewCanvas = document.getElementById('shape-preview');
const previewCtx = previewCanvas.getContext('2d');
const rotateBtn = document.getElementById('rotate-btn');
const leftBtn = document.getElementById('left-btn');
const rightBtn = document.getElementById('right-btn');
const validateBtn = document.getElementById('validate-btn');
const teamDisplay = document.getElementById('team-display');
const towerPickButtons = Array.from(document.querySelectorAll('[data-tower-pick]'));

const MAX_MOVE = 12;
const COLS = 13;
const PREVIEW_ROWS = 14;

const SHAPE_MATRICES = {
  O: ['11', '11'],
  T: ['111', '010'],
  L: ['10', '10', '11'],
  J: ['01', '01', '11'],
  I: ['1', '1', '1', '1'],
  S: ['011', '110'],
  Z: ['110', '011']
};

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
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}

function resizePreviewCanvas() {
  const rect = previewCanvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const cssWidth = Math.max(320, Math.round(rect.width || 700));
  const cssHeight = Math.max(180, Math.round(rect.height || 360));
  const targetWidth = Math.round(cssWidth * dpr);
  const targetHeight = Math.round(cssHeight * dpr);

  if (previewCanvas.width !== targetWidth || previewCanvas.height !== targetHeight) {
    previewCanvas.width = targetWidth;
    previewCanvas.height = targetHeight;
  }

  previewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width: cssWidth, height: cssHeight };
}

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

function getRotatedMatrix(shapeKey, turns) {
  let matrix = matrixToGrid(SHAPE_MATRICES[shapeKey] || ['11']);
  const count = ((turns % 4) + 4) % 4;
  for (let i = 0; i < count; i++) {
    matrix = rotateMatrixCW(matrix);
  }
  return matrix;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onopen = () => {};

  ws.onclose = () => {
    setTimeout(connectWebSocket, 1200);
  };

  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }

    if (msg.type === 'state') {
      currentState = msg;
      applyState(msg);
    }
  };
}

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function updateTeamDisplay() {
  if (!teamDisplay) return;
  teamDisplay.textContent = selectedTowerId === 1 ? 'Équipe A' : 'Équipe B';
  teamDisplay.classList.toggle('team-badge-controller-a', selectedTowerId === 1);
  teamDisplay.classList.toggle('team-badge-controller-b', selectedTowerId === 2);
}

function setTowerChoice(towerId) {
  selectedTowerId = Number(towerId) || 1;
  towerPickButtons.forEach((btn) => {
    const active = Number(btn.dataset.towerPick) === selectedTowerId;
    btn.classList.toggle('tower-active', active);
  });
  updateTeamDisplay();
  drawPreview();
  if (currentState) applyState(currentState);
}

function resetSelectionForPiece(pieceId, shapeKey, spawnOffset = 0) {
  localSelection = {
    pieceId,
    shapeKey,
    rotationTurns: 0,
    movement: 0,
    spawnOffset,
    locked: false
  };
  syncSelectionUI();
  drawPreview();
  pushSelection(false);
}

function syncSelectionUI() {
  const enabled = currentPhase === 'decision' && !localSelection.locked && !!localSelection.pieceId;
  rotateBtn.disabled = !enabled;
  leftBtn.disabled = !enabled;
  rightBtn.disabled = !enabled;
  validateBtn.disabled = !enabled;
}

function getPreviewLeftX() {
  if (!localSelection.shapeKey) return Math.floor(COLS / 2) - 1;
  const matrix = getRotatedMatrix(localSelection.shapeKey, localSelection.rotationTurns);
  const width = matrix[0].length;
  const centerColumn = Math.floor(COLS / 2);
  const offset = (localSelection.spawnOffset || 0) + localSelection.movement;
  const leftX = centerColumn + offset - Math.floor((width - 1) / 2);
  return clamp(leftX, 0, COLS - width);
}

function drawPreviewCell(x, y, cellSize, boardX, boardY, image, towerId) {
  const px = boardX + x * cellSize;
  const py = boardY + y * cellSize;
  const rx = Math.round(px);
  const ry = Math.round(py);
  const rw = Math.ceil(cellSize);
  const rh = Math.ceil(cellSize);

  if (image && image.complete && image.naturalWidth > 0) {
    previewCtx.drawImage(image, rx, ry, rw, rh);
  } else {
    previewCtx.fillStyle = towerId === 1 ? '#7ea8c4' : '#88aab6';
    previewCtx.fillRect(rx, ry, rw, rh);
  }
}

function drawPreview() {
  const { width, height } = resizePreviewCanvas();
  previewCtx.clearRect(0, 0, width, height);

  const outerPaddingX = Math.min(width * 0.06, 30);
  const topReserved = Math.min(height * 0.18, 54);
  const bottomPadding = Math.min(height * 0.08, 20);
  const boardCols = COLS;
  const boardRows = PREVIEW_ROWS;
  const cellSize = Math.min(
    (width - outerPaddingX * 2) / boardCols,
    (height - topReserved - bottomPadding) / boardRows
  );
  const boardWidth = boardCols * cellSize;
  const boardHeight = boardRows * cellSize;
  const boardX = (width - boardWidth) / 2;
  const boardY = topReserved + (height - topReserved - bottomPadding - boardHeight) / 2;

  previewCtx.fillStyle = 'rgba(255,255,255,0.04)';
  previewCtx.beginPath();
  previewCtx.roundRect(boardX, boardY, boardWidth, boardHeight, 22);
  previewCtx.fill();

  previewCtx.save();
  previewCtx.beginPath();
  previewCtx.roundRect(boardX, boardY, boardWidth, boardHeight, 24);
  previewCtx.clip();

  previewCtx.strokeStyle = 'rgba(82,171,193,0.08)';
  previewCtx.lineWidth = 1;
  for (let col = 1; col < boardCols; col++) {
    const x = boardX + col * cellSize;
    previewCtx.beginPath();
    previewCtx.moveTo(x, boardY);
    previewCtx.lineTo(x, boardY + boardHeight);
    previewCtx.stroke();
  }
  for (let row = 1; row < boardRows; row++) {
    const y = boardY + row * cellSize;
    previewCtx.beginPath();
    previewCtx.moveTo(boardX, y);
    previewCtx.lineTo(boardX + boardWidth, y);
    previewCtx.stroke();
  }

  previewCtx.fillStyle = '#52ABC1';
  previewCtx.fillRect(boardX, boardY + boardHeight - cellSize * 1.05, boardWidth, cellSize * 1.05);

  if (!localSelection.shapeKey) {
    previewCtx.restore();
    return;
  }

  const matrix = getRotatedMatrix(localSelection.shapeKey, localSelection.rotationTurns);
  const pieceRows = matrix.length;
  const pieceCols = matrix[0].length;
  const leftX = getPreviewLeftX();
  const pieceTopRow = 3;
  const texture = getShapeImageForTower(selectedTowerId, localSelection.shapeKey);

  for (let row = 0; row < pieceRows; row++) {
    for (let col = 0; col < pieceCols; col++) {
      if (matrix[row][col] !== '1') continue;
      drawPreviewCell(leftX + col, pieceTopRow + row, cellSize, boardX, boardY, texture, selectedTowerId);
    }
  }

  previewCtx.restore();
}

function applyState(state) {
  currentPhase = state.phase || 'decision';
  const duration = state.phaseDurationMs || 1;
  const progress = Math.max(0, Math.min(1, (state.phaseTimeLeftMs || 0) / duration));
  progressFill.style.width = `${(progress * 100).toFixed(2)}%`;

  const towerState = (state.towers || []).find((tower) => tower.id === selectedTowerId) || null;
  const incomingPieceId = towerState?.pieceId ?? null;
  const incomingShapeKey = towerState?.shapeKey ?? null;
  const incomingSpawnOffset = towerState?.spawnOffset ?? 0;

  if (incomingPieceId !== localSelection.pieceId) {
    resetSelectionForPiece(incomingPieceId, incomingShapeKey, incomingSpawnOffset);
  } else {
    let needsRedraw = false;
    if (incomingShapeKey && incomingShapeKey !== localSelection.shapeKey) {
      localSelection.shapeKey = incomingShapeKey;
      needsRedraw = true;
    }
    if (incomingSpawnOffset !== localSelection.spawnOffset) {
      localSelection.spawnOffset = incomingSpawnOffset;
      needsRedraw = true;
    }
    if (needsRedraw) drawPreview();
  }

  if (!towerState && localSelection.pieceId !== null) {
    resetSelectionForPiece(null, null, 0);
  }

  syncSelectionUI();
}

function pushSelection(locked = localSelection.locked) {
  if (!pseudo || !localSelection.pieceId) return;
  send({
    type: 'selection',
    pseudo,
    towerId: selectedTowerId,
    pieceId: localSelection.pieceId,
    rotationTurns: localSelection.rotationTurns,
    movement: localSelection.movement,
    locked: Boolean(locked)
  });
}

function submitSelection() {
  if (!pseudo || !localSelection.pieceId || localSelection.locked || currentPhase !== 'decision') return;
  localSelection.locked = true;
  syncSelectionUI();
  pushSelection(true);
}

function rotateLocal() {
  if (currentPhase !== 'decision' || localSelection.locked) return;
  localSelection.rotationTurns = (localSelection.rotationTurns + 1) % 4;
  drawPreview();
  pushSelection(false);
}

function moveLocal(direction) {
  if (currentPhase !== 'decision' || localSelection.locked) return;
  localSelection.movement = clamp(localSelection.movement + direction, -MAX_MOVE, MAX_MOVE);
  drawPreview();
  pushSelection(false);
}

document.getElementById('spawn-btn').addEventListener('click', () => {
  pseudo = pseudoInput.value.trim() || 'Équipe';
  loginScreen.style.display = 'none';
  controlScreen.style.display = 'block';
  document.body.classList.add('controller-active');
  updateTeamDisplay();
  send({ type: 'join', pseudo, towerId: selectedTowerId });
  syncSelectionUI();
  drawPreview();
  if (currentState) applyState(currentState);
});

pseudoInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    document.getElementById('spawn-btn').click();
  }
});

towerPickButtons.forEach((btn) => {
  btn.addEventListener('click', () => setTowerChoice(btn.dataset.towerPick));
});

function bindControl(button, handler) {
  let lastPointerActivation = 0;

  button.addEventListener('pointerup', (event) => {
    if (event.pointerType && event.pointerType !== 'mouse') {
      event.preventDefault();
      lastPointerActivation = Date.now();
      handler();
    }
  }, { passive: false });

  button.addEventListener('click', (event) => {
    if (Date.now() - lastPointerActivation < 450) {
      event.preventDefault();
      return;
    }
    handler();
  });
}

bindControl(rotateBtn, rotateLocal);
bindControl(leftBtn, () => moveLocal(-1));
bindControl(rightBtn, () => moveLocal(1));
bindControl(validateBtn, submitSelection);

window.addEventListener('resize', () => {
  drawPreview();
  if (onboardWaitingForLandscape || (onboardStep >= 2 && onboardStep <= 4)) {
    updateOnboarding();
  }
});

window.addEventListener('orientationchange', () => {
  setTimeout(() => {
    drawPreview();
    if (onboardWaitingForLandscape || (onboardStep >= 2 && onboardStep <= 4)) {
      updateOnboarding();
    }
  }, 120);
});

function controllerViewportLocked() {
  return controlScreen.style.display !== 'none';
}

function isAllowedInteractiveTarget(target) {
  return !!target.closest('.control-btn, .tower-pick-btn, #spawn-btn, #pseudo-input, #onboard-start-btn, #onboard-next-btn');
}

function preventViewportChange(event) {
  if (!controllerViewportLocked()) return;
  if (isAllowedInteractiveTarget(event.target)) return;
  event.preventDefault();
}

['touchmove', 'wheel', 'gesturestart', 'gesturechange', 'gestureend'].forEach((type) => {
  document.addEventListener(type, preventViewportChange, { passive: false });
});

document.addEventListener('touchstart', (event) => {
  if (!controllerViewportLocked()) return;
  if (!isAllowedInteractiveTarget(event.target) && event.touches && event.touches.length > 0) {
    event.preventDefault();
  }
}, { passive: false });

window.addEventListener('scroll', () => {
  if (controllerViewportLocked()) {
    window.scrollTo(0, 0);
  }
}, { passive: true });

function isLandscapeOnboard() {
  return window.innerWidth > window.innerHeight;
}

function setOnboardFrameMode(mode) {
  if (!onboardFrame) return;
  onboardFrame.classList.toggle('onboard-frame-portrait', mode === 'portrait');
  onboardFrame.classList.toggle('onboard-frame-landscape', mode === 'landscape');
}

function showRotatePrompt() {
  onboardWaitingForLandscape = true;
  setOnboardFrameMode('portrait');
  onboardImage.hidden = true;
  onboardStartBtn.hidden = true;
  onboardNextBtn.hidden = true;
  onboardRotateOverlay.hidden = false;
}

function showOnboardImage(step) {
  onboardWaitingForLandscape = false;
  onboardStep = step;
  onboardRotateOverlay.hidden = true;
  onboardImage.hidden = false;
  onboardImage.src = `/assets/images/onboard/${step}.png`;

  if (step === 1) {
    setOnboardFrameMode('portrait');
    onboardStartBtn.hidden = false;
    onboardNextBtn.hidden = true;
  } else {
    setOnboardFrameMode('landscape');
    onboardStartBtn.hidden = true;
    onboardNextBtn.hidden = false;
  }
}

function finishOnboarding() {
  onboardStep = 5;
  onboardWaitingForLandscape = false;
  onboardScreen.style.display = 'none';
  if (loginScreen) loginScreen.style.display = 'flex';
}

function updateOnboarding() {
  if (!onboardScreen) return;

  if (onboardStep === 1 && !onboardWaitingForLandscape) {
    showOnboardImage(1);
    return;
  }

  if (onboardWaitingForLandscape) {
    if (isLandscapeOnboard()) {
      showOnboardImage(2);
    } else {
      showRotatePrompt();
    }
    return;
  }

  if (onboardStep >= 2 && onboardStep <= 4) {
    if (!isLandscapeOnboard()) {
      showRotatePrompt();
      return;
    }
    showOnboardImage(onboardStep);
    return;
  }

  finishOnboarding();
}

function canAdvanceOnboarding() {
  const now = Date.now();
  if (onboardAdvanceLock) return false;
  if (now - onboardLastAdvance < ONBOARD_ADVANCE_COOLDOWN) return false;
  return true;
}

function lockOnboardingAdvance() {
  onboardAdvanceLock = true;
  onboardLastAdvance = Date.now();
  window.setTimeout(() => {
    onboardAdvanceLock = false;
  }, ONBOARD_ADVANCE_COOLDOWN);
}

function advanceOnboarding() {
  if (!canAdvanceOnboarding()) return;
  lockOnboardingAdvance();

  if (onboardStep === 1) {
    showRotatePrompt();
    return;
  }

  if (onboardStep >= 2 && onboardStep < 4) {
    showOnboardImage(onboardStep + 1);
    return;
  }

  if (onboardStep === 4) {
    finishOnboarding();
  }
}

function bindOnboardTap(button, handler) {
  if (!button) return;

  let suppressClickUntil = 0;

  button.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'mouse') return;

    event.preventDefault();
    event.stopPropagation();

    suppressClickUntil = Date.now() + 800;
    handler();
  }, { passive: false });

  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();

    if (Date.now() < suppressClickUntil) return;

    handler();
  }, { passive: false });
}

bindOnboardTap(onboardStartBtn, () => {
  advanceOnboarding();
});

bindOnboardTap(onboardNextBtn, () => {
  if (!isLandscapeOnboard()) return;
  advanceOnboarding();
});

loadShapeImages();
connectWebSocket();
setTowerChoice(1);
syncSelectionUI();
drawPreview();
updateOnboarding();

let lastTouchEnd = 0;

document.addEventListener('dblclick', (e) => {
  if (controllerViewportLocked()) {
    e.preventDefault();
  }
}, { passive: false });

document.addEventListener('touchend', (e) => {
  if (!controllerViewportLocked()) return;
  const now = Date.now();
  const allow = isAllowedInteractiveTarget(e.target);
  if (!allow && now - lastTouchEnd <= 400) {
    e.preventDefault();
  }
  lastTouchEnd = now;
}, { passive: false });