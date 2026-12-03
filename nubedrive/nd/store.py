"""Persistencia SQLite + cifrado de secretos (contraseñas y token de Google)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import sqlite3
import threading
import time
import uuid
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken


class Vault:
    """Cifra/descifra textos. La clave sale de NUBEDRIVE_SECRET o de un archivo local 0600."""

    def __init__(self, data_dir: Path):
        secret = os.environ.get("NUBEDRIVE_SECRET", "").strip()
        if secret:
            raw = hashlib.sha256(secret.encode()).digest()
        else:
            keyfile = data_dir / "secret.key"
            if keyfile.exists():
                raw = base64.urlsafe_b64decode(keyfile.read_text().strip())
            else:
                raw = os.urandom(32)
                keyfile.write_text(base64.urlsafe_b64encode(raw).decode())
                try:
                    keyfile.chmod(0o600)
                except OSError:
                    pass
        self._raw = raw
        self._fernet = Fernet(base64.urlsafe_b64encode(raw))

    def encrypt(self, text: str) -> str:
        return self._fernet.encrypt(text.encode()).decode()

    def decrypt(self, token: str) -> str | None:
        try:
            return self._fernet.decrypt(token.encode()).decode()
        except (InvalidToken, ValueError):
            return None

    def fingerprint(self, text: str) -> str:
        return hmac.new(self._raw, text.encode(), hashlib.sha256).hexdigest()


class Store:
    def __init__(self, data_dir: Path):
        data_dir.mkdir(parents=True, exist_ok=True)
        self.vault = Vault(data_dir)
        self._db = sqlite3.connect(str(data_dir / "nubedrive.sqlite3"), check_same_thread=False)
        self._lock = threading.RLock()
        with self._lock:
            self._db.executescript(
                """
                CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, created REAL, data TEXT);
                CREATE TABLE IF NOT EXISTS passwords(
                    id TEXT PRIMARY KEY, label TEXT, host TEXT, hint TEXT,
                    secret TEXT, fp TEXT UNIQUE, created REAL, last_used REAL, uses INTEGER DEFAULT 0);
                CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
                """
            )
            self._db.commit()

    # ---- kv (secretos cifrados) ----
    def set_secret(self, key: str, value: str | None) -> None:
        with self._lock:
            if value is None:
                self._db.execute("DELETE FROM kv WHERE k=?", (key,))
            else:
                self._db.execute("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)", (key, self.vault.encrypt(value)))
            self._db.commit()

    def get_secret(self, key: str) -> str | None:
        with self._lock:
            row = self._db.execute("SELECT v FROM kv WHERE k=?", (key,)).fetchone()
        return self.vault.decrypt(row[0]) if row else None

    # ---- trabajos ----
    def save_job(self, job: dict) -> None:
        with self._lock:
            self._db.execute(
                "INSERT OR REPLACE INTO jobs(id,created,data) VALUES(?,?,?)",
                (job["id"], job["created"], json.dumps(job)),
            )
            self._db.commit()

    def load_jobs(self) -> list[dict]:
        with self._lock:
            rows = self._db.execute("SELECT data FROM jobs ORDER BY created DESC").fetchall()
        return [json.loads(r[0]) for r in rows]

    def delete_job(self, job_id: str) -> None:
        with self._lock:
            self._db.execute("DELETE FROM jobs WHERE id=?", (job_id,))
            self._db.commit()

    # ---- contraseñas recordadas ----
    def add_password(self, password: str, label: str = "", host: str = "", hint: str = "") -> str:
        """Guarda una contraseña (sin duplicar). Devuelve su id."""
        fp = self.vault.fingerprint(password)
        with self._lock:
            row = self._db.execute("SELECT id FROM passwords WHERE fp=?", (fp,)).fetchone()
            if row:
                # Ya existe: solo completa la etiqueta/host si estaban vacíos.
                self._db.execute(
                    "UPDATE passwords SET label=CASE WHEN label='' THEN ? ELSE label END,"
                    " host=CASE WHEN host='' THEN ? ELSE host END,"
                    " hint=CASE WHEN hint='' THEN ? ELSE hint END WHERE id=?",
                    (label[:120], host[:120], hint[:200], row[0]),
                )
                self._db.commit()
                return row[0]
            pid = uuid.uuid4().hex[:12]
            self._db.execute(
                "INSERT INTO passwords(id,label,host,hint,secret,fp,created,last_used,uses) VALUES(?,?,?,?,?,?,?,?,0)",
                (pid, label[:120], host[:120], hint[:200], self.vault.encrypt(password), fp, time.time(), 0),
            )
            self._db.commit()
            return pid

    def list_passwords(self) -> list[dict]:
        with self._lock:
            rows = self._db.execute(
                "SELECT id,label,host,hint,created,last_used,uses FROM passwords ORDER BY last_used DESC, created DESC"
            ).fetchall()
        keys = ("id", "label", "host", "hint", "created", "last_used", "uses")
        return [dict(zip(keys, r)) for r in rows]

    def reveal_password(self, pid: str) -> str | None:
        with self._lock:
            row = self._db.execute("SELECT secret FROM passwords WHERE id=?", (pid,)).fetchone()
        return self.vault.decrypt(row[0]) if row else None

    def delete_password(self, pid: str) -> bool:
        with self._lock:
            cur = self._db.execute("DELETE FROM passwords WHERE id=?", (pid,))
            self._db.commit()
            return cur.rowcount > 0

    def touch_password(self, password: str) -> None:
        with self._lock:
            self._db.execute(
                "UPDATE passwords SET last_used=?, uses=uses+1 WHERE fp=?", (time.time(), self.vault.fingerprint(password))
            )
            self._db.commit()

    def candidate_passwords(self, host: str = "", name: str = "") -> list[str]:
        """Contraseñas guardadas, las más probables primero: mismo sitio, mismo nombre, más usadas/recientes."""
        with self._lock:
            rows = self._db.execute(
                "SELECT secret,host,hint,last_used,uses FROM passwords LIMIT 500"
            ).fetchall()
        name_l = name.lower()

        def score(r):
            secret, h, hint, last_used, uses = r
            s = 0
            if host and h and h == host:
                s += 4
            if hint and name_l and (hint.lower() in name_l or name_l in hint.lower()):
                s += 8
            return (-s, -(last_used or 0), -(uses or 0))

        out = []
        for r in sorted(rows, key=score):
            pw = self.vault.decrypt(r[0])
            if pw:
                out.append(pw)
        return out
