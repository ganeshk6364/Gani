(() => {
  const DIRECTION_VECTORS = {
    up: [0, -1],
    down: [0, 1],
    left: [-1, 0],
    right: [1, 0],
  };

  const OPPOSITE_DIRECTIONS = {
    up: "down",
    down: "up",
    left: "right",
    right: "left",
  };

  const PLAYER_PALETTE = [
    { name: "Player 1", head: "#00e0b8", body: "#0ea58c" },
    { name: "Player 2", head: "#fbbf24", body: "#d97706" },
    { name: "Player 3", head: "#c084fc", body: "#9333ea" },
    { name: "Player 4", head: "#38bdf8", body: "#0284c7" },
  ];

  const SPEED_PRESETS = {
    normal: 100,
    fast: 50,
    turbo: 15,
  };

  function keyOf(x, y) {
    return `${x},${y}`;
  }

  class SnakeEngine {
    constructor(options = {}) {
      this.cols = options.cols || 30;
      this.rows = options.rows || 25;
      this.playerCount = options.playerCount || 1;
      this.tickMs = options.tickMs || 100;
      this.pointsPerFood = options.pointsPerFood || 10;
      this.bestScores = {};
      this.restart();
    }

    restart(playerCount = this.playerCount, tickMs = this.tickMs) {
      this.playerCount = Math.max(1, Math.min(PLAYER_PALETTE.length, playerCount));
      this.tickMs = tickMs;
      this.snakes = [];
      const spawns = this._initialSpawns();

      for (let i = 0; i < this.playerCount; i += 1) {
        const pid = i + 1;
        const palette = PLAYER_PALETTE[i];
        const [body, direction] = spawns[i];
        this.snakes.push({
          id: pid,
          name: palette.name,
          head_color: palette.head,
          body_color: palette.body,
          body: body.map(([x, y]) => [x, y]),
          direction,
          queue: [],
          score: 0,
          best_score: this.bestScores[pid] || 0,
          alive: true,
        });
      }

      this.foods = new Set();
      this.paused = false;
      this.roundOver = false;
      this.winnerId = null;
      this.lastEvents = [];
      this._ensureFood();
      return this.getState();
    }

    _initialSpawns() {
      const c = this.cols;
      const r = this.rows;
      if (this.playerCount === 1) {
        const cx = Math.floor(c / 2);
        const cy = Math.floor(r / 2);
        return [[[[cx, cy], [cx - 1, cy], [cx - 2, cy]], "right"]];
      }
      return [
        [[[4, 4], [3, 4], [2, 4]], "right"],
        [[[c - 5, r - 5], [c - 4, r - 5], [c - 3, r - 5]], "left"],
        [[[c - 5, 4], [c - 5, 3], [c - 5, 2]], "down"],
        [[[4, r - 5], [4, r - 4], [4, r - 3]], "up"],
      ];
    }

    enqueueDirection(playerId, direction) {
      const dir = String(direction || "").toLowerCase();
      if (!DIRECTION_VECTORS[dir]) return false;
      const snake = this.snakes.find((s) => s.id === playerId);
      if (!snake || !snake.alive || this.paused || this.roundOver) return false;

      const ref = snake.queue.length ? snake.queue[snake.queue.length - 1] : snake.direction;
      if (dir === ref || dir === OPPOSITE_DIRECTIONS[ref] || snake.queue.length >= 2) {
        return false;
      }
      snake.queue.push(dir);
      return true;
    }

    togglePause() {
      if (this.roundOver) {
        this.lastEvents = [];
        return this.getState();
      }
      this.paused = !this.paused;
      this.lastEvents = [this.paused ? "paused" : "resumed"];
      return this.getState();
    }

    step() {
      this.lastEvents = [];
      if (this.paused || this.roundOver) return this.getState();

      const aliveSnakes = this.snakes.filter((s) => s.alive);
      if (!aliveSnakes.length) {
        this.roundOver = true;
        return this.getState();
      }

      const nextHeads = {};
      const willEat = {};

      for (const s of aliveSnakes) {
        if (s.queue.length) {
          s.direction = s.queue.shift();
        }
        const [dx, dy] = DIRECTION_VECTORS[s.direction];
        const [hx, hy] = s.body[0];
        const nh = [hx + dx, hy + dy];
        nextHeads[s.id] = nh;
        willEat[s.id] = this.foods.has(keyOf(nh[0], nh[1]));
      }

      const dyingIds = new Set();

      // 1. Wall collisions
      for (const s of aliveSnakes) {
        const [nx, ny] = nextHeads[s.id];
        if (nx < 0 || nx >= this.cols || ny < 0 || ny >= this.rows) {
          dyingIds.add(s.id);
        }
      }

      // 2. Head-to-head and head-swap collisions
      for (let i = 0; i < aliveSnakes.length; i += 1) {
        for (let j = i + 1; j < aliveSnakes.length; j += 1) {
          const a = aliveSnakes[i];
          const b = aliveSnakes[j];
          const [ax, ay] = nextHeads[a.id];
          const [bx, by] = nextHeads[b.id];
          const sameCell = ax === bx && ay === by;
          const swapped =
            ax === b.body[0][0] &&
            ay === b.body[0][1] &&
            bx === a.body[0][0] &&
            by === a.body[0][1];
          if (sameCell || swapped) {
            dyingIds.add(a.id);
            dyingIds.add(b.id);
          }
        }
      }

      // 3. Body collisions (self or another snake's body)
      for (const s of aliveSnakes) {
        if (dyingIds.has(s.id)) continue;
        const [nx, ny] = nextHeads[s.id];
        for (const other of aliveSnakes) {
          const limit = willEat[other.id] ? other.body.length : other.body.length - 1;
          for (let k = 0; k < limit; k += 1) {
            if (other.body[k][0] === nx && other.body[k][1] === ny) {
              dyingIds.add(s.id);
              break;
            }
          }
          if (dyingIds.has(s.id)) break;
        }
      }

      // Drop food along dead snakes' bodies
      if (dyingIds.size > 0) {
        const survivingCells = new Set();
        for (const s of aliveSnakes) {
          if (!dyingIds.has(s.id)) {
            for (const [x, y] of s.body) survivingCells.add(keyOf(x, y));
          }
        }
        for (const s of aliveSnakes) {
          if (!dyingIds.has(s.id)) continue;
          s.alive = false;
          for (const [x, y] of s.body) {
            const k = keyOf(x, y);
            if (!survivingCells.has(k)) {
              this.foods.add(k);
            }
          }
          this.lastEvents.push(`player_${s.id}_died`);
          this.lastEvents.push("food_dropped");
        }
      }

      // Advance surviving snakes
      let ateAny = false;
      for (const s of aliveSnakes) {
        if (dyingIds.has(s.id)) continue;
        const nh = nextHeads[s.id];
        const k = keyOf(nh[0], nh[1]);
        s.body.unshift(nh);
        if (this.foods.has(k)) {
          this.foods.delete(k);
          s.score += this.pointsPerFood;
          s.best_score = Math.max(s.best_score, s.score);
          this.bestScores[s.id] = s.best_score;
          ateAny = true;
        } else {
          s.body.pop();
        }
      }

      if (ateAny) {
        this.lastEvents.push("ate_food");
      }

      const remaining = this.snakes.filter((s) => s.alive);
      if (this.playerCount === 1) {
        if (remaining.length === 0) {
          this.roundOver = true;
          this.lastEvents.push("round_over");
        }
      } else if (remaining.length <= 1) {
        this.roundOver = true;
        this.winnerId = remaining.length === 1 ? remaining[0].id : null;
        this.lastEvents.push("round_over");
      }

      if (!this.roundOver) {
        this._ensureFood();
      }

      return this.getState();
    }

    _ensureFood() {
      if (this.foods.size > 0) return;
      const occupied = new Set();
      for (const s of this.snakes) {
        if (s.alive) {
          for (const [x, y] of s.body) occupied.add(keyOf(x, y));
        }
      }
      const free = [];
      for (let x = 0; x < this.cols; x += 1) {
        for (let y = 0; y < this.rows; y += 1) {
          if (!occupied.has(keyOf(x, y))) free.push([x, y]);
        }
      }
      if (free.length > 0) {
        const [fx, fy] = free[Math.floor(Math.random() * free.length)];
        this.foods.add(keyOf(fx, fy));
      }
    }

    getState() {
      return {
        cols: this.cols,
        rows: this.rows,
        player_count: this.playerCount,
        tick_ms: this.tickMs,
        snakes: this.snakes.map((s) => ({
          id: s.id,
          name: s.name,
          head_color: s.head_color,
          body_color: s.body_color,
          body: s.body.map(([x, y]) => [x, y]),
          direction: s.direction,
          score: s.score,
          best_score: s.best_score,
          alive: s.alive,
        })),
        foods: Array.from(this.foods).map((k) => k.split(",").map(Number)),
        paused: this.paused,
        round_over: this.roundOver,
        winner_id: this.winnerId,
        events: [...this.lastEvents],
      };
    }
  }

  window.SnakeEngine = SnakeEngine;
  window.PLAYER_PALETTE = PLAYER_PALETTE;
  window.SPEED_PRESETS = SPEED_PRESETS;
})();
