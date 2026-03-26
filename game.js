(() => {
  "use strict";

  const COLS = 10;
  const ROWS = 20;
  const LOCK_DELAY = 500;
  const DAS_DELAY = 170;
  const DAS_REPEAT = 50;
  const COLORS = {
    I: "#00f0ff", O: "#f0f000", T: "#a855f7",
    S: "#00f060", Z: "#f04040", J: "#4080f0", L: "#f0a020",
  };
  const GHOST_ALPHA = 0.18;
  const SHAPES = {
    I: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]],
    O: [[1,1],[1,1]],
    T: [[0,1,0],[1,1,1],[0,0,0]],
    S: [[0,1,1],[1,1,0],[0,0,0]],
    Z: [[1,1,0],[0,1,1],[0,0,0]],
    J: [[1,0,0],[1,1,1],[0,0,0]],
    L: [[0,0,1],[1,1,1],[0,0,0]],
  };
  const KICKS_JLSTZ = [
    [[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]],
    [[0,0],[1,0],[1,-1],[0,2],[1,2]],
    [[0,0],[1,0],[1,1],[0,-2],[1,-2]],
    [[0,0],[-1,0],[-1,-1],[0,2],[-1,2]],
  ];
  const KICKS_I = [
    [[0,0],[-2,0],[1,0],[-2,-1],[1,2]],
    [[0,0],[2,0],[-1,0],[2,1],[-1,-2]],
    [[0,0],[-1,0],[2,0],[-1,2],[2,-1]],
    [[0,0],[1,0],[-2,0],[1,-2],[-2,1]],
  ];
  const POINTS = [0, 100, 300, 500, 800];
  const LEVEL_LINES = 10;

  // ── Dynamic sizing ─────────────────────────────────────────
  let blockSize = 30;
  let previewBlock = 18;

  // ── DOM refs ───────────────────────────────────────────────
  const canvas  = document.getElementById("game-canvas");
  const ctx     = canvas.getContext("2d");
  const holdCanvas = document.getElementById("hold-canvas");
  const holdCtx    = holdCanvas.getContext("2d");
  const nextCanvas = document.getElementById("next-canvas");
  const nextCtx    = nextCanvas.getContext("2d");
  const overlay        = document.getElementById("overlay");
  const overlayTitle   = document.getElementById("overlay-title");
  const overlayMessage = document.getElementById("overlay-message");
  const startBtn = document.getElementById("start-btn");
  const scoreEl  = document.getElementById("score");
  const levelEl  = document.getElementById("level");
  const linesEl  = document.getElementById("lines");
  const root     = document.documentElement;

  // ── Audio ──────────────────────────────────────────────────
  let audioCtx;
  function beep(freq, dur, vol = 0.08) {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = "square";
      osc.frequency.value = freq;
      g.gain.value = vol;
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      osc.connect(g).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur);
    } catch (_) {}
  }
  const sfx = {
    move:     () => beep(220, 0.05),
    rotate:   () => beep(330, 0.06),
    drop:     () => beep(110, 0.12, 0.12),
    clear:    () => beep(520, 0.15, 0.1),
    tetris:   () => { beep(520,0.1); setTimeout(()=>beep(660,0.1),80); setTimeout(()=>beep(880,0.15),160); },
    gameover: () => { beep(200,0.3,0.1); setTimeout(()=>beep(150,0.4,0.1),200); },
    hold:     () => beep(400, 0.05),
  };

  // ── Game state ─────────────────────────────────────────────
  let board, piece, nextQueue, holdPiece, canHold;
  let score, level, totalLines;
  let dropInterval, dropTimer, lockTimer;
  let gameState = "idle";
  let lastTime, animFrame;
  const keys = {};
  let dasDir = 0, dasTimer = 0, dasActive = false;

  // ── Resize system ──────────────────────────────────────────
  function getLayout() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vh < 500 && vw > vh) return "landscape";
    if (vw <= 479)            return "small";
    if (vw <= 639)            return "medium";
    return "desktop";
  }

  function computeSizes() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const layout = getLayout();
    const isTouch = matchMedia("(hover:none) and (pointer:coarse)").matches;

    let headerH, controlsH, topBarH, sidePanelW, gapPx, padX;

    if (layout === "landscape") {
      headerH = 0;
      controlsH = 0;
      topBarH = 0;
      sidePanelW = Math.min(vw * 0.14, 90);
      gapPx = 4;
      padX = 8 + (isTouch ? 50 : 0);

      const availH = vh - 8;
      const availW = vw - sidePanelW * 2 - gapPx * 2 - padX;
      blockSize = Math.max(10, Math.min(Math.floor(availH / ROWS), Math.floor(availW / COLS)));

    } else if (layout === "small") {
      headerH = 30;
      controlsH = isTouch ? 110 : 30;
      topBarH = 0;
      gapPx = 6;

      const topPanelH = 60;
      const availH = vh - headerH - controlsH - topPanelH - gapPx * 2 - 8;
      const availW = vw - 12;
      blockSize = Math.max(10, Math.min(Math.floor(availH / ROWS), Math.floor(availW / COLS)));

    } else if (layout === "medium") {
      headerH = 36;
      controlsH = isTouch ? 110 : 30;
      sidePanelW = Math.min(vw * 0.16, 95);
      gapPx = 8;
      padX = 12;

      const availH = vh - headerH - controlsH - 10;
      const availW = vw - sidePanelW * 2 - gapPx * 2 - padX;
      blockSize = Math.max(10, Math.min(Math.floor(availH / ROWS), Math.floor(availW / COLS)));

    } else {
      headerH = Math.min(vh * 0.06, 50);
      controlsH = isTouch ? 110 : 36;
      sidePanelW = Math.min(vw * 0.17, 140);
      gapPx = Math.min(vw * 0.015, 18);
      padX = 40;

      const availH = vh - headerH - controlsH - 12;
      const availW = vw - sidePanelW * 2 - gapPx * 2 - padX;
      blockSize = Math.max(14, Math.min(Math.floor(availH / ROWS), Math.floor(availW / COLS), 36));
    }

    previewBlock = Math.max(7, Math.round(blockSize * 0.45));
    if (layout === "small") {
      previewBlock = Math.max(7, Math.min(previewBlock, 11));
    } else if (layout === "landscape") {
      previewBlock = Math.max(7, Math.min(previewBlock, 12));
    } else if (layout === "medium") {
      previewBlock = Math.max(7, Math.min(previewBlock, 13));
    }
  }

  function applyCanvasSizes() {
    canvas.width  = COLS * blockSize;
    canvas.height = ROWS * blockSize;

    const pvW = previewBlock * 5;
    const pvH = Math.round(previewBlock * 3);
    holdCanvas.width  = pvW;
    holdCanvas.height = pvH;

    const nextSlotH = previewBlock * 2.8;
    const nextH = Math.round(nextSlotH * 3);
    nextCanvas.width  = pvW;
    nextCanvas.height = nextH;

    root.style.setProperty("--board-h", canvas.height + "px");
    root.style.setProperty("--pv-size", pvW + 10 + "px");
  }

  function resize() {
    computeSizes();
    applyCanvasSizes();
    redrawAll();
  }

  function redrawAll() {
    drawBoard();
    drawHold();
    drawNext();
  }

  let resizeTimeout;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(resize, 60);
  });
  window.addEventListener("orientationchange", () => setTimeout(resize, 200));

  // ── Board helpers ──────────────────────────────────────────
  function createBoard() {
    return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  }

  function isValid(shape, row, col) {
    for (let r = 0; r < shape.length; r++)
      for (let c = 0; c < shape[r].length; c++) {
        if (!shape[r][c]) continue;
        const nr = row + r, nc = col + c;
        if (nc < 0 || nc >= COLS || nr >= ROWS) return false;
        if (nr >= 0 && board[nr][nc]) return false;
      }
    return true;
  }

  function lockPiece() {
    const { shape, row, col, type } = piece;
    for (let r = 0; r < shape.length; r++)
      for (let c = 0; c < shape[r].length; c++) {
        if (!shape[r][c]) continue;
        if (row + r < 0) { endGame(); return; }
        board[row + r][col + c] = type;
      }
    clearLines();
    spawnPiece();
  }

  function clearLines() {
    let cleared = 0;
    for (let r = ROWS - 1; r >= 0; r--) {
      if (board[r].every(c => c !== null)) {
        board.splice(r, 1);
        board.unshift(Array(COLS).fill(null));
        cleared++;
        r++;
      }
    }
    if (cleared) {
      totalLines += cleared;
      score += POINTS[cleared] * level;
      const nl = Math.floor(totalLines / LEVEL_LINES) + 1;
      if (nl > level) level = nl;
      dropInterval = getSpeed();
      updateUI();
      cleared === 4 ? sfx.tetris() : sfx.clear();
    }
  }

  function getSpeed() {
    return Math.max(50, 1000 - (level - 1) * 80);
  }

  // ── Piece logic ────────────────────────────────────────────
  function randomBag() {
    const t = ["I","O","T","S","Z","J","L"];
    for (let i = t.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [t[i], t[j]] = [t[j], t[i]];
    }
    return t;
  }

  function fillQueue() {
    while (nextQueue.length < 4) nextQueue.push(...randomBag());
  }

  function makePiece(type) {
    const shape = SHAPES[type].map(r => [...r]);
    return { type, shape, row: type === "I" ? -1 : 0, col: Math.floor((COLS - shape[0].length) / 2), rotation: 0 };
  }

  function spawnPiece() {
    fillQueue();
    piece = makePiece(nextQueue.shift());
    canHold = true;
    lockTimer = 0;
    if (!isValid(piece.shape, piece.row, piece.col)) endGame();
  }

  function rotateCW(shape) {
    const n = shape.length;
    const rot = Array.from({ length: n }, () => Array(n).fill(0));
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        rot[c][n - 1 - r] = shape[r][c];
    return rot;
  }

  function tryRotate() {
    const ns = rotateCW(piece.shape);
    const kicks = piece.type === "I" ? KICKS_I : KICKS_JLSTZ;
    for (const [dx, dy] of kicks[piece.rotation]) {
      if (isValid(ns, piece.row - dy, piece.col + dx)) {
        piece.shape = ns;
        piece.col += dx;
        piece.row -= dy;
        piece.rotation = (piece.rotation + 1) % 4;
        sfx.rotate();
        return true;
      }
    }
    return false;
  }

  function ghostRow() {
    let r = piece.row;
    while (isValid(piece.shape, r + 1, piece.col)) r++;
    return r;
  }

  function hardDrop() {
    const gr = ghostRow();
    score += (gr - piece.row) * 2;
    piece.row = gr;
    sfx.drop();
    lockPiece();
    updateUI();
  }

  function holdSwap() {
    if (!canHold) return;
    canHold = false;
    sfx.hold();
    if (holdPiece) {
      const tmp = holdPiece;
      holdPiece = piece.type;
      piece = makePiece(tmp);
    } else {
      holdPiece = piece.type;
      spawnPiece();
    }
  }

  // ── Drawing ────────────────────────────────────────────────
  function drawBlock(cx, x, y, color, sz, alpha = 1) {
    const pad = Math.max(1, Math.round(sz * 0.04));
    const hl  = Math.max(1, Math.round(sz * 0.1));
    cx.globalAlpha = alpha;
    cx.fillStyle = color;
    cx.fillRect(x + pad, y + pad, sz - pad * 2, sz - pad * 2);
    cx.fillStyle = "rgba(255,255,255,0.18)";
    cx.fillRect(x + pad, y + pad, sz - pad * 2, hl);
    cx.fillRect(x + pad, y + pad, hl, sz - pad * 2);
    cx.fillStyle = "rgba(0,0,0,0.25)";
    cx.fillRect(x + pad, y + sz - pad - hl, sz - pad * 2, hl);
    cx.fillRect(x + sz - pad - hl, y + pad, hl, sz - pad * 2);
    cx.globalAlpha = 1;
  }

  function drawBoard() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "rgba(255,255,255,0.03)";
    ctx.lineWidth = 1;
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        ctx.strokeRect(c * blockSize, r * blockSize, blockSize, blockSize);

    if (board)
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++)
          if (board[r][c])
            drawBlock(ctx, c * blockSize, r * blockSize, COLORS[board[r][c]], blockSize);

    if (!piece) return;

    const gr = ghostRow();
    for (let r = 0; r < piece.shape.length; r++)
      for (let c = 0; c < piece.shape[r].length; c++) {
        if (!piece.shape[r][c]) continue;
        if (gr + r >= 0)
          drawBlock(ctx, (piece.col+c)*blockSize, (gr+r)*blockSize, COLORS[piece.type], blockSize, GHOST_ALPHA);
      }

    for (let r = 0; r < piece.shape.length; r++)
      for (let c = 0; c < piece.shape[r].length; c++) {
        if (!piece.shape[r][c]) continue;
        if (piece.row + r >= 0)
          drawBlock(ctx, (piece.col+c)*blockSize, (piece.row+r)*blockSize, COLORS[piece.type], blockSize);
      }
  }

  function pieceBounds(shape) {
    let minR = shape.length, maxR = 0, minC = shape[0].length, maxC = 0;
    for (let r = 0; r < shape.length; r++)
      for (let c = 0; c < shape[r].length; c++)
        if (shape[r][c]) {
          minR = Math.min(minR, r); maxR = Math.max(maxR, r);
          minC = Math.min(minC, c); maxC = Math.max(maxC, c);
        }
    return { minR, maxR, minC, maxC };
  }

  function drawPreview(cx, cw, ch, type, offsetY = 0) {
    if (!type) return;
    const shape = SHAPES[type];
    const { minR, maxR, minC, maxC } = pieceBounds(shape);
    const pw = (maxC - minC + 1) * previewBlock;
    const ph = (maxR - minR + 1) * previewBlock;
    const slotH = ch !== undefined ? Math.min(ch, previewBlock * 2.8) : previewBlock * 2.8;
    const ox = (cw - pw) / 2 - minC * previewBlock;
    const oy = offsetY + (slotH - ph) / 2 - minR * previewBlock;

    for (let r = 0; r < shape.length; r++)
      for (let c = 0; c < shape[r].length; c++)
        if (shape[r][c])
          drawBlock(cx, ox + c * previewBlock, oy + r * previewBlock, COLORS[type], previewBlock);
  }

  function drawHold() {
    holdCtx.clearRect(0, 0, holdCanvas.width, holdCanvas.height);
    if (holdPiece) drawPreview(holdCtx, holdCanvas.width, holdCanvas.height, holdPiece);
  }

  function drawNext() {
    nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
    const slotH = previewBlock * 2.8;
    for (let i = 0; i < 3 && i < (nextQueue ? nextQueue.length : 0); i++)
      drawPreview(nextCtx, nextCanvas.width, undefined, nextQueue[i], i * slotH);
  }

  function updateUI() {
    scoreEl.textContent = score.toLocaleString();
    levelEl.textContent = level;
    linesEl.textContent = totalLines;
  }

  // ── Game loop ──────────────────────────────────────────────
  function update(dt) {
    if (dasDir !== 0) {
      dasTimer += dt;
      if (!dasActive && dasTimer >= DAS_DELAY) { dasActive = true; dasTimer = 0; }
      if (dasActive && dasTimer >= DAS_REPEAT) { dasTimer = 0; movePiece(dasDir); }
    }
    dropTimer += keys["ArrowDown"] ? dt * 10 : dt;
    if (dropTimer >= dropInterval) {
      dropTimer = 0;
      if (isValid(piece.shape, piece.row + 1, piece.col)) {
        piece.row++;
        if (keys["ArrowDown"]) score++;
      } else {
        lockTimer += dropInterval;
        if (lockTimer >= LOCK_DELAY) { lockPiece(); updateUI(); }
      }
    }
  }

  function loop(time) {
    if (gameState !== "playing") return;
    const dt = time - lastTime;
    lastTime = time;
    update(dt);
    drawBoard();
    drawHold();
    drawNext();
    animFrame = requestAnimationFrame(loop);
  }

  // ── Keyboard ───────────────────────────────────────────────
  function movePiece(dir) {
    if (isValid(piece.shape, piece.row, piece.col + dir)) {
      piece.col += dir;
      lockTimer = 0;
      sfx.move();
    }
  }

  function handleKey(e) {
    if (e.key === "Enter" && (gameState === "idle" || gameState === "gameover")) {
      e.preventDefault(); startGame(); return;
    }
    if ((gameState === "playing" || gameState === "paused") &&
        (e.key === "p" || e.key === "P" || e.key === "Escape")) {
      e.preventDefault(); togglePause(); return;
    }
    if (gameState !== "playing") return;
    e.preventDefault();
    switch (e.key) {
      case "ArrowLeft":
        if (!keys["ArrowLeft"]) { keys["ArrowLeft"]=true; dasDir=-1; dasTimer=0; dasActive=false; movePiece(-1); }
        break;
      case "ArrowRight":
        if (!keys["ArrowRight"]) { keys["ArrowRight"]=true; dasDir=1; dasTimer=0; dasActive=false; movePiece(1); }
        break;
      case "ArrowDown": keys["ArrowDown"]=true; break;
      case "ArrowUp": tryRotate(); lockTimer=0; break;
      case " ": hardDrop(); break;
      case "c": case "C": holdSwap(); break;
    }
  }

  function handleKeyUp(e) {
    if (e.key==="ArrowLeft")  { keys["ArrowLeft"]=false;  if(dasDir===-1) dasDir=0; }
    if (e.key==="ArrowRight") { keys["ArrowRight"]=false; if(dasDir===1)  dasDir=0; }
    if (e.key==="ArrowDown")  { keys["ArrowDown"]=false; }
  }

  document.addEventListener("keydown", handleKey);
  document.addEventListener("keyup", handleKeyUp);

  // ── Touch swipe gestures on canvas ─────────────────────────
  let touchStartX, touchStartY, touchStartTime, touchMoved;
  const SWIPE_THRESHOLD = 30;
  const TAP_THRESHOLD = 200;

  canvas.addEventListener("touchstart", (e) => {
    if (gameState === "idle" || gameState === "gameover") { startGame(); return; }
    if (gameState !== "playing") return;
    const t = e.touches[0];
    touchStartX = t.clientX; touchStartY = t.clientY;
    touchStartTime = Date.now(); touchMoved = false;
    e.preventDefault();
  }, { passive: false });

  canvas.addEventListener("touchmove", (e) => {
    if (gameState !== "playing" || touchStartX == null) return;
    e.preventDefault();
    const t = e.touches[0];
    const dx = t.clientX - touchStartX, dy = t.clientY - touchStartY;
    if (Math.abs(dx) > SWIPE_THRESHOLD) {
      movePiece(dx > 0 ? 1 : -1);
      touchStartX = t.clientX; touchMoved = true;
    }
    if (dy > SWIPE_THRESHOLD) {
      if (isValid(piece.shape, piece.row+1, piece.col)) { piece.row++; score++; updateUI(); }
      touchStartY = t.clientY; touchMoved = true;
    }
  }, { passive: false });

  canvas.addEventListener("touchend", (e) => {
    if (gameState !== "playing") return;
    const elapsed = Date.now() - touchStartTime;
    const t = e.changedTouches[0];
    const dy = t.clientY - touchStartY;
    if (!touchMoved && elapsed < TAP_THRESHOLD) { tryRotate(); lockTimer = 0; }
    else if (dy < -SWIPE_THRESHOLD * 2) { hardDrop(); }
    touchStartX = touchStartY = null;
  });

  // ── Mobile button controls ─────────────────────────────────
  function bindMobile(id, action) {
    const btn = document.getElementById(id);
    if (!btn) return;
    const handler = (e) => { e.preventDefault(); e.stopPropagation(); action(); };
    btn.addEventListener("touchstart", handler, { passive: false });
    btn.addEventListener("mousedown", handler);
  }

  bindMobile("btn-left",   () => { if (gameState==="playing") movePiece(-1); });
  bindMobile("btn-right",  () => { if (gameState==="playing") movePiece(1); });
  bindMobile("btn-rotate", () => { if (gameState==="playing") { tryRotate(); lockTimer=0; } });
  bindMobile("btn-down", () => {
    if (gameState==="playing" && isValid(piece.shape, piece.row+1, piece.col)) {
      piece.row++; score++; updateUI(); sfx.move();
    }
  });
  bindMobile("btn-drop",  () => { if (gameState==="playing") hardDrop(); });
  bindMobile("btn-hold",  () => { if (gameState==="playing") holdSwap(); });
  bindMobile("btn-pause", () => { if (gameState==="playing"||gameState==="paused") togglePause(); });

  startBtn.addEventListener("click", () => {
    if (gameState === "idle" || gameState === "gameover") startGame();
    else if (gameState === "paused") togglePause();
  });

  // ── State management ───────────────────────────────────────
  function startGame() {
    board = createBoard();
    nextQueue = []; holdPiece = null; canHold = true;
    score = 0; level = 1; totalLines = 0;
    dropInterval = getSpeed(); dropTimer = 0; lockTimer = 0;
    dasDir = 0; dasTimer = 0; dasActive = false;
    Object.keys(keys).forEach(k => keys[k] = false);
    fillQueue(); spawnPiece(); updateUI();
    overlay.classList.add("hidden");
    gameState = "playing";
    lastTime = performance.now();
    animFrame = requestAnimationFrame(loop);
  }

  function endGame() {
    gameState = "gameover";
    cancelAnimationFrame(animFrame);
    sfx.gameover();
    overlayTitle.textContent = "GAME OVER";
    overlayMessage.textContent = `Puntuación: ${score.toLocaleString()}`;
    startBtn.textContent = "REINICIAR";
    overlay.classList.remove("hidden");
  }

  function togglePause() {
    if (gameState === "playing") {
      gameState = "paused";
      cancelAnimationFrame(animFrame);
      overlayTitle.textContent = "PAUSA";
      overlayMessage.textContent = "Pulsa P o ESC para continuar";
      startBtn.textContent = "CONTINUAR";
      overlay.classList.remove("hidden");
    } else if (gameState === "paused") {
      overlay.classList.add("hidden");
      gameState = "playing";
      lastTime = performance.now();
      animFrame = requestAnimationFrame(loop);
    }
  }

  // ── Init ───────────────────────────────────────────────────
  board = createBoard();
  overlay.classList.remove("hidden");
  overlayTitle.textContent = "TETRIS";
  overlayMessage.textContent = "Pulsa ENTER o toca para jugar";
  startBtn.textContent = "JUGAR";
  resize();
})();
