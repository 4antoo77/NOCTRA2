"""API HTTP de NubeDrive."""
from __future__ import annotations

import hmac
import shutil
import time
from pathlib import Path

import shutil as _sh
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel, Field

from . import resolvers as rs
from .config import Settings
from .gdrive import Drive, DriveError
from .jobs import JobManager
from .store import Store
from .util import safe_name, unique_path


class NewJob(BaseModel):
    links: str = Field(..., max_length=20000)
    folder: str = Field("NubeDrive", max_length=300)
    password: str = Field("", max_length=500)
    remember: bool = True
    extract: bool = True
    keep_originals: bool = False


class PasswordIn(BaseModel):
    password: str = Field(..., min_length=1, max_length=500)
    remember: bool = True


class SavedPassword(BaseModel):
    password: str = Field(..., min_length=1, max_length=500)
    label: str = Field("", max_length=120)
    host: str = Field("", max_length=120)


def create_app(cfg: Settings | None = None) -> FastAPI:
    cfg = cfg or Settings.from_env()
    store = Store(cfg.data_dir)
    drive = Drive(cfg, store)
    jobs = JobManager(cfg, store, drive)
    app = FastAPI(title="NubeDrive", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.cfg, app.state.store, app.state.drive, app.state.jobs = cfg, store, drive, jobs

    if cfg.allowed_origins:
        app.add_middleware(CORSMiddleware, allow_origins=cfg.allowed_origins, allow_methods=["GET", "POST", "DELETE"],
                           allow_headers=["X-Api-Key", "Content-Type"], max_age=3600)

    def auth(x_api_key: str = Header("")):
        if not hmac.compare_digest(x_api_key.encode(), cfg.api_key.encode()):
            time.sleep(0.4)  # frena la fuerza bruta
            raise HTTPException(401, "Clave de acceso incorrecta.")

    # ---------------- página y salud ----------------
    def find_page() -> Path | None:
        here = Path(__file__).resolve().parent.parent
        for c in (cfg.page_path, here / "static" / "index.html", here.parent / "drive" / "index.html"):
            if c and Path(c).is_file():
                return Path(c)
        return None

    @app.get("/", include_in_schema=False)
    def page():
        p = find_page()
        return FileResponse(p, media_type="text/html") if p else HTMLResponse("NubeDrive: motor activo.")

    @app.get("/api/health")
    def health():
        return {"ok": True}

    # ---------------- estado ----------------
    @app.get("/api/status", dependencies=[Depends(auth)])
    def status():
        du = shutil.disk_usage(cfg.data_dir)
        return {
            "ok": True, "drive": drive.status(),
            "tools": {"7zip": bool(jobs.sevenzip), "megatools": bool(shutil.which("megatools"))},
            "disk_free": du.free, "disk_total": du.total,
            "passwords": len(store.list_passwords()),
        }

    # ---------------- Google OAuth ----------------
    @app.post("/api/google/auth-url", dependencies=[Depends(auth)])
    def auth_url():
        try:
            return {"url": drive.auth_url()}
        except DriveError as e:
            raise HTTPException(400, str(e))

    @app.get("/api/google/callback", include_in_schema=False)
    def callback(code: str = Query(""), state: str = Query(""), error: str = Query("")):
        def msg(title, body, ok):
            color = "#52d29a" if ok else "#ff626d"
            return HTMLResponse(f"<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
                                f"<body style='font:16px system-ui;background:#0b0d12;color:#f4f3f8;display:grid;place-items:center;min-height:100vh;margin:0'>"
                                f"<div style='max-width:440px;padding:28px;text-align:center'><h2 style='color:{color}'>{title}</h2><p>{body}</p>"
                                f"<p style='color:#a09eaa'>Ya puedes cerrar esta pestaña y volver a NubeDrive.</p></div>")
        if error:
            return msg("Autorización cancelada", "Google no concedió el acceso.", False)
        if not drive.check_state(state):
            return msg("Enlace caducado", "Vuelve a pulsar «Conectar Google Drive» desde NubeDrive.", False)
        try:
            email = drive.exchange_code(code)
        except DriveError as e:
            return msg("No se pudo conectar", str(e).replace("<", "&lt;"), False)
        return msg("Google Drive conectado", (email or "Cuenta conectada").replace("<", "&lt;"), True)

    @app.post("/api/google/disconnect", dependencies=[Depends(auth)])
    def disconnect():
        drive.disconnect()
        return {"ok": True}

    # ---------------- trabajos ----------------
    @app.get("/api/jobs", dependencies=[Depends(auth)])
    def list_jobs():
        return {"jobs": jobs.list()}

    @app.post("/api/jobs", dependencies=[Depends(auth)])
    def new_job(body: NewJob):
        links = rs.parse_links(body.links)
        if not links:
            raise HTTPException(400, "Pega al menos un enlace http(s).")
        if len(links) > 200:
            raise HTTPException(400, "Máximo 200 enlaces por trabajo.")
        for u in links:
            try:
                rs.assert_public(u, cfg.allow_private_hosts)
            except rs.LinkError as e:
                raise HTTPException(400, f"{u[:80]}: {e}")
        if not drive.status()["connected"]:
            raise HTTPException(409, "Primero conecta Google Drive.")
        return jobs.create(links, body.folder.strip() or "NubeDrive", body.password, body.remember, body.extract, body.keep_originals)

    @app.post("/api/jobs/upload", dependencies=[Depends(auth)])
    def upload_job(files: list[UploadFile] = File(...), folder: str = Form("NubeDrive"), password: str = Form(""),
                   remember: bool = Form(True), extract: bool = Form(True), keep_originals: bool = Form(False)):
        """Archivos que el usuario ya descargó en su PC (p. ej. MediaFire con protección anti-bots)."""
        if not drive.status()["connected"]:
            raise HTTPException(409, "Primero conecta Google Drive.")
        if not files or len(files) > 200:
            raise HTTPException(400, "Elige entre 1 y 200 archivos.")
        names = [f.filename or "archivo" for f in files]
        title = names[0] + (f"  (+{len(names) - 1} más)" if len(names) > 1 else "")
        job, dl = jobs.create_local(title, folder.strip() or "NubeDrive", password, remember, extract, keep_originals)
        try:
            for f in files:
                target = unique_path(dl, safe_name(f.filename or "archivo"))
                with open(target, "wb") as out:
                    _sh.copyfileobj(f.file, out, 1 << 20)
        except OSError as e:
            jobs.delete(job["id"])
            raise HTTPException(507, f"No se pudo guardar el archivo (¿disco lleno?): {e}")
        jobs.start(job["id"])
        return jobs.get(job["id"])

    def _job_or_404(jid: str):
        j = jobs.get(jid)
        if not j:
            raise HTTPException(404, "Trabajo no encontrado.")
        return j

    @app.get("/api/jobs/{jid}", dependencies=[Depends(auth)])
    def get_job(jid: str):
        return _job_or_404(jid)

    @app.post("/api/jobs/{jid}/password", dependencies=[Depends(auth)])
    def job_password(jid: str, body: PasswordIn):
        _job_or_404(jid)
        if not jobs.provide_password(jid, body.password, body.remember):
            raise HTTPException(409, "Este trabajo no está esperando una contraseña.")
        return {"ok": True}

    @app.post("/api/jobs/{jid}/cancel", dependencies=[Depends(auth)])
    def cancel_job(jid: str):
        _job_or_404(jid)
        jobs.cancel(jid)
        return {"ok": True}

    @app.post("/api/jobs/{jid}/retry", dependencies=[Depends(auth)])
    def retry_job(jid: str):
        _job_or_404(jid)
        if not jobs.retry(jid):
            raise HTTPException(409, "El trabajo sigue en curso.")
        return {"ok": True}

    @app.delete("/api/jobs/{jid}", dependencies=[Depends(auth)])
    def delete_job(jid: str):
        _job_or_404(jid)
        jobs.delete(jid)
        return {"ok": True}

    # ---------------- contraseñas recordadas ----------------
    @app.get("/api/passwords", dependencies=[Depends(auth)])
    def passwords():
        return {"passwords": store.list_passwords()}

    @app.post("/api/passwords", dependencies=[Depends(auth)])
    def add_password(body: SavedPassword):
        return {"id": store.add_password(body.password, body.label, body.host.lower().strip(), body.label)}

    @app.get("/api/passwords/{pid}", dependencies=[Depends(auth)])
    def reveal(pid: str):
        pw = store.reveal_password(pid)
        if pw is None:
            raise HTTPException(404, "No existe.")
        return {"password": pw}

    @app.delete("/api/passwords/{pid}", dependencies=[Depends(auth)])
    def del_password(pid: str):
        if not store.delete_password(pid):
            raise HTTPException(404, "No existe.")
        return {"ok": True}

    return app
