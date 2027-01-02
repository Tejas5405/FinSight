# Single API image for:
#   - Render Free Docker web service (primary, $PORT injected by Render)
#   - Hugging Face Spaces Docker SDK fallback (listens on 7860 when HF_SPACE_ID is set)
# Scan worker runs in-process (BackgroundTasks or same-process Redis thread) — no extra service.
FROM python:3.12-slim AS builder

WORKDIR /build

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY requirements.txt ./
RUN pip install --no-cache-dir --upgrade pip \
 && pip install --no-cache-dir -r requirements.txt \
 && find /opt/venv -type f -name '*.key' -path '*/moto/*' -delete \
 && pip uninstall -y pip

FROM python:3.12-slim AS runner

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    HOME=/home/user

# UID 1000 matches Hugging Face Spaces Docker runtime permissions.
RUN useradd -m -u 1000 user \
 && mkdir -p /app \
 && chown -R user:user /app

COPY --from=builder /opt/venv /opt/venv
COPY --chown=user:user alembic.ini main.py ./
COPY --chown=user:user alembic ./alembic
COPY --chown=user:user app ./app
COPY --chown=user:user scripts ./scripts
USER user

# Default for local/Render; Spaces runtime sets HF_SPACE_ID and start.sh binds 7860.
ENV PORT=8000
EXPOSE 8000 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=5 \
  CMD python -c "import os, urllib.request; port = os.environ.get('PORT', '8000'); urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=3)" || exit 1

CMD ["sh", "scripts/start.sh"]
