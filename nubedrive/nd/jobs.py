"""Cola de trabajos: descarga → descompresión (con contraseñas) → subida a Google Drive."""
from __future__ import annotations

import copy
import os
import queue
import shutil
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import archive as arch
from . import resolvers as rs
from .config import Settings
from .gdrive import Drive, DriveError
from .store import Store
from .util import Cancel, Canceled, safe_name

ACTIVE = {"receiving", "queued", "resolving", "downloading", "extracting", "uploading"}
FINAL = {"done", "error", "canceled"}


class Paused(Exception):
    """El trabajo espera una contraseña del usuario."""


class JobManager:
    def __init__(self, cfg: Settings, store: Store, drive: Drive):
        self.cfg, self.store, self.drive = cfg, store, drive
        self.sevenzip = arch.find_7z()
        self.jobs: dict[str, dict] = {}
        self.cancels: dict[str, Cancel] = {}
        self.lock = threading.RLock()
        self.q: queue.Queue[str] = queue.Queue()
        self._last_save: dict[str, float] = {}
        cfg.work_dir.mkdir(parents=True, exist_ok=True)
        for j in store.load_jobs():
            if j["status"] in ACTIVE:
                j["status"], j["message"] = "error", "Interrumpido porque el motor se reinició. Pulsa «Reintentar»."
            self.jobs[j["id"]] = j
        self.threads = [threading.Thread(target=self._loop, daemon=True, name=f"job-{i}") for i in range(cfg.workers)]
        for t in self.threads:
            t.start()

    # ------------------------------------------------------------ API pública
    def create(self, links: list[str], folder: str, password: str, remember: bool, extract: bool, keep_originals: bool,
               queue_now: bool = True) -> dict:
        jid = uuid.uuid4().hex[:10]
        job = {
            "id": jid, "created": time.time(), "updated": time.time(), "status": "queued" if queue_now else "receiving",
            "message": "En cola" if queue_now else "Recibiendo archivos…", "title": "", "links": links, "folder": folder, "extract": extract, "keep_originals": keep_originals,
            "remember": remember, "passwords_enc": [self.store.vault.encrypt(password)] if password else [],
            "done_urls": [], "files": [], "archives": [], "needs_password_for": None,
            "progress": {"stage": "", "label": "", "done": 0, "total": 0, "speed": 0}, "result": {},
        }
        with self.lock:
            self.jobs[jid] = job
            self.cancels[jid] = Cancel()
        self._persist(job, force=True)
        if queue_now:
            self.q.put(jid)
        return self.view(job)

    def create_local(self, title: str, folder: str, password: str, remember: bool, extract: bool, keep_originals: bool) -> tuple[dict, Path]:
        """Crea un trabajo para archivos subidos desde el navegador. Se encola con start() cuando ya están guardados."""
        job = self.create([], folder, password, remember, extract, keep_originals, queue_now=False)
        with self.lock:
            self.jobs[job["id"]]["title"] = title
        dl = self.cfg.work_dir / job["id"] / "descargas"
        dl.mkdir(parents=True, exist_ok=True)
        return job, dl

    def start(self, jid: str):
        with self.lock:
            j = self.jobs.get(jid)
            if not j:
                return
            self._set(j, "queued", "En cola")
        self.q.put(jid)

    def view(self, job: dict) -> dict:
        with self.lock:
            v = copy.deepcopy({k: v for k, v in job.items() if k != "passwords_enc"})
        v["has_job_passwords"] = bool(job.get("passwords_enc"))
        return v

    def list(self) -> list[dict]:
        with self.lock:
            jobs = sorted(self.jobs.values(), key=lambda j: j["created"], reverse=True)
            return [self.view(j) for j in jobs]

    def get(self, jid: str) -> dict | None:
        with self.lock:
            j = self.jobs.get(jid)
            return self.view(j) if j else None

    def cancel(self, jid: str) -> bool:
        with self.lock:
            j = self.jobs.get(jid)
            if not j:
                return False
            c = self.cancels.get(jid)
            if c:
                c.set()
            if j["status"] in ("needs_password", "queued", "receiving"):
                self._set(j, "canceled", "Cancelado")
        return True

    def retry(self, jid: str) -> bool:
        with self.lock:
            j = self.jobs.get(jid)
            if not j or j["status"] in ACTIVE:
                return False
            self.cancels[jid] = Cancel()
            j["needs_password_for"] = None
            self._set(j, "queued", "En cola")
        self.q.put(jid)
        return True

    def delete(self, jid: str) -> bool:
        with self.lock:
            j = self.jobs.get(jid)
            if not j:
                return False
            c = self.cancels.get(jid)
            if c:
                c.set()
            running = j["status"] in ACTIVE
        if running:
            for _ in range(40):
                time.sleep(0.25)
                with self.lock:
                    if self.jobs[jid]["status"] not in ACTIVE:
                        break
        with self.lock:
            self.jobs.pop(jid, None)
            self.cancels.pop(jid, None)
        self.store.delete_job(jid)
        shutil.rmtree(self.cfg.work_dir / jid, ignore_errors=True)
        return True

    def provide_password(self, jid: str, password: str, remember: bool) -> bool:
        with self.lock:
            j = self.jobs.get(jid)
            if not j or j["status"] != "needs_password":
                return False
            j["passwords_enc"].append(self.store.vault.encrypt(password))
            j["remember"] = j["remember"] or remember
            self.cancels[jid] = Cancel()
            self._set(j, "queued", "En cola")
        self.q.put(jid)
        return True

    # ------------------------------------------------------------ internos
    def _persist(self, job: dict, force=False):
        now = time.time()
        if force or now - self._last_save.get(job["id"], 0) > 3:
            self._last_save[job["id"]] = now
            with self.lock:
                snap = copy.deepcopy(job)
            self.store.save_job(snap)

    def _set(self, job: dict, status: str, message: str = ""):
        with self.lock:
            job["status"], job["message"], job["updated"] = status, message, time.time()
        self._persist(job, force=True)

    def _progress(self, job: dict, stage: str, label: str, done: int, total: int, speed: float = 0):
        with self.lock:
            job["progress"] = {"stage": stage, "label": label, "done": done, "total": total, "speed": speed}
            job["updated"] = time.time()
        self._persist(job)

    def _loop(self):
        while True:
            jid = self.q.get()
            with self.lock:
                job = self.jobs.get(jid)
                cancel = self.cancels.get(jid)
            if not job or job["status"] != "queued" or not cancel:
                continue
            try:
                self._run(job, cancel)
            except Paused:
                pass
            except Canceled:
                self._set(job, "canceled", "Cancelado")
            except (rs.LinkError, arch.ArchiveError, DriveError) as e:
                self._set(job, "error", str(e))
            except Exception as e:  # noqa: BLE001
                self._set(job, "error", f"Error inesperado: {type(e).__name__}: {e}")

    # ------------------------------------------------------------ pipeline
    def _run(self, job: dict, cancel: Cancel):
        wd = self.cfg.work_dir / job["id"]
        dl, out = wd / "descargas", wd / "extraido"
        dl.mkdir(parents=True, exist_ok=True)
        if job["done_urls"] and not any(dl.rglob("*")):
            # los archivos locales ya no existen (p. ej. reintento de un trabajo terminado): empezar de cero
            with self.lock:
                job["done_urls"], job["files"], job["archives"] = [], [], []
        self._download(job, dl, cancel)
        plan = self._extract(job, dl, out, cancel)
        self._upload(job, plan, cancel)
        with self.lock:
            job["passwords_enc"] = []
            job["progress"] = {"stage": "", "label": "", "done": 0, "total": 0, "speed": 0}
        shutil.rmtree(wd, ignore_errors=True)
        self._set(job, "done", "Completado")

    # ---- 1. descarga
    def _download(self, job, dl: Path, cancel: Cancel):
        session = rs.new_session()
        pending = [u for u in job["links"] if u not in job["done_urls"]]
        if not pending:
            return
        self._set(job, "downloading", "Descargando…")
        state = {"done": 0, "t0": time.time(), "last": (time.time(), 0), "speed": 0.0}

        def on_bytes(n: int):
            state["done"] += n
            now = time.time()
            t, b = state["last"]
            if now - t >= 1:
                state["speed"] = (state["done"] - b) / (now - t)
                state["last"] = (now, state["done"])
            self._progress(job, "download", state["label"], state["done"], state.get("total", 0), state["speed"])

        state["label"] = ""
        for idx, url in enumerate(pending, 1):
            cancel.check()
            kind = rs.classify(url)
            state["label"] = f"{idx}/{len(pending)} · {rs.host_of(url)}"
            if kind == "mega":
                tmp = dl.parent / f"mega-{idx}"
                new = rs.download_mega(url, tmp, cancel, on_bytes)
                paths = []
                for f in new:
                    target = rs.unique_path(dl / f.relative_to(tmp).parent, f.name)
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.move(str(f), str(target))
                    paths.append(target)
                shutil.rmtree(tmp, ignore_errors=True)
            else:
                self._progress(job, "resolve", state["label"], 0, 0)
                items = rs.resolve(session, url, self.cfg.allow_private_hosts)
                state["total"] = sum(i.size or 0 for i in items)
                paths = []
                for it in items:
                    state["label"] = f"{idx}/{len(pending)} · {it.name or rs.host_of(it.url)}"
                    paths.append(rs.download_direct(session, it, dl, cancel, on_bytes, self.cfg.allow_private_hosts))
            with self.lock:
                job["done_urls"].append(url)
                job["files"] += [str(p.relative_to(dl.parent)) for p in paths]
            self._persist(job, force=True)

    # ---- 2. descompresión
    def _extract(self, job, dl: Path, out: Path, cancel: Cancel) -> list[tuple[Path, list[str]]]:
        """Devuelve [(archivo_local, [carpetas en Drive])] con todo lo que hay que subir."""
        files = sorted(p for p in dl.rglob("*") if p.is_file() and not p.name.endswith(".part"))
        if not files:
            raise rs.LinkError("No se descargó ningún archivo.")

        def rel_parts(p: Path, base: Path) -> list[str]:
            return [safe_name(x, "carpeta") for x in p.relative_to(base).parent.parts]

        archives, loose = arch.group_archives(files) if job["extract"] else ([], files)
        plan: list[tuple[Path, list[str]]] = []
        originals = [p for a in archives for p in a.parts] if job["keep_originals"] else []
        for p in loose + originals:
            plan.append((p, rel_parts(p, dl)))
        if not archives:
            return plan
        if not self.sevenzip:
            raise arch.ArchiveError("El motor no tiene 7-Zip instalado.")
        for a in archives:
            if a.missing:
                raise arch.ArchiveError(f"Faltan partes de «{a.stem}»: {', '.join(a.missing)}. Añade los enlaces que faltan y pulsa Reintentar.")
        self._set(job, "extracting", "Descomprimiendo…")
        host = rs.host_of(job["links"][0]) if job["links"] else ""
        known = {r["name"]: r for r in job["archives"]}
        for a in archives:
            cancel.check()
            rec = known.get(a.main.name)
            if not rec:
                rec = {"name": a.main.name, "status": "pending", "message": ""}
                job["archives"].append(rec)
            dest = out / safe_name(a.stem, "contenido")
            if not (rec["status"] == "done" and dest.exists()):
                self._progress(job, "extract", a.main.name, 0, 0)
                entries, pw = self._open_archive(job, a, host, cancel)
                shutil.rmtree(dest, ignore_errors=True)
                warnings = arch.extract(
                    self.sevenzip, a.main, dest, pw, entries, self.cfg.max_extract_gb * 10**9, cancel,
                    lambda d, t, n=a.main.name: self._progress(job, "extract", n, d, t))
                rec["status"], rec["message"] = "done", "; ".join(warnings)
                self._persist(job, force=True)
            top = list(dest.iterdir())
            prefix = [] if len(top) == 1 and top[0].is_dir() else [safe_name(a.stem, "contenido")]
            for p in sorted(x for x in dest.rglob("*") if x.is_file() and not x.is_symlink()):
                plan.append((p, prefix + rel_parts(p, dest)))
        return plan

    def _open_archive(self, job, a: arch.Archive, host: str, cancel: Cancel) -> tuple[list, str]:
        """Prueba contraseñas (ninguna → del trabajo → recordadas). Pausa el trabajo si ninguna sirve."""
        mine = [self.store.vault.decrypt(t) for t in job["passwords_enc"]]
        candidates: list[tuple[str, str]] = [("", "none")]
        candidates += [(p, "job") for p in reversed(mine) if p]
        seen = {""} | {p for p in mine if p}
        for p in self.store.candidate_passwords(host, a.stem):
            if p not in seen:
                seen.add(p)
                candidates.append((p, "saved"))
        for pw, origin in candidates:
            cancel.check()
            try:
                entries = arch.probe(self.sevenzip, a.main, pw, cancel)
            except arch.NeedPassword:
                continue
            if pw:
                if origin == "job" and job["remember"]:
                    self.store.add_password(pw, label=a.stem, host=host, hint=a.stem)
                self.store.touch_password(pw)
            return entries, pw
        with self.lock:
            job["needs_password_for"] = a.main.name
        self._set(job, "needs_password", f"«{a.main.name}» necesita contraseña")
        raise Paused()

    # ---- 3. subida
    def _upload(self, job, plan: list[tuple[Path, list[str]]], cancel: Cancel):
        if not self.drive.status()["connected"]:
            raise DriveError("Google Drive no está conectado. Conéctalo y pulsa «Reintentar».")
        if not plan:
            raise rs.LinkError("No hay archivos para subir.")
        self._set(job, "uploading", "Subiendo a Google Drive…")
        base_parts = [safe_name(p, "carpeta") for p in (job["folder"] or "NubeDrive").replace("\\", "/").split("/") if p.strip()]
        base = self.drive.ensure_path(base_parts)
        folder_ids: dict[tuple, str] = {(): base}
        tasks: list[tuple[Path, str]] = []
        for p, parts in plan:
            key = tuple(parts)
            if key not in folder_ids:
                folder_ids[key] = self.drive.ensure_path(parts, base)
            tasks.append((p, folder_ids[key]))
        total = sum(p.stat().st_size for p, _ in tasks)
        state = {"done": 0, "files": 0, "skipped": 0, "last": (time.time(), 0), "speed": 0.0}
        lock = threading.Lock()

        def on_bytes(n: int):
            with lock:
                state["done"] += n
                now = time.time()
                t, b = state["last"]
                if now - t >= 1:
                    state["speed"] = (state["done"] - b) / (now - t)
                    state["last"] = (now, state["done"])
                self._progress(job, "upload", f"{state['files']}/{len(tasks)} archivos", state["done"], total, state["speed"])

        def one(t):
            p, pid = t
            res = self.drive.upload_file(p, pid, cancel, on_bytes, name=safe_name(p.name))
            with lock:
                state["files"] += 1
                state["skipped"] += res == "omitido"

        with ThreadPoolExecutor(max_workers=self.cfg.upload_threads) as pool:
            futures = [pool.submit(one, t) for t in tasks]
            try:
                for f in futures:
                    f.result()
            except BaseException:
                cancel.set()
                for f in futures:
                    f.cancel()
                raise
        with self.lock:
            job["result"] = {"files": len(tasks), "bytes": total, "skipped": state["skipped"],
                             "folder": "/".join(base_parts)}
