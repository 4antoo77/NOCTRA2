"""Servidor falso que imita lo mínimo de OAuth + Drive v3 para probar el motor sin Google."""
import json
import re
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse


class FakeGoogle:
    def __init__(self):
        self.files: dict[str, dict] = {}
        self.sessions: dict[str, dict] = {}
        self.lock = threading.Lock()
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _send(self, code, obj=None, headers=None):
                body = json.dumps(obj or {}).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                for k, v in (headers or {}).items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(body)

            def _body(self):
                return self.rfile.read(int(self.headers.get("Content-Length") or 0))

            def do_POST(self):
                u = urlparse(self.path)
                q = parse_qs(u.query)
                body = self._body()
                if u.path == "/token":
                    return self._send(200, {"access_token": "tok", "expires_in": 3600})
                if u.path == "/drive/files":
                    meta = json.loads(body)
                    fid = uuid.uuid4().hex
                    with outer.lock:
                        outer.files[fid] = {"id": fid, "name": meta["name"], "parents": meta.get("parents", []),
                                            "mimeType": meta.get("mimeType", ""), "data": b""}
                    return self._send(200, {"id": fid})
                if u.path == "/upload" and q.get("uploadType") == ["multipart"]:
                    boundary = re.search(r"boundary=(\S+)", self.headers["Content-Type"]).group(1).encode()
                    parts = [p for p in body.split(b"--" + boundary) if b"\r\n\r\n" in p]
                    meta = json.loads(parts[0].split(b"\r\n\r\n", 1)[1].strip())
                    data = parts[1].split(b"\r\n\r\n", 1)[1]
                    data = data[:-2] if data.endswith(b"\r\n") else data
                    fid = uuid.uuid4().hex
                    with outer.lock:
                        outer.files[fid] = {"id": fid, "name": meta["name"], "parents": meta["parents"], "mimeType": "", "data": data}
                    return self._send(200, {"id": fid})
                if u.path == "/upload" and q.get("uploadType") == ["resumable"]:
                    meta = json.loads(body)
                    sid = uuid.uuid4().hex
                    outer.sessions[sid] = {"meta": meta, "data": b""}
                    host = self.headers["Host"]
                    return self._send(200, {}, {"Location": f"http://{host}/session/{sid}"})
                self._send(404)

            def do_PUT(self):
                u = urlparse(self.path)
                body = self._body()
                sid = u.path.rsplit("/", 1)[-1]
                s = outer.sessions.get(sid)
                if not s:
                    return self._send(404)
                m = re.match(r"bytes (\d+)-(\d+)/(\d+)", self.headers.get("Content-Range", ""))
                if not m:
                    return self._send(308, {}, {"Range": f"bytes=0-{len(s['data'])-1}"} if s["data"] else {})
                start, end, total = map(int, m.groups())
                assert start == len(s["data"]), "desfase en la subida"
                s["data"] += body
                if end + 1 >= total:
                    fid = uuid.uuid4().hex
                    with outer.lock:
                        outer.files[fid] = {"id": fid, "name": s["meta"]["name"], "parents": s["meta"]["parents"], "mimeType": "", "data": s["data"]}
                    return self._send(200, {"id": fid})
                self._send(308, {}, {"Range": f"bytes=0-{end}"})

            def do_GET(self):
                u = urlparse(self.path)
                if u.path == "/drive/files":
                    q = parse_qs(u.query)["q"][0]
                    name = re.search(r"name='((?:[^'\\]|\\.)*)'", q).group(1).replace("\\'", "'").replace("\\\\", "\\")
                    parent = re.search(r"'([^']+)' in parents", q).group(1)
                    folder = "mimeType='application/vnd.google-apps.folder'" in q
                    with outer.lock:
                        res = [{"id": f["id"], "size": str(len(f["data"]))} for f in outer.files.values()
                               if f["name"] == name and parent in f["parents"]
                               and (f["mimeType"] == "application/vnd.google-apps.folder") == folder]
                    return self._send(200, {"files": res})
                self._send(404)

        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    @property
    def base(self):
        return f"http://127.0.0.1:{self.port}"

    def tree(self) -> dict[str, bytes]:
        """{ruta/completa: contenido} reconstruida desde el árbol de carpetas."""
        by_id = self.files

        def path(f):
            parents = f["parents"]
            if not parents or parents[0] == "root":
                return f["name"]
            return path(by_id[parents[0]]) + "/" + f["name"]

        return {path(f): f["data"] for f in by_id.values() if f["mimeType"] != "application/vnd.google-apps.folder"}

    def close(self):
        self.srv.shutdown()
