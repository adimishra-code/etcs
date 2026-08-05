from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field


class BBox(BaseModel):
    x: float
    y: float
    width: float
    height: float


class Detection(BaseModel):
    label: str
    confidence: float = Field(ge=0.0, le=1.0)
    bbox: BBox
    class_id: int
    raw_label: Optional[str] = None
    frame_index: Optional[int] = None
    timestamp_ms: Optional[int] = None


class DetectResponse(BaseModel):
    detections: list[Detection]
    annotated_url: Optional[str] = None
    annotated_path: Optional[str] = None
    model_version: str
    source: str
    processing_ms: int
    metadata: dict[str, Any] = Field(default_factory=dict)


class UrlDetectRequest(BaseModel):
    image_url: str
    media_type: str = 'image'
    media_id: Optional[str] = None
    vehicle_id: Optional[str] = None
    session_id: Optional[str] = None
    source: str = 'upload'


class LiveStartRequest(BaseModel):
    vehicle_id: Optional[str] = None


class LiveFrameResponse(BaseModel):
    session_id: str
    detections: list[Detection]
    annotated_url: Optional[str] = None
    annotated_path: Optional[str] = None
    model_version: str
    processing_ms: int
    frame_index: int
