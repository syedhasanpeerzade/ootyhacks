"""FastAPI application entry point for the Biodiversity Monitoring Platform."""

from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session

from database import BASE_DIR, get_db, init_db
from routers import audio, dashboard, discoveries, ecology, ghost_population, images, multimodal, observations, species
from schemas import HealthResponse


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Ensure database tables and media directories exist on startup."""
    init_db()
    (BASE_DIR / "uploads" / "audio").mkdir(parents=True, exist_ok=True)
    (BASE_DIR / "uploads" / "images").mkdir(parents=True, exist_ok=True)
    (BASE_DIR / "uploads" / "videos").mkdir(parents=True, exist_ok=True)
    (BASE_DIR / "generated" / "spectrograms").mkdir(parents=True, exist_ok=True)
    yield


app = FastAPI(
    title="Biodiversity Monitoring Platform API",
    description=(
        "Hackathon-ready backend for audio intelligence, visual intelligence, "
        "unknown biological candidate discovery, ecological context integration, "
        "evidence fusion, and priority scoring."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

# Enable CORS so a separate React/web frontend can call the API during development.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve uploaded media and generated spectrogram images directly for frontend display.
(BASE_DIR / "uploads" / "audio").mkdir(parents=True, exist_ok=True)
(BASE_DIR / "uploads" / "images").mkdir(parents=True, exist_ok=True)
(BASE_DIR / "uploads" / "videos").mkdir(parents=True, exist_ok=True)
(BASE_DIR / "generated" / "spectrograms").mkdir(parents=True, exist_ok=True)

app.mount("/media/audio", StaticFiles(directory=str(BASE_DIR / "uploads" / "audio")), name="audio_media")
app.mount("/media/images", StaticFiles(directory=str(BASE_DIR / "uploads" / "images")), name="image_media")
app.mount("/media/videos", StaticFiles(directory=str(BASE_DIR / "uploads" / "videos")), name="video_media")
app.mount("/media/spectrograms", StaticFiles(directory=str(BASE_DIR / "generated" / "spectrograms")), name="spectrogram_media")

# Register API routers.
app.include_router(dashboard.router)
app.include_router(audio.router)
app.include_router(images.router)
app.include_router(observations.router)
app.include_router(species.router)
app.include_router(discoveries.router)
app.include_router(ecology.router)
app.include_router(ghost_population.router)
app.include_router(multimodal.router)


@app.get("/", tags=["Health"])
def root() -> dict[str, str]:
    """Basic API discovery endpoint."""
    return {
        "service": "Biodiversity Monitoring Platform API",
        "docs": "/docs",
        "health": "/health",
    }


@app.get("/health", response_model=HealthResponse, tags=["Health"])
def health_check(db: Session = Depends(get_db)) -> HealthResponse:
    """Verify API and database connectivity."""
    db.execute(text("SELECT 1"))
    return HealthResponse(
        status="ok",
        service="Biodiversity Monitoring Platform API",
        database="connected",
        timestamp=datetime.now(timezone.utc),
    )
