from __future__ import annotations

import time
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app.core.config import settings
from app.schemas.detection import DetectResponse, LiveFrameResponse, LiveStartRequest, UrlDetectRequest
from app.services.detection_service import (
    detect_image_bytes,
    detect_image_from_url,
    detect_video_file,
    process_live_frame,
    start_live_session,
    stop_live_session,
)
from app.utils.image_utils import safe_stem

router = APIRouter(prefix='/detect', tags=['detection'])


@router.post('', response_model=DetectResponse)
def detect_from_url(payload: UrlDetectRequest) -> DetectResponse:
    if payload.media_type == 'video':
        # For URL-based video, download to a temp file and process locally.
        import requests
        from tempfile import NamedTemporaryFile

        r = requests.get(payload.image_url, timeout=120)
        r.raise_for_status()
        with NamedTemporaryFile(suffix='.mp4', delete=False) as tmp:
            tmp.write(r.content)
            tmp.flush()
            response = detect_video_file(Path(tmp.name), source_name=safe_stem(payload.media_id or 'remote-video'))
        return response

    return detect_image_from_url(payload.image_url, source_name=safe_stem(payload.media_id or 'remote-image'))


@router.post('/image', response_model=DetectResponse)
async def detect_image(file: UploadFile = File(...)) -> DetectResponse:
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail='Empty image file')
    return detect_image_bytes(data, source_name=file.filename or 'upload-image')


@router.post('/video', response_model=DetectResponse)
async def detect_video(file: UploadFile = File(...)) -> DetectResponse:
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail='Empty video file')

    video_path = settings.upload_dir / f"{int(time.time() * 1000)}_{safe_stem(file.filename or 'video')}.mp4"
    video_path.write_bytes(data)
    return detect_video_file(video_path, source_name=file.filename or 'upload-video')


@router.post('/live/start')
def live_start(payload: LiveStartRequest) -> dict[str, object]:
    import uuid

    session_id = str(uuid.uuid4())
    session = start_live_session(session_id, payload.vehicle_id)
    return {'sessionId': session.session_id, 'vehicleId': session.vehicle_id, 'started': True}


@router.post('/live/frame', response_model=LiveFrameResponse)
async def live_frame(sessionId: str = Form(...), vehicleId: str | None = Form(None), frame: UploadFile = File(...)) -> LiveFrameResponse:
    data = await frame.read()
    if not data:
        raise HTTPException(status_code=400, detail='Empty frame')
    if vehicleId:
        start_live_session(sessionId, vehicleId)
    result = process_live_frame(sessionId, data, source_name=frame.filename or 'live-frame')
    return LiveFrameResponse(
        session_id=sessionId,
        detections=result.detections,
        annotated_url=result.annotated_url,
        annotated_path=result.annotated_path,
        model_version=result.model_version,
        processing_ms=result.processing_ms,
        frame_index=int(result.metadata.get('frame_index', 0)),
    )


@router.post('/live/stop')
def live_stop(sessionId: str = Form(...)) -> dict[str, object]:
    return stop_live_session(sessionId)
