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

    monkeypatch.setattr(app_config, "DATA_DIR", data_dir)
    monkeypatch.setattr(app_config, "AUTH_DIR", auth_dir)
    monkeypatch.setattr(app_config, "DB_PATH", db_path)
    monkeypatch.setattr(app_config, "DEFAULT_DOWNLOAD_DIR", dl_dir)
    monkeypatch.setattr(app_config, "TEMP_DOWNLOAD_DIR", tmp_dl)
    monkeypatch.setattr(app_config, "BIN_DIR", bin_dir)

    monkeypatch.setattr(db, "DB_PATH", db_path)
    monkeypatch.setattr(db, "DEFAULT_DOWNLOAD_DIR", dl_dir)
    monkeypatch.setitem(db.DEFAULT_SETTINGS, "download_dir", str(dl_dir))

    monkeypatch.setattr(auth_service, "AUTH_DIR", auth_dir)
    monkeypatch.setattr(auth_service, "BROWSER_JSON_PATH", auth_dir / "browser.json")
    monkeypatch.setattr(auth_service, "COOKIES_TXT_PATH", auth_dir / "cookies.txt")
    monkeypatch.setattr(auth_service, "OAUTH_CLIENT_PATH", auth_dir / "oauth_client.json")
    monkeypatch.setattr(auth_service, "OAUTH_JSON_PATH", auth_dir / "oauth.json")

    db.init_db()
    yield tmp_path


def test_health_and_settings():
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        body = health.json()
        assert body["status"] == "ok"
        assert body["ffmpeg_available"] is True

        s_res = client.get("/api/settings")
        assert s_res.status_code == 200
        assert s_res.json()["output_format"] == "mp3"

        upd = client.put("/api/settings", json={"output_format": "m4a", "max_concurrent": 3})
        assert upd.status_code == 200
        assert upd.json()["output_format"] == "m4a"
        assert upd.json()["max_concurrent"] == 3


def test_auth_parsing_and_disconnect():
    cookies_sample = (
        "# Netscape HTTP Cookie File\n"
        ".youtube.com\tTRUE\t/\tTRUE\t1893456000\tSAPISID\tabcdef123456\n"
        ".youtube.com\tTRUE\t/\tTRUE\t1893456000\tSID\txyz987\n"
    )
    headers, norm_txt = auth_service.parse_netscape_cookies(cookies_sample)
    assert "SAPISID=abcdef123456" in headers["Cookie"]
    assert "SAPISID\tabcdef123456" in norm_txt

    raw_headers = (
        "Origin: https://music.youtube.com\n"
        "User-Agent: TestBrowser/1.0\n"
        "Cookie: SAPISID=my_sapisid; SID=my_sid\n"
    )
    h2, txt2 = auth_service.parse_raw_headers(raw_headers)
    assert h2["User-Agent"] == "TestBrowser/1.0"
    assert "SAPISID=my_sapisid" in h2["Cookie"]
    assert "SAPISID\tmy_sapisid" in txt2

    auth_service.save_auth_files(h2, txt2)
    assert auth_service.has_auth_files()
    auth_service.disconnect()
    assert not auth_service.has_auth_files()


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
    # 1. yt-dlp options strictly audio-only
    opts = build_ytdlp_audio_options(
        output_template="tmp/%(id)s.%(ext)s",
        output_format="mp3",
        bitrate="320",
        ffmpeg_path="ffmpeg.exe",
        cookies_file=None,
    )
    assert opts["format"] == "bestaudio/best"
    assert opts["noplaylist"] is True
    assert opts["postprocessors"][0]["key"] == "FFmpegExtractAudio"
    assert opts["postprocessors"][0]["preferredcodec"] == "mp3"

    # 2. Search API rejects 'videos' filter and strips video items from 'all'
    fake_results = [
        {
            "resultType": "song",
            "videoId": "song12345",
            "title": "Test Song",
            "artists": [{"name": "Test Artist"}],
            "duration": "3:20",
        },
        {
            "resultType": "video",
            "videoId": "vid123456",
            "title": "Test Music Video",
            "artists": [{"name": "Test Artist"}],
        },
    ]

    class FakeYTM:
        def search(self, query: str, filter: str | None = None, limit: int = 30):
            return fake_results

    with patch.object(ytmusic_service, "get_ytmusic", return_value=(FakeYTM(), False)):
        with TestClient(app) as client:
            bad = client.get("/api/search?q=test&filter=videos")
            assert bad.status_code == 400

            ok = client.get("/api/search?q=test")
            assert ok.status_code == 200
            data = ok.json()
            assert len(data["songs"]) == 1
            assert data["songs"][0]["video_id"] == "song12345"


def test_queue_duplicate_skip_and_zip_export(tmp_path: Path):
    # Pre-create a completed download with an actual file on disk
    audio_file = tmp_path / "sample.mp3"
    audio_file.write_bytes(b"ID3FAKEAUDIO")
    completed_job = db.create_download(
        video_id="vid_done_01",
        title="Done Track",
        artist="Tester",
        output_format="mp3",
        bitrate="320",
    )
    db.update_download(completed_job["id"], status="completed", progress=100.0, file_path=str(audio_file))

    with TestClient(app) as client:
        # Batch enqueue should skip completed video_id and deduplicate within batch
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
            )
            assert res.status_code == 200
            body = res.json()
            assert len(body["enqueued"]) == 1
            assert body["skipped_count"] == 2

        # ZIP export returns valid zip archive
        zip_res = client.post(
            "/api/downloads/zip",
            json={"download_ids": [completed_job["id"]], "archive_name": "test-pack"},
        )
        assert zip_res.status_code == 200
        assert zip_res.headers["content-type"] == "application/zip"
        zf = zipfile.ZipFile(io.BytesIO(zip_res.content))
        assert zf.namelist() == ["sample.mp3"]

        # Range audio stream endpoint for iOS/Android background playback
        stream_res = client.get(
            f"/api/downloads/{completed_job['id']}/stream",
            headers={"Range": "bytes=0-2"},
        )
        assert stream_res.status_code == 206
        assert stream_res.headers["content-type"].startswith("audio/mpeg")
        assert stream_res.content == b"ID3"


def test_google_oauth_flow_and_network_info():
    assert google_youtube_api.parse_iso8601_duration("PT3M45S") == "3:45"
    assert google_youtube_api.parse_iso8601_duration("PT1H02M05S") == "1:02:05"
    assert google_youtube_api.clean_artist_name("Aimer - Topic") == "Aimer"

    class FakeOAuthCreds:
        def __init__(self, client_id: str, client_secret: str):
            self.client_id = client_id
            self.client_secret = client_secret

        def get_code(self):
            return {
                "device_code": "dev_code_123",
                "user_code": "ABCD-EFGH",
                "verification_url": "https://www.google.com/device",
                "expires_in": 1800,
                "interval": 5,
            }

        def token_from_code(self, device_code: str):
            if device_code == "pending_dev":
                return {"error": "authorization_pending"}
            return {
                "access_token": "ya29.fake_access",
                "refresh_token": "1//fake_refresh",
                "expires_in": 3600,
                "token_type": "Bearer",
                "scope": "https://www.googleapis.com/auth/youtube",
            }

    fake_profile = {
        "account_name": "Google User",
        "account_handle": "@guser",
        "avatar_url": "https://example.com/avatar.jpg",
    }

    with patch.object(auth_service, "OAuthCredentials", FakeOAuthCreds):
        with patch.object(google_youtube_api, "get_account_info", return_value=fake_profile):
            with TestClient(app) as client:
                cfg0 = client.get("/api/auth/google/config")
                assert cfg0.status_code == 200
                assert cfg0.json()["configured"] is False

                start = client.post(
                    "/api/auth/google/start",
                    json={"client_id": "test-client-id.apps.googleusercontent.com", "client_secret": "sec-123"},
                )
                assert start.status_code == 200
                assert start.json()["user_code"] == "ABCD-EFGH"

                pending = client.post("/api/auth/google/poll", json={"device_code": "pending_dev"})
                assert pending.status_code == 200
                assert pending.json()["status"] == "pending"

                done = client.post("/api/auth/google/poll", json={"device_code": "dev_code_123"})
                assert done.status_code == 200
                assert done.json()["status"] == "authorized"
                assert done.json()["auth"]["auth_method"] == "google_oauth"
                assert done.json()["auth"]["account_name"] == "Google User"

                net = client.get("/api/system/network")
                assert net.status_code == 200
                assert "lan_ip" in net.json()
                assert net.json()["lan_url"].startswith("http://")

                disc = client.delete("/api/auth/disconnect")
                assert disc.status_code == 200
                assert disc.json()["connected"] is False
                assert disc.json()["google_client_configured"] is True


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
    assert uri == "minio://yt-music/Aimer/Sun Dance_/03 - I beg you _ Live.mp3"
    assert minio_service.is_minio_path(uri) is True
    assert minio_service.parse_minio_path(uri) == ("yt-music", key)

    payload_bytes = b"ID3MINIOAUDIO"
    job = db.create_download(
        video_id="minio_vid_01",
        title="MinIO Song",
        artist="Aimer",
        output_format="mp3",
        bitrate="320",
    )
    db.update_download(job["id"], status="completed", progress=100.0, file_path=uri, file_size=len(payload_bytes))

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

    with patch.object(minio_service, "stat_object", return_value=(len(payload_bytes), "audio/mpeg")):
        with patch.object(minio_service, "get_object_stream", side_effect=fake_get_stream):
            with TestClient(app) as client:
                stream_res = client.get(
                    f"/api/downloads/{job['id']}/stream",
                    headers={"Range": "bytes=0-2"},
                )
                assert stream_res.status_code == 206
                assert stream_res.headers["content-range"] == f"bytes 0-2/{len(payload_bytes)}"
                assert stream_res.content == b"ID3"

                dl_res = client.get(f"/api/downloads/{job['id']}/file")
                assert dl_res.status_code == 200
                assert dl_res.content == payload_bytes

                zip_res = client.post(
                    "/api/downloads/zip",
                    json={"download_ids": [job["id"]], "archive_name": "minio-pack"},
                )
                assert zip_res.status_code == 200
                zf = zipfile.ZipFile(io.BytesIO(zip_res.content))
                assert zf.namelist() == ["03 - I beg you _ Live.mp3"]
                assert zf.read("03 - I beg you _ Live.mp3") == payload_bytes


def test_home_feed_endpoint():
    ytmusic_service.invalidate_home_cache()

    class FakeHomeYTM:
        def get_mood_categories(self):
            return {"Moods & moments": [{"title": "Chill", "params": "p_chill"}, {"title": "Sad", "params": "p_sad"}]}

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
                },
                {
                    "title": "Album untuk kamu",
                    "contents": [
                        {
                            "title": "Album Satu",
                            "browseId": "MPREb_album1",
                            "artists": [{"name": "Artist A"}],
                            "year": "2024",
                            "thumbnails": [{"url": "https://example.com/a.jpg", "width": 200, "height": 200}],
                        }
                    ],
                },
            ]

    with patch.object(ytmusic_service, "_get_public_ytm", return_value=FakeHomeYTM()):
        with TestClient(app) as client:
            res = client.get("/api/home")
            assert res.status_code == 200
            data = res.json()
            assert data["personalized_source"] == "guest"
            assert len(data["moods"]) >= 8
            assert any(m["label"] == "Bersantai" and m["params"] == "p_chill" for m in data["moods"])
            assert len(data["quick_picks"]) == 1
            assert data["quick_picks"][0]["video_id"] == "mix_vid_1"
            assert len(data["shelves"]) >= 1
            assert data["shelves"][0]["title"] == "Album untuk kamu"

    # Also verify Google OAuth personalized taste engine
    ytmusic_service.invalidate_home_cache()
    seed_tracks = [
        ytmusic_service.TrackItem(video_id="seed_lm_1", title="Seed LM 1", artist="Masarada"),
        ytmusic_service.TrackItem(video_id="seed_lm_2", title="Seed LM 2", artist="Ado"),
    ]
    fake_lm_detail = ytmusic_service.PlaylistDetail(
        playlist_id="LM",
        title="Liked Songs",
        tracks=seed_tracks,
        track_count=2,
    )

    class FakePersonalYTM(FakeHomeYTM):
        def get_watch_playlist(self, videoId: str, radio: bool = False, limit: int = 14):
            return {
                "tracks": [
                    {"videoId": videoId, "title": "Seed", "artists": [{"name": "Seed"}]},
                    {"videoId": f"rec_{videoId}", "title": f"Rec for {videoId}", "artists": [{"name": "J-Pop"}]},
                ],
                "related": f"rel_{videoId}",
            }

        def get_song_related(self, related_id: str):
            return [
                {
                    "title": "Recommended playlists",
                    "contents": [
                        {"title": "J-Pop Mix", "playlistId": "RDCLAK_jpop", "author": [{"name": "YTM"}]}
                    ],
                },
                {
                    "title": "Similar artists",
                    "contents": [
                        {"title": "YOASOBI", "browseId": "UC_yoasobi", "subscribers": "7M"}
                    ],
                },
            ]

    with patch.object(auth_service, "is_google_oauth_connected", return_value=True):
        with patch.object(google_youtube_api, "get_liked_songs", return_value=fake_lm_detail):
            with patch.object(google_youtube_api, "get_my_playlists", return_value=[]):
                with patch.object(ytmusic_service, "_get_public_ytm", return_value=FakePersonalYTM()):
                    with TestClient(app) as client:
                        res = client.get("/api/home?refresh=true")
                        assert res.status_code == 200
                        data = res.json()
                        assert data["personalized_source"] == "google_oauth"
                        assert any(t["video_id"] == "seed_lm_1" for t in data["listen_again"])
                        assert any(t["video_id"] == "rec_seed_lm_1" for t in data["quick_picks"])
                        assert any(s["title"] == "Playlist rekomendasi untuk kamu" for s in data["shelves"])
                        assert any(s["title"] == "Artis serupa dengan seleramu" for s in data["shelves"])


def test_google_liked_songs_uses_ytmusic_lm_playlist():
    calls: list[tuple[str, dict]] = []

    def fake_yt_v3_get(endpoint: str, params: dict):
        calls.append((endpoint, params))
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
        assert detail.author == "YouTube Music — Liked Music"
        assert len(detail.tracks) == 1
        assert detail.tracks[0].video_id == "UHbmkxv-874"
        assert detail.tracks[0].artist == "Masarada"
        assert detail.tracks[0].duration == "3:12"
        assert any(ep == "playlistItems" and p.get("playlistId") == "LM" for ep, p in calls)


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
                        "thumbnail": [{"url": "https://example.com/t.jpg", "width": 300, "height": 300}],
                    },
                    {
                        "videoId": "rel_song_2",
                        "title": "Digital Love",
                        "artists": [{"name": "Daft Punk"}],
                        "length": "4:58",
                        "thumbnail": [{"url": "https://example.com/t2.jpg", "width": 300, "height": 300}],
                    },
                ],
                "lyrics": "lyr_123",
            }

        def get_lyrics(self, lyrics_id: str):
            return {"lyrics": "Around the world, around the world"}

    with patch.object(ytmusic_service, "_get_public_ytm", return_value=FakeWatchYTM()):
        with patch.object(ytmusic_service, "get_ytmusic", return_value=(FakeWatchYTM(), False)):
            with TestClient(app) as client:
                lyr = client.get("/api/tracks/ep76vmKxtfI/lyrics")
                assert lyr.status_code == 200
                assert lyr.json()["lyrics"] == "Around the world, around the world"

                rad = client.get("/api/tracks/ep76vmKxtfI/radio?limit=10")
                assert rad.status_code == 200
                tracks = rad.json()["tracks"]
                assert [t["video_id"] for t in tracks] == ["rel_song_1", "rel_song_2"]
                assert tracks[0]["duration"] == "5:20"

                rad_excluded = client.get("/api/tracks/ep76vmKxtfI/radio?limit=10&exclude=rel_song_1&mood=chill")
                assert rad_excluded.status_code == 200
                excluded_tracks = rad_excluded.json()["tracks"]
                assert [t["video_id"] for t in excluded_tracks] == ["rel_song_2"]


def test_minio_only_storage_enforcement(tmp_path: Path):
    with TestClient(app) as client:
        s_res = client.get("/api/settings")
        assert s_res.status_code == 200
        assert s_res.json()["storage_backend"] == "minio"

        bad = client.put("/api/settings", json={"storage_backend": "local"})
        assert bad.status_code == 400

    job = db.create_download(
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
    dl_dir = tmp_path / "data" / "downloads"
    assert [p for p in dl_dir.rglob("*") if p.is_file()] == []
