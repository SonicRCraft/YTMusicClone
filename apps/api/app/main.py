from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api import auth, downloads, library, preview, search, settings
from app.core.config import WEB_DIST_DIR, ensure_directories, ensure_ffmpeg
from app.core.database import init_db
from app.services import ytmusic_service
from app.services.download_manager import download_manager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_directories()
    init_db()
    ensure_ffmpeg()
    await download_manager.start()
    asyncio.create_task(asyncio.to_thread(ytmusic_service.warm_guest_home_cache))
    try:
        yield
    finally:
        await download_manager.stop()


app = FastAPI(
    title="YTMusic Web Downloader API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?|https://([a-z0-9-]+\.)?rolandnet\.my\.id|(capacitor|ionic)://localhost)$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(search.router)
app.include_router(library.router)
app.include_router(downloads.router)
app.include_router(preview.router)
app.include_router(settings.router)

if WEB_DIST_DIR.exists():
    assets_dir = WEB_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api":
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = WEB_DIST_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        index_file = WEB_DIST_DIR / "index.html"
        if index_file.exists():
            return FileResponse(str(index_file))
        raise HTTPException(status_code=404, detail="Frontend build not found")
