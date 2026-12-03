"""Detección de archivos comprimidos, prueba de contraseñas y extracción con 7-Zip."""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path

from .util import Cancel, Canceled, dir_size


class ArchiveError(Exception):
    pass


class NeedPassword(Exception):
    pass


def find_7z() -> str | None:
    for name in ("7zz", "7z", "7za", "7zr"):
        p = shutil.which(name)
        if p:
            return p
    return None


# ---- agrupación de volúmenes -------------------------------------------------
_PATTERNS = [
    # (regex del nombre, grupo para el "stem", es_primer_volumen(match)->bool, número de volumen)
    (re.compile(r"^(?P<stem>.+)\.part(?P<n>\d+)\.rar$", re.I), lambda m: int(m["n"])),
    (re.compile(r"^(?P<stem>.+\.(?:7z|zip|rar|tar|gz|bz2|xz))\.(?P<n>\d{3,})$", re.I), lambda m: int(m["n"])),
    (re.compile(r"^(?P<stem>.+)\.(?P<n>001)$", re.I), lambda m: int(m["n"])),
]
_SINGLE = re.compile(r"\.(zip|7z|rar|tar|tgz|tbz2|txz|gz|bz2|xz|cab|arj|lzh|z)$", re.I)
_OLD_RAR_PART = re.compile(r"^(?P<stem>.+)\.r(?P<n>\d{2})$", re.I)
_ZIP_PART = re.compile(r"^(?P<stem>.+)\.z(?P<n>\d{2})$", re.I)


@dataclass
class Archive:
    main: Path
    parts: list[Path]
    stem: str                       # nombre base sin extensión, para la carpeta de salida
    missing: list[str] = field(default_factory=list)


def _strip_ext(name: str) -> str:
    n = re.sub(r"\.(part\d+\.rar|rar|zip|7z|tar\.(gz|bz2|xz)|tgz|tbz2|txz|tar|gz|bz2|xz|001|\d{3})$", "", name, flags=re.I)
    n = re.sub(r"\.(7z|zip|rar|tar)$", "", n, flags=re.I)
    return n or name


def group_archives(files: list[Path]) -> tuple[list[Archive], list[Path]]:
    """Separa `files` en (archivos comprimidos con sus volúmenes, archivos sueltos)."""
    used: set[Path] = set()
    archives: list[Archive] = []
    by_name = {f.name.lower(): f for f in files}
    by_dir: dict[Path, list[Path]] = {}
    for f in files:
        by_dir.setdefault(f.parent, []).append(f)

    # 1) volúmenes numerados: .partN.rar, .7z.001, .001
    groups: dict[tuple[Path, str], dict[int, Path]] = {}
    for f in files:
        for rx, num in _PATTERNS:
            m = rx.match(f.name)
            if m:
                groups.setdefault((f.parent, m["stem"].lower()), {})[num(m)] = f
                break
    for (parent, stem), vols in groups.items():
        first = min(vols)
        nums = sorted(vols)
        expected = list(range(nums[0], nums[-1] + 1))
        missing = [str(n) for n in expected if n not in vols]
        if nums[0] not in (0, 1):
            missing.insert(0, "1")
        archives.append(Archive(vols[first], [vols[n] for n in nums], _strip_ext(vols[first].name), missing))
        used.update(vols.values())

    # 2) .rar + .r00 .r01 ; .zip + .z01 .z02
    for f in files:
        if f in used:
            continue
        low = f.name.lower()
        if low.endswith(".rar") or low.endswith(".zip"):
            stem = f.name[:-4]
            extra = []
            for g in by_dir[f.parent]:
                m = (_OLD_RAR_PART if low.endswith(".rar") else _ZIP_PART).match(g.name)
                if m and m["stem"].lower() == stem.lower():
                    extra.append(g)
            archives.append(Archive(f, [f] + sorted(extra), _strip_ext(f.name)))
            used.add(f)
            used.update(extra)

    # 3) archivos únicos
    for f in files:
        if f not in used and _SINGLE.search(f.name):
            archives.append(Archive(f, [f], _strip_ext(f.name)))
            used.add(f)

    # volúmenes huérfanos (.r00 sin .rar, etc.) → se quedan como sueltos pero avisan al subirse
    loose = [f for f in files if f not in used]
    archives.sort(key=lambda a: a.main.name.lower())
    return archives, loose


# ---- ejecución de 7-Zip ------------------------------------------------------
_PW_HINT = re.compile(r"wrong password\??|enter password|break signaled|cannot open encrypted archive|data error in encrypted|crc failed in encrypted", re.I)


def _run(args: list[str], cancel: Cancel | None = None, on_tick=None, timeout: float | None = None) -> tuple[int, str]:
    out = tempfile.TemporaryFile()
    proc = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT)
    start = time.time()
    try:
        while True:
            try:
                proc.wait(timeout=0.5)
                break
            except subprocess.TimeoutExpired:
                if cancel and cancel.is_set():
                    proc.kill()
                    proc.wait()
                    raise Canceled()
                if timeout and time.time() - start > timeout:
                    proc.kill()
                    proc.wait()
                    raise ArchiveError("7-Zip tardó demasiado.")
                if on_tick:
                    on_tick()
    finally:
        if proc.poll() is None:
            proc.kill()
    out.seek(0)
    text = out.read().decode("utf-8", "replace")
    out.close()
    return proc.returncode, text


@dataclass
class Entry:
    path: str
    size: int
    is_dir: bool
    encrypted: bool


def _parse_listing(text: str) -> list[Entry]:
    entries: list[Entry] = []
    _, _, body = text.partition("\n----------\n")
    for block in re.split(r"\n\s*\n", body):
        kv = {}
        for line in block.splitlines():
            k, sep, v = line.partition(" = ")
            if sep:
                kv[k.strip()] = v.strip()
        if "Path" in kv:
            entries.append(Entry(kv["Path"], int(kv.get("Size") or 0), kv.get("Folder") == "+" or kv.get("Attributes", "").startswith("D"), kv.get("Encrypted") == "+"))
    return entries


def _pw_args(password: str) -> list[str]:
    return [f"-p{password}"] if password else []


def probe(sevenzip: str, archive: Path, password: str, cancel: Cancel | None = None) -> list[Entry]:
    """Comprueba que `password` abre el archivo. Devuelve su listado.
    Lanza NeedPassword si falta/está mal la contraseña, ArchiveError si el archivo está dañado."""
    code, text = _run([sevenzip, "l", "-slt", "-y", *_pw_args(password), str(archive)], cancel, timeout=300)
    text = text.replace(str(archive), archive.name)       # la ruta no debe influir en el análisis
    if code != 0 and "----------" not in text:
        if _PW_HINT.search(text):
            raise NeedPassword()
        if re.search(r"(can not|cannot) open|is not archive|unsupported|unknown", text, re.I):
            raise ArchiveError("No se pudo abrir el archivo (¿dañado, incompleto o formato no soportado?).")
        raise ArchiveError("7-Zip no pudo leer el archivo: " + _last_line(text))
    entries = _parse_listing(text)
    if not entries and code != 0:
        raise ArchiveError("El archivo está vacío o dañado.")
    enc = [e for e in entries if e.encrypted and not e.is_dir]
    if enc:
        # Verifica la contraseña con el archivo cifrado más pequeño (rápido).
        smallest = min(enc, key=lambda e: e.size)
        code, text = _run([sevenzip, "t", "-y", *_pw_args(password), str(archive), smallest.path], cancel, timeout=1800)
        if code != 0:
            # El listado abrió bien y solo fallan las entradas cifradas: contraseña incorrecta.
            raise NeedPassword()
    return entries


def _last_line(text: str) -> str:
    lines = [l.strip() for l in text.strip().splitlines() if l.strip()]
    return (lines[-1] if lines else "sin detalles")[:200]


def extract(sevenzip: str, archive: Path, dest: Path, password: str, entries: list[Entry], max_bytes: int,
            cancel: Cancel, on_progress) -> list[str]:
    """Extrae en `dest`. `on_progress(done, total)`. Devuelve avisos (no fatales)."""
    total = sum(e.size for e in entries if not e.is_dir)
    if total > max_bytes:
        raise ArchiveError(f"El contenido descomprimido ({total / 1e9:.1f} GB) supera el límite configurado.")
    dest.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(dest).free
    if total * 1.05 > free:
        raise ArchiveError(f"No hay espacio en disco: se necesitan {total / 1e9:.1f} GB y quedan {free / 1e9:.1f} GB.")

    def tick():
        on_progress(dir_size(dest), total)

    code, text = _run([sevenzip, "x", "-y", "-aoa", f"-o{dest}", *_pw_args(password), str(archive)], cancel, on_tick=tick)
    text = text.replace(str(archive), archive.name)
    on_progress(dir_size(dest), total)
    warnings: list[str] = []
    if code == 1:
        warnings.append("7-Zip terminó con avisos: " + _last_line(text))
    elif code != 0:
        if _PW_HINT.search(text):
            raise NeedPassword()
        raise ArchiveError("Falló la descompresión: " + _last_line(text))
    sanitize(dest)
    # .tar.gz / .tgz → segunda pasada sobre el .tar resultante
    inner = [p for p in dest.iterdir()] if dest.exists() else []
    if len(inner) == 1 and inner[0].is_file() and inner[0].suffix.lower() == ".tar":
        tar = inner[0]
        code, text = _run([sevenzip, "x", "-y", "-aoa", f"-o{dest}", str(tar)], cancel)
        if code in (0, 1):
            tar.unlink()
            sanitize(dest)
    return warnings


def sanitize(root: Path) -> int:
    """Elimina enlaces simbólicos y cualquier cosa que apunte fuera de `root`."""
    removed = 0
    root_real = os.path.realpath(root)
    for base, dirs, files in os.walk(root, followlinks=False):
        for name in list(dirs) + files:
            p = os.path.join(base, name)
            if os.path.islink(p):
                os.unlink(p)
                removed += 1
                if name in dirs:
                    dirs.remove(name)
            elif not os.path.realpath(p).startswith(root_real + os.sep):
                shutil.rmtree(p, ignore_errors=True) if os.path.isdir(p) else os.unlink(p)
                removed += 1
    return removed
