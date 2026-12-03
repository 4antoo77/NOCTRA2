import base64
import functools
import http.server
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from nd import archive as A
from nd import resolvers as R
from nd.app import create_app
from nd.config import Settings
from nd.store import Store
from nd.util import Cancel, safe_name
from tests.fake_google import FakeGoogle

SEVENZ = A.find_7z()
needs7z = pytest.mark.skipif(not SEVENZ, reason="7-Zip no instalado")


@pytest.fixture()
def fixtures(tmp_path):
    src = tmp_path / "src"
    (src / "sub").mkdir(parents=True)
    (src / "a.txt").write_text("hola")
    (src / "sub" / "b.bin").write_bytes(os.urandom(300_000))
    (src / "sub" / "big.bin").write_bytes(os.urandom(6_000_000))   # fuerza subida reanudable
    srv = tmp_path / "srv"
    srv.mkdir()
    sz = lambda *a: subprocess.run([SEVENZ, "a", "-bso0", *a], cwd=src, check=True)
    sz("-tzip", "-pclave1", "-mem=AES256", str(srv / "secreto.zip"), ".")
    sz("-tzip", str(srv / "libre.zip"), ".")
    sz("-t7z", "-v2m", str(srv / "multi.7z"), ".")
    (srv / "nota.txt").write_text("suelto")
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(srv))
    handler.log_message = lambda *a, **k: None
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}", src
    httpd.shutdown()


@pytest.fixture()
def env(tmp_path):
    g = FakeGoogle()
    cfg = Settings(data_dir=tmp_path / "data", api_key="k", public_url="http://engine", google_client_id="id",
                   google_client_secret="sec", allow_private_hosts=True, workers=2,
                   google_token_url=g.base + "/token", drive_api=g.base + "/drive", drive_upload=g.base + "/upload")
    cfg.data_dir.mkdir()
    app = create_app(cfg)
    app.state.store.set_secret("google_refresh", "rt")
    app.state.store.set_secret("google_email", "t@example.com")
    c = TestClient(app, headers={"X-Api-Key": "k"})
    yield c, g, app
    g.close()


def wait(c, jid, want, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        j = c.get(f"/api/jobs/{jid}").json()
        if j["status"] in want:
            return j
        time.sleep(0.3)
    raise AssertionError(f"timeout: {j}")


# ------------------------------------------------------------------ unitarias
def test_safe_name():
    assert safe_name("../../etc/passwd") == "passwd"
    assert safe_name("a:b*c?.zip") == "a_b_c_.zip"
    assert safe_name("") == "archivo"
    assert len(safe_name("x" * 400 + ".rar").encode()) <= 200


def test_classify_and_links():
    assert R.classify("https://www.mediafire.com/file/abc/x.zip/file") == "mediafire"
    assert R.classify("https://download1234.mediafire.com/xx/x.zip") == "direct"
    assert R.classify("https://mega.nz/file/AAA#BBB") == "mega"
    assert R.classify("https://example.com/a.zip") == "direct"
    assert R.parse_links("mira https://a.com/x.zip, y\nhttps://b.com/y.rar") == ["https://a.com/x.zip", "https://b.com/y.rar"]


def test_mediafire_parse():
    real = base64.b64encode(b"https://download99.mediafire.com/abc/file.zip").decode()
    page = f'<a class="input popsok" aria-label="Download file" href="https://www.mediafire.com/x" id="downloadButton" data-scrambled-url="{real}">'
    assert R.parse_mediafire_page(page) == "https://download99.mediafire.com/abc/file.zip"
    page2 = '<a id="downloadButton" href="https://download1.mediafire.com/q/f.rar">Download</a>'
    assert R.parse_mediafire_page(page2) == "https://download1.mediafire.com/q/f.rar"
    assert R.parse_mediafire_page("<html>nada</html>") is None
    esc = '<script>var u="https:\\/\\/download88.mediafire.com\\/k\\/abc\\/Archivo.rar";</script>'
    assert R.parse_mediafire_page(esc) == "https://download88.mediafire.com/k/abc/Archivo.rar"
    assert "eliminado" in R.diagnose_mediafire(200, "<title>x</title> Invalid or Deleted File")
    assert "captcha" in R.diagnose_mediafire(403, "<title>Just a moment...</title>")
    assert "HTTP 200" in R.diagnose_mediafire(200, "<title>Algo raro</title>")
    assert R._mf_name_from_url("https://www.mediafire.com/file/k3y/Mi%20Juego.rar/file") == "Mi Juego.rar"


def test_ssrf_guard():
    for u in ("http://127.0.0.1/x", "http://169.254.169.254/latest", "http://10.0.0.5/a", "http://[::1]/a", "ftp://x.com/a"):
        with pytest.raises(R.LinkError):
            R.assert_public(u)


def test_password_store(tmp_path):
    s = Store(tmp_path)
    a = s.add_password("uno", "juego A", "mediafire.com", "juego a")
    assert s.add_password("uno") == a                      # sin duplicados
    s.add_password("dos", "otro", "mega.nz", "otro")
    assert s.reveal_password(a) == "uno"
    assert s.candidate_passwords("mega.nz", "otro")[0] == "dos"
    assert s.candidate_passwords("mediafire.com", "Juego A v2")[0] == "uno"
    assert "uno" not in open(tmp_path / "nubedrive.sqlite3", "rb").read().decode("latin-1")  # cifrado en disco
    assert s.delete_password(a) and not s.delete_password(a)


def test_group_archives(tmp_path):
    names = ["g.part1.rar", "g.part2.rar", "g.part3.rar", "x.7z.001", "x.7z.002", "o.rar", "o.r00", "o.r01",
             "z.zip", "z.z01", "solo.zip", "nota.txt", "h.part1.rar", "h.part3.rar"]
    files = [tmp_path / n for n in names]
    arcs, loose = A.group_archives(files)
    by = {a.main.name: a for a in arcs}
    assert [p.name for p in by["g.part1.rar"].parts] == ["g.part1.rar", "g.part2.rar", "g.part3.rar"]
    assert by["g.part1.rar"].stem == "g"
    assert len(by["x.7z.001"].parts) == 2 and len(by["o.rar"].parts) == 3 and len(by["z.zip"].parts) == 2
    assert by["h.part1.rar"].missing == ["2"]
    assert [p.name for p in loose] == ["nota.txt"]


@needs7z
def test_probe_passwords(fixtures, tmp_path):
    base, _ = fixtures
    srv = tmp_path / "srv"
    c = Cancel()
    with pytest.raises(A.NeedPassword):
        A.probe(SEVENZ, srv / "secreto.zip", "", c)
    with pytest.raises(A.NeedPassword):
        A.probe(SEVENZ, srv / "secreto.zip", "mala", c)
    assert len(A.probe(SEVENZ, srv / "secreto.zip", "clave1", c)) >= 3
    assert A.probe(SEVENZ, srv / "libre.zip", "", c)


# ------------------------------------------------------------------ API
def test_auth_required(env):
    c, _, _ = env
    assert c.get("/api/health").status_code == 200
    assert TestClient(c.app).get("/api/jobs").status_code == 401
    assert TestClient(c.app, headers={"X-Api-Key": "x"}).get("/api/jobs").status_code == 401
    st = c.get("/api/status").json()
    assert st["drive"]["connected"] and st["drive"]["email"] == "t@example.com"


def test_ssrf_rejected_by_api(env):
    c, _, app = env
    app.state.cfg.allow_private_hosts = False
    r = c.post("/api/jobs", json={"links": "http://169.254.169.254/latest/meta-data"})
    assert r.status_code == 400


def test_oauth_state(env):
    c, _, app = env
    url = c.post("/api/google/auth-url").json()["url"]
    assert "access_type=offline" in url and "drive.file" in url and "client_secret" not in url
    assert c.get("/api/google/callback?code=x&state=malo").status_code == 200   # página de error, no excepción
    assert "caducado" in c.get("/api/google/callback?code=x&state=malo").text


@needs7z
def test_full_flow_password_prompt_and_memory(env, fixtures):
    c, g, app = env
    base, src = fixtures
    r = c.post("/api/jobs", json={"links": f"{base}/secreto.zip", "folder": "Pruebas/Juegos"})
    assert r.status_code == 200, r.text
    jid = r.json()["id"]
    j = wait(c, jid, {"needs_password", "error", "done"})
    assert j["status"] == "needs_password" and j["needs_password_for"] == "secreto.zip"
    assert c.get("/api/passwords").json()["passwords"] == []

    assert c.post(f"/api/jobs/{jid}/password", json={"password": "mala"}).status_code == 200
    assert wait(c, jid, {"needs_password", "error", "done"})["status"] == "needs_password"

    assert c.post(f"/api/jobs/{jid}/password", json={"password": "clave1", "remember": True}).status_code == 200
    j = wait(c, jid, {"error", "done"})
    assert j["status"] == "done", j
    tree = g.tree()
    assert tree["Pruebas/Juegos/secreto/a.txt"] == b"hola"
    assert tree["Pruebas/Juegos/secreto/sub/b.bin"] == (src / "sub" / "b.bin").read_bytes()
    assert tree["Pruebas/Juegos/secreto/sub/big.bin"] == (src / "sub" / "big.bin").read_bytes()   # subida reanudable
    assert not (app.state.cfg.work_dir / jid).exists()                                    # limpieza

    saved = c.get("/api/passwords").json()["passwords"]
    assert len(saved) == 1 and saved[0]["label"] == "secreto" and "password" not in saved[0]
    assert c.get(f"/api/passwords/{saved[0]['id']}").json()["password"] == "clave1"
    assert "mala" not in str(saved)

    # segundo trabajo: la contraseña se recuerda y no se pide nada
    g.files.clear()
    r = c.post("/api/jobs", json={"links": f"{base}/secreto.zip", "folder": "Otra"})
    j = wait(c, r.json()["id"], {"needs_password", "error", "done"})
    assert j["status"] == "done", j
    assert g.tree()["Otra/secreto/a.txt"] == b"hola"


@needs7z
def test_initial_password_and_multivolume_and_loose(env, fixtures):
    c, g, _ = env
    base, src = fixtures
    links = "\n".join(f"{base}/{n}" for n in ("multi.7z.001", "multi.7z.002", "multi.7z.003", "multi.7z.004", "nota.txt")
                      if (Path(fixtures[1]).parent / "srv" / n).exists())
    j = wait(c, c.post("/api/jobs", json={"links": links, "folder": "M"}).json()["id"], {"error", "done", "needs_password"})
    assert j["status"] == "done", j
    t = g.tree()
    assert t["M/multi/a.txt"] == b"hola" and t["M/nota.txt"] == b"suelto" and "M/multi/sub/big.bin" in t

    g.files.clear()
    j = wait(c, c.post("/api/jobs", json={"links": f"{base}/secreto.zip", "password": "clave1", "remember": False}).json()["id"], {"error", "done", "needs_password"})
    assert j["status"] == "done"
    assert c.get("/api/passwords").json()["passwords"] == []      # remember=False → no se guarda


@needs7z
def test_missing_part_and_dead_link(env, fixtures):
    c, g, _ = env
    base, _ = fixtures
    j = wait(c, c.post("/api/jobs", json={"links": f"{base}/multi.7z.001\n{base}/multi.7z.003\n{base}/multi.7z.004"}).json()["id"], {"error", "done"})
    assert j["status"] == "error" and "Faltan partes" in j["message"] and "2" in j["message"]
    j = wait(c, c.post("/api/jobs", json={"links": f"{base}/no-existe.zip"}).json()["id"], {"error", "done"})
    assert j["status"] == "error" and "404" in j["message"]


@needs7z
def test_cancel_retry_delete_and_skip_existing(env, fixtures):
    c, g, _ = env
    base, _ = fixtures
    jid = c.post("/api/jobs", json={"links": f"{base}/libre.zip", "folder": "R"}).json()["id"]
    assert wait(c, jid, {"error", "done"})["status"] == "done"
    n = len(g.files)
    assert c.post(f"/api/jobs/{jid}/retry").status_code == 200
    j = wait(c, jid, {"error", "done"}, 30)
    assert j["status"] == "done" and len(g.files) == n            # no duplica lo ya subido
    assert j["result"]["skipped"] >= 3
    assert c.delete(f"/api/jobs/{jid}").status_code == 200
    assert c.get(f"/api/jobs/{jid}").status_code == 404


def test_requires_drive_connected(env):
    c, _, app = env
    app.state.store.set_secret("google_refresh", None)
    assert c.post("/api/jobs", json={"links": "https://example.com/a.zip"}).status_code == 409


@needs7z
def test_upload_from_browser_with_password(env, fixtures, tmp_path):
    c, g, _ = env
    srv = tmp_path / "srv"
    with open(srv / "secreto.zip", "rb") as a, open(srv / "nota.txt", "rb") as b:
        r = c.post("/api/jobs/upload", files=[("files", ("secreto.zip", a)), ("files", ("nota.txt", b))],
                   data={"folder": "Subidos", "password": "", "remember": "true"})
    assert r.status_code == 200, r.text
    jid = r.json()["id"]
    assert r.json()["title"].startswith("secreto.zip")
    assert wait(c, jid, {"needs_password", "error", "done"})["status"] == "needs_password"
    c.post(f"/api/jobs/{jid}/password", json={"password": "clave1"})
    j = wait(c, jid, {"error", "done"})
    assert j["status"] == "done", j
    t = g.tree()
    assert t["Subidos/nota.txt"] == b"suelto" and t["Subidos/secreto/a.txt"] == b"hola"


def test_upload_requires_drive(env):
    c, _, app = env
    app.state.store.set_secret("google_refresh", None)
    r = c.post("/api/jobs/upload", files=[("files", ("a.txt", b"x"))])
    assert r.status_code == 409
