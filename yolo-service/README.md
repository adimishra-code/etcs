# YOLO Service

Production-ready FastAPI YOLO sidecar for ETCS.

## Run

```bash
cp .env.example .env
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8001
```

## Default model

`MODEL_PATH` defaults to `weights/yolov8x.pt`. Replace it later with your custom-trained weights, e.g. `weights/custom/best.pt`.

## Endpoints

- `GET /health`
- `GET /ready`
- `POST /detect` (backend webhook compatibility; accepts URL JSON)
- `POST /detect/image`
- `POST /detect/video`
- `POST /detect/live/start`
- `POST /detect/live/frame`
- `POST /detect/live/stop`
