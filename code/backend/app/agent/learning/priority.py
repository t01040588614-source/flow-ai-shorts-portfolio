"""Learning-based task priority — Sprint 5-C Phase 3."""

from __future__ import annotations

from app.ai.quality.learning.event_store import LearningEventStore

MAX_LEARNING_PRIORITY_ADJUSTMENT = 20

_LEARNING_PRIORITY_WEIGHTS: dict[str, int] = {
    "accepted": 5,
    "retried": 2,
    "rejected": -5,
    "undone": -4,
    "skip": -2,
}


def compute_learning_priority_adjustment(
    project_id: str,
    store: LearningEventStore,
) -> int:
    events = store.list_events(project_id, limit=100)
    if not events:
        return 0

    raw_adjustment = 0
    for event in events:
        raw_adjustment += _LEARNING_PRIORITY_WEIGHTS.get(event.event_type, 0)

    return max(
        -MAX_LEARNING_PRIORITY_ADJUSTMENT,
        min(MAX_LEARNING_PRIORITY_ADJUSTMENT, raw_adjustment),
    )


def resolve_adjusted_base_priority(base_priority: int, adjustment: int) -> int:
    clamped = max(
        -MAX_LEARNING_PRIORITY_ADJUSTMENT,
        min(MAX_LEARNING_PRIORITY_ADJUSTMENT, adjustment),
    )
    return max(1, base_priority + clamped)


def apply_learning_base_priority(
    base_priority: int,
    project_id: str,
    store: LearningEventStore,
) -> int:
    adjustment = compute_learning_priority_adjustment(project_id, store)
    return resolve_adjusted_base_priority(base_priority, adjustment)


def describe_learning_priority(
    base_priority: int,
    project_id: str,
    store: LearningEventStore,
) -> dict[str, int]:
    adjustment = compute_learning_priority_adjustment(project_id, store)
    adjusted_priority = resolve_adjusted_base_priority(base_priority, adjustment)
    return {
        "base_priority": base_priority,
        "learning_adjustment": adjustment,
        "adjusted_priority": adjusted_priority,
    }
