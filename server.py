#!/usr/bin/env python3
"""Bank investment dashboard — local server (mọi ngân hàng niêm yết trên Wealbee).

Đọc WEALBEE_API_KEY từ .env, gọi Wealbee Data API (https://data.wealbee.com/v1),
cache kết quả vào data/cache_<MÃ>.json và phục vụ dashboard ở http://127.0.0.1:8765.
Key không bao giờ được gửi xuống trình duyệt.

Chạy:  python3 server.py                  # mở server
       python3 server.py --inspect [MÃ]   # tải dữ liệu và in cấu trúc trường (không in key)
"""
import datetime as dt
import json
import re
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
DATA_DIR = os.path.join(ROOT, "data")
BANKS_CACHE = os.path.join(DATA_DIR, "banks.json")
BASE = "https://data.wealbee.com/v1"
DEFAULT_TICKER = "MBB"
TICKER_RE = re.compile(r"^[A-Z0-9]{3,10}$")
PORT = int(os.environ.get("PORT", "8765"))
TTL_SECONDS = 6 * 3600
_lock = threading.Lock()


def load_env():
    env = {}
    path = os.path.join(ROOT, ".env")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def api_key():
    return load_env().get("WEALBEE_API_KEY") or os.environ.get("WEALBEE_API_KEY", "")


class ApiError(Exception):
    def __init__(self, status, body):
        super().__init__(f"HTTP {status}")
        self.status = status
        try:
            j = json.loads(body)
            self.code = j.get("code") or j.get("title")
            self.detail = j.get("detail")
        except Exception:
            self.code, self.detail = None, body[:200]

    def as_dict(self):
        return {"status": self.status, "code": self.code, "detail": self.detail}


def call(path, params, key):
    q = urllib.parse.urlencode({k: v for k, v in (params or {}).items() if v is not None},
                               quote_via=urllib.parse.quote)
    url = f"{BASE}{path}" + (f"?{q}" if q else "")
    for attempt in range(5):
        req = urllib.request.Request(url, headers={
            "Authorization": f"Bearer {key}",
            "Accept": "application/json",
            "User-Agent": "mbb-dashboard/1.0",
        })
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                remaining = r.headers.get("X-RateLimit-Remaining")
                reset = r.headers.get("X-RateLimit-Reset")
                body = json.loads(r.read().decode("utf-8"))
                # Giữ khoảng đệm: còn ≤1 lượt thì chờ tới lúc hồi lượt.
                if remaining is not None and reset is not None and int(remaining) <= 1:
                    time.sleep(min(int(reset) + 1, 65))
                return body
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", errors="replace")
            if e.code in (429, 503) and attempt < 4:
                wait = int(e.headers.get("Retry-After") or 5)
                time.sleep(min(wait + 1, 65))
                continue
            raise ApiError(e.code, body)
    raise ApiError(429, '{"code":"rate_limited"}')


def call_all(path, params, key, max_pages=20):
    """Gọi hết các trang {data, next_cursor}. Trả list nếu là danh sách, nếu không trả body."""
    rows, cursor = [], None
    for _ in range(max_pages):
        p = dict(params or {})
        if cursor:
            p["cursor"] = cursor
        res = call(path, p, key)
        data = res.get("data") if isinstance(res, dict) else res
        if not isinstance(data, list):
            return res
        rows.extend(data)
        cursor = res.get("next_cursor")
        if not cursor:
            break
    return rows


def cache_path(ticker):
    return os.path.join(DATA_DIR, f"cache_{ticker}.json")


def datasets(T):
    today = dt.date.today()
    since_px = "2019-01-01"
    one_year = (today - dt.timedelta(days=380)).isoformat()
    two_years = (today - dt.timedelta(days=730)).isoformat()
    # name: (path, params, paginate)
    return {
        "me": ("/me", None, False),
        "company": (f"/companies/{T}", None, False),
        "prices": (f"/market/prices/{T}", {"since": since_px, "limit": 500}, True),
        "vnindex": ("/market/indices/VNINDEX/history", {"since": since_px, "limit": 500}, True),
        "statements": ("/statements", {"ticker": T, "view": "full", "limit": 100}, True),
        "foreign_flows": ("/market/foreign-flows", {"ticker": T, "since": one_year, "limit": 500}, True),
        "dividends": ("/market/dividends", {"ticker": T, "limit": 100}, True),
        "shareholders": ("/market/shareholders", {"ticker": T}, True),
        "insider_trades": ("/market/insider-trades", {"ticker": T, "since": two_years, "limit": 100}, True),
        "holdings": ("/holdings", {"ticker": T}, True),
        "news": ("/news", {"ticker": T, "limit": 50}, True),
    }


def fetch_all(ticker, key):
    out = {"ticker": ticker, "fetched_at": dt.datetime.now().astimezone().isoformat(), "datasets": {}}
    for name, (path, params, paginate) in datasets(ticker).items():
        try:
            data = call_all(path, params, key) if paginate else call(path, params, key)
            out["datasets"][name] = {"ok": True, "data": data}
        except ApiError as e:
            out["datasets"][name] = {"ok": False, "error": e.as_dict()}
            if e.status == 401:  # key sai: dừng sớm, tránh bị chặn IP vì dò khoá
                break
        except Exception as e:  # mạng, timeout…
            out["datasets"][name] = {"ok": False, "error": {"status": None, "code": "network", "detail": str(e)[:200]}}
    return out


def get_data(ticker, force=False):
    path = cache_path(ticker)
    with _lock:
        if not force and os.path.exists(path):
            age = time.time() - os.path.getmtime(path)
            if age < TTL_SECONDS:
                with open(path, encoding="utf-8") as f:
                    return json.load(f)
        key = api_key()
        if not key:
            return {"ticker": ticker, "no_key": True, "datasets": {}}
        data = fetch_all(ticker, key)
        ok = any(v.get("ok") for v in data["datasets"].values())
        if ok:
            os.makedirs(DATA_DIR, exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False)
        return data


def get_banks(force=False):
    """Danh sách ngân hàng thương mại Wealbee theo dõi (cache 24 giờ)."""
    with _lock:
        if not force and os.path.exists(BANKS_CACHE) and time.time() - os.path.getmtime(BANKS_CACHE) < 86400:
            with open(BANKS_CACHE, encoding="utf-8") as f:
                return json.load(f)
        key = api_key()
        if not key:
            return []
        rows = call_all("/companies", {"industry_type": "bank", "limit": 500}, key)
        banks = sorted(({"ticker": r["ticker"], "name": r.get("short_name") or r.get("name"), "exchange": r.get("exchange"),
                         "coverage": r.get("coverage")} for r in rows
                        if r.get("institution_type") == "commercial_bank"), key=lambda b: b["ticker"])
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(BANKS_CACHE, "w", encoding="utf-8") as f:
            json.dump(banks, f, ensure_ascii=False)
        return banks


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=STATIC, **kw)

    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    def _json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(u.query or "")
        if u.path == "/api/banks":
            try:
                return self._json(get_banks())
            except ApiError as e:
                return self._json({"error": e.as_dict()}, 502)
        if u.path == "/api/data":
            t = (qs.get("t", [DEFAULT_TICKER])[0] or DEFAULT_TICKER).upper()
            if not TICKER_RE.match(t):
                return self._json({"error": "invalid_ticker"}, 400)
            try:
                banks = get_banks()
            except ApiError:
                banks = []
            if banks and t not in {b["ticker"] for b in banks}:
                return self._json({"error": "not_a_bank", "ticker": t}, 400)
            return self._json(get_data(t, force=qs.get("refresh") == ["1"]))
        if u.path == "/api/status":
            return self._json({"has_key": bool(api_key())})
        return super().do_GET()


def inspect(ticker):
    """In cấu trúc trường của từng bộ dữ liệu (để kiểm mapping), không in key."""
    data = get_data(ticker, force=True)
    if data.get("no_key"):
        print("Chưa có WEALBEE_API_KEY trong .env")
        return

    def shape(v, depth=0):
        if isinstance(v, dict):
            if depth >= 2:
                return "{…}"
            return {k: shape(x, depth + 1) for k, x in list(v.items())[:60]}
        if isinstance(v, list):
            return [shape(v[0], depth + 1)] if v else []
        return type(v).__name__ + (f"={v!r}"[:40] if not isinstance(v, str) or len(v) < 30 else "")

    for name, ds in data["datasets"].items():
        if not ds.get("ok"):
            print(f"\n## {name}: LỖI {ds['error']}")
            continue
        d = ds["data"]
        n = len(d) if isinstance(d, list) else "obj"
        print(f"\n## {name}: {n} dòng")
        sample = d[-1] if isinstance(d, list) and d else d
        print(json.dumps(shape(sample), ensure_ascii=False, indent=1)[:3000])


if __name__ == "__main__":
    if "--inspect" in sys.argv:
        args = [a for a in sys.argv[1:] if not a.startswith("--")]
        inspect((args[0] if args else DEFAULT_TICKER).upper())
        sys.exit(0)
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Bank dashboard: http://127.0.0.1:{PORT}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
