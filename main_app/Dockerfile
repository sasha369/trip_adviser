# syntax=docker/dockerfile:1

FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

WORKDIR /app

ARG REQUIREMENTS_FILE=dev.txt

COPY requirements/ requirements/
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    tesseract-ocr \
    tesseract-ocr-rus \
    gosu \
    && pip install --no-cache-dir -r requirements/${REQUIREMENTS_FILE} \
    # Удаляем build-essential после сборки пакетов, чтобы уменьшить образ, но оставляем libpq-dev
    && apt-get purge -y --auto-remove build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY . /app/

WORKDIR /app/main_app

USER root
# gettext нужен для makemessages/compilemessages; слой отдельный, чтобы не
# пересобирать pip-зависимости при изменении списка системных пакетов.
RUN apt-get update && apt-get install -y --no-install-recommends gettext \
    && rm -rf /var/lib/apt/lists/*
# Собираем .mo из .po на этапе сборки образа.
RUN python manage.py compilemessages
RUN chmod +x ./entrypoint.sh

# Некорневой пользователь; media/static/private должны быть ему доступны.
# Контейнер стартует от root (entrypoint чинит владельцев volume-ов),
# а приложение запускает уже под appuser через gosu.
RUN adduser --disabled-password --gecos "" --no-create-home appuser \
    && mkdir -p /app/media /app/static /app/private/extractions \
    && chown -R appuser:appuser /app

EXPOSE 8000
ENTRYPOINT [ "./entrypoint.sh" ]
CMD ["gunicorn", "backend.wsgi", "--bind=0.0.0.0:8000", "--workers=2", "--timeout=60"]
