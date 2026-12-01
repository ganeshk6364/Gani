(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const modeSelect = document.getElementById("mode-select");
  const speedSelect = document.getElementById("speed-select");
  const onlinePanel = document.getElementById("online-panel");
  const hostRoomBtn = document.getElementById("host-room-btn");
  const joinRoomBtn = document.getElementById("join-room-btn");
  const copyLinkBtn = document.getElementById("copy-link-btn");
  const roomInput = document.getElementById("room-input");
  const roomStatus = document.getElementById("room-status");

  const playersHud = document.getElementById("players-hud");
  const mealToastEl = document.getElementById("meal-toast");
  const overlayEl = document.getElementById("status-overlay");
  const overlayTitleEl = document.getElementById("overlay-title");
  const overlaySubtitleEl = document.getElementById("overlay-subtitle");
  const overlayActionEl = document.getElementById("overlay-action");

  const pauseBtn = document.getElementById("pause-btn");
  const restartBtn = document.getElementById("restart-btn");
  const soundBtn = document.getElementById("sound-btn");

  const FEMALE_VOICE_HINTS = [
    "female",
    "zira",
    "heera",
    "neerja",
    "samantha",
    "victoria",
    "karen",
    "fiona",
    "moira",
    "tessa",
    "aria",
    "jenny",
    "sonia",
    "libby",
    "ava",
    "allison",
    "google us english",
    "google uk english female",
  ];

  class AudioFeedback {
    constructor() {
      this.muted = false;
      this.audioCtx = null;
      this.voices = [];
      if ("speechSynthesis" in window) {
        this.voices = window.speechSynthesis.getVoices();
        window.speechSynthesis.addEventListener("voiceschanged", () => {
          this.voices = window.speechSynthesis.getVoices();
        });
      }
    }

    unlock() {
      if (!this.audioCtx && (window.AudioContext || window.webkitAudioContext)) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        this.audioCtx = new Ctor();
      }
      if (this.audioCtx && this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {});
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.muted && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      return this.muted;
    }

    _pickFemaleVoice() {
      if (!this.voices.length && "speechSynthesis" in window) {
        this.voices = window.speechSynthesis.getVoices();
      }
      const enVoices = this.voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
      const pool = enVoices.length ? enVoices : this.voices;
      for (const voice of pool) {
        const name = voice.name.toLowerCase();
        if (FEMALE_VOICE_HINTS.some((hint) => name.includes(hint))) {
          return voice;
        }
      }
      return pool[0] || null;
    }

    playFoodPickup() {
      if (this.muted) return;
      this.unlock();

      if (this.audioCtx) {
        const now = this.audioCtx.currentTime;
        [587.33, 739.99, 880.0].forEach((freq, idx) => {
          const osc = this.audioCtx.createOscillator();
          const gain = this.audioCtx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, now + idx * 0.05);
          gain.gain.setValueAtTime(0.001, now + idx * 0.05);
          gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.05 + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.05 + 0.13);
          osc.connect(gain);
          gain.connect(this.audioCtx.destination);
          osc.start(now + idx * 0.05);
          osc.stop(now + idx * 0.05 + 0.14);
        });
      }

      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance("yashwanthaaaa");
        const voice = this._pickFemaleVoice();
        if (voice) utterance.voice = voice;
        utterance.pitch = 1.42;
        utterance.rate = 1.05;
        utterance.volume = 0.95;
        window.speechSynthesis.speak(utterance);
      }
    }

    playDropSound() {
      if (this.muted || !this.audioCtx) return;
      this.unlock();
      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.25);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.27);
    }
  }

  const audio = new AudioFeedback();
  const engine = new window.SnakeEngine({ playerCount: 2, tickMs: 100 });

  let mode = "local2";
  let tickTimer = null;
  let toastTimer = null;
  let renderedState = engine.getState();

  // Online WebRTC state (PeerJS)
  let peer = null;
  let isHost = false;
  let myOnlinePlayerId = 1;
  let guestConnections = []; // host -> [{ conn, playerId }]
  let hostConnection = null; // guest -> DataConnection

  function showMealToast() {
    mealToastEl.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => mealToastEl.classList.remove("visible"), 950);
  }

  function handleEvents(events) {
    if (!Array.isArray(events)) return;
    if (events.includes("ate_food")) {
      audio.playFoodPickup();
      showMealToast();
    }
    if (events.includes("food_dropped")) {
      audio.playDropSound();
    }
  }

  function renderHud(state) {
    playersHud.innerHTML = "";
    state.snakes.forEach((s) => {
      const card = document.createElement("div");
      card.className = `player-card${s.alive ? "" : " dead"}`;
      card.innerHTML = `
        <div class="player-meta">
          <span class="swatch" style="background:${s.head_color}"></span>
          <div>
            <span class="player-name">${s.name}</span>
            <span class="player-state">${s.alive ? "Alive" : "Eliminated"} · Best ${s.best_score}</span>
          </div>
        </div>
        <span class="player-score" style="color:${s.head_color}">${s.score}</span>
      `;
      playersHud.appendChild(card);
    });
  }

  function renderBoard(state) {
    renderedState = state;
    const cellW = canvas.width / state.cols;
    const cellH = canvas.height / state.rows;

    ctx.fillStyle = "#0d1527";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = "#19243e";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= state.cols; x += 1) {
      const px = Math.floor(x * cellW) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, canvas.height);
    }
    for (let y = 0; y <= state.rows; y += 1) {
      const py = Math.floor(y * cellH) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(canvas.width, py);
    }
    ctx.stroke();

    // Foods (including dropped body pellets)
    for (const [fx, fy] of state.foods) {
      const cx = (fx + 0.5) * cellW;
      const cy = (fy + 0.5) * cellH;
      const radius = Math.min(cellW, cellH) * 0.34;
      ctx.save();
      ctx.shadowColor = "rgba(255, 77, 109, 0.65)";
      ctx.shadowBlur = 10;
      ctx.fillStyle = "#ff4d6d";
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Snakes (distinct colors per player)
    for (const s of state.snakes) {
      if (!s.alive) continue;
      for (let i = s.body.length - 1; i >= 0; i -= 1) {
        const [sx, sy] = s.body[i];
        const isHead = i === 0;
        const inset = isHead ? 1.5 : 2.5;
        ctx.fillStyle = isHead ? s.head_color : s.body_color;
        ctx.beginPath();
        ctx.roundRect(
          sx * cellW + inset,
          sy * cellH + inset,
          cellW - inset * 2,
          cellH - inset * 2,
          isHead ? 5 : 4
        );
        ctx.fill();
        if (isHead) drawHeadEyes(sx, sy, cellW, cellH, s.direction);
      }
    }

    renderHud(state);
    pauseBtn.textContent = state.paused ? "Resume (P)" : "Pause (P)";

    if (state.round_over) {
      if (state.player_count === 1) {
        overlayTitleEl.textContent = "GAME OVER";
        overlaySubtitleEl.textContent = `Final score: ${state.snakes[0].score}`;
      } else if (state.winner_id) {
        const winner = state.snakes.find((s) => s.id === state.winner_id);
        overlayTitleEl.textContent = `${winner.name.toUpperCase()} WINS!`;
        overlaySubtitleEl.textContent = `Score: ${winner.score} · Press R to play again`;
      } else {
        overlayTitleEl.textContent = "DRAW!";
        overlaySubtitleEl.textContent = "All snakes were eliminated";
      }
      overlayActionEl.textContent = "Restart";
      overlayEl.classList.remove("hidden");
    } else if (state.paused) {
      overlayTitleEl.textContent = "PAUSED";
      overlaySubtitleEl.textContent = "Press P or Space to resume";
      overlayActionEl.textContent = "Resume";
      overlayEl.classList.remove("hidden");
    } else {
      overlayEl.classList.add("hidden");
    }
  }

  function drawHeadEyes(sx, sy, cellW, cellH, direction) {
    const cx = (sx + 0.5) * cellW;
    const cy = (sy + 0.5) * cellH;
    let e1 = [cx, cy];
    let e2 = [cx, cy];
    if (direction === "right") {
      e1 = [cx + 3.5, cy - 3.5];
      e2 = [cx + 3.5, cy + 3.5];
    } else if (direction === "left") {
      e1 = [cx - 3.5, cy - 3.5];
      e2 = [cx - 3.5, cy + 3.5];
    } else if (direction === "up") {
      e1 = [cx - 3.5, cy - 3.5];
      e2 = [cx + 3.5, cy - 3.5];
    } else {
      e1 = [cx - 3.5, cy + 3.5];
      e2 = [cx + 3.5, cy + 3.5];
    }
    ctx.fillStyle = "#081221";
    [e1, e2].forEach(([ex, ey]) => {
      ctx.beginPath();
      ctx.arc(ex, ey, 2, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function broadcastState(state) {
    for (const entry of guestConnections) {
      if (entry.conn.open) {
        entry.conn.send({ type: "state", state });
      }
    }
  }

  function startLoop() {
    clearTimeout(tickTimer);
    if (mode === "online" && !isHost) return;
    const run = () => {
      const state = engine.step();
      handleEvents(state.events);
      renderBoard(state);
      if (mode === "online" && isHost) {
        broadcastState(state);
      }
      tickTimer = setTimeout(run, engine.tickMs);
    };
    tickTimer = setTimeout(run, engine.tickMs);
  }

  function applyModeAndSpeed() {
    const tickMs = window.SPEED_PRESETS[speedSelect.value] || 100;
    const isOnline = modeSelect.value === "online";
    mode = modeSelect.value;
    onlinePanel.classList.toggle("hidden", !isOnline);

    if (mode === "solo") {
      engine.restart(1, tickMs);
      renderBoard(engine.getState());
      startLoop();
    } else if (mode === "local2") {
      engine.restart(2, tickMs);
      renderBoard(engine.getState());
      startLoop();
    } else if (mode === "local3") {
      engine.restart(3, tickMs);
      renderBoard(engine.getState());
      startLoop();
    } else {
      clearTimeout(tickTimer);
      engine.restart(2, tickMs);
      renderBoard(engine.getState());
    }
  }

  function cleanupNetwork() {
    guestConnections.forEach((g) => g.conn.close());
    guestConnections = [];
    if (hostConnection) {
      hostConnection.close();
      hostConnection = null;
    }
    if (peer) {
      peer.destroy();
      peer = null;
    }
  }

  function hostOnlineRoom() {
    if (!window.Peer) {
      roomStatus.textContent = "PeerJS failed to load. Check internet connection.";
      return;
    }
    cleanupNetwork();
    isHost = true;
    myOnlinePlayerId = 1;
    const roomId = `gani-${Math.random().toString(36).slice(2, 7)}`;
    peer = new window.Peer(roomId);
    roomStatus.textContent = "Creating online room...";

    peer.on("open", (id) => {
      roomInput.value = id;
      copyLinkBtn.classList.remove("hidden");
      roomStatus.textContent = `Hosting room ${id} — waiting for players (1/4 connected).`;
      const tickMs = window.SPEED_PRESETS[speedSelect.value] || 100;
      engine.restart(2, tickMs);
      renderBoard(engine.getState());
      startLoop();
    });

    peer.on("connection", (conn) => {
      if (guestConnections.length >= 3) {
        conn.close();
        return;
      }
      const assignedId = guestConnections.length + 2;
      guestConnections.push({ conn, playerId: assignedId });

      conn.on("open", () => {
        const tickMs = window.SPEED_PRESETS[speedSelect.value] || 100;
        engine.restart(guestConnections.length + 1, tickMs);
        const state = engine.getState();
        conn.send({ type: "welcome", playerId: assignedId, state });
        broadcastState(state);
        renderBoard(state);
        roomStatus.textContent = `Hosting room ${peer.id} — ${guestConnections.length + 1} players connected.`;
      });

      conn.on("data", (msg) => {
        if (msg && msg.type === "input") {
          engine.enqueueDirection(assignedId, msg.direction);
        }
      });

      conn.on("close", () => {
        guestConnections = guestConnections.filter((g) => g.conn !== conn);
        roomStatus.textContent = `Hosting room ${peer.id} — ${guestConnections.length + 1} players connected.`;
      });
    });

    peer.on("error", (err) => {
      roomStatus.textContent = `Room error: ${err.type || err.message}`;
    });
  }

  function joinOnlineRoom(roomId) {
    if (!window.Peer || !roomId) {
      roomStatus.textContent = "Enter a valid Room ID.";
      return;
    }
    cleanupNetwork();
    isHost = false;
    clearTimeout(tickTimer);
    peer = new window.Peer();
    roomStatus.textContent = `Connecting to ${roomId}...`;

    peer.on("open", () => {
      hostConnection = peer.connect(roomId);
      hostConnection.on("data", (msg) => {
        if (!msg) return;
        if (msg.type === "welcome") {
          myOnlinePlayerId = msg.playerId;
          roomStatus.textContent = `Connected as Player ${myOnlinePlayerId}.`;
          renderBoard(msg.state);
        } else if (msg.type === "state") {
          handleEvents(msg.state.events);
          renderBoard(msg.state);
        }
      });
      hostConnection.on("close", () => {
        roomStatus.textContent = "Disconnected from host.";
      });
    });

    peer.on("error", (err) => {
      roomStatus.textContent = `Join error: ${err.type || err.message}`;
    });
  }

  window.addEventListener("keydown", (event) => {
    audio.unlock();
    const key = event.key;
    const code = event.code;

    if (key === "p" || key === "P" || code === "Space") {
      event.preventDefault();
      if (mode !== "online" || isHost) {
        const state = engine.togglePause();
        renderBoard(state);
        if (mode === "online" && isHost) broadcastState(state);
      }
      return;
    }

    if (key === "r" || key === "R") {
      event.preventDefault();
      if (mode !== "online" || isHost) {
        const tickMs = window.SPEED_PRESETS[speedSelect.value] || 100;
        const state = engine.restart(engine.playerCount, tickMs);
        renderBoard(state);
        if (mode === "online" && isHost) broadcastState(state);
        startLoop();
      }
      return;
    }

    const arrowMap = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    const wasdMap = { KeyW: "up", KeyS: "down", KeyA: "left", KeyD: "right" };
    const ijklMap = { KeyI: "up", KeyK: "down", KeyJ: "left", KeyL: "right" };

    if (mode === "online") {
      const dir = arrowMap[code] || wasdMap[code];
      if (!dir) return;
      event.preventDefault();
      if (isHost) {
        engine.enqueueDirection(1, dir);
      } else if (hostConnection && hostConnection.open) {
        hostConnection.send({ type: "input", direction: dir });
      }
      return;
    }

    if (arrowMap[code]) {
      event.preventDefault();
      engine.enqueueDirection(1, arrowMap[code]);
    } else if (wasdMap[code]) {
      event.preventDefault();
      engine.enqueueDirection(mode === "solo" ? 1 : 2, wasdMap[code]);
    } else if (ijklMap[code] && mode === "local3") {
      event.preventDefault();
      engine.enqueueDirection(3, ijklMap[code]);
    }
  });

  modeSelect.addEventListener("change", () => {
    cleanupNetwork();
    applyModeAndSpeed();
  });

  speedSelect.addEventListener("change", () => {
    const tickMs = window.SPEED_PRESETS[speedSelect.value] || 100;
    engine.tickMs = tickMs;
    if (mode !== "online" || isHost) startLoop();
  });

  pauseBtn.addEventListener("click", () => {
    audio.unlock();
    if (mode !== "online" || isHost) {
      const state = engine.togglePause();
      renderBoard(state);
      if (mode === "online" && isHost) broadcastState(state);
    }
  });

  const doRestart = () => {
    audio.unlock();
    if (mode !== "online" || isHost) {
      const tickMs = window.SPEED_PRESETS[speedSelect.value] || 100;
      const state = engine.restart(engine.playerCount, tickMs);
      renderBoard(state);
      if (mode === "online" && isHost) broadcastState(state);
      startLoop();
    }
  };

  restartBtn.addEventListener("click", doRestart);
  overlayActionEl.addEventListener("click", () => {
    if (renderedState.round_over) doRestart();
    else pauseBtn.click();
  });

  soundBtn.addEventListener("click", () => {
    audio.unlock();
    const muted = audio.toggleMute();
    soundBtn.textContent = muted ? "Sound: Mute" : "Sound: On";
    soundBtn.classList.toggle("muted", muted);
    soundBtn.setAttribute("aria-pressed", String(!muted));
  });

  hostRoomBtn.addEventListener("click", hostOnlineRoom);
  joinRoomBtn.addEventListener("click", () => joinOnlineRoom(roomInput.value.trim()));
  copyLinkBtn.addEventListener("click", () => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(roomInput.value.trim())}`;
    navigator.clipboard?.writeText(url);
    roomStatus.textContent = `Invite link copied: ${url}`;
  });

  const urlRoom = new URLSearchParams(window.location.search).get("room");
  if (urlRoom) {
    modeSelect.value = "online";
    applyModeAndSpeed();
    roomInput.value = urlRoom;
    joinOnlineRoom(urlRoom);
  } else {
    applyModeAndSpeed();
  }
})();
