#!/usr/bin/env python3
"""Korova news reel — adopted look. Do not change without being asked.

1080x1920, ~18–20s, 3 related photos + bumper.
Cairo RTL titrage (white + black outline, no box), gold-K + KOROVA top-left.
Ken Burns on the photo, overlay static. Silent AAC. Never mux YouTube audio.
"""
from __future__ import annotations

import argparse
import html
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _first_existing(*paths: Path) -> Path:
    for path in paths:
        if path.exists():
            return path
    return paths[0]


FONT_DIR = _first_existing(ROOT / "assets" / "news-reels" / "fonts", ROOT / "assets" / "fonts")
DEFAULT_LOGO = _first_existing(
    ROOT / "assets" / "news-reels" / "korova-logo-on.png",
    ROOT / "assets" / "korova-logo-on.png",
)

W, H = 1080, 1920
FPS = 30
SLIDE_SEC = 5.4
BUMPER_SEC = 2.2
GOLD = "#e8b422"
WHITE = "#ffffff"
MUTED = "#f3ead0"
AR_FONT = "Cairo"
LATIN_FONT = "Noto Sans"


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True)


def magick(*args: str) -> None:
    run(["magick", *args])


def ensure_fonts() -> None:
    src = FONT_DIR / "Cairo-variable.ttf"
    if not src.exists():
        return
    dest_dir = Path.home() / ".local" / "share" / "fonts"
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / src.name
    if not dest.exists() or dest.stat().st_size != src.stat().st_size:
        shutil.copy2(src, dest)
        subprocess.run(["fc-cache", "-f", str(dest_dir)], check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def escape_pango(text: str) -> str:
    return html.escape(text, quote=True)


def pango(
    text: str,
    dest: Path,
    width: int,
    font: str,
    size: int,
    color: str,
    align: str = "center",
    weight: str = "bold",
    rtl: bool = True,
) -> None:
    inner = escape_pango(text).replace("\n", "&#10;")
    if rtl:
        inner = "&#x202B;" + inner + "&#x202C;"
    markup = (
        f"<span font_family='{font}' font_weight='{weight}' size='{size * 1024}' "
        f"foreground='{color}'>{inner}</span>"
    )
    magick(
        "-background", "none",
        "-size", f"{width}x",
        "-define", f"pango:align={align}",
        "-define", "pango:wrap=word-char",
        "-define", "pango:language=ar",
        f"pango:{markup}",
        str(dest),
    )


def outline(src: Path, dest: Path, px: int = 5) -> None:
    magick(
        "(", str(src), "-alpha", "extract", "-morphology", "Dilate", f"Disk:{px}",
        "-background", "black", "-alpha", "shape", ")",
        str(src),
        "-compose", "over", "-composite",
        str(dest),
    )


def cover(src: Path, dest: Path, zoom: float = 1.0, pan: str = "center") -> None:
    magick(
        str(src), "-auto-orient",
        "-resize", f"{int(W * zoom)}x{int(H * zoom)}^",
        "-gravity", pan, "-extent", f"{W}x{H}",
        str(dest),
    )


def compose_overlay(kicker: str, body: str, logo: Path, dest: Path) -> None:
    work = dest.parent
    magick("-size", f"{W}x{H}", "xc:none", str(dest))

    mark = work / f"{dest.stem}_logo.png"
    magick(str(logo), "-resize", "132x132", str(mark))
    magick(str(dest), str(mark), "-gravity", "northwest", "-geometry", "+28+32", "-compose", "over", "-composite", str(dest))
    brand = work / f"{dest.stem}_brand.png"
    pango("KOROVA", brand, 520, LATIN_FONT, 36, GOLD, align="left", weight="bold", rtl=False)
    magick(str(dest), str(brand), "-gravity", "northwest", "-geometry", "+172+68", "-compose", "over", "-composite", str(dest))

    title_raw = work / f"{dest.stem}_title_raw.png"
    body_raw = work / f"{dest.stem}_body_raw.png"
    title_img = work / f"{dest.stem}_title.png"
    body_img = work / f"{dest.stem}_body.png"
    pango(kicker, title_raw, 960, AR_FONT, 56, WHITE, align="center", weight="800")
    pango(body, body_raw, 920, AR_FONT, 34, WHITE, align="center", weight="500")
    outline(title_raw, title_img, 5)
    outline(body_raw, body_img, 4)

    t_h = int(subprocess.check_output(["identify", "-format", "%h", str(title_img)]))
    b_h = int(subprocess.check_output(["identify", "-format", "%h", str(body_img)]))
    box_h = t_h + 28 + b_h
    box = work / f"{dest.stem}_box.png"
    magick("-size", f"1000x{box_h}", "xc:none", str(box))
    magick(str(box), str(title_img), "-gravity", "north", "-compose", "over", "-composite", str(box))
    magick(str(box), str(body_img), "-gravity", "south", "-compose", "over", "-composite", str(box))
    magick(str(dest), str(box), "-gravity", "center", "-compose", "over", "-composite", str(dest))


def compose_bumper(logo: Path, dest: Path) -> None:
    work = dest.parent
    magick("-size", f"{W}x{H}", "xc:#07080c", str(dest))
    glow = work / "bump_glow.png"
    magick(
        "-size", "700x700", "xc:none", "-fill", GOLD, "-draw", "circle 350,350 350,80",
        "-blur", "0x50", "-channel", "A", "-evaluate", "multiply", "0.22", "+channel", str(glow),
    )
    magick(str(dest), str(glow), "-gravity", "center", "-geometry", "+0-160", "-compose", "over", "-composite", str(dest))
    k = work / "bump_k.png"
    magick(str(logo), "-resize", "420x420", str(k))
    magick(str(dest), str(k), "-gravity", "center", "-geometry", "+0-180", "-compose", "over", "-composite", str(dest))
    word = work / "bump_word.png"
    sub = work / "bump_sub.png"
    pango("KOROVA", word, 900, LATIN_FONT, 72, GOLD, align="center", weight="bold", rtl=False)
    pango("أخبار", sub, 700, AR_FONT, 40, MUTED, align="center", weight="700")
    magick(str(dest), str(word), "-gravity", "center", "-geometry", "+0+280", "-compose", "over", "-composite", str(dest))
    magick(str(dest), str(sub), "-gravity", "center", "-geometry", "+0+390", "-compose", "over", "-composite", str(dest))


def silent_aac(dest: Path, seconds: float) -> None:
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", f"anullsrc=channel_layout=stereo:sample_rate=44100:duration={seconds:.2f}",
        "-c:a", "aac", "-b:a", "64k",
        str(dest),
    ])


def _y_expr(pan: str) -> str:
    if pan == "north":
        return "(ih-ih/zoom)*0.10"
    if pan == "south":
        return "(ih-ih/zoom)*0.90"
    return "ih/2-(ih/zoom/2)"


def encode_kenburns(photo: Path, overlay: Path, dest: Path, dur: float, z0: float, z1: float, pan: str) -> None:
    frames = max(2, int(round(FPS * dur)))
    fade_out = max(0.15, dur - 0.28)
    zexpr = f"{z0:.4f}+({z1:.4f}-{z0:.4f})*on/{frames}"
    vf = (
        f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,"
        f"crop={W}:{H},"
        f"zoompan=z='min(max({zexpr},1),1.22)':x='iw/2-(iw/zoom/2)':y='{_y_expr(pan)}'"
        f":d={frames}:s={W}x{H}:fps={FPS}[kb];"
        f"[kb][1:v]overlay=0:0:shortest=1,"
        f"fade=t=in:st=0:d=0.22,fade=t=out:st={fade_out:.2f}:d=0.26,format=yuv420p"
    )
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-loop", "1", "-t", f"{dur:.2f}", "-i", str(photo),
        "-loop", "1", "-t", f"{dur:.2f}", "-i", str(overlay),
        "-filter_complex", vf,
        "-t", f"{dur:.2f}",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
        "-pix_fmt", "yuv420p", "-an",
        str(dest),
    ])


def encode_still(img: Path, dest: Path, dur: float) -> None:
    fade_out = max(0.15, dur - 0.28)
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-loop", "1", "-t", f"{dur:.2f}", "-i", str(img),
        "-vf", f"fps={FPS},format=yuv420p,fade=t=in:st=0:d=0.22,fade=t=out:st={fade_out:.2f}:d=0.26",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
        "-pix_fmt", "yuv420p", "-an",
        str(dest),
    ])


def concat_reel(clips: list[Path], audio: Path, dest: Path, work: Path) -> None:
    lst = work / "concat.txt"
    lst.write_text("".join(f"file '{p}'\n" for p in clips), encoding="utf-8")
    silent = work / "video_only.mp4"
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(silent)])
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(silent), "-i", str(audio),
        "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest",
        "-movflags", "+faststart",
        str(dest),
    ])


def split_news(title: str, body: str) -> list[tuple[str, str]]:
    title = " ".join(title.split())
    sentences = [s.strip() for s in body.replace("!", ".").replace("؟", ".").split(".") if s.strip()]
    a = sentences[0] if sentences else body[:90]
    b = sentences[1] if len(sentences) > 1 else a
    c = sentences[2] if len(sentences) > 2 else "تابع كوروفا باش ما يفوتك حتى جديد."
    return [(title, a), ("التفاصيل", b), ("كوروفا", c)]


def render(title: str, body: str, images: list[Path], logo: Path, out: Path) -> None:
    if not images:
        raise SystemExit("need at least one --image")
    ensure_fonts()
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="korova-news-") as tmp:
        tmp_path = Path(tmp)
        parts = split_news(title, body)
        motion = [
            (1.00, 1.12, "center"),
            (1.10, 1.00, "north"),
            (1.00, 1.10, "south"),
        ]
        bumper = tmp_path / "bumper.png"
        compose_bumper(logo, bumper)
        clips: list[Path] = []
        n = len(images)
        for i, (kick, text) in enumerate(parts):
            img = images[i] if i < n else images[i % n]
            z0, z1, pan = motion[i % len(motion)]
            photo = tmp_path / f"photo_{i}.png"
            overlay = tmp_path / f"overlay_{i}.png"
            cover(img, photo, 1.0, pan)
            compose_overlay(kick, text, logo, overlay)
            clip = tmp_path / f"clip_{i:02d}.mp4"
            encode_kenburns(photo, overlay, clip, SLIDE_SEC, z0, z1, pan)
            clips.append(clip)
        bump_clip = tmp_path / "clip_bumper.mp4"
        encode_still(bumper, bump_clip, BUMPER_SEC)
        clips.append(bump_clip)
        audio = tmp_path / "bed.m4a"
        silent_aac(audio, SLIDE_SEC * len(parts) + BUMPER_SEC + 0.4)
        concat_reel(clips, audio, out, tmp_path)
        poster = out.with_suffix(".jpg")
        run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", "1.1", "-i", str(out), "-frames:v", "1", "-q:v", "3", str(poster)])


def main() -> None:
    p = argparse.ArgumentParser(description="Render a Korova news reel (adopted look).")
    p.add_argument("--title", required=True)
    p.add_argument("--body", required=True)
    p.add_argument("--image", action="append", required=True)
    p.add_argument("--icon", dest="logo", default=str(DEFAULT_LOGO))
    p.add_argument("--out", required=True)
    args = p.parse_args()
    render(args.title, args.body, [Path(x) for x in args.image], Path(args.logo), Path(args.out))
    print(args.out)


if __name__ == "__main__":
    main()
