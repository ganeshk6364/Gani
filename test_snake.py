"""Unit tests for multiplayer SnakeEngine: colors, collisions, and body food drops."""

from __future__ import annotations

import random

from engine import Direction, GameConfig, SPEED_PRESETS, SnakeEngine


def test_multiplayer_snakes_have_distinct_colors_and_default_100ms() -> None:
    engine = SnakeEngine(config=GameConfig(player_count=4), rng=random.Random(42))
    state = engine.to_dict()

    assert state["tick_ms"] == SPEED_PRESETS["normal"] == 100
    assert len(state["snakes"]) == 4

    head_colors = {s["head_color"] for s in state["snakes"]}
    body_colors = {s["body_color"] for s in state["snakes"]}
    assert len(head_colors) == 4
    assert len(body_colors) == 4


def test_hitting_another_snakes_body_kills_and_drops_food_along_body() -> None:
    engine = SnakeEngine(config=GameConfig(cols=12, rows=10, player_count=2), rng=random.Random(1))
    # Player 1 heading right into Player 2's vertical body at x=6
    engine.snakes[1].body = [(5, 4), (4, 4), (3, 4)]
    engine.snakes[1].direction = Direction.RIGHT

    engine.snakes[2].body = [(6, 3), (6, 4), (6, 5)]
    engine.snakes[2].direction = Direction.UP
    engine.foods = {(0, 0)}

    state = engine.step()
    p1, p2 = state["snakes"]

    assert p1["alive"] is False
    assert p2["alive"] is True
    assert state["round_over"] is True
    assert state["winner_id"] == 2
    assert "player_1_died" in state["events"]
    assert "food_dropped" in state["events"]

    # Every segment of dead Player 1's body was dropped as food
    for cell in ([5, 4], [4, 4], [3, 4]):
        assert cell in state["foods"]


def test_head_to_head_collision_eliminates_both_and_drops_both_bodies() -> None:
    engine = SnakeEngine(config=GameConfig(cols=12, rows=10, player_count=2), rng=random.Random(2))
    engine.snakes[1].body = [(4, 5), (3, 5), (2, 5)]
    engine.snakes[1].direction = Direction.RIGHT

    engine.snakes[2].body = [(6, 5), (7, 5), (8, 5)]
    engine.snakes[2].direction = Direction.LEFT
    engine.foods = {(0, 0)}

    state = engine.step()
    assert state["snakes"][0]["alive"] is False
    assert state["snakes"][1]["alive"] is False
    assert state["round_over"] is True
    assert state["winner_id"] is None

    for cell in ([4, 5], [3, 5], [2, 5], [6, 5], [7, 5], [8, 5]):
        assert cell in state["foods"]


def test_eating_food_scores_and_preserves_best_on_restart() -> None:
    engine = SnakeEngine(config=GameConfig(player_count=1, tick_ms=100), rng=random.Random(3))
    hx, hy = engine.snakes[1].body[0]
    engine.foods = {(hx + 1, hy)}

    state = engine.step()
    assert "ate_food" in state["events"]
    assert state["snakes"][0]["score"] == 10
    assert state["snakes"][0]["best_score"] == 10

    restarted = engine.restart()
    assert restarted["snakes"][0]["score"] == 0
    assert restarted["snakes"][0]["best_score"] == 10
