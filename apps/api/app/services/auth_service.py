from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import time
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import Depends, HTTPException, Request

from app.core import database as db
from app.models.schemas import AuthStatus

SESSION_COOKIE_NAME = "ytm_session"
OAUTH_STATE_COOKIE_NAME = "ytm_oauth_state"

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://oauth2.googleapis.com/oauth2/v3/userinfo"
GOOGLE_SCOPES = "openid email profile https://www.googleapis.com/auth/youtube.readonly"


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000).hex()
    return f"pbkdf2_sha256${salt}${digest}"


def verify_password(password: str, stored_hash: str | None) -> bool:
    if not stored_hash or "$" not in stored_hash:
        return False
    parts = stored_hash.split("$", 2)
    if len(parts) != 3 or parts[0] != "pbkdf2_sha256":
        return False
    _, salt, expected = parts
    candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000).hex()
    return hmac.compare_digest(candidate, expected)


def get_google_web_oauth_config() -> tuple[str, str] | None:
    cid = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
    csec = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    if cid and csec:
        return cid, csec
    return None


def resolve_google_redirect_uri(request: Request) -> str:
    explicit = os.environ.get("GOOGLE_REDIRECT_URI", "").strip()
    if explicit:
        return explicit
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "http"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}/api/auth/google/callback"


def is_https_request(request: Request) -> bool:
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "http").lower()
    return proto == "https"


def build_google_authorize_url(redirect_uri: str, state: str) -> str:
    cfg = get_google_web_oauth_config()
    if not cfg:
        raise ValueError(
            "Google Web OAuth belum dikonfigurasi di server (.env: GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET)."
        )
    cid, _ = cfg
    params = {
        "client_id": cid,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": GOOGLE_SCOPES,
        "access_type": "offline",
        "prompt": "select_account consent",
        "state": state,
        "include_granted_scopes": "true",
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


def exchange_google_code(code: str, redirect_uri: str) -> tuple[dict[str, Any], str]:
    cfg = get_google_web_oauth_config()
    if not cfg:
        raise ValueError("Google Web OAuth belum dikonfigurasi di server.")
    cid, csec = cfg

    with httpx.Client(timeout=20.0) as client:
        tok_res = client.post(
            GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": cid,
                "client_secret": csec,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        tok_data = tok_res.json()
        if tok_res.status_code >= 400 or "access_token" not in tok_data:
            detail = tok_data.get("error_description") or tok_data.get("error") or tok_res.text
            raise RuntimeError(f"Gagal menukar kode OAuth Google: {detail}")

        access_token = str(tok_data["access_token"])
        refresh_token = tok_data.get("refresh_token")
        expires_in = float(tok_data.get("expires_in", 3600))
        expires_at = time.time() + expires_in

        info_res = client.get(
            GOOGLE_USERINFO_URL,
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if info_res.status_code >= 400:
            raise RuntimeError(f"Gagal mengambil profil Google: HTTP {info_res.status_code}")
        profile = info_res.json()

    google_sub = str(profile.get("sub") or "").strip()
    email = str(profile.get("email") or "").strip().lower()
    name = str(profile.get("name") or email.split("@")[0] or "Google User").strip()
    avatar_url = profile.get("picture")
    if not google_sub or not email:
        raise RuntimeError("Profil Google tidak menyertakan email atau sub.")

    user = db.upsert_google_user(
        google_sub=google_sub,
        email=email,
        name=name,
        avatar_url=avatar_url,
        access_token=access_token,
        refresh_token=str(refresh_token) if refresh_token else None,
        expires_at=expires_at,
    )
    session_token = db.create_session(user["id"])
    return user, session_token


def get_valid_user_google_access_token(user: dict[str, Any] | None) -> str | None:
    if not user:
        return None
    access_token = user.get("google_access_token")
    refresh_token = user.get("google_refresh_token")
    expires_at = float(user.get("google_token_expires_at") or 0)

    if access_token and expires_at > time.time() + 90:
        return str(access_token)

    cfg = get_google_web_oauth_config()
    if not cfg or not refresh_token:
        return str(access_token) if access_token else None

    cid, csec = cfg
    try:
        with httpx.Client(timeout=15.0) as client:
            res = client.post(
                GOOGLE_TOKEN_URL,
                data={
                    "client_id": cid,
                    "client_secret": csec,
                    "refresh_token": refresh_token,
                    "grant_type": "refresh_token",
                },
            )
            data = res.json()
        if res.status_code == 200 and "access_token" in data:
            new_access = str(data["access_token"])
            new_exp = time.time() + float(data.get("expires_in", 3600))
            db.update_user_google_tokens(
                user["id"],
                access_token=new_access,
                expires_at=new_exp,
                refresh_token=data.get("refresh_token"),
            )
            return new_access
    except Exception:
        pass
    return str(access_token) if access_token else None


def extract_session_token(request: Request) -> str | None:
    auth_header = request.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if token:
            return token
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_token:
        return cookie_token.strip()
    return None


def get_current_user(request: Request) -> dict[str, Any] | None:
    token = extract_session_token(request)
    if not token:
        return None
    return db.get_session_with_user(token)


def require_current_user(user: dict[str, Any] | None = Depends(get_current_user)) -> dict[str, Any]:
    if not user:
        raise HTTPException(
            status_code=401,
            detail="Silakan login terlebih dahulu untuk mengakses koleksi, playlist, dan unduhan Anda.",
        )
    return user


def user_to_auth_status(
    user: dict[str, Any] | None,
    *,
    request: Request | None = None,
) -> AuthStatus:
    google_enabled = get_google_web_oauth_config() is not None
    redirect_uri = resolve_google_redirect_uri(request) if request is not None else os.environ.get("GOOGLE_REDIRECT_URI") or None

    if not user:
        return AuthStatus(
            connected=False,
            mode="guest",
            auth_method="guest",
            google_oauth_enabled=google_enabled,
            google_redirect_uri=redirect_uri,
        )

    method: str = "google" if user.get("google_sub") else "email"
    return AuthStatus(
        connected=True,
        mode="account",
        auth_method=method,  # type: ignore[arg-type]
        user_id=str(user["id"]),
        account_name=str(user.get("name") or user.get("email") or "User"),
        account_email=str(user.get("email") or ""),
        avatar_url=user.get("avatar_url"),
        google_oauth_enabled=google_enabled,
        google_redirect_uri=redirect_uri,
    )


def register_email_user(*, name: str, email: str, password: str) -> tuple[dict[str, Any], str]:
    clean_email = email.strip().lower()
    if "@" not in clean_email or "." not in clean_email.split("@")[-1]:
        raise ValueError("Format email tidak valid.")
    if db.get_user_by_email(clean_email):
        raise ValueError("Email sudah terdaftar. Silakan masuk (Login).")
    pw_hash = hash_password(password)
    user = db.create_user(email=clean_email, name=name, password_hash=pw_hash)
    token = db.create_session(user["id"])
    return user, token


def login_email_user(*, email: str, password: str) -> tuple[dict[str, Any], str]:
    clean_email = email.strip().lower()
    user = db.get_user_by_email(clean_email)
    if not user or not verify_password(password, user.get("password_hash")):
        raise ValueError("Email atau password salah.")
    token = db.create_session(user["id"])
    return user, token
