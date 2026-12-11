from __future__ import annotations

from fastapi import APIRouter, File, HTTPException, Query, UploadFile

from app.models.schemas import (
    AuthConnectCookiesRequest,
    AuthConnectHeadersRequest,
    AuthImportBrowserRequest,
    AuthStatus,
    GoogleOAuthConfigStatus,
    GoogleOAuthPollRequest,
    GoogleOAuthPollResponse,
    GoogleOAuthStartRequest,
    GoogleOAuthStartResponse,
)
from app.services import auth_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.get("/status", response_model=AuthStatus)
def get_auth_status() -> AuthStatus:
    return auth_service.verify_account()


@router.get("/google/config", response_model=GoogleOAuthConfigStatus)
def get_google_oauth_config() -> GoogleOAuthConfigStatus:
    return auth_service.get_google_oauth_config_status()


@router.post("/google/start", response_model=GoogleOAuthStartResponse)
def start_google_oauth(payload: GoogleOAuthStartRequest) -> GoogleOAuthStartResponse:
    try:
        return auth_service.start_google_oauth(
            client_id=payload.client_id,
            client_secret=payload.client_secret,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal memulai login Google: {exc}") from exc


@router.post("/google/poll", response_model=GoogleOAuthPollResponse)
def poll_google_oauth(payload: GoogleOAuthPollRequest) -> GoogleOAuthPollResponse:
    return auth_service.poll_google_oauth(payload.device_code)


@router.post("/connect/cookies", response_model=AuthStatus)
def connect_cookies_text(payload: AuthConnectCookiesRequest) -> AuthStatus:
    try:
        return auth_service.connect_with_cookies(payload.cookies_txt)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/connect/cookies-file", response_model=AuthStatus)
async def connect_cookies_file(file: UploadFile = File(...)) -> AuthStatus:
    raw_bytes = await file.read()
    try:
        content = raw_bytes.decode("utf-8", errors="replace")
        return auth_service.connect_with_cookies(content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/connect/headers", response_model=AuthStatus)
def connect_headers(payload: AuthConnectHeadersRequest) -> AuthStatus:
    try:
        return auth_service.connect_with_headers(payload.raw_headers)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/import-browser", response_model=AuthStatus)
def import_browser(payload: AuthImportBrowserRequest) -> AuthStatus:
    try:
        return auth_service.import_from_browser(payload.browser)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/disconnect", response_model=AuthStatus)
def disconnect_account(clear_google_client: bool = Query(default=False)) -> AuthStatus:
    auth_service.disconnect(clear_google_client=clear_google_client)
    return AuthStatus(
        connected=False,
        mode="guest",
        auth_method="guest",
        has_cookies_file=False,
        google_client_configured=auth_service.load_google_client_credentials() is not None,
    )
