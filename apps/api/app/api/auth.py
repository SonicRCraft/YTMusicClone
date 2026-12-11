from __future__ import annotations

import secrets
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse

from app.core import database as db
from app.models.schemas import (
    AuthLoginRequest,
    AuthRegisterRequest,
    AuthSessionResponse,
    AuthStatus,
)
from app.services import auth_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _set_session_cookie(response: Response, request: Request, token: str) -> None:
    response.set_cookie(
        key=auth_service.SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=auth_service.is_https_request(request),
        max_age=60 * 60 * 24 * 30,
        path="/",
    )


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=auth_service.SESSION_COOKIE_NAME, path="/")


@router.get("/status", response_model=AuthStatus)
def get_auth_status(
    request: Request,
    user: dict | None = Depends(auth_service.get_current_user),
) -> AuthStatus:
    return auth_service.user_to_auth_status(user, request=request)


@router.post("/register", response_model=AuthSessionResponse)
def register_account(
    payload: AuthRegisterRequest,
    request: Request,
    response: Response,
) -> AuthSessionResponse:
    try:
        user, token = auth_service.register_email_user(
            name=payload.name,
            email=payload.email,
            password=payload.password,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    _set_session_cookie(response, request, token)
    return AuthSessionResponse(
        auth=auth_service.user_to_auth_status(user, request=request),
        token=token,
    )


@router.post("/login", response_model=AuthSessionResponse)
def login_account(
    payload: AuthLoginRequest,
    request: Request,
    response: Response,
) -> AuthSessionResponse:
    try:
        user, token = auth_service.login_email_user(
            email=payload.email,
            password=payload.password,
        )
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    _set_session_cookie(response, request, token)
    return AuthSessionResponse(
        auth=auth_service.user_to_auth_status(user, request=request),
        token=token,
    )


@router.get("/google/login")
def google_login_redirect(request: Request):
    try:
        redirect_uri = auth_service.resolve_google_redirect_uri(request)
        state = secrets.token_urlsafe(24)
        url = auth_service.build_google_authorize_url(redirect_uri=redirect_uri, state=state)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    resp = RedirectResponse(url=url, status_code=302)
    resp.set_cookie(
        key=auth_service.OAUTH_STATE_COOKIE_NAME,
        value=state,
        httponly=True,
        samesite="lax",
        secure=auth_service.is_https_request(request),
        max_age=600,
        path="/",
    )
    return resp


@router.get("/google/callback")
def google_oauth_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
):
    if error:
        return RedirectResponse(url=f"/?auth_error={quote(error)}", status_code=302)

    expected_state = request.cookies.get(auth_service.OAUTH_STATE_COOKIE_NAME)
    if not code or not state or not expected_state or state != expected_state:
        return RedirectResponse(
            url=f"/?auth_error={quote('Sesi OAuth Google tidak valid atau kedaluwarsa. Coba lagi.')}",
            status_code=302,
        )

    try:
        redirect_uri = auth_service.resolve_google_redirect_uri(request)
        _user, token = auth_service.exchange_google_code(code=code, redirect_uri=redirect_uri)
    except Exception as exc:
        return RedirectResponse(url=f"/?auth_error={quote(str(exc))}", status_code=302)

    resp = RedirectResponse(url="/", status_code=302)
    resp.delete_cookie(key=auth_service.OAUTH_STATE_COOKIE_NAME, path="/")
    _set_session_cookie(resp, request, token)
    return resp


@router.post("/logout", response_model=AuthStatus)
@router.delete("/disconnect", response_model=AuthStatus)
def logout_account(request: Request, response: Response) -> AuthStatus:
    token = auth_service.extract_session_token(request)
    if token:
        db.delete_session(token)
    _clear_session_cookie(response)
    return auth_service.user_to_auth_status(None, request=request)
