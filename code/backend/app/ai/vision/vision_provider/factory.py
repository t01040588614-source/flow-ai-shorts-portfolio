"""Vision Provider factory — GPT / Gemini / Rule fallback."""

from __future__ import annotations

from app.ai.vision.vision_provider.base import VisionProvider
from app.ai.vision.vision_provider.fallback import RuleVisionProvider
from app.ai.vision.vision_provider.gemini_vision import GeminiVisionProvider
from app.ai.vision.vision_provider.openai_vision import OpenAIVisionProvider
from app.config import Settings


class VisionProviderFactory:
    @staticmethod
    def create(provider_name: str | None, settings: Settings) -> VisionProvider:
        normalized = (provider_name or settings.ai_vision_provider or "auto").strip().lower()

        providers: dict[str, VisionProvider] = {
            "gpt": OpenAIVisionProvider(settings),
            "openai": OpenAIVisionProvider(settings),
            "gemini": GeminiVisionProvider(settings),
            "rule": RuleVisionProvider(),
            "fallback": RuleVisionProvider(),
        }

        if normalized in {"auto", ""}:
            for candidate in (
                OpenAIVisionProvider(settings),
                GeminiVisionProvider(settings),
                RuleVisionProvider(),
            ):
                if candidate.is_available:
                    return candidate
            return RuleVisionProvider()

        provider = providers.get(normalized, OpenAIVisionProvider(settings))
        if provider.is_available:
            return provider

        for fallback in (OpenAIVisionProvider(settings), GeminiVisionProvider(settings)):
            if fallback.is_available:
                return fallback

        return RuleVisionProvider()
