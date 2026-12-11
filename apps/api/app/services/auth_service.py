from __future__ import annotations

import json
import os
import time
from pathlib import Path

from ytmusicapi import OAuthCredentials, YTMusic

from app.core.config import AUTH_DIR, ensure_directories
from app.models.schemas import (
    AuthStatus,
    GoogleOAuthConfigStatus,
    GoogleOAuthPollResponse,
    GoogleOAuthStartResponse,
)

BROWSER_JSON_PATH = AUTH_DIR / "browser.json"
COOKIES_TXT_PATH = AUTH_DIR / "cookies.txt"
OAUTH_CLIENT_PATH = AUTH_DIR / "oauth_client.json"
OAUTH_JSON_PATH = AUTH_DIR / "oauth.json"

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

REQUIRED_AUTH_COOKIE_KEYS = {"SAPISID", "__Secure-3PAPISID", "__Secure-1PAPISID"}


def load_google_client_credentials() -> tuple[str, str] | None:
    """Load Google OAuth Client ID and Secret from local auth file or environment."""
    if OAUTH_CLIENT_PATH.exists():
        try:
            data = json.loads(OAUTH_CLIENT_PATH.read_text(encoding="utf-8"))
            cid = str(data.get("client_id") or "").strip()
            csec = str(data.get("client_secret") or "").strip()
            if cid and csec:
                return cid, csec
        except Exception:
            pass

    env_cid = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
    env_csec = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    if env_cid and env_csec:
        return env_cid, env_csec
    return None


def save_google_client_credentials(client_id: str, client_secret: str) -> None:
    cid = client_id.strip()
    csec = client_secret.strip()
    if not cid or not csec:
        raise ValueError("Google Client ID dan Client Secret wajib diisi.")
    ensure_directories()
    OAUTH_CLIENT_PATH.write_text(
        json.dumps({"client_id": cid, "client_secret": csec}, indent=2),
        encoding="utf-8",
    )


def get_google_oauth_config_status() -> GoogleOAuthConfigStatus:
    creds = load_google_client_credentials()
    if not creds:
        return GoogleOAuthConfigStatus(configured=False)
    cid, _ = creds
    preview = f"{cid[:16]}...{cid[-16:]}" if len(cid) > 36 else cid
    return GoogleOAuthConfigStatus(configured=True, client_id_preview=preview)


def start_google_oauth(
    client_id: str | None = None,
    client_secret: str | None = None,
) -> GoogleOAuthStartResponse:
    if client_id is not None or client_secret is not None:
        save_google_client_credentials(client_id or "", client_secret or "")

    creds = load_google_client_credentials()
    if not creds:
        raise ValueError(
            "Google Client ID & Client Secret belum dikonfigurasi. "
            "Masukkan kredensial OAuth (TVs and Limited Input devices) terlebih dahulu."
        )

    cid, csec = creds
    oauth = OAuthCredentials(client_id=cid, client_secret=csec)
    code = oauth.get_code()
    if "device_code" not in code or "user_code" not in code:
        detail = code.get("error_description") or code.get("error") or str(code)
        raise ValueError(f"Gagal memulai Google OAuth: {detail}")

    verification_url = str(code.get("verification_url") or "https://www.google.com/device")
    user_code = str(code["user_code"])
    return GoogleOAuthStartResponse(
        device_code=str(code["device_code"]),
        user_code=user_code,
        verification_url=verification_url,
        verification_url_complete=f"{verification_url}?user_code={user_code}",
        expires_in=int(code.get("expires_in", 1800)),
        interval=int(code.get("interval", 5)),
    )


def poll_google_oauth(device_code: str) -> GoogleOAuthPollResponse:
    creds = load_google_client_credentials()
    if not creds:
        return GoogleOAuthPollResponse(
            status="failed",
            error="Konfigurasi Google Client ID/Secret tidak ditemukan.",
        )

    cid, csec = creds
    oauth = OAuthCredentials(client_id=cid, client_secret=csec)
    try:
        raw = oauth.token_from_code(device_code)
    except Exception as exc:
        return GoogleOAuthPollResponse(status="failed", error=str(exc))

    if isinstance(raw, dict) and raw.get("error"):
        err = str(raw["error"])
        if err in {"authorization_pending", "slow_down"}:
            return GoogleOAuthPollResponse(status="pending")
        desc = raw.get("error_description") or err
        return GoogleOAuthPollResponse(status="failed", error=f"Otorisasi Google gagal: {desc}")

    if not isinstance(raw, dict) or "access_token" not in raw:
        return GoogleOAuthPollResponse(
            status="failed",
            error="Respons token Google tidak valid.",
        )

    now = int(time.time())
    expires_in = int(raw.get("expires_in", 3600))
    refresh_expires_in = int(raw.get("refresh_token_expires_in", expires_in))
    token_payload = {
        "scope": raw.get("scope", "https://www.googleapis.com/auth/youtube"),
        "token_type": raw.get("token_type", "Bearer"),
        "access_token": raw["access_token"],
        "refresh_token": raw.get("refresh_token", ""),
        "expires_at": now + expires_in,
        "expires_in": refresh_expires_in,
    }
    ensure_directories()
    OAUTH_JSON_PATH.write_text(json.dumps(token_payload, indent=2), encoding="utf-8")

    from app.services import ytmusic_service

    ytmusic_service.invalidate_home_cache()
    status = verify_account()
    if not status.connected:
        return GoogleOAuthPollResponse(
            status="failed",
            error=status.error or "Token tersimpan namun verifikasi akun YouTube Music gagal.",
        )
    return GoogleOAuthPollResponse(status="authorized", auth=status)


def _build_browser_headers(cookie_header: str, extra_headers: dict[str, str] | None = None) -> dict[str, str]:
    headers = {
        "Accept": "*/*",
        "Accept-Language": "en-US,en;q=0.9,id;q=0.8",
        "Content-Type": "application/json",
        "Cookie": cookie_header,
        "Origin": "https://music.youtube.com",
        "Referer": "https://music.youtube.com/",
        "User-Agent": DEFAULT_USER_AGENT,
        "X-Goog-AuthUser": "0",
        "X-Origin": "https://music.youtube.com",
    }
    if extra_headers:
        for k, v in extra_headers.items():
            if not k or not v:
                continue
            lk = k.lower()
            if lk == "user-agent":
                headers["User-Agent"] = v
            elif lk == "x-goog-authuser":
                headers["X-Goog-AuthUser"] = v
            elif lk == "x-goog-visitor-id":
                headers["X-Goog-Visitor-Id"] = v
            elif lk == "accept-language":
                headers["Accept-Language"] = v
    return headers


def _cookies_dict_to_netscape(cookies: list[tuple[str, str, str, str, bool, int]]) -> str:
    """Serialize cookies as Netscape cookies.txt."""
    lines = [
        "# Netscape HTTP Cookie File",
        "# Generated by YTMusic Web Downloader",
        "",
    ]
    for domain, path, name, value, secure, expires in cookies:
        include_sub = "TRUE" if domain.startswith(".") else "FALSE"
        sec_str = "TRUE" if secure else "FALSE"
        lines.append(f"{domain}\t{include_sub}\t{path}\t{sec_str}\t{expires}\t{name}\t{value}")
    return "\n".join(lines) + "\n"


def _validate_cookie_pairs(pairs: dict[str, str]) -> None:
    if not pairs:
        raise ValueError("Tidak ada cookie yang ditemukan. Pastikan Anda menyalin dari music.youtube.com.")
    if not (set(pairs.keys()) & REQUIRED_AUTH_COOKIE_KEYS):
        raise ValueError(
            "Cookie autentikasi YouTube (SAPISID / __Secure-3PAPISID) tidak ditemukan. "
            "Pastikan Anda sudah login di music.youtube.com sebelum mengekspor."
        )


def parse_netscape_cookies(content: str) -> tuple[dict[str, str], str]:
    """Parse Netscape cookies.txt content into browser.json headers and normalized cookies.txt."""
    yt_cookies: list[tuple[str, str, str, str, bool, int]] = []
    cookie_pairs: dict[str, str] = {}

    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith("#") and not line.startswith("#HttpOnly_"):
            continue
        if line.startswith("#HttpOnly_"):
            line = line[len("#HttpOnly_") :]

        parts = line.split("\t")
        if len(parts) < 7:
            continue

        domain, _flag, path, secure_str, expires_str, name, value = parts[:7]
        domain_lower = domain.lower()
        if "youtube.com" not in domain_lower and "google.com" not in domain_lower:
            continue

        try:
            expires = int(expires_str)
        except ValueError:
            expires = int(time.time()) + 86400 * 180

        secure = secure_str.upper() == "TRUE"
        yt_cookies.append((domain, path or "/", name, value, secure, expires))
        if "youtube.com" in domain_lower:
            cookie_pairs[name] = value

    _validate_cookie_pairs(cookie_pairs)
    cookie_header = "; ".join(f"{k}={v}" for k, v in cookie_pairs.items())
    headers = _build_browser_headers(cookie_header)
    normalized_txt = _cookies_dict_to_netscape(yt_cookies)
    return headers, normalized_txt


def parse_raw_headers(raw_text: str) -> tuple[dict[str, str], str]:
    """Parse raw HTTP headers (or Chrome DevTools header dump) into browser.json + Netscape cookies.txt."""
    lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
    parsed_headers: dict[str, str] = {}

    i = 0
    while i < len(lines):
        line = lines[i]
        if line.startswith(":"):
            if ":" not in line[1:] and i + 1 < len(lines):
                i += 2
                continue
            i += 1
            continue

        if ":" in line:
            key, val = line.split(":", 1)
            key = key.strip()
            val = val.strip()
            if val:
                parsed_headers[key] = val
                i += 1
                continue
            elif i + 1 < len(lines):
                parsed_headers[key] = lines[i + 1].strip()
                i += 2
                continue
        elif i + 1 < len(lines) and "=" in lines[i + 1] and line.lower() == "cookie":
            parsed_headers["Cookie"] = lines[i + 1].strip()
            i += 2
            continue
        i += 1

    cookie_header = ""
    for k, v in parsed_headers.items():
        if k.lower() == "cookie":
            cookie_header = v
            break

    if not cookie_header and ("SAPISID=" in raw_text or "__Secure-3PAPISID=" in raw_text):
        cookie_header = raw_text.strip()
        if cookie_header.lower().startswith("cookie:"):
            cookie_header = cookie_header.split(":", 1)[1].strip()

    cookie_pairs: dict[str, str] = {}
    for segment in cookie_header.split(";"):
        segment = segment.strip()
        if "=" in segment:
            name, value = segment.split("=", 1)
            cookie_pairs[name.strip()] = value.strip()

    _validate_cookie_pairs(cookie_pairs)
    normalized_cookie_header = "; ".join(f"{k}={v}" for k, v in cookie_pairs.items())
    headers = _build_browser_headers(normalized_cookie_header, parsed_headers)

    expires = int(time.time()) + 86400 * 180
    netscape_entries = [
        (".youtube.com", "/", k, v, k.startswith("__Secure-"), expires)
        for k, v in cookie_pairs.items()
    ]
    cookies_txt = _cookies_dict_to_netscape(netscape_entries)
    return headers, cookies_txt


def save_auth_files(headers: dict[str, str], cookies_txt: str) -> None:
    ensure_directories()
    BROWSER_JSON_PATH.write_text(json.dumps(headers, indent=2), encoding="utf-8")
    COOKIES_TXT_PATH.write_text(cookies_txt, encoding="utf-8")


def connect_with_cookies(cookies_txt_content: str) -> AuthStatus:
    from app.services import ytmusic_service

    headers, normalized_txt = parse_netscape_cookies(cookies_txt_content)
    save_auth_files(headers, normalized_txt)
    ytmusic_service.invalidate_home_cache()
    status = verify_account()
    if not status.connected:
        disconnect()
        raise ValueError(status.error or "Cookies tidak valid atau sesi sudah kadaluarsa.")
    return status


def connect_with_headers(raw_headers: str) -> AuthStatus:
    from app.services import ytmusic_service

    headers, cookies_txt = parse_raw_headers(raw_headers)
    save_auth_files(headers, cookies_txt)
    ytmusic_service.invalidate_home_cache()
    status = verify_account()
    if not status.connected:
        disconnect()
        raise ValueError(status.error or "Headers tidak valid atau sesi sudah kadaluarsa.")
    return status


def import_from_browser(browser: str) -> AuthStatus:
    """Import YouTube Music cookies from a local desktop browser using yt-dlp."""
    try:
        from yt_dlp.cookies import extract_cookies_from_browser

        jar = extract_cookies_from_browser(browser)
    except Exception as exc:
        raise ValueError(
            f"Gagal membaca cookies dari {browser}: {exc}. "
            "Pada Windows, browser seperti Chrome/Edge sering mengunci database cookie saat sedang dibuka. "
            "Gunakan Login dengan Google atau upload cookies.txt sebagai alternatif yang lebih stabil."
        ) from exc

    yt_cookies: list[tuple[str, str, str, str, bool, int]] = []
    cookie_pairs: dict[str, str] = {}
    default_exp = int(time.time()) + 86400 * 180

    for c in jar:
        domain = (c.domain or "").lower()
        if "youtube.com" not in domain and "google.com" not in domain:
            continue
        expires = int(c.expires) if c.expires else default_exp
        yt_cookies.append((c.domain, c.path or "/", c.name, c.value or "", bool(c.secure), expires))
        if "youtube.com" in domain:
            cookie_pairs[c.name] = c.value or ""

    _validate_cookie_pairs(cookie_pairs)
    cookie_header = "; ".join(f"{k}={v}" for k, v in cookie_pairs.items())
    headers = _build_browser_headers(cookie_header)
    cookies_txt = _cookies_dict_to_netscape(yt_cookies)
    save_auth_files(headers, cookies_txt)

    from app.services import ytmusic_service

    ytmusic_service.invalidate_home_cache()
    status = verify_account()
    if not status.connected:
        disconnect()
        raise ValueError(status.error or "Sesi browser yang diimpor tidak valid atau sudah kadaluarsa.")
    return status


def disconnect(clear_google_client: bool = False) -> None:
    targets = [OAUTH_JSON_PATH, BROWSER_JSON_PATH, COOKIES_TXT_PATH]
    if clear_google_client:
        targets.append(OAUTH_CLIENT_PATH)
    for path in targets:
        if path.exists():
            path.unlink()
    try:
        from app.services import ytmusic_service

        ytmusic_service.invalidate_home_cache()
    except Exception:
        pass


def has_auth_files() -> bool:
    return OAUTH_JSON_PATH.exists() or BROWSER_JSON_PATH.exists()


def is_google_oauth_connected() -> bool:
    return OAUTH_JSON_PATH.exists() and load_google_client_credentials() is not None


def get_cookies_file_path() -> Path | None:
    return COOKIES_TXT_PATH if COOKIES_TXT_PATH.exists() else None


def get_ytmusic() -> tuple[YTMusic, bool]:
    """Return YTMusic client.

    Browser cookies authenticate YTMusic directly. When using Google OAuth,
    catalog/search uses anonymous YTMusic() while personal library/account uses
    official YouTube Data API v3 (avoiding WEB_REMIX HTTP 400 on custom OAuth tokens).
    """
    if BROWSER_JSON_PATH.exists():
        return YTMusic(str(BROWSER_JSON_PATH)), True
    return YTMusic(), False


def verify_account() -> AuthStatus:
    """Validate current auth credentials against YouTube Data API v3 or YouTube Music."""
    google_configured = load_google_client_credentials() is not None
    has_oauth = is_google_oauth_connected()
    has_browser = BROWSER_JSON_PATH.exists()

    if not has_oauth and not has_browser:
        return AuthStatus(
            connected=False,
            mode="guest",
            auth_method="guest",
            has_cookies_file=COOKIES_TXT_PATH.exists(),
            google_client_configured=google_configured,
        )

    if has_oauth:
        try:
            from app.services import google_youtube_api

            info = google_youtube_api.get_account_info()
            return AuthStatus(
                connected=True,
                mode="account",
                auth_method="google_oauth",
                expired=False,
                account_name=info.get("account_name") or "Google Account",
                account_handle=info.get("account_handle"),
                avatar_url=info.get("avatar_url"),
                has_cookies_file=COOKIES_TXT_PATH.exists(),
                google_client_configured=google_configured,
            )
        except Exception as exc:
            if not has_browser:
                return AuthStatus(
                    connected=False,
                    mode="guest",
                    auth_method="guest",
                    expired=True,
                    has_cookies_file=COOKIES_TXT_PATH.exists(),
                    google_client_configured=google_configured,
                    error=f"Sesi Google tidak valid atau kadaluarsa: {exc}",
                )

    try:
        ytm = YTMusic(str(BROWSER_JSON_PATH))
        account_name: str | None = None
        account_handle: str | None = None
        avatar_url: str | None = None

        try:
            info = ytm.get_account_info()
            if isinstance(info, dict):
                account_name = info.get("accountName")
                account_handle = info.get("channelHandle")
                thumbs = info.get("accountPhotoUrl")
                if isinstance(thumbs, str):
                    avatar_url = thumbs
        except Exception:
            ytm.get_library_playlists(limit=1)

        return AuthStatus(
            connected=True,
            mode="account",
            auth_method="cookies",
            expired=False,
            account_name=account_name or "YouTube Music Account",
            account_handle=account_handle,
            avatar_url=avatar_url,
            has_cookies_file=COOKIES_TXT_PATH.exists(),
            google_client_configured=google_configured,
        )
    except Exception as exc:
        return AuthStatus(
            connected=False,
            mode="guest",
            auth_method="guest",
            expired=True,
            has_cookies_file=COOKIES_TXT_PATH.exists(),
            google_client_configured=google_configured,
            error=f"Sesi akun tidak valid atau kadaluarsa: {exc}",
        )
