"""Pydantic schemas for Sprint 3-A AI Vision API."""

from __future__ import annotations

from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field


class VisionAnalyzeOptions(BaseModel):
    frame_count: int = Field(default=5, ge=1, le=24)
    scene_threshold: float = Field(default=0.3, ge=0.05, le=0.95)
    extract_frames: bool = True
    detect_scenes: bool = True


class VideoMetadataSchema(BaseModel):
    duration: float
    width: int | None = None
    height: int | None = None
    fps: float | None = None
    codec: str | None = None
    file_size: int | None = None
    aspect_ratio: str | None = None


class ExtractedFrameSchema(BaseModel):
    index: int
    timestamp: float
    path: str
    url: str | None = None


class SceneSegmentSchema(BaseModel):
    index: int
    start: float
    end: float
    duration: float
    label: str = ""


class FrameSemanticSchema(BaseModel):
    timestamp: float
    scene_index: int | None = None
    scene_duration: float | None = None
    objects: list[str] = Field(default_factory=list)
    action: str = ""
    emotion: str = ""
    description: str = ""


class SemanticHighlightSchema(BaseModel):
    scene_id: int
    score: int = Field(default=0, ge=0, le=100)
    reasons: list[str] = Field(default_factory=list)
    timestamp: float | None = None


class SemanticSceneSchema(BaseModel):
    scene_index: int
    label: str = ""
    objects: list[str] = Field(default_factory=list)
    action: str = ""
    emotion: str = ""
    description: str = ""
    highlight_score: int = Field(default=0, ge=0, le=100)
    highlight_reasons: list[str] = Field(default_factory=list)


class VisionAnalysisSchema(BaseModel):
    analysis_id: str = Field(default_factory=lambda: f"vis_{uuid4().hex[:12]}")
    project_id: str
    media_id: str
    metadata: VideoMetadataSchema
    frames: list[ExtractedFrameSchema] = Field(default_factory=list)
    scenes: list[SceneSegmentSchema] = Field(default_factory=list)
    scene_count: int = 0
    frame_count: int = 0
    summary: str = ""
    source: Literal["ffmpeg", "mock"] = "ffmpeg"
    semantic_frames: list[FrameSemanticSchema] = Field(default_factory=list)
    semantic_scenes: list[SemanticSceneSchema] = Field(default_factory=list)
    semantic_highlights: list[SemanticHighlightSchema] = Field(default_factory=list)
    semantic_source: Literal["llm", "rule"] = "rule"

