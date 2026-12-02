# Spoken audio description (RGAA 4.5) for silent product videos: Piper neural TTS + ffmpeg, all offline.
#   docker build -t qa-tts:1 tools/tts
#   docker run --rm -u "$(id -u):$(id -g)" -v "$PWD/<media dir>":/m qa-tts:1 python /app/describe.py /m engines graph ...
# Voice: en_US-lessac-medium from rhasspy/piper-voices at tag v1.0.0 (MIT-licensed model card; see the voice repo).
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl && rm -rf /var/lib/apt/lists/* \
 && pip install --no-cache-dir piper-tts==1.8.0 \
 && mkdir -p /voices && cd /voices \
 && curl -fsSLO https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx \
 && curl -fsSLO https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json
COPY describe.py /app/describe.py
