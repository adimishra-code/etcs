from __future__ import annotations

import logging
from typing import Any

import requests

from app.core.config import settings

logger = logging.getLogger(__name__)


def post_detection_result(payload: dict[str, Any]) -> None:
    # Webhook relay is optional. By default the Node backend already persists
    # detections from the immediate /detect response, so this only runs when
    # an internal secret is configured.
    if not settings.backend_api_url or not settings.backend_yolo_result_endpoint or not settings.backend_yolo_webhook_secret:
        return
    url = f"{settings.backend_api_url.rstrip('/')}{settings.backend_yolo_result_endpoint}"
    headers = {'Content-Type': 'application/json', 'x-yolo-webhook-secret': settings.backend_yolo_webhook_secret}
    try:
        requests.post(url, json=payload, headers=headers, timeout=20).raise_for_status()
    except Exception as exc:
        logger.warning('Failed to webhook YOLO result to backend: %s', exc)
