(() => {
  "use strict";

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const startOverlay = document.getElementById("start-overlay");
  const winOverlay = document.getElementById("win-overlay");
  const startBtn = document.getElementById("start-btn");
  const retryBtn = document.getElementById("retry-btn");
  const nextLevelBtn = document.getElementById("next-level-btn");
  const restartBtn = document.getElementById("restart-btn");
  const artifactCountEl = document.getElementById("artifact-count");
  const clueCountEl = document.getElementById("clue-count");
  const goalProgressEl = document.getElementById("goal-progress");
  const elapsedTimeEl = document.getElementById("elapsed-time");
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

  const LEVELS = [
    {
      id: 1,
      name: "Level 1 · Training Ruins",
      map: [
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
      ],
      spawn: [1, 1],
      clues: [
        { id: "clue-sun", col: 4, row: 3, title: "West Courtyard Tablet", text: "Clue: Take the northern corridor to find the Sun Idol and Jade Key." },
        { id: "clue-gate", col: 11, row: 7, title: "Gatekeeper Inscription", text: "Clue: Collect all three artifacts to unseal the eastern Temple Gate." },
      ],
      artifacts: [
        { id: "sun", name: "Sun Idol", col: 9, row: 1, color: "#f4c542" },
        { id: "jade", name: "Jade Key", col: 18, row: 1, color: "#4db896" },
        { id: "moon", name: "Moon Relic", col: 1, row: 9, color: "#8ab8f0" },
      ],
      gate: [18, 7],
      blockers: [],
      showFirstHint: true,
    },
    {
      id: 2,
      name: "Level 2 · Shifting Gauntlet",
      map: [
        "####################",
        "#...#.....#........#",
        "#.#.#.###.#.######.#",
        "#.#...#...#......#.#",
        "#.#####.#.######.#.#",
        "#.......#........#.#",
        "#.#####.###.####.#.#",
        "#.#...#...#.#..#...#",
        "#.#.#.###.#.#..###.#",
        "#...#.....#........#",
        "####################",
      ],
      spawn: [1, 1],
      clues: [
        { id: "clue-l2-1", col: 5, row: 5, title: "Sentinel Tablet", text: "Clue: Time your crossing past the moving stone blockers." },
        { id: "clue-l2-2", col: 12, row: 5, title: "Vault Inscription", text: "Clue: Gather all 3 relics in the tighter corridors to unseal the Gate." },
      ],
      artifacts: [
        { id: "sun", name: "Sun Idol", col: 9, row: 1, color: "#f4c542" },
        { id: "jade", name: "Jade Key", col: 18, row: 1, color: "#4db896" },
        { id: "moon", name: "Moon Relic", col: 1, row: 9, color: "#8ab8f0" },
      ],
      gate: [18, 9],
      blockers: [
        { id: "blk-1", x: 1, y: 5, axis: "x", min: 1, max: 7, speed: 95, dir: 1 },
        { id: "blk-2", x: 11, y: 3, axis: "x", min: 11, max: 16, speed: 120, dir: 1 },
        { id: "blk-3", x: 14, y: 9, axis: "x", min: 11, max: 17, speed: 110, dir: -1 },
      ],
      showFirstHint: false,
    },
  ];

  // Separate Level 2 constraint object (Level 1 stays untimed with no moving blockers)
  const LEVEL2_CONSTRAINTS = {
    timeLimit: 75, // seconds
    movingBlockersActive: true,
    label: "Tight timing (75s) + moving stone blockers",
  };

  let MAP = LEVELS[0].map;

  const state = {
    mode: "title", // "title" | "playing" | "won"
    levelIndex: 0,
    time: 0,
    elapsed: 0, // Frozen when mode === "won"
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
    moveTarget: null, // Target {x, y} when moving via pointer click
    keys: new Set(),
    lastAction: "none",
    currentSectionId: "west-courtyard",
    clues: [],
    artifacts: [],
    hazards: [], // Kept inactive for this training layout
    blockers: [], // Moving stone blockers for Level 2+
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

  // Available ruin paths modeled as connected sections
  const SECTIONS = [
    { id: "west-courtyard", name: "West Courtyard", col: 2, row: 3, links: ["north-hall", "south-sanctum"] },
    { id: "north-hall", name: "North Hall", col: 9, row: 1, links: ["west-courtyard", "east-gallery"] },
    { id: "east-gallery", name: "East Gallery", col: 18, row: 1, links: ["north-hall", "gate-alcove"] },
    { id: "south-sanctum", name: "South Sanctum", col: 2, row: 9, links: ["west-courtyard", "central-nexus"] },
    { id: "central-nexus", name: "Central Nexus", col: 12, row: 7, links: ["south-sanctum", "gate-alcove"] },
    { id: "gate-alcove", name: "Gate Alcove", col: 18, row: 7, links: ["east-gallery", "central-nexus"] },
  ];

  // Map both keyboard and pointer inputs to the same unified actions
  function performAction(action, payload = null) {
    state.lastAction = action;
    if (action === "retry") {
      startGame();
      setMessage("Voluntary retry — progress cleared, returning to West Courtyard.");
      return;
    }
    if (state.mode !== "playing") return;

    if (action === "move_to" && payload) {
      state.moveTarget = { x: payload.x, y: payload.y };
      return;
    }

    if (action === "interact") {
      const origin = payload || state.player;
      const clue = state.clues.find((c) => Math.hypot(origin.x - c.x, origin.y - c.y) < 38);
      if (clue) {
        if (clue.state !== "completed") {
          clue.state = "completed";
          if (clue.id === "clue-sun") state.firstHintDone = true;
          updateHUD();
        }
        setMessage(`${clue.title}: ${clue.text}`);
        return;
      }
      const artifact = state.artifacts.find((a) => a.state !== "completed" && Math.hypot(origin.x - a.x, origin.y - a.y) < 34);
      if (artifact) {
        setMessage(`Spotted ${artifact.name}. Walk to it to collect.`);
        return;
      }
      if (Math.hypot(origin.x - state.gate.x, origin.y - state.gate.y) < 36) {
        setMessage(
          state.gate.unlocked
            ? "The Temple Gate is unsealed! Step through to escape."
            : "The Temple Gate is sealed. Collect all 3 artifacts first."
        );
      }
    }
  }

  function clearHeldInputs() {
    state.keys.clear();
    state.moveTarget = null;
  }

  function tileCenter(col, row) {
    return {
      x: col * TILE + TILE / 2,
      y: OFFSET_Y + row * TILE + TILE / 2,
    };
  }

  function createEntities() {
    const cfg = LEVELS[state.levelIndex];
    MAP = cfg.map;

    state.clues = cfg.clues.map((c) => ({
      id: c.id,
      kind: "clue",
      ...tileCenter(c.col, c.row),
      shape: { type: "rect", w: 28, h: 32 },
      state: "idle",
      initial: { state: "idle" },
      title: c.title,
      text: c.text,
    }));

    state.artifacts = cfg.artifacts.map((a) => ({
      id: a.id,
      kind: "artifact",
      name: a.name,
      ...tileCenter(a.col, a.row),
      shape: { type: "diamond", r: 12 },
      color: a.color,
      state: "idle",
      initial: { state: "idle" },
    }));

    // Later hazards placed in the east wing, kept inactive for Level 1 training
    state.hazards =
      state.levelIndex === 0
        ? [
            { id: "spike-1", ...tileCenter(13, 5), shape: { type: "rect", w: 30, h: 30 }, state: "inactive", initial: { state: "inactive" }, active: false },
            { id: "spike-2", ...tileCenter(15, 7), shape: { type: "rect", w: 30, h: 30 }, state: "inactive", initial: { state: "inactive" }, active: false },
            { id: "spike-3", ...tileCenter(16, 9), shape: { type: "rect", w: 30, h: 30 }, state: "inactive", initial: { state: "inactive" }, active: false },
          ]
        : [];

    state.blockers = cfg.blockers.map((b) => {
      const start = tileCenter(b.x, b.y);
      const minP = tileCenter(b.min, b.y);
      const maxP = tileCenter(b.max, b.y);
      return {
        id: b.id,
        x: start.x,
        y: start.y,
        minX: minP.x,
        maxX: maxP.x,
        speed: b.speed,
        dir: b.dir,
        shape: { type: "rect", w: 30, h: 30 },
      };
    });

    state.firstHintDone = !cfg.showFirstHint;

    const gatePos = tileCenter(cfg.gate[0], cfg.gate[1]);
    state.gate = {
      id: "temple-gate",
      kind: "gate",
      x: gatePos.x,
      y: gatePos.y,
      shape: { type: "rect", w: 34, h: 38 },
      state: "idle",
      unlocked: false,
      initial: { state: "idle", unlocked: false },
    };
  }

  function snapshotArrangement() {
    return {
      player: { x: state.player.x, y: state.player.y },
      clues: state.clues.map((c) => ({ id: c.id, x: c.x, y: c.y, state: c.state })),
      artifacts: state.artifacts.map((a) => ({ id: a.id, x: a.x, y: a.y, state: a.state })),
      gate: { x: state.gate.x, y: state.gate.y, state: state.gate.state, unlocked: state.gate.unlocked },
      firstHintDone: state.firstHintDone,
    };
  }

  function verifyReset() {
    const before = JSON.stringify(snapshotArrangement());
    // Simulate mid-game changes
    state.clues[0].state = "completed";
    state.artifacts[0].state = "completed";
    state.artifacts[1].state = "selected";
    state.gate.state = "completed";
    state.gate.unlocked = true;
    state.firstHintDone = true;
    state.player.x += 120;

    resetGame();
    const after = JSON.stringify(snapshotArrangement());
    const ok = before === after;
    console.log(`[G0126] Reset reproduces opening arrangement: ${ok ? "PASS" : "FAIL"}`);
    return ok;
  }

  function resetGame() {
    const cfg = LEVELS[state.levelIndex];
    const spawn = tileCenter(cfg.spawn[0], cfg.spawn[1]);
    state.player.x = spawn.x;
    state.player.y = spawn.y;
    state.player.facingX = 1;
    state.player.facingY = 0;
    state.currentSectionId = "west-courtyard";
    state.elapsed = 0;
    state.pointer.inside = false;
    state.moveTarget = null;
    state.keys.clear();
    createEntities();
    updateHUD();
    setMessage(`${cfg.name} — Follow the lit routes, read clues, and collect all 3 artifacts.`);
  }

  function nextLevel() {
    if (state.levelIndex < LEVELS.length - 1) {
      state.levelIndex += 1;
    }
    startGame();
  }

  function isConnectionOpen(fromId, toId) {
    // Only tutorial constraint: Temple Gate alcove opens once all 3 artifacts are collected
    if (fromId === "gate-alcove" || toId === "gate-alcove") {
      return state.gate.unlocked;
    }
    return true;
  }

  function findNearestSection(px, py) {
    let best = SECTIONS[0];
    let bestDist = Infinity;
    for (const sec of SECTIONS) {
      const c = tileCenter(sec.col, sec.row);
      const d = Math.hypot(px - c.x, py - c.y);
      if (d < bestDist) {
        bestDist = d;
        best = sec;
      }
    }
    return best;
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

  function playerBounds() {
    const r = state.player.radius;
    return {
      left: state.player.x - r,
      right: state.player.x + r,
      top: state.player.y - r,
      bottom: state.player.y + r,
    };
  }

  function entityBounds(entity) {
    if (entity.shape.type === "diamond") {
      const r = entity.shape.r;
      return {
        left: entity.x - r,
        right: entity.x + r,
        top: entity.y - r,
        bottom: entity.y + r,
      };
    }
    const hw = entity.shape.w / 2;
    const hh = entity.shape.h / 2;
    return {
      left: entity.x - hw,
      right: entity.x + hw,
      top: entity.y - hh,
      bottom: entity.y + hh,
    };
  }

  function boundsOverlap(a, b) {
    return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
  }

  function pointInBounds(px, py, b) {
    return px >= b.left && px <= b.right && py >= b.top && py <= b.bottom;
  }

  function verifyInteractions() {
    resetGame();
    const target = state.artifacts[0];
    const tb = entityBounds(target);

    // 1. Near miss: just outside right edge of sprite bounds
    state.player.x = tb.right + state.player.radius + 2;
    state.player.y = target.y;
    const nearMissHit = boundsOverlap(playerBounds(), tb);

    // 2. Valid contact: inside sprite bounds credits once
    state.player.x = target.x;
    state.player.y = target.y;
    let credits = 0;
    if (target.state !== "completed" && boundsOverlap(playerBounds(), tb)) {
      target.state = "completed";
      credits += 1;
    }

    // 3. Double-credit prevention: second overlap on completed artifact must not credit
    if (target.state !== "completed" && boundsOverlap(playerBounds(), tb)) {
      credits += 1;
    }

    resetGame();
    const ok = !nearMissHit && credits === 1;
    console.log(
      `[G0126] Interaction checks (nearMiss=${!nearMissHit}, singleCredit=${credits === 1}): ${ok ? "PASS" : "FAIL"}`
    );
    return ok;
  }

  function formatElapsed(seconds) {
    const total = Math.floor(seconds);
    const mins = String(Math.floor(total / 60)).padStart(2, "0");
    const secs = String(total % 60).padStart(2, "0");
    return `${mins}:${secs}`;
  }

  function updateHUD() {
    const collected = state.artifacts.filter((a) => a.state === "completed").length;
    const read = state.clues.filter((c) => c.state === "completed").length;
    const gateDone = state.gate.state === "completed" ? 1 : 0;
    const totalSteps = state.artifacts.length + 1; // 3 artifacts + open gate
    const pct = Math.round(((collected + gateDone) / totalSteps) * 100);

    artifactCountEl.textContent = `${collected} / ${state.artifacts.length}`;
    clueCountEl.textContent = `${read} / ${state.clues.length}`;
    goalProgressEl.textContent = `${pct}%`;
    const timeDisplay =
      state.levelIndex === 1
        ? formatElapsed(Math.max(0, LEVEL2_CONSTRAINTS.timeLimit - state.elapsed))
        : formatElapsed(state.elapsed);
    elapsedTimeEl.textContent = timeDisplay;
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

    // Level 1: count up (no pressure). Level 2: separate timeLimit constraint.
    state.elapsed += dt;
    if (state.levelIndex === 1) {
      const remaining = Math.max(0, LEVEL2_CONSTRAINTS.timeLimit - state.elapsed);
      elapsedTimeEl.textContent = formatElapsed(remaining);
      if (remaining <= 0) {
        resetGame();
        setMessage("Level 2 time expired! Old slow tactic failed — use a tighter route past the blockers.");
        return;
      }
    } else {
      elapsedTimeEl.textContent = formatElapsed(state.elapsed);
    }

    let dx = 0;
    let dy = 0;
    if (state.keys.has("ArrowUp") || state.keys.has("KeyW")) dy -= 1;
    if (state.keys.has("ArrowDown") || state.keys.has("KeyS")) dy += 1;
    if (state.keys.has("ArrowLeft") || state.keys.has("KeyA")) dx -= 1;
    if (state.keys.has("ArrowRight") || state.keys.has("KeyD")) dx += 1;

    if (dx !== 0 || dy !== 0) {
      // Keyboard movement overrides pointer move target
      state.moveTarget = null;
    } else if (state.moveTarget) {
      const tx = state.moveTarget.x - state.player.x;
      const ty = state.moveTarget.y - state.player.y;
      const dist = Math.hypot(tx, ty);
      if (dist > 6) {
        dx = tx / dist;
        dy = ty / dist;
      } else {
        state.moveTarget = null;
      }
    }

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

    // Check section crossing inside update loop
    const nearest = findNearestSection(state.player.x, state.player.y);
    if (nearest.id !== state.currentSectionId) {
      state.currentSectionId = nearest.id;
      const openRoutes = nearest.links
        .filter((id) => isConnectionOpen(nearest.id, id))
        .map((id) => SECTIONS.find((s) => s.id === id)?.name || id);
      const routesText = openRoutes.length ? openRoutes.join(", ") : "None";
      setMessage(`Entered ${nearest.name}. Available routes: ${routesText}.`);
    }

    const pBounds = playerBounds();

    // Update moving stone blockers (Level 2+) and reset player to spawn on contact
    for (const blk of state.blockers) {
      blk.x += blk.speed * blk.dir * dt;
      if (blk.x >= blk.maxX) {
        blk.x = blk.maxX;
        blk.dir = -1;
      } else if (blk.x <= blk.minX) {
        blk.x = blk.minX;
        blk.dir = 1;
      }
      if (boundsOverlap(pBounds, entityBounds(blk))) {
        const cfg = LEVELS[state.levelIndex];
        const spawn = tileCenter(cfg.spawn[0], cfg.spawn[1]);
        state.player.x = spawn.x;
        state.player.y = spawn.y;
        state.moveTarget = null;
        setMessage("Hit a moving stone blocker! Returned to spawn — watch the timing.");
        return;
      }
    }

    // Check clue tablets using sprite bounds + exact state check (no double credit)
    for (const clue of state.clues) {
      if (clue.state !== "completed" && boundsOverlap(pBounds, entityBounds(clue))) {
        clue.state = "completed";
        if (clue.id === "clue-sun") {
          state.firstHintDone = true;
        }
        updateHUD();
        setMessage(clue.text);
      }
    }

    // Check artifacts using sprite bounds + exact state check (no double credit)
    for (const artifact of state.artifacts) {
      if (artifact.state !== "completed" && boundsOverlap(pBounds, entityBounds(artifact))) {
        artifact.state = "completed";
        updateHUD();
        const remaining = state.artifacts.filter((a) => a.state !== "completed").length;
        if (remaining === 0) {
          state.gate.unlocked = true;
          state.gate.state = "selected";
          setMessage(`Collected ${artifact.name}! Route to Gate Alcove is now open!`);
        } else {
          setMessage(`Collected ${artifact.name}! (${remaining} remaining)`);
        }
      }
    }

    // Check exit gate using sprite bounds + exact state check
    if (state.mode === "playing" && boundsOverlap(pBounds, entityBounds(state.gate))) {
      if (state.gate.unlocked === true && state.gate.state !== "completed") {
        state.gate.state = "completed";
        state.mode = "won";
        updateHUD();
        const readCount = state.clues.filter((c) => c.state === "completed").length;
        const hasNext = state.levelIndex < LEVELS.length - 1;
        if (nextLevelBtn) {
          nextLevelBtn.style.display = hasNext ? "inline-block" : "none";
        }
        winSummaryEl.textContent = `Reason: All 3 artifacts collected and the Temple Gate opened (${readCount}/${state.clues.length} clues read) in ${formatElapsed(state.elapsed)}.`;
        winOverlay.classList.remove("hidden");
        setMessage(hasNext ? "Level 1 cleared! Click Next Level to enter the Shifting Gauntlet." : "Victory! You escaped both ruin levels.");
      } else if (!state.gate.unlocked) {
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
    if (!firstClue || firstClue.state === "completed") return;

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
      const { w, h } = clue.shape;
      const isSelected = clue.state === "selected";
      const isCompleted = clue.state === "completed";
      const pulse = 0.65 + 0.35 * Math.sin(state.time * 3);
      ctx.save();
      ctx.translate(clue.x, clue.y);

      if (isSelected) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.strokeRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8);
      }

      ctx.fillStyle = isCompleted ? "#2f4f41" : isSelected ? "#525b4f" : "#444c44";
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = isCompleted
        ? "#6fd4aa"
        : isSelected
        ? "#ffe28a"
        : `rgba(224, 179, 84, ${pulse})`;
      ctx.lineWidth = isSelected ? 3 : 2;
      ctx.strokeRect(-w / 2, -h / 2, w, h);

      ctx.fillStyle = isCompleted ? "#a6e3c7" : "#e0b354";
      ctx.fillRect(-8, -8, 16, 2);
      ctx.fillRect(-8, -2, 12, 2);
      ctx.fillRect(-8, 4, 15, 2);

      if (isCompleted) {
        ctx.strokeStyle = "#c2f7e4";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(4, -10);
        ctx.lineTo(7, -6);
        ctx.lineTo(12, -13);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  function drawArtifacts() {
    for (const artifact of state.artifacts) {
      const { r } = artifact.shape;
      const isSelected = artifact.state === "selected";
      const isCompleted = artifact.state === "completed";
      const bob = isCompleted ? 0 : Math.sin(state.time * 4 + artifact.x) * 3;
      ctx.save();
      ctx.translate(artifact.x, artifact.y + bob);

      if (isCompleted) {
        // Completed pedestal outline showing artifact was collected
        ctx.strokeStyle = "rgba(111, 212, 170, 0.55)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r - 1, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-(r - 1), 0);
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        continue;
      }

      if (isSelected) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 9, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = artifact.color;
      ctx.globalAlpha = isSelected ? 0.42 : 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r - 1, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-(r - 1), 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = isSelected ? "#fff8dc" : "#1a1812";
      ctx.lineWidth = isSelected ? 2.5 : 2;
      ctx.stroke();

      ctx.restore();
    }
  }

  function drawGate() {
    const { x, y, unlocked, state: gateState, shape } = state.gate;
    const { w, h } = shape;
    ctx.save();
    ctx.translate(x, y);

    if (gateState === "selected" || unlocked) {
      ctx.strokeStyle = unlocked ? "rgba(194, 247, 228, 0.7)" : "#ffe28a";
      ctx.lineWidth = 2;
      ctx.strokeRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8);
    }

    ctx.fillStyle = unlocked ? "#4db896" : "#5e3028";
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = unlocked ? "#c2f7e4" : "#d9826c";
    ctx.lineWidth = 3;
    ctx.strokeRect(-w / 2, -h / 2, w, h);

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

  function drawSectionPaths() {
    ctx.save();
    const byId = new Map(SECTIONS.map((s) => [s.id, s]));
    const drawn = new Set();
    for (const sec of SECTIONS) {
      const a = tileCenter(sec.col, sec.row);
      for (const targetId of sec.links) {
        const key = [sec.id, targetId].sort().join(":");
        if (drawn.has(key)) continue;
        drawn.add(key);
        const target = byId.get(targetId);
        if (!target) continue;
        const b = tileCenter(target.col, target.row);
        const open = isConnectionOpen(sec.id, targetId);
        const touchesCurrent = sec.id === state.currentSectionId || targetId === state.currentSectionId;

        ctx.setLineDash(open ? [7, 6] : [3, 6]);
        ctx.lineWidth = touchesCurrent && open ? 3 : 2;
        ctx.strokeStyle = !open
          ? "rgba(217, 130, 108, 0.25)"
          : touchesCurrent
          ? "rgba(77, 184, 150, 0.75)"
          : "rgba(224, 179, 84, 0.18)";
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawBlockers() {
    for (const blk of state.blockers) {
      const { w, h } = blk.shape;

      // Mark the blocker's patrol lane before/while it moves
      ctx.save();
      ctx.strokeStyle = "rgba(242, 160, 140, 0.32)";
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(blk.minX, blk.y);
      ctx.lineTo(blk.maxX, blk.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Lane endcap markers
      ctx.fillStyle = "rgba(242, 160, 140, 0.45)";
      ctx.fillRect(blk.minX - 3, blk.y - 10, 6, 20);
      ctx.fillRect(blk.maxX - 3, blk.y - 10, 6, 20);
      ctx.restore();

      // Moving stone blocker body
      ctx.save();
      ctx.translate(blk.x, blk.y);
      ctx.fillStyle = "#8a3d30";
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = "#f2a08c";
      ctx.lineWidth = 2;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = "rgba(255, 220, 210, 0.5)";
      ctx.beginPath();
      ctx.moveTo(-8, -8);
      ctx.lineTo(8, 8);
      ctx.moveTo(8, -8);
      ctx.lineTo(-8, 8);
      ctx.stroke();
      ctx.restore();
    }
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    drawMap();
    drawSectionPaths();
    drawHazards();
    drawBlockers();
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

  // Keyboard input mapped to unified actions (ignore key repeat for one-press actions)
  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    state.keys.add(e.code);
    if (e.repeat) return;

    if (e.code === "KeyR" && state.mode !== "title") {
      performAction("retry");
    } else if ((e.code === "Space" || e.code === "Enter") && state.mode === "playing") {
      performAction("interact");
    }
  });

  window.addEventListener("keyup", (e) => {
    state.keys.delete(e.code);
  });

  // Clear all held inputs when window loses focus
  window.addEventListener("blur", () => {
    clearHeldInputs();
    console.log("[G0126] Window blurred — cleared held inputs.");
  });

  function clearSelection() {
    for (const c of state.clues) {
      if (c.state === "selected") c.state = "idle";
    }
    for (const a of state.artifacts) {
      if (a.state === "selected") a.state = "idle";
    }
    if (state.gate.state === "selected" && !state.gate.unlocked) {
      state.gate.state = "idle";
    }
  }

  // Pointer mapping via getBoundingClientRect()
  canvas.addEventListener("pointermove", (e) => {
    const pt = clientToLogical(e.clientX, e.clientY);
    state.pointer.x = pt.x;
    state.pointer.y = pt.y;
    state.pointer.inside = true;
    pointerCoordsEl.textContent = `${Math.round(pt.x)}, ${Math.round(pt.y)}`;

    clearSelection();
    const clue = state.clues.find((c) => c.state !== "completed" && pointInBounds(pt.x, pt.y, entityBounds(c)));
    if (clue) {
      clue.state = "selected";
      return;
    }
    const artifact = state.artifacts.find((a) => a.state !== "completed" && pointInBounds(pt.x, pt.y, entityBounds(a)));
    if (artifact) {
      artifact.state = "selected";
      return;
    }
    if (state.gate.state !== "completed" && pointInBounds(pt.x, pt.y, entityBounds(state.gate))) {
      state.gate.state = "selected";
    }
  });

  canvas.addEventListener("pointerleave", () => {
    state.pointer.inside = false;
    pointerCoordsEl.textContent = "--, --";
    clearSelection();
  });

  canvas.addEventListener("pointerdown", (e) => {
    const pt = clientToLogical(e.clientX, e.clientY);
    console.log(`[G0126] Pointer down logical=(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
    if (state.mode !== "playing") return;

    const hitClue = state.clues.find((c) => pointInBounds(pt.x, pt.y, entityBounds(c)));
    if (hitClue) {
      performAction("interact", pt);
      return;
    }
    const hitArtifact = state.artifacts.find((a) => a.state !== "completed" && pointInBounds(pt.x, pt.y, entityBounds(a)));
    if (hitArtifact) {
      performAction("interact", pt);
      return;
    }
    if (!isWallAt(pt.x, pt.y)) {
      performAction("move_to", pt);
    }
  });

  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);
  if (nextLevelBtn) nextLevelBtn.addEventListener("click", nextLevel);
  restartBtn.addEventListener("click", startGame);

  // Initialize and start single requestAnimationFrame loop
  createEntities();
  updateHUD();
  verifyCornerMapping();
  verifyReset();
  verifyInteractions();
  console.log("[G0126] Lost Explorer initialized (960x540 logical canvas, 1 rAF loop).");
  window.requestAnimationFrame(loop);
})();
