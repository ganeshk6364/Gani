"""Pure-Python multiplayer Snake engine with distinct colors and body-drop food."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from enum import Enum
import random
from typing import Any


class Direction(str, Enum):
    """Cardinal movement directions on the game grid."""

    UP = "up"
    DOWN = "down"
    LEFT = "left"
    RIGHT = "right"


DIRECTION_VECTORS: dict[Direction, tuple[int, int]] = {
    Direction.UP: (0, -1),
    Direction.DOWN: (0, 1),
    Direction.LEFT: (-1, 0),
    Direction.RIGHT: (1, 0),
}

OPPOSITE_DIRECTIONS: dict[Direction, Direction] = {
    Direction.UP: Direction.DOWN,
    Direction.DOWN: Direction.UP,
    Direction.LEFT: Direction.RIGHT,
    Direction.RIGHT: Direction.LEFT,
}

PLAYER_PALETTE: list[dict[str, str]] = [
    {"name": "Player 1", "head": "#00e0b8", "body": "#0ea58c"},
    {"name": "Player 2", "head": "#fbbf24", "body": "#d97706"},
    {"name": "Player 3", "head": "#c084fc", "body": "#9333ea"},
    {"name": "Player 4", "head": "#38bdf8", "body": "#0284c7"},
]

SPEED_PRESETS: dict[str, int] = {
    "normal": 100,
    "fast": 50,
    "turbo": 15,
}


@dataclass(frozen=True)
class GameConfig:
    """Configuration for a single- or multi-player Snake match."""

    cols: int = 30
    rows: int = 25
    player_count: int = 1
    tick_ms: int = 100
    points_per_food: int = 10

    def __post_init__(self) -> None:
        if self.cols < 10 or self.rows < 8:
            raise ValueError("Grid must be at least 10x8 for multiplayer spawns.")
        if not 1 <= self.player_count <= len(PLAYER_PALETTE):
            raise ValueError(f"player_count must be between 1 and {len(PLAYER_PALETTE)}.")
        if self.tick_ms <= 0:
            raise ValueError("tick_ms must be positive.")
        if self.points_per_food <= 0:
            raise ValueError("points_per_food must be positive.")


@dataclass
class PlayerSnake:
    """State of a single player's snake."""

    player_id: int
    name: str
    head_color: str
    body_color: str
    body: list[tuple[int, int]]
    direction: Direction
    input_queue: deque[Direction] = field(default_factory=lambda: deque(maxlen=2))
    score: int = 0
    best_score: int = 0
    alive: bool = True

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.player_id,
            "name": self.name,
            "head_color": self.head_color,
            "body_color": self.body_color,
            "body": [[x, y] for x, y in self.body],
            "direction": self.direction.value,
            "score": self.score,
            "best_score": self.best_score,
            "alive": self.alive,
        }


class SnakeEngine:
    """Multiplayer Snake simulation supporting distinct colors and body-drop food."""

    def __init__(
        self,
        config: GameConfig | None = None,
        rng: random.Random | None = None,
    ) -> None:
        self.config = config or GameConfig()
        self._rng = rng or random.Random()
        self._best_scores: dict[int, int] = {}
        self.snakes: dict[int, PlayerSnake] = {}
        self.foods: set[tuple[int, int]] = set()
        self.paused = False
        self.round_over = False
        self.winner_id: int | None = None
        self.last_events: list[str] = []
        self.restart()

    def restart(self, player_count: int | None = None, tick_ms: int | None = None) -> dict[str, Any]:
        """Reset the match while preserving each player's best score."""
        if player_count is not None or tick_ms is not None:
            self.config = GameConfig(
                cols=self.config.cols,
                rows=self.config.rows,
                player_count=player_count if player_count is not None else self.config.player_count,
                tick_ms=tick_ms if tick_ms is not None else self.config.tick_ms,
                points_per_food=self.config.points_per_food,
            )

        self.snakes = {}
        spawns = self._initial_spawns()
        for idx in range(self.config.player_count):
            pid = idx + 1
            palette = PLAYER_PALETTE[idx]
            body, direction = spawns[idx]
            self.snakes[pid] = PlayerSnake(
                player_id=pid,
                name=palette["name"],
                head_color=palette["head"],
                body_color=palette["body"],
                body=body,
                direction=direction,
                best_score=self._best_scores.get(pid, 0),
            )

        self.foods = set()
        self.paused = False
        self.round_over = False
        self.winner_id = None
        self.last_events = []
        self._ensure_food()
        return self.to_dict()

    def _initial_spawns(self) -> list[tuple[list[tuple[int, int]], Direction]]:
        c, r = self.config.cols, self.config.rows
        if self.config.player_count == 1:
            cx, cy = c // 2, r // 2
            return [([(cx, cy), (cx - 1, cy), (cx - 2, cy)], Direction.RIGHT)]

        return [
            ([(4, 4), (3, 4), (2, 4)], Direction.RIGHT),
            ([(c - 5, r - 5), (c - 4, r - 5), (c - 3, r - 5)], Direction.LEFT),
            ([(c - 5, 4), (c - 5, 3), (c - 5, 2)], Direction.DOWN),
            ([(4, r - 5), (4, r - 4), (4, r - 3)], Direction.UP),
        ]

    def enqueue_direction(self, player_id: int, raw_direction: str | Direction) -> bool:
        """Queue a valid turn for the given player, preventing 180-degree reversals."""
        direction = (
            raw_direction
            if isinstance(raw_direction, Direction)
            else Direction(raw_direction.strip().lower())
        )
        snake = self.snakes.get(player_id)
        if snake is None or not snake.alive or self.paused or self.round_over:
            return False

        reference = snake.input_queue[-1] if snake.input_queue else snake.direction
        if direction == reference or direction == OPPOSITE_DIRECTIONS[reference]:
            return False
        if len(snake.input_queue) == snake.input_queue.maxlen:
            return False

        snake.input_queue.append(direction)
        return True

    def toggle_pause(self) -> dict[str, Any]:
        """Toggle pause state during an active round."""
        if self.round_over:
            self.last_events = []
            return self.to_dict()
        self.paused = not self.paused
        self.last_events = ["paused" if self.paused else "resumed"]
        return self.to_dict()

    def step(self) -> dict[str, Any]:
        """Advance all alive snakes by one tick, handling collisions and body food drops."""
        self.last_events = []
        if self.paused or self.round_over:
            return self.to_dict()

        alive_snakes = [s for s in self.snakes.values() if s.alive]
        if not alive_snakes:
            self.round_over = True
            return self.to_dict()

        next_heads: dict[int, tuple[int, int]] = {}
        will_eat: dict[int, bool] = {}

        for s in alive_snakes:
            if s.input_queue:
                s.direction = s.input_queue.popleft()
            dx, dy = DIRECTION_VECTORS[s.direction]
            hx, hy = s.body[0]
            nh = (hx + dx, hy + dy)
            next_heads[s.player_id] = nh
            will_eat[s.player_id] = nh in self.foods

        dying_ids: set[int] = set()

        # 1. Wall collisions
        for s in alive_snakes:
            nx, ny = next_heads[s.player_id]
            if not (0 <= nx < self.config.cols and 0 <= ny < self.config.rows):
                dying_ids.add(s.player_id)

        # 2. Head-to-head and head-swap collisions
        for i, a in enumerate(alive_snakes):
            for b in alive_snakes[i + 1 :]:
                nh_a = next_heads[a.player_id]
                nh_b = next_heads[b.player_id]
                if nh_a == nh_b or (nh_a == b.body[0] and nh_b == a.body[0]):
                    dying_ids.add(a.player_id)
                    dying_ids.add(b.player_id)

        # 3. Body collisions (own body or another snake's body)
        for s in alive_snakes:
            if s.player_id in dying_ids:
                continue
            nh = next_heads[s.player_id]
            for other in alive_snakes:
                # Ignore tail tip if `other` is not eating on this tick.
                segments = other.body if will_eat[other.player_id] else other.body[:-1]
                if nh in segments:
                    dying_ids.add(s.player_id)
                    break

        # Process deaths and drop food along each dead snake's body
        if dying_ids:
            surviving_cells: set[tuple[int, int]] = set()
            for s in alive_snakes:
                if s.player_id not in dying_ids:
                    surviving_cells.update(s.body)

            for pid in sorted(dying_ids):
                dead = self.snakes[pid]
                dead.alive = False
                for cell in dead.body:
                    if cell not in surviving_cells:
                        self.foods.add(cell)
                self.last_events.append(f"player_{pid}_died")
                self.last_events.append("food_dropped")

        # Move surviving snakes
        ate_any = False
        for s in alive_snakes:
            if s.player_id in dying_ids:
                continue
            nh = next_heads[s.player_id]
            s.body.insert(0, nh)
            if nh in self.foods:
                self.foods.remove(nh)
                s.score += self.config.points_per_food
                s.best_score = max(s.best_score, s.score)
                self._best_scores[s.player_id] = s.best_score
                ate_any = True
            else:
                s.body.pop()

        if ate_any:
            self.last_events.append("ate_food")

        # Check round completion
        remaining = [s for s in self.snakes.values() if s.alive]
        if self.config.player_count == 1:
            if not remaining:
                self.round_over = True
                self.last_events.append("round_over")
        else:
            if len(remaining) <= 1:
                self.round_over = True
                self.winner_id = remaining[0].player_id if remaining else None
                self.last_events.append("round_over")

        if not self.round_over:
            self._ensure_food()

        return self.to_dict()

    def _ensure_food(self) -> None:
        if self.foods:
            return
        occupied: set[tuple[int, int]] = set()
        for s in self.snakes.values():
            if s.alive:
                occupied.update(s.body)
        free = [
            (x, y)
            for x in range(self.config.cols)
            for y in range(self.config.rows)
            if (x, y) not in occupied
        ]
        if free:
            self.foods.add(self._rng.choice(free))

    def to_dict(self) -> dict[str, Any]:
        """Serialize current match state for JSON/WebRTC sync."""
        return {
            "cols": self.config.cols,
            "rows": self.config.rows,
            "player_count": self.config.player_count,
            "tick_ms": self.config.tick_ms,
            "snakes": [self.snakes[pid].to_dict() for pid in sorted(self.snakes)],
            "foods": [[x, y] for x, y in sorted(self.foods)],
            "paused": self.paused,
            "round_over": self.round_over,
            "winner_id": self.winner_id,
            "events": list(self.last_events),
        }
