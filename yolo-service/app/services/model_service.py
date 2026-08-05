from __future__ import annotations

import logging
from functools import lru_cache
from typing import Optional

from ultralytics import YOLO

from app.core.config import settings

logger = logging.getLogger(__name__)


class ModelManager:
    def __init__(self) -> None:
        self._model: Optional[YOLO] = None
        self._model_path = settings.model_path

    @property
    def model_path(self) -> str:
        return self._model_path

    def load(self) -> YOLO:
        if self._model is None:
            logger.info('Loading YOLO model from %s', self._model_path)
            self._model = YOLO(self._model_path)
        return self._model

    def reload(self, model_path: Optional[str] = None) -> YOLO:
        if model_path:
            self._model_path = model_path
        self._model = None
        return self.load()


manager = ModelManager()


@lru_cache(maxsize=1)
def get_model() -> YOLO:
    return manager.load()
