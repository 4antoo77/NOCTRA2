from __future__ import annotations

import os
import re
import threading
from pathlib import Path


class Canceled(Exception):
    pass


class Cancel:
    """Bandera de cancelación compartida entre hilos."""

    def __init__(self):
        self._ev = threading.Event()

    def set(self):
        self._ev.set()

    def is_set(self) -> bool:
        return self._ev.is_set()

    def check(self):
        if self._ev.is_set():
            raise Canceled()


_BAD = re.compile(r'[\x00-\x1f<>:"\\|?*]')


def safe_name(name: str, fallback: str = "archivo") -> str:
    """Nombre de archivo seguro (sin rutas, sin caracteres de control, longitud acotada)."""
    name = (name or "").replace("\\", "/").split("/")[-1].strip().strip(".")
    name = _BAD.sub("_", name).strip()
    if not name:
        name = fallback
    raw = name.encode("utf-8")
    if len(raw) > 200:
        stem, dot, ext = name.rpartition(".")
        ext = ("." + ext) if dot and len(ext) <= 12 else ""
        name = name[: 150 - len(ext)] + ext
    return name


def unique_path(directory: Path, name: str) -> Path:
    p = directory / name
    if not p.exists():
        return p
    stem, dot, ext = name.rpartition(".")
    if not dot:
        stem, ext = name, ""
    else:
        ext = "." + ext
    i = 2
    while (directory / f"{stem} ({i}){ext}").exists():
        i += 1
    return directory / f"{stem} ({i}){ext}"


def dir_size(path: Path) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += os.lstat(os.path.join(root, f)).st_size
            except OSError:
                pass
    return total


def human(n: float) -> str:
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024 or unit == "TB":
            return f"{n:.0f} {unit}" if unit == "B" else f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} TB"
