from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.logging import configure_logging
from app.routes.detect import router as detect_router
from app.routes.health import router as health_router
from app.services.model_service import manager

configure_logging()

app = FastAPI(title=settings.app_name, version='1.0.0')

_allowed = [o.strip() for o in settings.allowed_origins.split(',') if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed,
    allow_credentials=True,
    allow_methods=['POST', 'GET'],
    allow_headers=['Content-Type', 'x-yolo-webhook-secret'],
)

app.include_router(health_router)
app.include_router(detect_router)


@app.on_event('startup')
def startup_event() -> None:
    manager.load()


@app.get('/')
def root() -> dict[str, str]:
    return {'service': settings.app_name, 'status': 'running'}
