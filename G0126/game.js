(() => {
  "use strict";

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const startOverlay = document.getElementById("start-overlay");
  const winOverlay = document.getElementById("win-overlay");
  const startBtn = document.getElementById("start-btn");
  const retryBtn = document.getElementById("retry-btn");
  const restartBtn = document.getElementById("restart-btn");
  const artifactCountEl = document.getElementById("artifact-count");
  const clueCountEl = document.getElementById("clue-count");
  const pointerCoordsEl = document.getElementById("pointer-coords");
  const messageLogEl = document.getElementById("message-log");
  const winSummaryEl = document.getElementById("win-summary");

  // Logical playfield dimensions (16:9)
  const W = 960;
  const H = 540;
  canvas.width = W;
  canvas.height = H;

  const TILE = 48; // 20 x 11 grid = 960 x 528, centered with 6px top/bottom border
  const OFFSET_Y = (H - TILE * 11) / 2;

  const MAP = [
    "####################",
    "#..#.......#.......#",
    "#..#..###..#..###..#",
    "#.....#....#....#..#",
    "#.###.#.####.##.#..#",
    "#...#.#.......#....#",
    "#.#.#.#####.#.####.#",
    "#.#...#.....#......#",
    "#.###.#.###.#####.##",
    "#.....#.#...#...#..#",
    "####################",
  ];

  const state = {
    mode: "title", // "title" | "playing" | "won"
    time: 0,
    lastFrame: 0,
    player: {
      x: TILE * 1.5,
      y: OFFSET_Y + TILE * 1.5,
      radius: 14,
      speed: 185,
      facingX: 1,
      facingY: 0,
    },
    pointer: {
      x: 0,
      y: 0,
      inside: false,
    },
    keys: new Set(),
    clues: [],
    artifacts: [],
    hazards: [], // Kept inactive for this training layout
    firstHintDone: false,
    gate: { x: TILE * 18.5, y: OFFSET_Y + TILE * 7.5, unlocked: false },
    message: 'Press "Start Expedition" to enter the ruins.',
  };

  // Map client (viewport) pointer coordinates to 960x540 logical canvas coordinates
  function clientToLogical(clientX, clientY, rect = canvas.getBoundingClientRect()) {
    if (!rect || rect.width === 0 || rect.height === 0) {
      return { x: 0, y: 0 };
    }
    const x = ((clientX - rect.left) / rect.width) * W;
    const y = ((clientY - rect.top) / rect.height) * H;
    return { x, y };
  }

  // Verify corner mapping at two different bounding rect sizes
  function verifyCornerMapping() {
    const sizes = [
      { label: "960x540@0,0", left: 0, top: 0, width: 960, height: 540 },
      { label: "640x360@100,60", left: 100, top: 60, width: 640, height: 360 },
    ];
    for (const s of sizes) {
      const corners = [
        [s.left, s.top, 0, 0],
        [s.left + s.width, s.top, W, 0],
        [s.left, s.top + s.height, 0, H],
        [s.left + s.width, s.top + s.height, W, H],
      ];
      const ok = corners.every(([cx, cy, ex, ey]) => {
        const pt = clientToLogical(cx, cy, s);
        return Math.abs(pt.x - ex) < 0.001 && Math.abs(pt.y - ey) < 0.001;
      });
      console.log(`[G0126] Corner check (${s.label}): ${ok ? "PASS" : "FAIL"}`);
    }
  }

  function tileCenter(col, row) {
    return {
      x: col * TILE + TILE / 2,
      y: OFFSET_Y + row * TILE + TILE / 2,
    };
  }

  function createEntities() {
    state.clues = [
      {
        id: "clue-sun",
        ...tileCenter(4, 3),
        read: false,
        title: "West Courtyard Tablet",
        text: "Clue: Take the northern corridor to find the Sun Idol and Jade Key.",
      },
      {
        id: "clue-gate",
        ...tileCenter(12, 7),
        read: false,
        title: "Gatekeeper Inscription",
        text: "Clue: Collect all three artifacts to unseal the eastern Temple Gate.",
      },
    ];

    state.artifacts = [
      {
        id: "sun",
        name: "Sun Idol",
        ...tileCenter(9, 1),
        color: "#f4c542",
        collected: false,
      },
      {
        id: "jade",
        name: "Jade Key",
        ...tileCenter(18, 1),
        color: "#4db896",
        collected: false,
      },
      {
        id: "moon",
        name: "Moon Relic",
        ...tileCenter(1, 9),
        color: "#8ab8f0",
        collected: false,
      },
    ];

    // Later hazards placed in the east wing, kept inactive for training
    state.hazards = [
      { id: "spike-1", ...tileCenter(13, 5), active: false },
      { id: "spike-2", ...tileCenter(15, 7), active: false },
      { id: "spike-3", ...tileCenter(16, 9), active: false },
    ];

    state.firstHintDone = false;

    const gatePos = tileCenter(18, 7);
    state.gate.x = gatePos.x;
    state.gate.y = gatePos.y;
    state.gate.unlocked = false;
  }

  function resetGame() {
    const spawn = tileCenter(1, 1);
    state.player.x = spawn.x;
    state.player.y = spawn.y;
    state.player.facingX = 1;
    state.player.facingY = 0;
    state.keys.clear();
    createEntities();
    updateHUD();
    setMessage("Explore the ruins, read the carved tablets, and collect all 3 artifacts.");
  }

  function startGame() {
    resetGame();
    state.mode = "playing";
    startOverlay.classList.add("hidden");
    winOverlay.classList.add("hidden");
    console.log("[G0126] Game started.");
  }

  function setMessage(text) {
    state.message = text;
    messageLogEl.textContent = text;
  }

  function updateHUD() {
    const collected = state.artifacts.filter((a) => a.collected).length;
    const read = state.clues.filter((c) => c.read).length;
    artifactCountEl.textContent = `${collected} / ${state.artifacts.length}`;
    clueCountEl.textContent = `${read} / ${state.clues.length}`;
  }

  function isWallAt(px, py) {
    const col = Math.floor(px / TILE);
    const row = Math.floor((py - OFFSET_Y) / TILE);
    if (row < 0 || row >= MAP.length || col < 0 || col >= MAP[0].length) {
      return true;
    }
    return MAP[row][col] === "#";
  }

  function canMoveTo(nx, ny, radius) {
    const offsets = [
      [-radius, -radius],
      [radius, -radius],
      [-radius, radius],
      [radius, radius],
    ];
    return offsets.every(([ox, oy]) => !isWallAt(nx + ox, ny + oy));
  }

  function update(dt) {
    state.time += dt;
    if (state.mode !== "playing") return;

    let dx = 0;
    let dy = 0;
    if (state.keys.has("ArrowUp") || state.keys.has("KeyW")) dy -= 1;
    if (state.keys.has("ArrowDown") || state.keys.has("KeyS")) dy += 1;
    if (state.keys.has("ArrowLeft") || state.keys.has("KeyA")) dx -= 1;
    if (state.keys.has("ArrowRight") || state.keys.has("KeyD")) dx += 1;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
      state.player.facingX = dx;
      state.player.facingY = dy;

      const step = state.player.speed * dt;
      const nextX = state.player.x + dx * step;
      const nextY = state.player.y + dy * step;

      if (canMoveTo(nextX, state.player.y, state.player.radius - 2)) {
        state.player.x = nextX;
      }
      if (canMoveTo(state.player.x, nextY, state.player.radius - 2)) {
        state.player.y = nextY;
      }
    }

    // Check clue tablets
    for (const clue of state.clues) {
      if (!clue.read && Math.hypot(state.player.x - clue.x, state.player.y - clue.y) < 32) {
        clue.read = true;
        if (clue.id === "clue-sun") {
          state.firstHintDone = true;
        }
        updateHUD();
        setMessage(clue.text);
      }
    }

    // Check artifacts
    for (const artifact of state.artifacts) {
      if (!artifact.collected && Math.hypot(state.player.x - artifact.x, state.player.y - artifact.y) < 30) {
        artifact.collected = true;
        updateHUD();
        const remaining = state.artifacts.filter((a) => !a.collected).length;
        if (remaining === 0) {
          state.gate.unlocked = true;
          setMessage(`Collected ${artifact.name}! The Temple Gate is now unsealed!`);
        } else {
          setMessage(`Collected ${artifact.name}! (${remaining} remaining)`);
        }
      }
    }

    // Check exit gate
    if (Math.hypot(state.player.x - state.gate.x, state.player.y - state.gate.y) < 30) {
      if (state.gate.unlocked) {
        state.mode = "won";
        const readCount = state.clues.filter((c) => c.read).length;
        winSummaryEl.textContent = `You gathered all 3 artifacts and deciphered ${readCount} of ${state.clues.length} clues.`;
        winOverlay.classList.remove("hidden");
        setMessage("Victory! The sealed gate opens into daylight.");
      } else {
        setMessage("The Temple Gate is sealed. Collect all 3 artifacts to unlock it.");
      }
    }
  }

  function drawMap() {
    // Low-contrast background so usable objects stand out clearly
    ctx.fillStyle = "#1c1f1a";
    ctx.fillRect(0, 0, W, H);

    for (let r = 0; r < MAP.length; r++) {
      for (let c = 0; c < MAP[r].length; c++) {
        const x = c * TILE;
        const y = OFFSET_Y + r * TILE;
        if (MAP[r][c] === "#") {
          // Desaturated slate-moss ruin wall
          ctx.fillStyle = "#2b302a";
          ctx.fillRect(x, y, TILE, TILE);
          ctx.fillStyle = "#343b33";
          ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 10);
          ctx.strokeStyle = "#1e221d";
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
          if ((r + c) % 4 === 0) {
            ctx.fillStyle = "rgba(66, 98, 76, 0.22)";
            ctx.fillRect(x + 4, y + 4, 15, 7);
          }
        } else {
          // Muted dusty sandstone floor
          ctx.fillStyle = (r + c) % 2 === 0 ? "#4f4a3c" : "#494437";
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = "rgba(20, 18, 14, 0.2)";
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
        }
      }
    }
  }

  function drawHazards() {
    // Dormant / inactive floor spike plates for future steps
    for (const h of state.hazards) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.fillStyle = "rgba(38, 35, 30, 0.85)";
      ctx.fillRect(-15, -15, 30, 30);
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = "rgba(150, 142, 128, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-15, -15, 30, 30);
      ctx.setLineDash([]);

      // Retracted spike holes
      ctx.fillStyle = "rgba(20, 18, 15, 0.8)";
      for (const ox of [-7, 7]) {
        for (const oy of [-7, 7]) {
          ctx.beginPath();
          ctx.arc(ox, oy, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  function drawFirstHint() {
    if (state.mode !== "playing" || state.firstHintDone) return;
    const firstClue = state.clues[0];
    if (!firstClue || firstClue.read) return;

    const bob = Math.sin(state.time * 4) * 3;
    const x = firstClue.x;
    const y = firstClue.y - 34 + bob;
    const text = "Walk here to read clue";

    ctx.save();
    ctx.font = "600 12px 'Segoe UI', system-ui, sans-serif";
    const tw = ctx.measureText(text).width;
    const pw = tw + 16;
    const ph = 22;

    ctx.fillStyle = "rgba(17, 22, 18, 0.92)";
    ctx.strokeStyle = "#f4c542";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - pw / 2, y - ph / 2, pw, ph, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f7df8a";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function drawClues() {
    for (const clue of state.clues) {
      const pulse = 0.65 + 0.35 * Math.sin(state.time * 3);
      ctx.save();
      ctx.translate(clue.x, clue.y);

      ctx.fillStyle = clue.read ? "#596a5d" : "#444c44";
      ctx.fillRect(-14, -16, 28, 32);
      ctx.strokeStyle = clue.read ? "#82c4a6" : `rgba(224, 179, 84, ${pulse})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(-14, -16, 28, 32);

      ctx.fillStyle = clue.read ? "#a6e3c7" : "#e0b354";
      ctx.fillRect(-8, -8, 16, 2);
      ctx.fillRect(-8, -2, 12, 2);
      ctx.fillRect(-8, 4, 15, 2);

      ctx.restore();
    }
  }

  function drawArtifacts() {
    for (const artifact of state.artifacts) {
      if (artifact.collected) continue;
      const bob = Math.sin(state.time * 4 + artifact.x) * 3;
      ctx.save();
      ctx.translate(artifact.x, artifact.y + bob);

      ctx.fillStyle = artifact.color;
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(11, 0);
      ctx.lineTo(0, 12);
      ctx.lineTo(-11, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#1a1812";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.restore();
    }
  }

  function drawGate() {
    const { x, y, unlocked } = state.gate;
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = unlocked ? "#4db896" : "#5e3028";
    ctx.fillRect(-17, -19, 34, 38);
    ctx.strokeStyle = unlocked ? "#c2f7e4" : "#d9826c";
    ctx.lineWidth = 3;
    ctx.strokeRect(-17, -19, 34, 38);

    ctx.fillStyle = unlocked ? "#113328" : "#24110e";
    if (unlocked) {
      ctx.beginPath();
      ctx.arc(0, 2, 10, Math.PI, 0);
      ctx.lineTo(10, 17);
      ctx.lineTo(-10, 17);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, -4, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-2.5, -2, 5, 11);
    }

    ctx.restore();
  }

  function drawPlayer() {
    const { x, y, radius, facingX, facingY } = state.player;
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.beginPath();
    ctx.ellipse(0, radius - 1, radius * 0.9, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#2b5944";
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#e0b354";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#d9c29c";
    ctx.beginPath();
    ctx.arc(0, -2, radius * 0.55, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#111612";
    ctx.beginPath();
    ctx.arc(facingX * 6, -2 + facingY * 5, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawPointerReticle() {
    if (!state.pointer.inside) return;
    const { x, y } = state.pointer;
    ctx.save();
    ctx.strokeStyle = "rgba(240, 201, 111, 0.7)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    drawMap();
    drawHazards();
    drawGate();
    drawClues();
    drawArtifacts();
    drawPlayer();
    drawFirstHint();
    drawPointerReticle();
  }

  function loop(timestamp) {
    if (!state.lastFrame) state.lastFrame = timestamp;
    const dt = Math.min((timestamp - state.lastFrame) / 1000, 0.05);
    state.lastFrame = timestamp;

    update(dt);
    render();
    window.requestAnimationFrame(loop);
  }

  // Keyboard input
  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    state.keys.add(e.code);
    if (e.code === "KeyR" && state.mode !== "title") {
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    state.keys.delete(e.code);
  });

  // Pointer mapping via getBoundingClientRect()
  canvas.addEventListener("pointermove", (e) => {
    const pt = clientToLogical(e.clientX, e.clientY);
    state.pointer.x = pt.x;
    state.pointer.y = pt.y;
    state.pointer.inside = true;
    pointerCoordsEl.textContent = `${Math.round(pt.x)}, ${Math.round(pt.y)}`;
  });

  canvas.addEventListener("pointerleave", () => {
    state.pointer.inside = false;
    pointerCoordsEl.textContent = "--, --";
  });

  canvas.addEventListener("pointerdown", (e) => {
    const pt = clientToLogical(e.clientX, e.clientY);
    console.log(`[G0126] Pointer down logical=(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
    if (state.mode !== "playing") return;

    const hitClue = state.clues.find((c) => Math.hypot(pt.x - c.x, pt.y - c.y) < 28);
    if (hitClue) {
      setMessage(`${hitClue.title}: ${hitClue.text}`);
      return;
    }
    const hitArtifact = state.artifacts.find((a) => !a.collected && Math.hypot(pt.x - a.x, pt.y - a.y) < 28);
    if (hitArtifact) {
      setMessage(`You spot the ${hitArtifact.name} gleaming in the ruins.`);
    }
  });

  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);
  restartBtn.addEventListener("click", startGame);

  // Initialize and start single requestAnimationFrame loop
  createEntities();
  updateHUD();
  verifyCornerMapping();
  console.log("[G0126] Lost Explorer initialized (960x540 logical canvas, 1 rAF loop).");
  window.requestAnimationFrame(loop);
})();
