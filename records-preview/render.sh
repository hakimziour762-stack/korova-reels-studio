#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/work"
for cmd in python3 ffmpeg; do command -v "$cmd" >/dev/null || { echo "Missing: $cmd"; exit 1; }; done
python3 -c 'import PIL, numpy; from PIL import features; assert features.check("raqm"), "Pillow needs libraqm for Arabic"'
python3 apply_brand.py
python3 select_content.py
PHOTO_TMP_DIR=$(mktemp -d)
export PHOTO_TMP_DIR
trap 'rm -f fr_*.jpg; rm -rf "$PHOTO_TMP_DIR"' EXIT
python3 fetch_photos.py
export CARDS_JSON="$PHOTO_TMP_DIR/cards-live.json"
python3 - <<'PY'
import json, os
cards = json.load(open(os.environ["CARDS_JSON"], encoding="utf-8"))
assert len(cards) >= 1, "Need at least 1 card"
PY
eval "$(python3 - <<'PY'
import json, os, shlex
sec = json.load(open("section.json", encoding="utf-8"))
cards = json.load(open(os.environ["CARDS_JSON"], encoding="utf-8"))
n = len(cards)
title = str(sec.get("title") or "أرقام اليوم").strip()
cat = str(sec.get("category") or "").strip()
kind = str(sec.get("kind") or "").strip()
ep = cat if cat else ("أرقام الدوري" if kind in ("scorers", "assists") else "أرقام اليوم")
if n == 1:
    sub = "حقيقة موثّقة بالأرقام — شاهد للنهاية"
elif n == 2:
    sub = "حقيقتان بالأرقام — شاهد حتى البطاقة الثانية"
else:
    sub = f"{n} أرقام موثّقة بالمصادر — الأخير يصدمك"
print("export SECTION_TITLE=" + shlex.quote(title))
print("export INTRO_EP=" + shlex.quote(ep))
print("export INTRO_T=" + shlex.quote(title))
print("export INTRO_S=" + shlex.quote(sub))
print("export INTRO_BG=" + shlex.quote(cards[0]["photo"]))
PY
)"
PFX=q python3 buildFrames-analysis.py
python3 introLive.py
python3 -u animateAnalysis.py
FRAMES=$(ls -1 fr_*.jpg | wc -l | tr -d ' ')
DUR=$(python3 -c "print(f'{int($FRAMES)/30.0:.2f}')")
FADE_ST=$(python3 -c "d=int($FRAMES)/30.0; print(f'{max(0.5, d-0.9):.2f}')")
echo "Rendering $FRAMES frames (${DUR}s, audio fade at ${FADE_ST}s)"
mkdir -p ../output
ffmpeg -hide_banner -loglevel error -y \
  -framerate 30 -i fr_%04d.jpg \
  -i ref-music.mp3 \
  -filter_complex "[1:a]atrim=start=160:duration=${DUR},asetpts=PTS-STARTPTS,afade=t=out:st=${FADE_ST}:d=0.9[m]" \
  -map 0:v -map '[m]' \
  -c:v libx264 -pix_fmt yuv420p -crf 22 -preset fast \
  -c:a aac -b:a 192k \
  -t "${DUR}" -movflags +faststart \
  ../output/korova-preview.mp4
