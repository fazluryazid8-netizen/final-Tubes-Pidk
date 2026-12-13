"""
api/cluster.py
Vercel Python Serverless Function untuk menjalankan K-Means Clustering
di backend Python saat web di-deploy ke Vercel.
"""

from __future__ import annotations

import json
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT_DIR = Path(__file__).resolve().parent.parent
PYTHON_DIR = ROOT_DIR / "python"
if str(PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(PYTHON_DIR))

from kmeans_lampung import cluster_csv_payload  # noqa: E402


class handler(BaseHTTPRequestHandler):
    def _send_json(self, status_code: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        try:
            qs = parse_qs(urlparse(self.path).query)
            features_raw = qs.get("features", [""])[0]
            features = [f for f in features_raw.split(",") if f] if features_raw else None
            csv_text = (ROOT_DIR / "data" / "lampung_climate.csv").read_text(encoding="utf-8")
            result = cluster_csv_payload(
                csv_text,
                k=int(qs.get("k", ["3"])[0]),
                period_filter=qs.get("period", ["all"])[0],
                feature_cols=features,
                scale_mode=qs.get("scale", ["zscore"])[0],
                init_method=qs.get("init", ["kmeans++"])[0],
                seed=int(qs.get("seed", ["42"])[0]),
            )
            self._send_json(200, result)
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})

    def do_POST(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(length).decode("utf-8")
            body = json.loads(raw_body) if raw_body else {}
            csv_text = body.get("csvText") or (ROOT_DIR / "data" / "lampung_climate.csv").read_text(
                encoding="utf-8"
            )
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
