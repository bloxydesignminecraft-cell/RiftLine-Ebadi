#!/usr/bin/env bash
# Optimize audio (WAV -> OGG Vorbis + MP3) and large menu images (PNG/JPG -> WebP)
# for The Long Rain, then update sounds_manifest.json and menu_manifest.json.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AUDIO_DIR="${ROOT_DIR}/assets/audio"
MENU_DIR="${ROOT_DIR}/assets/remake/menu"
SOUNDS_MANIFEST="${AUDIO_DIR}/sounds_manifest.json"
MENU_MANIFEST="${MENU_DIR}/menu_manifest.json"

MISSING=0
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ERROR: 'ffmpeg' is not installed or not in PATH." >&2
  echo "  Install ffmpeg (e.g. 'sudo apt install ffmpeg', 'brew install ffmpeg', or 'winget install Gyan.FFmpeg')." >&2
  MISSING=1
fi

if ! command -v cwebp >/dev/null 2>&1; then
  echo "ERROR: 'cwebp' is not installed or not in PATH." >&2
  echo "  Install webp tools (e.g. 'sudo apt install webp', 'brew install webp', or download libwebp)." >&2
  MISSING=1
fi

if [ "${MISSING}" -ne 0 ]; then
  echo "Aborting: required conversion tools are missing." >&2
  exit 1
fi

if [ ! -d "${AUDIO_DIR}" ]; then
  echo "ERROR: Audio directory not found: ${AUDIO_DIR}" >&2
  exit 1
fi

echo "==> Converting WAV files in ${AUDIO_DIR} to OGG (libvorbis) and MP3 (libmp3lame)..."
WAV_COUNT=0
SOUND_NAMES=()
for wav in "${AUDIO_DIR}"/*.wav; do
  [ -e "${wav}" ] || continue
  base="$(basename "${wav}" .wav)"
  SOUND_NAMES+=("${base}")
  WAV_COUNT=$((WAV_COUNT + 1))

  # Keep ambient loops & thunder stereo; downmix short SFX to mono for smaller payloads
  CHANNELS=1
  case "${base}" in
    rain_loop|wind_loop|thunder)
      CHANNELS=2
      ;;
  esac

  ffmpeg -y -hide_banner -loglevel error -i "${wav}" -ac "${CHANNELS}" -c:a libvorbis -q:a 4 "${AUDIO_DIR}/${base}.ogg"
  ffmpeg -y -hide_banner -loglevel error -i "${wav}" -ac "${CHANNELS}" -c:a libmp3lame -q:a 4 "${AUDIO_DIR}/${base}.mp3"
done

if [ "${WAV_COUNT}" -eq 0 ]; then
  echo "ERROR: No .wav files found in ${AUDIO_DIR}" >&2
  exit 1
fi
echo "    Converted ${WAV_COUNT} audio files to .ogg and .mp3."

# Update assets/audio/sounds_manifest.json so js/audio.js automatically picks OGG/MP3
{
  echo '{'
  echo '  "version": 1,'
  echo '  "formats": ["ogg", "mp3", "wav"],'
  echo '  "sounds": ['
  for i in "${!SOUND_NAMES[@]}"; do
    comma=","
    if [ "$i" -eq $((${#SOUND_NAMES[@]} - 1)) ]; then
      comma=""
    fi
    echo "    \"${SOUND_NAMES[$i]}\"${comma}"
  done
  echo '  ]'
  echo '}'
} > "${SOUNDS_MANIFEST}"
echo "    Updated ${SOUNDS_MANIFEST}"

echo "==> Converting menu images in ${MENU_DIR} to WebP..."
IMG_COUNT=0
MENU_FILES=()
if [ -d "${MENU_DIR}" ]; then
  for img in "${MENU_DIR}"/menu_*.png "${MENU_DIR}"/menu_*.jpg; do
    [ -e "${img}" ] || continue
    fname="$(basename "${img}")"
    base="${fname%.*}"
    MENU_FILES+=("${fname}")
    cwebp -quiet -q 82 "${img}" -o "${MENU_DIR}/${base}.webp"
    IMG_COUNT=$((IMG_COUNT + 1))
  done
fi

if [ "${IMG_COUNT}" -eq 0 ]; then
  echo "WARNING: No menu_*.png or menu_*.jpg files found in ${MENU_DIR}" >&2
else
  echo "    Converted ${IMG_COUNT} menu images to .webp."
  {
    echo '{'
    echo '  "version": 1,'
    echo '  "webp": true,'
    echo '  "files": ['
    for i in "${!MENU_FILES[@]}"; do
      comma=","
      if [ "$i" -eq $((${#MENU_FILES[@]} - 1)) ]; then
        comma=""
      fi
      echo "    \"${MENU_FILES[$i]}\"${comma}"
    done
    echo '  ]'
    echo '}'
  } > "${MENU_MANIFEST}"
  echo "    Updated ${MENU_MANIFEST}"
fi

echo "==> Done! Audio and menu assets optimized successfully."
