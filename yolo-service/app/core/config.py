from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "y", "on"}


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    try:
        return int(raw) if raw is not None else default
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    try:
        return float(raw) if raw is not None else default
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    app_name: str = os.getenv('APP_NAME', 'ETCS YOLO Service')
    host: str = os.getenv('HOST', '0.0.0.0')
    port: int = _env_int('PORT', 8001)
    app_env: str = os.getenv('APP_ENV', 'development')

    model_path: str = os.getenv('MODEL_PATH', 'weights/yolov8x.pt')
    default_trained_model_path: str = os.getenv('DEFAULT_TRAINED_MODEL_PATH', 'weights/custom/best.pt')
    confidence_threshold: float = _env_float('CONFIDENCE_THRESHOLD', 0.35)
    device: str = os.getenv('DEVICE', 'auto')
    image_size: int = _env_int('IMAGE_SIZE', 1280)
    max_file_size_mb: int = _env_int('MAX_FILE_SIZE_MB', 200)
    max_video_duration_seconds: int = _env_int('MAX_VIDEO_DURATION_SECONDS', 600)
    video_frame_stride: int = _env_int('VIDEO_FRAME_STRIDE', 1)

    upload_dir: Path = Path(os.getenv('UPLOAD_DIR', 'uploads'))
    output_dir: Path = Path(os.getenv('OUTPUT_DIR', 'outputs'))
    log_dir: Path = Path(os.getenv('LOG_DIR', 'logs'))

    backend_api_url: str = os.getenv('BACKEND_API_URL', 'http://localhost:4000')
    backend_yolo_result_endpoint: str = os.getenv('BACKEND_YOLO_RESULT_ENDPOINT', '/api/yolo/result')
    backend_yolo_webhook_secret: str = os.getenv('BACKEND_YOLO_WEBHOOK_SECRET', '')
    # Comma-separated list of allowed CORS origins. Defaults to backend only.
    allowed_origins: str = os.getenv('ALLOWED_ORIGINS', 'http://localhost:4000')

    def ensure_dirs(self) -> None:
        for p in (self.upload_dir, self.output_dir, self.log_dir):
            p.mkdir(parents=True, exist_ok=True)


settings = Settings()
settings.ensure_dirs()
