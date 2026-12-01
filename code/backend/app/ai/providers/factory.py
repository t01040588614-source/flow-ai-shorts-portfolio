"""AI Provider factory."""

from __future__ import annotations

from app.ai.providers.base import AIProvider
from app.ai.providers.claude import ClaudeProvider
from app.ai.providers.gemini import GeminiProvider
from app.ai.providers.openai import OpenAIProvider
from app.ai.providers.rule_based import RuleBasedProvider
from app.config import Settings


class AIProviderFactory:
    @staticmethod
    def create(provider_name: str | None, settings: Settings) -> AIProvider:
        normalized = (provider_name or settings.ai_default_provider).strip().lower()

        providers: dict[str, AIProvider] = {
            "gpt": OpenAIProvider(settings),
            "openai": OpenAIProvider(settings),
            "gemini": GeminiProvider(settings),
            "claude": ClaudeProvider(settings),
            "anthropic": ClaudeProvider(settings),
            "rule": RuleBasedProvider(),
        }

        provider = providers.get(normalized, OpenAIProvider(settings))
        if provider.is_available:
            return provider

        for fallback in (OpenAIProvider(settings), GeminiProvider(settings), ClaudeProvider(settings)):
            if fallback.is_available:
                return fallback

        return RuleBasedProvider()
