"""Configuración del motor NubeDrive (todo por variables de entorno)."""
from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


@dataclass
class Settings:
    data_dir: Path
    api_key: str = ""
    public_url: str = ""                       # URL pública del motor (para el redirect de Google)
    allowed_origins: list[str] = field(default_factory=list)
    google_client_id: str = ""
    google_client_secret: str = ""
    workers: int = 2
    upload_threads: int = 4
    max_extract_gb: int = 200                  # protección contra zip-bombs
    allow_private_hosts: bool = False          # solo para pruebas
    page_path: str = ""
    # Endpoints de Google (sobrescribibles para pruebas)
    google_auth_url: str = "https://accounts.google.com/o/oauth2/v2/auth"
    google_token_url: str = "https://oauth2.googleapis.com/token"
    drive_api: str = "https://www.googleapis.com/drive/v3"
    drive_upload: str = "https://www.googleapis.com/upload/drive/v3/files"

    @property
    def work_dir(self) -> Path:
        return self.data_dir / "work"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "nubedrive.sqlite3"

    @classmethod
    def from_env(cls) -> "Settings":
        data = Path(os.environ.get("NUBEDRIVE_DATA", "./data")).resolve()
        data.mkdir(parents=True, exist_ok=True)
        key = os.environ.get("NUBEDRIVE_API_KEY", "").strip()
        keyfile = data / "api_key.txt"
        if not key:
            # Sin clave configurada: se genera una y se guarda en el volumen de datos.
            if keyfile.exists():
                key = keyfile.read_text().strip()
            else:
                key = secrets.token_urlsafe(24)
                keyfile.write_text(key)
                try:
                    keyfile.chmod(0o600)
                except OSError:
                    pass
                print(f"[NubeDrive] Clave de acceso generada: {key}", flush=True)
        origins = [o.strip().rstrip("/") for o in os.environ.get("NUBEDRIVE_ALLOWED_ORIGINS", "").split(",") if o.strip()]
        return cls(
            data_dir=data,
            api_key=key,
            public_url=os.environ.get("PUBLIC_URL", "").rstrip("/"),
            allowed_origins=origins,
            google_client_id=os.environ.get("GOOGLE_CLIENT_ID", "").strip(),
            google_client_secret=os.environ.get("GOOGLE_CLIENT_SECRET", "").strip(),
            workers=max(1, _int("NUBEDRIVE_WORKERS", 2)),
            upload_threads=max(1, _int("NUBEDRIVE_UPLOAD_THREADS", 4)),
            max_extract_gb=max(1, _int("NUBEDRIVE_MAX_EXTRACT_GB", 200)),
            page_path=os.environ.get("NUBEDRIVE_PAGE", ""),
        )
