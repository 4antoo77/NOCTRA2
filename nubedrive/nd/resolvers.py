"""Resuelve enlaces (MediaFire, Mega, directos) y descarga archivos con reanudación."""
from __future__ import annotations

import base64
import html
import ipaddress
import re
import socket
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import unquote, urljoin, urlparse

import requests

from .util import Cancel, Canceled, dir_size, safe_name, unique_path

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
MAX_REDIRECTS = 8


class LinkError(Exception):
    """Error comprensible para el usuario."""


@dataclass
class Item:
    url: str
    name: str | None = None
    size: int | None = None
    subdir: str = ""            # subcarpeta relativa (carpetas de MediaFire)
    headers: dict = field(default_factory=dict)


def classify(url: str) -> str:
    host = (urlparse(url).hostname or "").lower()
    if host.endswith("mediafire.com"):
        # Los enlaces de descarga ya resueltos (download123.mediafire.com) son directos.
        return "direct" if host.startswith("download") else "mediafire"
    if host in ("mega.nz", "mega.co.nz", "mega.io", "www.mega.nz", "www.mega.io"):
        return "mega"
    return "direct"


def host_of(url: str) -> str:
    h = (urlparse(url).hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def parse_links(text: str) -> list[str]:
    """Extrae enlaces http(s) de un texto (uno por línea o mezclados), sin duplicados."""
    seen, out = set(), []
    for m in re.finditer(r"https?://[^\s<>\"']+", text or ""):
        u = m.group(0).rstrip(".,;)")
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out


# ---------------------------------------------------------------- seguridad (SSRF)
def assert_public(url: str, allow_private: bool = False) -> None:
    p = urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise LinkError("Solo se admiten enlaces http(s).")
    if allow_private:
        return
    try:
        infos = socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise LinkError(f"No se pudo resolver el sitio «{p.hostname}».")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global:
            raise LinkError("El enlace apunta a una dirección interna; no está permitido.")


def _get(session: requests.Session, url: str, allow_private: bool, headers=None, stream=False, timeout=30):
    """GET que valida cada salto de redirección."""
    for _ in range(MAX_REDIRECTS + 1):
        assert_public(url, allow_private)
        r = session.get(url, headers=headers, stream=stream, timeout=timeout, allow_redirects=False)
        if r.is_redirect or r.status_code in (301, 302, 303, 307, 308):
            loc = r.headers.get("Location")
            r.close()
            if not loc:
                raise LinkError("Redirección inválida.")
            url = urljoin(url, loc)
            continue
        r.final_url = url  # type: ignore[attr-defined]
        return r
    raise LinkError("Demasiadas redirecciones.")


def new_session() -> requests.Session:
    s = requests.Session()
    s.headers.update({"User-Agent": UA, "Accept-Language": "en-US,en;q=0.8"})
    return s


# ---------------------------------------------------------------- MediaFire
_MF_BUTTON = re.compile(r'<a[^>]+id="downloadButton"[^>]*>', re.I)
_MF_ARIA = re.compile(r'<a[^>]+aria-label="Download file"[^>]*>', re.I)
_MF_ANY = re.compile(r'https?:(?:\\?/){2}download[0-9a-z-]*\.mediafire\.com(?:\\?/)[^"\'\s<>\\]+(?:\\/[^"\'\s<>\\]+)*', re.I)
_MF_SCRAMBLED = re.compile(r'data-scrambled-url="([^"]+)"', re.I)


def parse_mediafire_page(page: str) -> str | None:
    """Devuelve la URL directa a partir del HTML de una página de MediaFire."""
    for rx in (_MF_BUTTON, _MF_ARIA):
        m = rx.search(page)
        if not m:
            continue
        tag = m.group(0)
        scr = re.search(r'data-scrambled-url="([^"]+)"', tag)
        if scr:
            try:
                return base64.b64decode(scr.group(1)).decode()
            except Exception:
                pass
        href = re.search(r'href="([^"]+)"', tag)
        if href and href.group(1).startswith("http") and "javascript" not in href.group(1):
            return html.unescape(href.group(1))
    m = _MF_SCRAMBLED.search(page)          # atributo suelto en cualquier etiqueta
    if m:
        try:
            u = base64.b64decode(m.group(1)).decode()
            if u.startswith("http"):
                return u
        except Exception:
            pass
    m = _MF_ANY.search(page)
    return html.unescape(m.group(0)).replace("\\/", "/") if m else None


def diagnose_mediafire(status: int, page: str) -> str:
    """Mensaje claro cuando la página no trae el botón de descarga."""
    low = page.lower()
    title = (re.search(r"<title[^>]*>(.*?)</title>", page, re.I | re.S) or [None, ""])[1].strip()[:90]
    known = [
        (("invalid or deleted", "file has been deleted", "no longer available", "has been removed", "key you provided"), "MediaFire dice que el archivo fue eliminado o la clave del enlace no es válida."),
        (("violation", "terms of service", "blocked"), "MediaFire bloqueó este archivo (infracción de normas)."),
        (("captcha", "are you human", "verify you are", "cf-challenge", "just a moment", "attention required"), "MediaFire pidió comprobar que eres humano (captcha). Abre el enlace en el navegador, descarga ahí y súbelo por otro medio."),
        (("dkey", "downloadpassword", "password-protected"), "El enlace de MediaFire tiene contraseña de descarga (no soportado)."),
    ]
    for keys, msg in known:
        if any(k in low for k in keys):
            return msg
    return f"No se encontró el botón de descarga de MediaFire (HTTP {status}, título: «{title or 'sin título'}», {len(page)} bytes)."


def _mf_name_from_url(url: str) -> str | None:
    parts = [p for p in urlparse(url).path.split("/") if p]
    # /file/<key>/<nombre>/file  ó  /view/<key>/<nombre>
    if len(parts) >= 3 and parts[0] in ("file", "view", "download", "file_premium"):
        return unquote(parts[2])
    return None


def resolve_mediafire(session, url, allow_private=False) -> list[Item]:
    path = urlparse(url).path
    if path.startswith("/folder/") or path.startswith("/?"):
        return _mediafire_folder(session, url, allow_private)
    r = _get(session, url, allow_private)
    ctype = r.headers.get("Content-Type", "")
    if r.status_code == 404:
        raise LinkError("MediaFire dice que el archivo no existe o fue eliminado.")
    if "text/html" not in ctype:
        r.close()
        return [Item(url=getattr(r, "final_url", url), name=_mf_name_from_url(url))]
    page = r.text
    r.close()
    direct = parse_mediafire_page(page)
    if not direct:
        raise LinkError(diagnose_mediafire(r.status_code, page))
    return [Item(url=direct, name=_mf_name_from_url(url), headers={"Referer": url})]


def _mediafire_folder(session, url, allow_private, depth=0, key=None, prefix="") -> list[Item]:
    key = key or (re.search(r"/folder/([A-Za-z0-9]+)", url) or [None, None])[1]
    if not key:
        raise LinkError("No se reconoce la carpeta de MediaFire.")
    items: list[Item] = []
    base = "https://www.mediafire.com/api/1.5/folder/get_content.php"
    for kind in ("files", "folders"):
        chunk = 1
        while chunk < 20:
            r = _get(session, f"{base}?folder_key={key}&content_type={kind}&chunk={chunk}&chunk_size=100&response_format=json", allow_private)
            try:
                data = r.json()["response"]["folder_content"]
            except Exception:
                raise LinkError("MediaFire no devolvió el contenido de la carpeta.")
            finally:
                r.close()
            if kind == "files":
                for f in data.get("files", []):
                    link = (f.get("links") or {}).get("normal_download")
                    if link:
                        items.append(Item(url=link, name=f.get("filename"), size=int(f.get("size") or 0) or None, subdir=prefix))
            elif depth < 4:
                for d in data.get("folders", []):
                    items += _mediafire_folder(session, url, allow_private, depth + 1, d.get("folderkey"), f"{prefix}{safe_name(d.get('name',''), 'carpeta')}/")
            if str(data.get("more_chunks", "no")) != "yes":
                break
            chunk += 1
    if len(items) > 500:
        raise LinkError("La carpeta de MediaFire tiene más de 500 archivos.")
    return items


def resolve(session, url: str, allow_private=False) -> list[Item]:
    kind = classify(url)
    if kind == "mediafire":
        return resolve_mediafire(session, url, allow_private)
    assert_public(url, allow_private)
    return [Item(url=url)]


# ---------------------------------------------------------------- descarga directa
def _filename_from_headers(r, url: str, fallback: str | None) -> str:
    cd = r.headers.get("Content-Disposition", "")
    m = re.search(r"filename\*\s*=\s*[\w-]+''([^;]+)", cd, re.I)
    if m:
        return safe_name(unquote(m.group(1)))
    m = re.search(r'filename\s*=\s*"?([^";]+)"?', cd, re.I)
    if m:
        raw = m.group(1)
        try:
            raw = raw.encode("latin-1").decode("utf-8")  # cabeceras mal codificadas
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
        return safe_name(raw)
    if fallback:
        return safe_name(fallback)
    return safe_name(unquote(urlparse(getattr(r, "final_url", url)).path.rsplit("/", 1)[-1]), "descarga")


def download_direct(session, item: Item, dest_dir: Path, cancel: Cancel, on_bytes, allow_private=False, retries=4) -> Path:
    """Descarga `item` en dest_dir/subdir. `on_bytes(n)` informa bytes nuevos. Reanuda si el servidor lo permite."""
    target_dir = dest_dir / item.subdir if item.subdir else dest_dir
    target_dir.mkdir(parents=True, exist_ok=True)
    part = None
    last_err = "error desconocido"
    for attempt in range(retries):
        cancel.check()
        try:
            headers = dict(item.headers)
            have = part.stat().st_size if part and part.exists() else 0
            if have:
                headers["Range"] = f"bytes={have}-"
            r = _get(session, item.url, allow_private, headers=headers, stream=True, timeout=(15, 60))
            with r:
                if r.status_code in (403, 404, 410):
                    raise LinkError(f"El servidor respondió {r.status_code}: enlace caído, caducado o protegido.")
                if r.status_code == 416 and part and part.exists():
                    break  # ya estaba completo
                if r.status_code >= 400:
                    raise IOError(f"HTTP {r.status_code}")
                if "text/html" in r.headers.get("Content-Type", "") and not item.name and not r.headers.get("Content-Disposition"):
                    raise LinkError("El enlace devuelve una página web, no un archivo. Usa el enlace directo o la página de MediaFire/Mega.")
                if part is None:
                    name = _filename_from_headers(r, item.url, item.name)
                    final = unique_path(target_dir, name)
                    part = final.with_name(final.name + ".part")
                    if part.exists():
                        part.unlink()
                    have = 0
                resumed = r.status_code == 206 and have > 0
                if have and not resumed:
                    have = 0  # el servidor ignoró Range: empezar de nuevo
                with open(part, "ab" if resumed else "wb") as fh:
                    for chunk in r.iter_content(1 << 20):
                        cancel.check()
                        if chunk:
                            fh.write(chunk)
                            on_bytes(len(chunk))
                total = r.headers.get("Content-Length")
                if total and not resumed and part.stat().st_size != int(total) and not r.headers.get("Content-Encoding"):
                    raise IOError("descarga incompleta")
            break
        except (LinkError, Canceled):
            raise
        except (requests.RequestException, IOError) as e:
            last_err = str(e)
            time.sleep(min(2 ** attempt, 15))
    else:
        raise LinkError(f"La descarga falló tras {retries} intentos ({last_err}).")
    assert part is not None
    final = part.with_name(part.name[: -len(".part")])
    if final.exists():
        final = unique_path(target_dir, final.name)
    part.rename(final)
    return final


# ---------------------------------------------------------------- Mega (megatools)
def download_mega(url: str, dest_dir: Path, cancel: Cancel, on_progress, binary="megatools") -> list[Path]:
    dest_dir.mkdir(parents=True, exist_ok=True)
    before = {p for p in dest_dir.rglob("*") if p.is_file()}
    try:
        proc = subprocess.Popen(
            [binary, "dl", "--no-progress", "--path", str(dest_dir), url],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        )
    except FileNotFoundError:
        raise LinkError("El motor no tiene instalado «megatools» (necesario para Mega).")
    last = 0
    try:
        while proc.poll() is None:
            if cancel.is_set():
                proc.kill()
                proc.wait()
                raise Canceled()
            size = dir_size(dest_dir)
            if size != last:
                on_progress(size - last)
                last = size
            time.sleep(0.7)
    finally:
        if proc.poll() is None:
            proc.kill()
    out = proc.stdout.read() if proc.stdout else ""
    size = dir_size(dest_dir)
    if size > last:
        on_progress(size - last)
    if proc.returncode != 0:
        low = out.lower()
        if "quota" in low or "bandwidth" in low or "509" in low:
            raise LinkError("Mega bloqueó la descarga por límite de transferencia. Espera unas horas o usa otra IP/cuenta.")
        if "not found" in low or "enoent" in low or "removed" in low or "violat" in low:
            raise LinkError("Mega dice que el archivo no existe o fue eliminado.")
        if "key" in low and ("invalid" in low or "wrong" in low or "bad" in low):
            raise LinkError("El enlace de Mega está incompleto (falta la clave después de #).")
        raise LinkError("Mega falló: " + (out.strip().splitlines() or ["sin detalles"])[-1][:200])
    # Quita temporales y devuelve solo archivos nuevos
    new = [p for p in dest_dir.rglob("*") if p.is_file() and p not in before and ".megatmp" not in p.name]
    if not new:
        raise LinkError("Mega no descargó ningún archivo.")
    return new
