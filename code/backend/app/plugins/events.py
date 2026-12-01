"""Plugin event log.

Plugin events are named `<area>.<event>` in lower case (`news.ready`,
`news_shorts.stage`). They are kept apart from the agent EventBus, whose event
types are a fixed core schema (TaskStarted, …) that plugins must not extend.
"""

from __future__ import annotations

import logging
import re
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

logger = logging.getLogger(__name__)

_NAME = re.compile(r"^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$")


@dataclass(frozen=True)
class PluginEvent:
    name: str
    payload: dict[str, Any]
    event_id: str = field(default_factory=lambda: f"pevt_{uuid4().hex[:12]}")
    timestamp: str = field(default_factory=lambda: datetime.now(UTC).isoformat())


Handler = Callable[[PluginEvent], None]


class PluginEventLog:
    def __init__(self, capacity: int = 500) -> None:
        self._events: deque[PluginEvent] = deque(maxlen=capacity)
        self._handlers: list[tuple[str, Handler]] = []

    def subscribe(self, prefix: str, handler: Handler) -> None:
        self._handlers.append((prefix, handler))

    def unsubscribe(self, handler: Handler) -> None:
        self._handlers = [(p, h) for p, h in self._handlers if h is not handler]

    def publish(self, name: str, payload: dict[str, Any] | None = None) -> PluginEvent:
        if not _NAME.fullmatch(name):
            raise ValueError(f"plugin event names look like 'news.ready', got {name!r}")
        event = PluginEvent(name=name, payload=dict(payload or {}))
        self._events.append(event)
        for prefix, handler in list(self._handlers):
            if event.name.startswith(prefix):
                try:
                    handler(event)
                except Exception:
                    logger.exception("Plugin event handler failed for %s", name)
        return event

    def recent(self, prefix: str = "", limit: int = 50) -> list[PluginEvent]:
        matching = [event for event in self._events if event.name.startswith(prefix)]
        return list(reversed(matching))[:limit]


plugin_events = PluginEventLog()
