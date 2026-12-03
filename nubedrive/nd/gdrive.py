"""Cliente mínimo de Google Drive: OAuth (refresh token cifrado en el motor) y subida reanudable."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import mimetypes
import threading
import time
from pathlib import Path
from urllib.parse import urlencode

import requests

from .config import Settings
from .store import Store
from .util import Cancel, Canceled

SCOPES = "https://www.googleapis.com/auth/drive.file openid email"
CHUNK = 8 * 1024 * 1024          # múltiplo de 256 KiB
SMALL = 5 * 1024 * 1024          # por debajo se sube de una vez
FOLDER_MIME = "application/vnd.google-apps.folder"


class DriveError(Exception):
    pass


class Drive:
    def __init__(self, cfg: Settings, store: Store):
        self.cfg = cfg
        self.store = store
        self._lock = threading.Lock()
        self._token = ""
        self._expires = 0.0
        self._http = requests.Session()
        self._folders: dict[tuple, str] = {}
        self._flock = threading.Lock()

    # ---------------- OAuth ----------------
    @property
    def configured(self) -> bool:
        return bool(self.cfg.google_client_id and self.cfg.google_client_secret and self.cfg.public_url)

    @property
    def redirect_uri(self) -> str:
        return self.cfg.public_url + "/api/google/callback"

    def _sign(self, payload: str) -> str:
        return hmac.new(self.cfg.api_key.encode(), payload.encode(), hashlib.sha256).hexdigest()[:32]

    def make_state(self) -> str:
        payload = f"{int(time.time()) + 600}"
        return f"{payload}.{self._sign(payload)}"

    def check_state(self, state: str) -> bool:
        payload, _, sig = (state or "").partition(".")
        return bool(sig) and hmac.compare_digest(sig, self._sign(payload)) and payload.isdigit() and int(payload) > time.time()

    def auth_url(self) -> str:
        if not self.configured:
            raise DriveError("Faltan GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET o PUBLIC_URL en el motor.")
        q = {
            "client_id": self.cfg.google_client_id, "redirect_uri": self.redirect_uri, "response_type": "code",
            "scope": SCOPES, "access_type": "offline", "prompt": "consent", "state": self.make_state(),
        }
        return self.cfg.google_auth_url + "?" + urlencode(q)

    def exchange_code(self, code: str) -> str:
        r = self._http.post(self.cfg.google_token_url, data={
            "code": code, "client_id": self.cfg.google_client_id, "client_secret": self.cfg.google_client_secret,
            "redirect_uri": self.redirect_uri, "grant_type": "authorization_code"}, timeout=30)
        if r.status_code != 200:
            raise DriveError("Google rechazó la autorización: " + r.text[:200])
        data = r.json()
        if not data.get("refresh_token"):
            raise DriveError("Google no entregó refresh_token. Revoca el acceso de la app en tu cuenta Google e inténtalo de nuevo.")
        self.store.set_secret("google_refresh", data["refresh_token"])
        email = ""
        try:  # el id_token llega directo de Google por TLS; solo se lee el correo
            part = data["id_token"].split(".")[1]
            email = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))).get("email", "")
        except Exception:
            pass
        self.store.set_secret("google_email", email or "(cuenta conectada)")
        with self._lock:
            self._token, self._expires = data["access_token"], time.time() + int(data.get("expires_in", 3600)) - 60
        with self._flock:
            self._folders.clear()
        return email

    def disconnect(self):
        rt = self.store.get_secret("google_refresh")
        if rt:
            try:
                self._http.post("https://oauth2.googleapis.com/revoke", data={"token": rt}, timeout=15)
            except requests.RequestException:
                pass
        self.store.set_secret("google_refresh", None)
        self.store.set_secret("google_email", None)
        with self._lock:
            self._token, self._expires = "", 0.0
        with self._flock:
            self._folders.clear()

    def status(self) -> dict:
        return {"configured": self.configured, "connected": bool(self.store.get_secret("google_refresh")),
                "email": self.store.get_secret("google_email") or ""}

    def token(self, force=False) -> str:
        with self._lock:
            if not force and self._token and time.time() < self._expires:
                return self._token
            rt = self.store.get_secret("google_refresh")
            if not rt:
                raise DriveError("Google Drive no está conectado. Pulsa «Conectar Google Drive».")
            r = self._http.post(self.cfg.google_token_url, data={
                "client_id": self.cfg.google_client_id, "client_secret": self.cfg.google_client_secret,
                "refresh_token": rt, "grant_type": "refresh_token"}, timeout=30)
            if r.status_code != 200:
                if "invalid_grant" in r.text:
                    raise DriveError("Google revocó el acceso. Vuelve a conectar Google Drive.")
                raise DriveError("No se pudo renovar el acceso a Google: " + r.text[:200])
            d = r.json()
            self._token, self._expires = d["access_token"], time.time() + int(d.get("expires_in", 3600)) - 60
            return self._token

    # ---------------- API ----------------
    def _req(self, method, url, retries=5, **kw):
        last = None
        for attempt in range(retries):
            h = dict(kw.pop("headers", {}) or {})
            h["Authorization"] = "Bearer " + self.token(force=attempt > 0 and last == 401)
            try:
                r = self._http.request(method, url, headers=h, timeout=kw.pop("timeout", 120), **kw)
            except requests.RequestException as e:
                last = str(e)
                time.sleep(min(2 ** attempt, 20))
                continue
            if r.status_code == 401:
                last = 401
                continue
            if r.status_code in (429, 500, 502, 503, 504) or (r.status_code == 403 and "rateLimit" in r.text):
                last = r.status_code
                time.sleep(min(2 ** attempt, 30))
                continue
            return r
        raise DriveError(f"Google Drive no responde ({last}).")

    @staticmethod
    def _q(s: str) -> str:
        return s.replace("\\", "\\\\").replace("'", "\\'")

    def ensure_path(self, parts: list[str], parent: str = "root") -> str:
        """Crea (o reutiliza) la cadena de carpetas y devuelve el id de la última."""
        for name in parts:
            key = (parent, name)
            with self._flock:
                if key in self._folders:
                    parent = self._folders[key]
                    continue
            q = f"name='{self._q(name)}' and '{parent}' in parents and mimeType='{FOLDER_MIME}' and trashed=false"
            r = self._req("GET", self.cfg.drive_api + "/files", params={"q": q, "fields": "files(id)", "pageSize": 1})
            if r.status_code != 200:
                raise DriveError("No se pudo consultar Drive: " + r.text[:200])
            found = r.json().get("files", [])
            if found:
                fid = found[0]["id"]
            else:
                r = self._req("POST", self.cfg.drive_api + "/files", params={"fields": "id"},
                              json={"name": name, "mimeType": FOLDER_MIME, "parents": [parent]})
                if r.status_code != 200:
                    raise DriveError("No se pudo crear la carpeta en Drive: " + r.text[:200])
                fid = r.json()["id"]
            with self._flock:
                self._folders[(parent, name)] = fid
            parent = fid
        return parent

    def _existing(self, name: str, parent: str, size: int) -> bool:
        q = f"name='{self._q(name)}' and '{parent}' in parents and trashed=false and mimeType!='{FOLDER_MIME}'"
        r = self._req("GET", self.cfg.drive_api + "/files", params={"q": q, "fields": "files(id,size)", "pageSize": 10})
        return r.status_code == 200 and any(int(f.get("size", -1)) == size for f in r.json().get("files", []))

    def upload_file(self, path: Path, parent: str, cancel: Cancel, on_bytes, name: str | None = None) -> str:
        """Sube un archivo. Devuelve 'subido' u 'omitido' (ya existía con el mismo tamaño)."""
        name = name or path.name
        size = path.stat().st_size
        if self._existing(name, parent, size):
            on_bytes(size)
            return "omitido"
        mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
        meta = {"name": name, "parents": [parent]}
        if size <= SMALL:
            cancel.check()
            boundary = "nd" + hashlib.md5(name.encode()).hexdigest()
            with open(path, "rb") as fh:
                body = (f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{json.dumps(meta)}\r\n"
                        f"--{boundary}\r\nContent-Type: {mime}\r\n\r\n").encode() + fh.read() + f"\r\n--{boundary}--".encode()
            r = self._req("POST", self.cfg.drive_upload, params={"uploadType": "multipart", "fields": "id"}, data=body,
                          headers={"Content-Type": f"multipart/related; boundary={boundary}"})
            if r.status_code not in (200, 201):
                raise DriveError(f"Drive rechazó «{name}»: {r.text[:200]}")
            on_bytes(size)
            return "subido"
        # reanudable
        r = self._req("POST", self.cfg.drive_upload, params={"uploadType": "resumable", "fields": "id"}, json=meta,
                      headers={"X-Upload-Content-Length": str(size), "X-Upload-Content-Type": mime})
        if r.status_code != 200 or not r.headers.get("Location"):
            raise DriveError(f"Drive no abrió la subida de «{name}»: {r.text[:200]}")
        session_url = r.headers["Location"]
        offset = 0
        fails = 0
        with open(path, "rb") as fh:
            while offset < size:
                cancel.check()
                fh.seek(offset)
                data = fh.read(min(CHUNK, size - offset))
                end = offset + len(data) - 1
                try:
                    r = self._http.put(session_url, data=data, timeout=300, headers={
                        "Authorization": "Bearer " + self.token(), "Content-Length": str(len(data)),
                        "Content-Range": f"bytes {offset}-{end}/{size}"})
                except requests.RequestException:
                    r = None
                if r is not None and r.status_code in (200, 201):
                    on_bytes(size - offset)
                    return "subido"
                if r is not None and r.status_code == 308:
                    rng = r.headers.get("Range", "")
                    new = int(rng.split("-")[-1]) + 1 if rng else 0
                    on_bytes(max(0, new - offset))
                    offset = new
                    fails = 0
                    continue
                fails += 1
                if fails > 6 or (r is not None and r.status_code in (400, 403, 404, 410)):
                    raise DriveError(f"Falló la subida de «{name}» ({r.status_code if r is not None else 'red'}).")
                time.sleep(min(2 ** fails, 30))
                # preguntar cuánto recibió Drive
                try:
                    q = self._http.put(session_url, timeout=60, headers={
                        "Authorization": "Bearer " + self.token(force=bool(r is not None and r.status_code == 401)),
                        "Content-Length": "0", "Content-Range": f"bytes */{size}"})
                    if q.status_code == 308:
                        rng = q.headers.get("Range", "")
                        offset = int(rng.split("-")[-1]) + 1 if rng else 0
                    elif q.status_code in (200, 201):
                        return "subido"
                except requests.RequestException:
                    pass
        return "subido"
