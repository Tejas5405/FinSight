# Single API image for:
#   - Render Free Docker web service (primary, $PORT injected by Render)
#   - Hugging Face Spaces Docker SDK fallback (listens on 7860 when HF_SPACE_ID is set)
# Scan worker runs in-process (BackgroundTasks or same-process Redis thread) — no extra service.
FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a AS builder

WORKDIR /build

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY requirements.txt requirements.lock ./
RUN pip install --no-cache-dir --upgrade pip \
 && pip install --no-cache-dir --only-binary=:all: --require-hashes -r requirements.lock \
 && pip uninstall -y pip

FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a AS runner

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    HOME=/home/user

# UID 1000 matches Hugging Face Spaces Docker runtime permissions.
# App files stay root-owned so the runtime user cannot rewrite the image.
RUN useradd -m -u 1000 user

COPY --from=builder /opt/venv /opt/venv
COPY alembic.ini main.py ./
COPY alembic ./alembic
COPY app ./app
COPY scripts ./scripts
RUN chmod 755 scripts/start.sh \
 && chown -R root:root /app /opt/venv \
 && chmod -R a+rX /app /opt/venv
USER user

# Default for local/Render; Spaces runtime sets HF_SPACE_ID and start.sh binds 7860.
ENV PORT=8000
EXPOSE 8000 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=5 \
  CMD python -c "import os, urllib.request; port = os.environ.get('PORT', '8000'); urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=3)" || exit 1

CMD ["sh", "scripts/start.sh"]
