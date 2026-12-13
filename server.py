"""
server.py
Web server Python terintegrasi untuk Peta Klaster Provinsi Lampung.
Melayani file statis web dan endpoint API `/api/cluster` yang menjalankan
algoritma K-Means dari `python/kmeans_lampung.py`.
"""

from __future__ import annotations

import json
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT_DIR = Path(__file__).resolve().parent
PYTHON_DIR = ROOT_DIR / "python"
if str(PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(PYTHON_DIR))

from kmeans_lampung import cluster_csv_payload  # noqa: E402


class LampungClusterHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def _send_json(self, status_code: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/cluster":
            try:
                qs = parse_qs(parsed.query)
                k = int(qs.get("k", ["3"])[0])
                period = qs.get("period", ["all"])[0]
                scale = qs.get("scale", ["zscore"])[0]
                init_method = qs.get("init", ["kmeans++"])[0]
                seed = int(qs.get("seed", ["42"])[0])
                features_raw = qs.get("features", [""])[0]
                features = [f for f in features_raw.split(",") if f] if features_raw else None

                csv_text = (ROOT_DIR / "data" / "lampung_climate.csv").read_text(encoding="utf-8")
                result = cluster_csv_payload(
                    csv_text,
                    k=k,
                    period_filter=period,
                    feature_cols=features,
                    scale_mode=scale,
                    init_method=init_method,
                    seed=seed,
                )
                self._send_json(200, result)
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/cluster":
            self._send_json(404, {"error": "Endpoint tidak ditemukan."})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(length).decode("utf-8")
            body = json.loads(raw_body) if raw_body else {}

            csv_text = body.get("csvText")
            if not csv_text:
                csv_text = (ROOT_DIR / "data" / "lampung_climate.csv").read_text(encoding="utf-8")

            result = cluster_csv_payload(
                csv_text,
                k=int(body.get("k", 3)),
                period_filter=str(body.get("periodFilter", "all")),
                feature_cols=body.get("features") or None,
                scale_mode=str(body.get("scaleMode", "zscore")),
                init_method=str(body.get("initMethod", "kmeans++")),
                seed=int(body.get("seed", 42)),
            )
            self._send_json(200, result)
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})


def run_server(host: str = "0.0.0.0", port: int = 8765) -> None:
    server = ThreadingHTTPServer((host, port), LampungClusterHandler)
    print(f"Server Python K-Means Lampung berjalan di http://{host}:{port}")
    server.serve_forever()


if __name__ == "__main__":
    port_env = int(os.environ.get("PORT", "8765"))
    run_server(port=port_env)
