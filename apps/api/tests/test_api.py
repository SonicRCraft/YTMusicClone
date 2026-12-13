from __future__ import annotations

import io
import os
import zipfile
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("YTM_DATA_DIR", str(Path(__file__).resolve().parent / ".tmp_test_data"))

from app.core import config as app_config  # noqa: E402
from app.core import database as db  # noqa: E402
from app.main import app  # noqa: E402
from app.services import auth_service, google_youtube_api, minio_service, ytmusic_service  # noqa: E402
from app.services.download_manager import build_ytdlp_audio_options, download_manager  # noqa: E402
from app.services.tagger import render_output_path, sanitize_filename_part  # noqa: E402


@pytest.fixture(autouse=True)
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    data_dir = tmp_path / "data"
    auth_dir = data_dir / "auth"
    db_path = data_dir / "app.db"
    dl_dir = data_dir / "downloads"
    tmp_dl = data_dir / "tmp"
    bin_dir = data_dir / "bin"

    for d in (data_dir, auth_dir, dl_dir, tmp_dl, bin_dir):
        d.mkdir(parents=True, exist_ok=True)

    monkeypatch.delenv("DATABASE_HOST", raising=False)
    monkeypatch.setattr(app_config, "DATA_DIR", data_dir)
    monkeypatch.setattr(app_config, "AUTH_DIR", auth_dir)
    monkeypatch.setattr(app_config, "DB_PATH", db_path)
    monkeypatch.setattr(app_config, "DEFAULT_DOWNLOAD_DIR", dl_dir)
    monkeypatch.setattr(app_config, "TEMP_DOWNLOAD_DIR", tmp_dl)
    monkeypatch.setattr(app_config, "BIN_DIR", bin_dir)

    monkeypatch.setattr(db, "DB_PATH", db_path)
    monkeypatch.setattr(db, "DEFAULT_DOWNLOAD_DIR", dl_dir)
    monkeypatch.setitem(db.DEFAULT_SETTINGS, "download_dir", str(dl_dir))

    db.init_db()
    yield tmp_path


def _register_and_login(client: TestClient, email: str, name: str, password: str = "secret123") -> str:
    res = client.post("/api/auth/register", json={"name": name, "email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["token"]


def test_health_and_per_user_settings():
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        body = health.json()
        assert body["status"] == "ok"
        assert body["ffmpeg_available"] is True

        # Unauthenticated settings update is rejected
        unauth = client.put("/api/settings", json={"output_format": "m4a"})
        assert unauth.status_code == 401

        tok_a = _register_and_login(client, "alice@example.com", "Alice")
        tok_b = _register_and_login(client, "bob@example.com", "Bob")

        upd = client.put(
            "/api/settings",
            json={"output_format": "m4a", "max_concurrent": 3},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert upd.status_code == 200
        assert upd.json()["output_format"] == "m4a"

        # Bob still has default settings (mp3)
        bob_cfg = client.get("/api/settings", headers={"Authorization": f"Bearer {tok_b}"})
        assert bob_cfg.status_code == 200
        assert bob_cfg.json()["output_format"] == "mp3"


def test_multi_user_auth_and_google_web_oauth(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "web-client-123.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "web-secret-xyz")

    with TestClient(app) as client:
        guest = client.get("/api/auth/status")
        assert guest.status_code == 200
        assert guest.json()["connected"] is False
        assert guest.json()["mode"] == "guest"
        assert guest.json()["google_oauth_enabled"] is True

        # Guest cannot access personal library or downloads
        assert client.get("/api/library/liked").status_code == 401
        assert client.get("/api/downloads/queue").status_code == 401

        # Email registration, logout, and re-login
        reg = client.post(
            "/api/auth/register",
            json={"name": "User Satu", "email": "satu@example.com", "password": "password123"},
        )
        assert reg.status_code == 200
        assert reg.json()["auth"]["auth_method"] == "email"

        out = client.post("/api/auth/logout")
        assert out.status_code == 200
        assert out.json()["connected"] is False

        login = client.post(
            "/api/auth/login",
            json={"email": "satu@example.com", "password": "password123"},
        )
        assert login.status_code == 200
        assert login.json()["auth"]["account_email"] == "satu@example.com"

        # Google Web OAuth redirect & callback
        g_login = client.get("/api/auth/google/login", follow_redirects=False)
        assert g_login.status_code == 302
        location = g_login.headers["location"]
        assert "accounts.google.com/o/oauth2/v2/auth" in location
        assert "web-client-123.apps.googleusercontent.com" in location

        state_cookie = g_login.cookies.get(auth_service.OAUTH_STATE_COOKIE_NAME)
        assert state_cookie

        fake_user = db.upsert_google_user(
            google_sub="sub_google_999",
            email="guser@gmail.com",
            name="Google User",
            avatar_url="https://example.com/g.png",
            access_token="ya29.fake",
            refresh_token="1//fake",
            expires_at=9999999999.0,
        )
        fake_tok = db.create_session(fake_user["id"])

        with patch.object(auth_service, "exchange_google_code", return_value=(fake_user, fake_tok)):
            cb = client.get(
                f"/api/auth/google/callback?code=auth_code_1&state={state_cookie}",
                cookies={auth_service.OAUTH_STATE_COOKIE_NAME: state_cookie},
                follow_redirects=False,
            )
            assert cb.status_code == 302
            assert cb.headers["location"] == "/"

            status_after = client.get("/api/auth/status", headers={"Authorization": f"Bearer {fake_tok}"})
            assert status_after.status_code == 200
            assert status_after.json()["auth_method"] == "google"
            assert status_after.json()["account_email"] == "guser@gmail.com"


def test_user_library_and_download_isolation():
    with TestClient(app) as client:
        tok_a = _register_and_login(client, "usera@example.com", "User A")
        tok_b = _register_and_login(client, "userb@example.com", "User B")
        h_a = {"Authorization": f"Bearer {tok_a}"}
        h_b = {"Authorization": f"Bearer {tok_b}"}

        # User A likes a song & creates a playlist
        assert client.post(
            "/api/library/liked",
            json={"video_id": "vid_user_a_1", "title": "Song A", "artist": "Artist A"},
            headers=h_a,
        ).status_code == 200

        pl_res = client.post("/api/library/playlists", json={"title": "Mix A"}, headers=h_a)
        assert pl_res.status_code == 200
        pl_id = pl_res.json()["playlist_id"]
        assert client.post(
            f"/api/library/playlists/{pl_id}/tracks",
            json={"video_id": "vid_user_a_1", "title": "Song A", "artist": "Artist A"},
            headers=h_a,
        ).status_code == 200

        # User A sees Song A and Mix A; User B sees empty liked & playlists
        assert len(client.get("/api/library/liked", headers=h_a).json()["tracks"]) == 1
        assert len(client.get("/api/library/liked", headers=h_b).json()["tracks"]) == 0
        assert len(client.get("/api/library/playlists", headers=h_a).json()) == 1
        assert len(client.get("/api/library/playlists", headers=h_b).json()) == 0
        assert client.get(f"/api/browse/playlist/{pl_id}", headers=h_b).status_code == 401

        # Download isolation: User A creates a download, User B cannot see or stream it
        user_a = db.get_user_by_email("usera@example.com")
        assert user_a is not None
        job_a = db.create_download(
            user_id=user_a["id"],
            video_id="dl_a_1",
            title="A Track",
            artist="Artist A",
            output_format="mp3",
            bitrate="320",
        )
        assert len(client.get("/api/downloads/queue", headers=h_a).json()) == 1
        assert len(client.get("/api/downloads/queue", headers=h_b).json()) == 0
        assert client.get(f"/api/downloads/{job_a['id']}/stream", headers=h_b).status_code == 404


def test_sanitize_and_render_output_path(tmp_path: Path):
    assert sanitize_filename_part('AC/DC: Live? *Best* "2024"') == "AC_DC_ Live_ _Best_ _2024_"
    out = render_output_path(
        str(tmp_path / "music"),
        "{Artist}/{Album}/{Track} - {Title}",
        {
            "artist": "Artist: One",
            "album": "Album / Vol. 1?",
            "track_number": 4,
            "title": "Song <Name>",
        },
        "mp3",
    )
    assert out.name == "04 - Song _Name_.mp3"
    assert out.parent.name == "Album _ Vol. 1_"
    assert out.parent.parent.name == "Artist_ One"


def test_audio_only_enforcement():
    opts = build_ytdlp_audio_options(
        output_template="tmp/%(id)s.%(ext)s",
        output_format="mp3",
        bitrate="320",
        ffmpeg_path="ffmpeg",
        cookies_file=None,
    )
    assert opts["format"] == "bestaudio/best"
    assert opts["postprocessors"][0]["key"] == "FFmpegExtractAudio"
    assert opts["postprocessors"][0]["preferredcodec"] == "mp3"

    class FakeYTM:
        def search(self, query: str, filter=None, limit: int = 30):
            return [
                {"resultType": "video", "videoId": "vid12345", "title": "Music Video", "artists": [{"name": "A"}]},
                {"resultType": "song", "videoId": "song12345", "title": "Official Audio", "artists": [{"name": "B"}]},
            ]

    with patch.object(ytmusic_service, "_get_public_ytm", return_value=FakeYTM()):
        with TestClient(app) as client:
            bad = client.get("/api/search?q=test&filter=videos")
            assert bad.status_code == 400

            good = client.get("/api/search?q=test")
            assert good.status_code == 200
            data = good.json()
            assert len(data["songs"]) == 1
            assert data["songs"][0]["video_id"] == "song12345"


def test_queue_duplicate_skip_and_zip_export(tmp_path: Path):
    with TestClient(app) as client:
        tok = _register_and_login(client, "dluser@example.com", "DL User")
        headers = {"Authorization": f"Bearer {tok}"}
        user = db.get_user_by_email("dluser@example.com")
        assert user is not None

        audio_file = tmp_path / "sample.mp3"
        audio_file.write_bytes(b"ID3FAKEAUDIO")
        completed_job = db.create_download(
            user_id=user["id"],
            video_id="vid_done_01",
            title="Done Track",
            artist="Tester",
            output_format="mp3",
            bitrate="320",
        )
        db.update_download(completed_job["id"], status="completed", progress=100.0, file_path=str(audio_file))

        with patch.object(download_manager._queue, "put_nowait"):
            res = client.post(
                "/api/downloads/batch",
                json={
                    "tracks": [
                        {"video_id": "vid_done_01", "title": "Done Track", "artist": "Tester"},
                        {"video_id": "vid_new_002", "title": "New Song", "artist": "Tester"},
                        {"video_id": "vid_new_002", "title": "New Song", "artist": "Tester"},
                    ]
                },
                headers=headers,
            )
            assert res.status_code == 200
            body = res.json()
            assert len(body["enqueued"]) == 1
            assert body["skipped_count"] == 2

        zip_res = client.post(
            "/api/downloads/zip",
            json={"download_ids": [completed_job["id"]], "archive_name": "test-pack"},
            headers=headers,
        )
        assert zip_res.status_code == 200
        zf = zipfile.ZipFile(io.BytesIO(zip_res.content))
        assert zf.namelist() == ["sample.mp3"]

        stream_res = client.get(
            f"/api/downloads/{completed_job['id']}/stream",
            headers={**headers, "Range": "bytes=0-2"},
        )
        assert stream_res.status_code == 206
        assert stream_res.content == b"ID3"


def test_minio_helpers_streaming_and_zip():
    key = minio_service.build_object_key(
        "{Artist}/{Album}/{Track} - {Title}",
        {
            "artist": "Aimer",
            "album": "Sun Dance?",
            "track_number": 3,
            "title": "I beg you / Live",
        },
        "mp3",
    )
    assert key == "Aimer/Sun Dance_/03 - I beg you _ Live.mp3"
    uri = minio_service.format_minio_path("yt-music", key)
    assert minio_service.is_minio_path(uri) is True
    assert minio_service.parse_minio_path(uri) == ("yt-music", key)

    payload_bytes = b"ID3MINIOAUDIO"

    class FakeMinioResp:
        def __init__(self, data: bytes):
            self._data = data

        def stream(self, chunk_size: int = 65536):
            for i in range(0, len(self._data), chunk_size):
                yield self._data[i : i + chunk_size]

        def read(self):
            return self._data

        def close(self):
            pass

        def release_conn(self):
            pass

    def fake_get_stream(file_path: str, offset: int = 0, length: int = 0):
        if length > 0:
            return FakeMinioResp(payload_bytes[offset : offset + length])
        return FakeMinioResp(payload_bytes[offset:])

    with TestClient(app) as client:
        tok = _register_and_login(client, "minio@example.com", "MinIO User")
        headers = {"Authorization": f"Bearer {tok}"}
        user = db.get_user_by_email("minio@example.com")
        assert user is not None

        job = db.create_download(
            user_id=user["id"],
            video_id="minio_vid_01",
            title="MinIO Song",
            artist="Aimer",
            output_format="mp3",
            bitrate="320",
        )
        db.update_download(job["id"], status="completed", progress=100.0, file_path=uri, file_size=len(payload_bytes))

        with patch.object(minio_service, "stat_object", return_value=(len(payload_bytes), "audio/mpeg")):
            with patch.object(minio_service, "get_object_stream", side_effect=fake_get_stream):
                stream_res = client.get(
                    f"/api/downloads/{job['id']}/stream",
                    headers={**headers, "Range": "bytes=0-2"},
                )
                assert stream_res.status_code == 206
                assert stream_res.content == b"ID3"

                dl_res = client.get(f"/api/downloads/{job['id']}/file", headers=headers)
                assert dl_res.status_code == 200
                assert dl_res.content == payload_bytes

                zip_res = client.post(
                    "/api/downloads/zip",
                    json={"download_ids": [job["id"]], "archive_name": "minio-pack"},
                    headers=headers,
                )
                assert zip_res.status_code == 200
                zf = zipfile.ZipFile(io.BytesIO(zip_res.content))
                assert zf.namelist() == ["03 - I beg you _ Live.mp3"]


def test_home_feed_and_google_liked_songs():
    ytmusic_service.invalidate_home_cache()

    class FakeHomeYTM:
        def get_mood_categories(self):
            return {"Moods & moments": [{"title": "Chill", "params": "p_chill"}]}

        def get_home(self, limit: int = 6):
            return [
                {
                    "title": "Song mixes",
                    "contents": [
                        {
                            "title": "Mix Song 1",
                            "videoId": "mix_vid_1",
                            "artists": [{"name": "Artist A"}],
                            "thumbnails": [{"url": "https://example.com/1.jpg", "width": 200, "height": 200}],
                        }
                    ],
                }
            ]

    with patch.object(ytmusic_service, "_get_public_ytm", return_value=FakeHomeYTM()):
        with TestClient(app) as client:
            res = client.get("/api/home")
            assert res.status_code == 200
            data = res.json()
            assert data["personalized_source"] == "guest"
            assert data["quick_picks"][0]["video_id"] == "mix_vid_1"

    def fake_yt_v3_get(endpoint: str, params: dict, user=None):
        if endpoint == "playlists":
            return {"items": [{"snippet": {"title": "Liked Music", "channelTitle": "Roland"}}]}
        if endpoint == "playlistItems":
            return {
                "items": [
                    {
                        "snippet": {
                            "title": "Liar Dancer",
                            "videoOwnerChannelTitle": "Masarada - Topic",
                            "resourceId": {"videoId": "UHbmkxv-874"},
                            "thumbnails": {"high": {"url": "https://i.ytimg.com/vi/UHbmkxv-874/hqdefault.jpg"}},
                        }
                    }
                ]
            }
        if endpoint == "videos":
            return {"items": [{"id": "UHbmkxv-874", "contentDetails": {"duration": "PT3M12S"}}]}
        return {}

    with patch.object(google_youtube_api, "_yt_v3_get", side_effect=fake_yt_v3_get):
        detail = google_youtube_api.get_liked_songs(limit=50)
        assert detail.playlist_id == "LM"
        assert detail.tracks[0].video_id == "UHbmkxv-874"
        assert detail.tracks[0].duration == "3:12"


def test_track_lyrics_and_radio_endpoints():
    class FakeWatchYTM:
        def get_watch_playlist(self, videoId: str, radio: bool = False, limit: int = 20):
            return {
                "tracks": [
                    {"videoId": videoId, "title": "Seed Song", "artists": [{"name": "Daft Punk"}]},
                    {
                        "videoId": "rel_song_1",
                        "title": "One More Time",
                        "artists": [{"name": "Daft Punk"}],
                        "length": "5:20",
                    },
                    {
                        "videoId": "rel_song_2",
                        "title": "Digital Love",
                        "artists": [{"name": "Daft Punk"}],
                        "length": "4:58",
                    },
                ],
                "lyrics": "lyr_123",
            }

        def get_lyrics(self, lyrics_id: str):
            return {"lyrics": "Around the world"}

    with patch.object(ytmusic_service, "_get_public_ytm", return_value=FakeWatchYTM()):
        with TestClient(app) as client:
            lyr = client.get("/api/tracks/ep76vmKxtfI/lyrics")
            assert lyr.status_code == 200
            assert lyr.json()["lyrics"] == "Around the world"

            rad = client.get("/api/tracks/ep76vmKxtfI/radio?limit=10")
            assert rad.status_code == 200
            assert [t["video_id"] for t in rad.json()["tracks"]] == ["rel_song_1", "rel_song_2"]

            rad_ex = client.get("/api/tracks/ep76vmKxtfI/radio?limit=10&exclude=rel_song_1&mood=chill")
            assert rad_ex.status_code == 200
            assert [t["video_id"] for t in rad_ex.json()["tracks"]] == ["rel_song_2"]


def test_minio_only_storage_enforcement(tmp_path: Path):
    with TestClient(app) as client:
        tok = _register_and_login(client, "strict@example.com", "Strict")
        headers = {"Authorization": f"Bearer {tok}"}
        user = db.get_user_by_email("strict@example.com")
        assert user is not None

        assert client.get("/api/settings", headers=headers).json()["storage_backend"] == "minio"
        assert client.put("/api/settings", json={"storage_backend": "local"}, headers=headers).status_code == 400

        job = db.create_download(
            user_id=user["id"],
            video_id="minio_req_01",
            title="No Local Fallback",
            artist="Tester",
            output_format="mp3",
            bitrate="320",
        )
        with patch.object(minio_service, "is_configured", return_value=False):
            download_manager._process_job_sync(job["id"])

        updated = db.get_download(job["id"])
        assert updated is not None
        assert updated["status"] == "failed"
        assert "MinIO" in (updated["error_message"] or "")
        assert [p for p in (tmp_path / "data" / "downloads").rglob("*") if p.is_file()] == []


def test_preview_cache_and_data_saver_quality():
    from app.api import preview as preview_api

    preview_api._STREAM_CACHE.clear()
    calls: list[tuple[str, str]] = []

    def fake_extract(video_id: str, quality: str) -> tuple[str, str]:
        calls.append((video_id, quality))
        return f"https://audio.example.com/{video_id}/{quality}.m4a", "audio/mp4"

    with patch.object(preview_api, "_extract_stream_sync", side_effect=fake_extract):
        with TestClient(app) as client:
            r1 = client.post("/api/preview/abc12345/prefetch?quality=eco")
            assert r1.status_code == 200
            assert r1.json() == {"ok": True, "cached": True}

            # Second call with same (video_id, quality) hits _STREAM_CACHE without re-extracting
            r2 = client.post("/api/preview/abc12345/prefetch?quality=eco")
            assert r2.status_code == 200
            assert r2.json() == {"ok": True, "cached": True}
            assert calls == [("abc12345", "eco")]

            # Different quality resolves independently
            r3 = client.post("/api/preview/abc12345/prefetch?quality=high")
            assert r3.status_code == 200
            assert calls == [("abc12345", "eco"), ("abc12345", "high")]


def test_play_history_and_personalized_recommendations():
    ytmusic_service.invalidate_home_cache()

    class FakeRecYTM:
        def get_mood_categories(self):
            return {"Moods & moments": [{"title": "Chill", "params": "p_chill"}]}

        def get_watch_playlist(self, videoId: str, radio: bool = False, limit: int = 14):
            return {
                "tracks": [
                    {"videoId": videoId, "title": "Seed", "artists": [{"name": "Seed Artist"}]},
                    {"videoId": f"rec_from_{videoId}", "title": f"Rec From {videoId}", "artists": [{"name": "Rec Artist"}]},
                ],
                "related": f"rel_{videoId}",
            }

        def get_song_related(self, related_id: str):
            return []

    with patch.object(ytmusic_service, "_get_public_ytm", return_value=FakeRecYTM()):
        with TestClient(app) as client:
            tok_a = _register_and_login(client, "listener_a@example.com", "Listener A")
            tok_b = _register_and_login(client, "listener_b@example.com", "Listener B")
            h_a = {"Authorization": f"Bearer {tok_a}"}
            h_b = {"Authorization": f"Bearer {tok_b}"}

            for _ in range(3):
                r = client.post(
                    "/api/library/history/play",
                    json={"video_id": "song_top_x", "title": "Song X", "artist": "Artist X"},
                    headers=h_a,
                )
                assert r.status_code == 200
            assert r.json()["play_count"] == 3

            r_y = client.post(
                "/api/library/history/play",
                json={"video_id": "song_y_1", "title": "Song Y", "artist": "Artist Y"},
                headers=h_a,
            )
            assert r_y.status_code == 200
            assert r_y.json()["play_count"] == 1

            top_a = client.get("/api/library/history/top", headers=h_a)
            assert top_a.status_code == 200
            assert [t["video_id"] for t in top_a.json()] == ["song_top_x", "song_y_1"]

            # User B has isolated empty play history
            top_b = client.get("/api/library/history/top", headers=h_b)
            assert top_b.status_code == 200
            assert top_b.json() == []

            # User A's Beranda seeds recommendations from their top-played song
            home_a = client.get("/api/home?refresh=true", headers=h_a)
            assert home_a.status_code == 200
            data = home_a.json()
            assert data["listen_again"][0]["video_id"] == "song_top_x"
            assert any(t["video_id"] == "rec_from_song_top_x" for t in data["quick_picks"])
