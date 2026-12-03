# Construir desde la raíz del repositorio:
#   docker build -f nubedrive/Dockerfile -t nubedrive .
FROM python:3.12-slim-trixie
# 7zip (7zz/7z con soporte RAR5) y megatools (descargas de Mega)
RUN apt-get update && apt-get install -y --no-install-recommends 7zip megatools ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY nubedrive/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY nubedrive/nd ./nd
COPY drive/index.html ./static/index.html
ENV NUBEDRIVE_DATA=/data PORT=8080 PYTHONUNBUFFERED=1
RUN useradd -m app && mkdir -p /data && chown app /data
VOLUME /data
EXPOSE 8080
USER app
CMD ["python", "-m", "nd"]
