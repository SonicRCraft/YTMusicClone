from __future__ import annotations

import base64
import re
from pathlib import Path
from typing import Any

import httpx
from mutagen.flac import FLAC, Picture
from mutagen.id3 import APIC, ID3, TALB, TDRC, TIT2, TPE1, TPE2, TRCK, USLT, ID3NoHeaderError
from mutagen.mp4 import MP4, MP4Cover
from mutagen.oggopus import OggOpus

from app.services.ytmusic_service import upgrade_thumbnail_url

WINDOWS_FORBIDDEN_RE = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def sanitize_filename_part(value: str | None, fallback: str = "Unknown") -> str:
    """Sanitize a filename or directory segment safely for Windows & POSIX paths."""
    cleaned = WINDOWS_FORBIDDEN_RE.sub("_", (value or "").strip())
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    if not cleaned:
        cleaned = fallback
    # Avoid Windows reserved device names
    if cleaned.upper() in {"CON", "PRN", "AUX", "NUL", "COM1", "LPT1"}:
        cleaned = f"_{cleaned}"
    return cleaned[:100]


def render_output_path(
    base_dir: str,
    template: str,
    metadata: dict[str, Any],
    ext: str,
) -> Path:
    """Render structured destination file path from template and guarantee collision safety."""
    artist = sanitize_filename_part(metadata.get("artist"), "Unknown Artist")
    album_artist = sanitize_filename_part(metadata.get("album_artist") or metadata.get("artist"), artist)
    album = sanitize_filename_part(metadata.get("album"), "Singles")
    title = sanitize_filename_part(metadata.get("title"), "Untitled")
    year = sanitize_filename_part(metadata.get("release_year"), "0000")
    track_num = metadata.get("track_number")
    track_str = f"{int(track_num):02d}" if isinstance(track_num, int) and track_num > 0 else "00"

    safe_template = (template or "{Artist}/{Album}/{Track} - {Title}").replace("\\", "/")
    raw_segments = [seg for seg in safe_template.split("/") if seg.strip() and seg.strip() not in {".", ".."}]
    if not raw_segments:
        raw_segments = ["{Artist} - {Title}"]

    replacements = {
        "{Artist}": artist,
        "{AlbumArtist}": album_artist,
        "{Album}": album,
        "{Title}": title,
        "{Track}": track_str,
        "{Year}": year,
    }

    rendered_segments: list[str] = []
    for seg in raw_segments:
        value = seg
        for token, rep in replacements.items():
            value = value.replace(token, rep)
        rendered_segments.append(sanitize_filename_part(value, "Track"))

    root = Path(base_dir).expanduser()
    parent = root.joinpath(*rendered_segments[:-1]) if len(rendered_segments) > 1 else root
    parent.mkdir(parents=True, exist_ok=True)

    stem = rendered_segments[-1]
    clean_ext = ext.lstrip(".").lower()
    candidate = parent / f"{stem}.{clean_ext}"
    counter = 1
    while candidate.exists():
        candidate = parent / f"{stem} ({counter}).{clean_ext}"
        counter += 1
    return candidate


def fetch_cover_art(url: str | None) -> tuple[bytes, str] | None:
    """Download high-resolution square cover art bytes and MIME type."""
    if not url:
        return None
    candidates = []
    high_res = upgrade_thumbnail_url(url, size=1000)
    if high_res:
        candidates.append(high_res)
    if url not in candidates:
        candidates.append(url)

    for candidate in candidates:
        try:
            with httpx.Client(timeout=12.0, follow_redirects=True) as client:
                resp = client.get(candidate)
                if resp.status_code == 200 and resp.content:
                    ctype = resp.headers.get("content-type", "image/jpeg").split(";")[0].strip().lower()
                    if ctype not in {"image/jpeg", "image/png", "image/webp"}:
                        ctype = "image/jpeg"
                    return resp.content, ctype
        except Exception:
            continue
    return None


def tag_audio_file(
    file_path: Path,
    metadata: dict[str, Any],
    cover_art: tuple[bytes, str] | None = None,
    lyrics: str | None = None,
) -> None:
    """Embed audio metadata, cover art, and optional lyrics according to container format."""
    ext = file_path.suffix.lower()
    title = str(metadata.get("title") or "Untitled")
    artist = str(metadata.get("artist") or "Unknown Artist")
    album = str(metadata.get("album") or "")
    album_artist = str(metadata.get("album_artist") or artist)
    year = str(metadata.get("release_year") or "")
    track_num = metadata.get("track_number")

    if ext == ".mp3":
        try:
            tags = ID3(str(file_path))
        except ID3NoHeaderError:
            tags = ID3()
        tags.delall("APIC")
        tags.delall("USLT")
        tags.add(TIT2(encoding=3, text=title))
        tags.add(TPE1(encoding=3, text=artist))
        if album:
            tags.add(TALB(encoding=3, text=album))
        if album_artist:
            tags.add(TPE2(encoding=3, text=album_artist))
        if year:
            tags.add(TDRC(encoding=3, text=year))
        if isinstance(track_num, int) and track_num > 0:
            tags.add(TRCK(encoding=3, text=str(track_num)))
        if lyrics:
            tags.add(USLT(encoding=3, lang="eng", desc="Lyrics", text=lyrics))
        if cover_art:
            img_bytes, mime = cover_art
            tags.add(APIC(encoding=3, mime=mime, type=3, desc="Cover", data=img_bytes))
        tags.save(str(file_path), v2_version=3)
        return

    if ext == ".m4a":
        mp4 = MP4(str(file_path))
        mp4["\xa9nam"] = [title]
        mp4["\xa9ART"] = [artist]
        if album:
            mp4["\xa9alb"] = [album]
        if album_artist:
            mp4["aART"] = [album_artist]
        if year:
            mp4["\xa9day"] = [year]
        if isinstance(track_num, int) and track_num > 0:
            mp4["trkn"] = [(track_num, 0)]
        if lyrics:
            mp4["\xa9lyr"] = [lyrics]
        if cover_art:
            img_bytes, mime = cover_art
            fmt = MP4Cover.FORMAT_PNG if mime == "image/png" else MP4Cover.FORMAT_JPEG
            mp4["covr"] = [MP4Cover(img_bytes, imageformat=fmt)]
        mp4.save()
        return

    if ext == ".opus":
        opus = OggOpus(str(file_path))
        opus["title"] = [title]
        opus["artist"] = [artist]
        if album:
            opus["album"] = [album]
        if album_artist:
            opus["albumartist"] = [album_artist]
        if year:
            opus["date"] = [year]
        if isinstance(track_num, int) and track_num > 0:
            opus["tracknumber"] = [str(track_num)]
        if lyrics:
            opus["lyrics"] = [lyrics]
        if cover_art:
            img_bytes, mime = cover_art
            pic = Picture()
            pic.type = 3
            pic.mime = mime
            pic.desc = "Cover"
            pic.data = img_bytes
            opus["metadata_block_picture"] = [base64.b64encode(pic.write()).decode("ascii")]
        opus.save()
        return

    if ext == ".flac":
        flac = FLAC(str(file_path))
        flac["title"] = [title]
        flac["artist"] = [artist]
        if album:
            flac["album"] = [album]
        if album_artist:
            flac["albumartist"] = [album_artist]
        if year:
            flac["date"] = [year]
        if isinstance(track_num, int) and track_num > 0:
            flac["tracknumber"] = [str(track_num)]
        if lyrics:
            flac["lyrics"] = [lyrics]
        if cover_art:
            img_bytes, mime = cover_art
            pic = Picture()
            pic.type = 3
            pic.mime = mime
            pic.desc = "Cover"
            pic.data = img_bytes
            flac.clear_pictures()
            flac.add_picture(pic)
        flac.save()
