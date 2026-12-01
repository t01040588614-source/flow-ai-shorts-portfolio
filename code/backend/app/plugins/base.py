"""Plugin contract: manifest, workflow presets, lifecycle, registry.

A plugin adds features without touching the core (timeline, renderer, command
executor, AI brain, vision). It declares what it is in a manifest, may expose
workflow presets, and gets `start`/`stop` calls from the app lifespan.
"""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class WorkflowPreset:
    """A named pipeline a user can run, e.g. news → script → TTS → visuals → render."""

    id: str
    name: str
    steps: tuple[str, ...]
    # Free-form flags for the UI and billing (e.g. {"tier": "pro"}); never enforced here.
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class PluginManifest:
    id: str
    name: str
    version: str
    description: str
    presets: tuple[WorkflowPreset, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "version": self.version,
            "description": self.description,
            "presets": [
                {"id": p.id, "name": p.name, "steps": list(p.steps), "metadata": dict(p.metadata)} for p in self.presets
            ],
        }


class Plugin(ABC):
    @property
    @abstractmethod
    def manifest(self) -> PluginManifest: ...

    async def start(self) -> None:
        """Called once at app startup (start watchers, warm caches)."""

    async def stop(self) -> None:
        """Called at shutdown; must cancel anything `start` began."""


class PluginRegistry:
    def __init__(self) -> None:
        self._plugins: dict[str, Plugin] = {}
        self._started: list[Plugin] = []

    def register(self, plugin: Plugin) -> Plugin:
        plugin_id = plugin.manifest.id
        if plugin_id in self._plugins:
            raise ValueError(f"plugin already registered: {plugin_id}")
        self._plugins[plugin_id] = plugin
        return plugin

    def get(self, plugin_id: str) -> Plugin | None:
        return self._plugins.get(plugin_id)

    def manifests(self) -> list[PluginManifest]:
        return [plugin.manifest for plugin in self._plugins.values()]

    async def start_all(self) -> None:
        for plugin in self._plugins.values():
            try:
                await plugin.start()
                self._started.append(plugin)
            except Exception:
                # One broken plugin must not stop the app from booting.
                logger.exception("Plugin %s failed to start", plugin.manifest.id)

    async def stop_all(self) -> None:
        while self._started:
            plugin = self._started.pop()
            try:
                await plugin.stop()
            except Exception:
                logger.exception("Plugin %s failed to stop", plugin.manifest.id)


plugin_registry = PluginRegistry()
