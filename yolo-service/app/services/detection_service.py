from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Optional

import cv2
import numpy as np
from fastapi import UploadFile
from ultralytics.engine.results import Results

from app.core.config import settings
from app.schemas.detection import BBox, DetectResponse, Detection
from app.services.model_service import get_model
from app.services.webhook_service import post_detection_result
from app.utils.image_utils import download_bytes, ensure_bgr, load_image_from_bytes, save_image, safe_stem

logger = logging.getLogger(__name__)

EMERGENCY_ALIASES = {
    'ambulance': {'ambulance', 'ems', 'emergency ambulance', 'ambulance van'},
    'fire_truck': {'fire truck', 'fire_truck', 'fire engine', 'firetruck', 'fire brigade', 'fire vehicle'},
    'police': {'police', 'police vehicle', 'police car', 'sheriff'},
}


@dataclass
class DetectionArtifact:
    detections: list[Detection]
    annotated_image: Optional[np.ndarray] = None
    frame_index: Optional[int] = None


def _normalize_label(label: str) -> str:
    clean = label.strip().lower().replace('-', ' ').replace('_', ' ')
    for canonical, aliases in EMERGENCY_ALIASES.items():
        if clean in aliases or any(alias in clean for alias in aliases):
            return canonical
    return label


def _boxes_from_results(result: Results, frame_index: Optional[int] = None) -> list[Detection]:
    detections: list[Detection] = []
    boxes = getattr(result, 'boxes', None)
    if boxes is None:
        return detections

    names = result.names or {}
    for idx, box in enumerate(boxes):
        cls_id = int(box.cls[0]) if box.cls is not None else -1
        label = names.get(cls_id, str(cls_id)) if isinstance(names, dict) else str(cls_id)
        xyxy = box.xyxy[0].tolist()
        x1, y1, x2, y2 = map(float, xyxy)
        detections.append(Detection(
            label=_normalize_label(label),
            confidence=float(box.conf[0]),
            bbox=BBox(x=x1, y=y1, width=x2 - x1, height=y2 - y1),
            class_id=cls_id,
            raw_label=label,
            frame_index=frame_index,
        ))
    return detections


def _predict_image(image: np.ndarray) -> DetectionArtifact:
    model = get_model()
    image = ensure_bgr(image)
    result_list = model.predict(image, imgsz=settings.image_size, conf=settings.confidence_threshold, device=settings.device, verbose=False)
    result = result_list[0]
    annotated = result.plot()
    detections = _boxes_from_results(result)
    return DetectionArtifact(detections=detections, annotated_image=annotated)


def _save_annotated_image(annotated: np.ndarray, prefix: str) -> Path:
    out = settings.output_dir / f"{prefix}_{int(time.time() * 1000)}.jpg"
    return save_image(out, annotated)


def detect_image_bytes(image_bytes: bytes, source_name: str = 'image') -> DetectResponse:
    start = time.perf_counter()
    image = load_image_from_bytes(image_bytes)
    artifact = _predict_image(image)
    annotated_path: Optional[Path] = None
    if artifact.annotated_image is not None:
        annotated_path = _save_annotated_image(artifact.annotated_image, safe_stem(source_name))
    processing_ms = int((time.perf_counter() - start) * 1000)
    response = DetectResponse(
        detections=artifact.detections,
        annotated_path=str(annotated_path) if annotated_path else None,
        annotated_url=str(annotated_path) if annotated_path else None,
        model_version=settings.model_path,
        source='image',
        processing_ms=processing_ms,
        metadata={'source_name': source_name},
    )
    post_detection_result(response.model_dump())
    return response


def detect_image_from_url(image_url: str, source_name: str = 'remote-image') -> DetectResponse:
    return detect_image_bytes(download_bytes(image_url), source_name=source_name)


def detect_video_file(video_path: Path, source_name: str = 'video') -> DetectResponse:
    start = time.perf_counter()
    model = get_model()
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError('Could not open video')

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    out_path = settings.output_dir / f"{safe_stem(source_name)}_{int(time.time() * 1000)}.mp4"
    writer = cv2.VideoWriter(str(out_path), fourcc, fps, (width, height))

    detections: list[Detection] = []
    frame_index = 0
    stride = max(1, settings.video_frame_stride)

    while True:
        ok, frame = cap.read()
        if not ok:
            break

        if frame_index % stride == 0:
            result = model.predict(frame, imgsz=settings.image_size, conf=settings.confidence_threshold, device=settings.device, verbose=False)[0]
            detections.extend(_boxes_from_results(result, frame_index=frame_index))
            annotated = result.plot()
            writer.write(annotated)
        else:
            writer.write(frame)

        frame_index += 1

    cap.release()
    writer.release()

    processing_ms = int((time.perf_counter() - start) * 1000)
    response = DetectResponse(
        detections=detections,
        annotated_path=str(out_path),
        annotated_url=str(out_path),
        model_version=settings.model_path,
        source='video',
        processing_ms=processing_ms,
        metadata={'frames': frame_index, 'fps': fps, 'frame_count': total_frames},
    )
    post_detection_result(response.model_dump())
    return response


class LiveSession:
    def __init__(self, session_id: str, vehicle_id: Optional[str] = None) -> None:
        self.session_id = session_id
        self.vehicle_id = vehicle_id
        self.frame_index = 0
        self.created_at = time.time()
        self.last_result: Optional[DetectResponse] = None


LIVE_SESSIONS: dict[str, LiveSession] = {}


def start_live_session(session_id: str, vehicle_id: Optional[str] = None) -> LiveSession:
    session = LiveSession(session_id, vehicle_id)
    LIVE_SESSIONS[session_id] = session
    return session


def process_live_frame(session_id: str, frame_bytes: bytes, source_name: str = 'live-frame') -> DetectResponse:
    session = LIVE_SESSIONS.get(session_id)
    if session is None:
        raise RuntimeError('Live session not found')
    start = time.perf_counter()
    image = load_image_from_bytes(frame_bytes)
    artifact = _predict_image(image)
    annotated_path: Optional[Path] = None
    if artifact.annotated_image is not None:
        annotated_path = _save_annotated_image(artifact.annotated_image, f'{safe_stem(session_id)}_{session.frame_index:06d}')

    processing_ms = int((time.perf_counter() - start) * 1000)
    response = DetectResponse(
        detections=artifact.detections,
        annotated_path=str(annotated_path) if annotated_path else None,
        annotated_url=str(annotated_path) if annotated_path else None,
        model_version=settings.model_path,
        source='live',
        processing_ms=processing_ms,
        metadata={'session_id': session_id, 'frame_index': session.frame_index, 'vehicle_id': session.vehicle_id, 'source_name': source_name},
    )
    session.frame_index += 1
    session.last_result = response
    post_detection_result({**response.model_dump(), 'sessionId': session_id, 'vehicleId': session.vehicle_id})
    return response


def stop_live_session(session_id: str) -> dict[str, Any]:
    session = LIVE_SESSIONS.pop(session_id, None)
    return {
        'session_id': session_id,
        'vehicle_id': session.vehicle_id if session else None,
        'frame_count': session.frame_index if session else 0,
        'stopped': True,
    }
