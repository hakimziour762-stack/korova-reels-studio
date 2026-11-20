#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/work"
python3 apply_brand.py
for cmd in python3 ffmpeg; do command -v "$cmd" >/dev/null || { echo "Missing: $cmd"; exit 1; }; done
python3 -c 'import PIL, numpy; from PIL import features; assert features.check("raqm"), "Pillow needs libraqm for Arabic"'
python3 - <<'PY'
import json,os
cards=json.load(open('cards.json'))
assert len(cards)==5, 'This preview expects exactly five cards'
for c in cards:
 assert c.get('photoKind')=='celebration' and os.path.isfile(c['photo']), 'Missing player celebration photo'
PY
trap 'rm -f fr_*.jpg' EXIT
PFX=q CARDS_JSON=cards.json python3 buildFrames-analysis.py
INTRO_BG="$(python3 -c 'import json; print(json.load(open("cards.json"))[0]["photo"])')" INTRO_EP="أرقام اليوم" INTRO_T="هدافو الدوريات" INTRO_S="كما هي الآن" python3 introLive.py
CARDS_JSON=cards.json python3 -u animateAnalysis.py
mkdir -p ../output
ffmpeg -hide_banner -loglevel error -y -framerate 30 -i fr_%04d.jpg -i ref-music.m4a -filter_complex '[1:a]atrim=0:25,asetpts=PTS-STARTPTS,asplit=2[a][b];[a][b]acrossfade=d=1,atrim=0:48.1,afade=t=out:st=47.2:d=0.9[m]' -map 0:v -map '[m]' -c:v libx264 -pix_fmt yuv420p -crf 22 -preset fast -c:a aac -b:a 192k -t 48.1 -movflags +faststart ../output/korova-preview.mp4
echo 'Created records-preview/output/korova-preview.mp4'
