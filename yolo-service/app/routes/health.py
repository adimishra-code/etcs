from fastapi import APIRouter

from app.core.config import settings
from app.services.model_service import get_model

router = APIRouter(tags=['health'])


@router.get('/health')
def health() -> dict[str, str]:
    return {'status': 'ok', 'service': settings.app_name}


@router.get('/ready')
def ready() -> dict[str, str]:
    model = get_model()
    return {'status': 'ready', 'model_path': settings.model_path, 'model': model.__class__.__name__}
