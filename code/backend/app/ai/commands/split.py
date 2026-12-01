"""Split one timeline clip into two at an absolute timeline time."""

from __future__ import annotations

import math
from typing import Any

from app.ai.commands.clip_lock import locked_clips_error
from app.ai.commands.command import build_command
from app.ai.commands.intent_patterns import SPLIT_INTENT as _SPLIT_INTENT
from app.ai.commands.intent_patterns import TRIM_INTENT as _TRIM_INTENT
from app.models.ai_schemas import AiCommandPayload, AiCommandSchema
from app.services.mapping_utils import dict_field

MIN_SPLIT_SECONDS = 0.05


def _selected_clip_id(context: dict[str, Any]) -> str:
    selection = dict_field(context, "selection")
    selected = selection.get("selectedClipId") or selection.get("selected_clip_id")
    if isinstance(selected, str) and selected.strip():
        return selected.strip()
    selected_clip = context.get("selectedClip")
    if isinstance(selected_clip, dict) and selected_clip.get("id"):
        return str(selected_clip["id"]).strip()
    return ""


def _playhead(context: dict[str, Any]) -> float:
    playback = dict_field(context, "playback")
    try:
        return float(playback.get("playhead") or 0)
    except (TypeError, ValueError):
        return 0.0


def find_split_clip(
    clips: list[dict[str, Any]],
    *,
    clip_id: str | None,
    time: float | None,
) -> dict[str, Any] | None:
    wanted = (clip_id or "").strip()
    if wanted:
        match = next((clip for clip in clips if str(clip.get("id")) == wanted), None)
        if match is not None:
            return match
        return None
    if time is None:
        return None
    return next(
        (
            clip
            for clip in clips
            if float(clip.get("start") or 0)
            <= time
            < float(clip.get("start") or 0) + float(clip.get("duration") or 0)
        ),
        None,
    )


def split_clip_error(
    clips: list[dict[str, Any]],
    *,
    clip_id: str | None,
    time: float | None,
) -> str | None:
    if time is None or isinstance(time, bool):
        return "split 시간이 숫자가 아닙니다."
    try:
        split_at = float(time)
    except (TypeError, ValueError):
        return "split 시간이 숫자가 아닙니다."
    if math.isnan(split_at):
        return "split 시간이 숫자가 아닙니다."

    clip = find_split_clip(clips, clip_id=clip_id, time=split_at)
    if clip is None:
        return "분할할 클립을 찾을 수 없습니다."

    lock_error = locked_clips_error([clip])
    if lock_error:
        return lock_error

    start = float(clip.get("start") or 0)
    duration = float(clip.get("duration") or 0)
    end = start + duration
    if split_at <= start:
        return "클립 시작점에서는 분할할 수 없습니다."
    if split_at >= end:
        return "클립 끝점에서는 분할할 수 없습니다."
    left = split_at - start
    right = end - split_at
    if left < MIN_SPLIT_SECONDS or right < MIN_SPLIT_SECONDS:
        return "클립이 너무 짧아 유효한 분할이 불가능합니다."
    return None


def parse_split_commands(message: str, context: dict[str, Any]) -> list[AiCommandSchema]:
    normalized = message.lower().strip()
    if _TRIM_INTENT.search(normalized):
        return []
    if not _SPLIT_INTENT.search(normalized):
        return []

    playhead = _playhead(context)
    clip_id = _selected_clip_id(context)
    payload: dict[str, Any] = {"time": playhead, "mode": "playhead"}
    if clip_id:
        payload["clip_id"] = clip_id
        payload["target"] = clip_id

    return [
        build_command(
            "split_clip",
            payload,
            f"현재 위치({playhead:.1f}초)에서 클립 분할",
            confidence=0.9,
            raw_input=message,
        )
    ]


def validate_split_clip_payload(payload: AiCommandPayload, clips: list[dict[str, Any]] | None) -> str | None:
    time = payload.time
    clip_id = (payload.clip_id or payload.target or "").strip() or None
    if clips is None:
        if time is None:
            return "split 시간이 숫자가 아닙니다."
        try:
            float(time)
        except (TypeError, ValueError):
            return "split 시간이 숫자가 아닙니다."
        return None
    return split_clip_error(clips, clip_id=clip_id, time=time)
