"""Shared plumbing for the direct feeds: snapshots, status, one HTTP helper, credentials.

No AI is involved anywhere in here. Nothing in this file logs a header, a token or a response
body, and every error a caller sees is a short sentence the owner can act on.
"""
import errno
import fcntl
import json
import os
import re
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import home as _home
from integrations import accounts

ROOT = Path(__file__).resolve().parents[2]              # the program
HOME = _home.resolve()                                   # your data (bin/home.py)
STATE = HOME / "state"
CONFIG_DIR = Path(os.environ.get("QUARTERDECK_SECRETS_DIR") or Path.home() / ".config" / "quarterdeck")
ENV_NAME = "integrations.env"
AGENT_SOURCE_KEY = "AGENT_SOURCE_TOKEN"                    # the token of an agent source (bin/agentsources.py), stored as AGENT_SOURCE_TOKEN@<source id>
EXTRA_KEYS = ("anthropic_api_key",)                      # kept in the same store though no service asks for it (bin/billing.py); moved with the rest
TIMEOUT = 15
MAX_ITEMS = 12
SLEEP = time.sleep
SECRET_PARAM = re.compile(r"token|secret|key|password|auth", re.I)

DEFAULT_CONFIG = {
    "sources": {
        "ga4": {"enabled": False, "minutes": 60},
        "gmail": {"enabled": False, "minutes": 10},
        "slack": {"enabled": False, "minutes": 5},
        "linkedin": {"enabled": False, "minutes": 60},
        "meta": {"enabled": False, "minutes": 60},
        "macmail": {"enabled": False, "minutes": 10},
        "threads": {"enabled": False, "minutes": 60},
        "x": {"enabled": False, "minutes": 60},
    },
    "ga4": {"property_id": "", "site_url": ""},
}


class IntegrationError(Exception):
    """A failure whose text is safe to show: short, no secrets, says what to do."""

    def __init__(self, short, status=None):
        super().__init__(short)
        self.short = short
        self.status = status


def clip(x, n):
    return " ".join(x.split())[:n] if isinstance(x, str) else ""


def https_url(u):
    return u if isinstance(u, str) and u.startswith("https://") and len(u) <= 600 else None


def make_item(title, sub="", at="", new=False, url=None):
    return {"title": clip(title, 140) or "(untitled)", "sub": clip(sub, 140), "at": clip(at, 40),
            "new": bool(new), "url": https_url(url)}


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def why_not_saved(e):
    """One plain sentence for a write that failed: a full disk, a read-only data folder, or the system's own reason. Never a Python error name."""
    n = getattr(e, "errno", None)
    if n == errno.ENOSPC:
        return "the disk is full: nothing was saved"
    if n in (errno.EROFS, errno.EACCES, errno.EPERM):
        return "your data folder is read-only: nothing was saved"
    return "could not save: " + (getattr(e, "strerror", None) or "the file could not be written")


def is_write_failure(e):
    """True when an OSError is the data folder refusing a write (full, read-only, no permission), not a network or read problem."""
    return getattr(e, "errno", None) in (errno.ENOSPC, errno.EROFS, errno.EACCES, errno.EPERM, getattr(errno, "EDQUOT", errno.ENOSPC))


def write_private(path, text):
    """Atomic write, owner-only: a new temp file in the same folder (a random name made with O_EXCL, so a link planted there is never followed:
    round 8, L3), then rename. The temp file is removed on any error."""
    import tempfile
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix="." + path.name + ".")
    try:
        with os.fdopen(fd, "w") as f:
            os.fchmod(f.fileno(), 0o600)
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def write_snapshot(name, items, unread=None, service=None, label="default"):
    """The snapshot brain_connectors() reads: state/connectors/<service>/<label>/<name>.json for every account, and for the default account also the
    older state/connectors/<name>.json, so a reader written before accounts existed keeps working. <service> is the service id (it is the snapshot
    name unless one service writes several, like meta)."""
    label = accounts.norm(label)
    clean = [make_item(i.get("title"), i.get("sub"), i.get("at"), i.get("new"), i.get("url"))
             for i in items[:MAX_ITEMS]]
    d = {"updated": now_iso(), "items": clean}
    if isinstance(unread, int):
        d["unread"] = unread
    text = json.dumps(d, indent=2)
    d_dir = STATE / "connectors"
    d_dir.mkdir(parents=True, exist_ok=True)
    acct = accounts.snapshot_dir(STATE, service or name, label)
    for folder in (acct.parent, acct):
        folder.mkdir(exist_ok=True)
        os.chmod(folder, 0o700)
    write_private(acct / f"{name}.json", text)
    if label == accounts.DEFAULT:
        write_private(d_dir / f"{name}.json", text)


def read_snapshot(name, service=None, label="default"):
    """One account's snapshot as a dict, or None. The account folder first; the default account falls back to the older flat file when it has no
    folder entry yet. The two are never mixed."""
    label = accounts.norm(label)
    paths = [accounts.snapshot_file(STATE, service or name, name, label)]
    if label == accounts.DEFAULT:
        paths.append(accounts.legacy_file(STATE, name))
    for p in paths:
        try:
            d = json.loads(p.read_text())
        except (OSError, ValueError):
            continue
        return d if isinstance(d, dict) else None
    return None


def status_path():
    return STATE / "integrations-status.json"


def read_status():
    try:
        d = json.loads(status_path().read_text())
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def record_status(name, ok, error_short="", seconds=0.0, label="default"):
    STATE.mkdir(parents=True, exist_ok=True)
    with open(STATE / "integrations-status.lock", "w") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)           # sources run in separate processes
        d = read_status()
        d[accounts.status_key(name, label)] = {"ok": bool(ok), "at": now_iso(), "error_short": clip(error_short, 120),
                                               "seconds": round(float(seconds), 1)}
        write_private(status_path(), json.dumps(d, indent=2))


def forget_status(names):
    """Drop status records by their full key (used when an account is removed)."""
    STATE.mkdir(parents=True, exist_ok=True)
    with open(STATE / "integrations-status.lock", "w") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        d = read_status()
        if any(n in d for n in names):
            for n in names:
                d.pop(n, None)
            write_private(status_path(), json.dumps(d, indent=2))


# ---- credentials and config ---------------------------------------------------

def env_path():
    return CONFIG_DIR / ENV_NAME


def store_kind():
    """Where credentials live: "file" (the default) or "keychain" (opt-in, config/integrations.json credential_store)."""
    try:
        d = json.loads((HOME / "config" / "integrations.json").read_text())
    except Exception:
        return "file"
    return "keychain" if isinstance(d, dict) and d.get("credential_store") == "keychain" else "file"


class Env(dict):
    """The credentials of one account, by their base names. It remembers its label so a missing key is reported as KEY@label."""
    label = accounts.DEFAULT


def load_env(label="default"):
    """The credentials of ONE account, keyed by the base names every service module asks for. A labelled account sees only its own KEY@label
    entries: it never falls back to the default account's keys."""
    label = accounts.norm(label)
    out = Env()
    out.label = label
    if store_kind() != "keychain":
        for k, v in read_env_file().items():
            base, lab = accounts.split_key(k)
            if lab == label:
                out[base] = v
        return out
    from integrations import keychain, manifest          # lazy: manifest imports this module
    try:
        for k in sorted(manifest.known_keys()):
            v = keychain.get(accounts.cred_key(k, label))
            if v:
                out[k] = v
    except keychain.KeychainError as e:
        raise IntegrationError(f"the credential store is the macOS Keychain: {e}")
    if not out:
        raise IntegrationError("needs credentials: none are saved in the macOS Keychain" + (f" for the account {label}" if label != accounts.DEFAULT else "") + ": run qtdeck connect")
    return out


def read_env_file():
    p = env_path()
    if not p.is_file():
        raise IntegrationError(f"needs credentials: none saved yet. Run qtdeck connect with the service's name, or create ~/.config/quarterdeck/{ENV_NAME} (see the README)")
    if p.stat().st_mode & 0o077:
        raise IntegrationError(f"~/.config/quarterdeck/{ENV_NAME} is readable by others: run chmod 600 on it")
    out = {}
    for line in p.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = unquote(v.strip())
    return out


def quote(v):
    """How a value is written to the file (round 8, M6): always in double quotes, with \\ and " escaped, so unquote gives back exactly what was saved."""
    return '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'


def unquote(v):
    """One matching pair of quotes is taken off (never more, and never one quote alone: 'abc' saved is 'abc' read). Inside double quotes \\\\ and
    \\" are undone; a hand-written file with neither reads as before."""
    if len(v) >= 2 and v[0] == v[-1] == '"':
        return re.sub(r'\\(["\\])', r"\1", v[1:-1])
    if len(v) >= 2 and v[0] == v[-1] == "'":
        return v[1:-1]
    return v


def need(env, key):
    v = env.get(key, "")
    if not v:
        stored = accounts.cred_key(key, getattr(env, "label", accounts.DEFAULT))
        raise IntegrationError(f"needs credentials: add {stored} to ~/.config/quarterdeck/{ENV_NAME}")
    return v


def agent_source_ids():
    """The ids of the agent sources in config/agent-sources.json (names only), so a move between the file and the Keychain carries their tokens too."""
    try:
        d = json.loads((HOME / "config" / "agent-sources.json").read_text())
        return sorted({x["id"] for x in d.get("sources") or [] if isinstance(x, dict) and accounts.valid(x.get("id")) and x["id"] != accounts.DEFAULT})
    except Exception:
        return []


def load_config():
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    try:
        d = json.loads((HOME / "config" / "integrations.json").read_text())
    except Exception:
        return cfg
    if isinstance(d, dict):
        for name, v in (d.get("sources") or {}).items():
            if isinstance(v, dict):
                cfg["sources"].setdefault(name, {}).update({k: x for k, x in v.items() if k != "accounts"})
                if isinstance(v.get("accounts"), dict):            # the other accounts of this service: {label: {"enabled": bool}}
                    cfg["sources"][name]["accounts"] = {l: {"enabled": a.get("enabled") is True} for l, a in v["accounts"].items()
                                                        if accounts.valid(l) and l != accounts.DEFAULT and isinstance(a, dict)}
        if isinstance(d.get("ga4"), dict):
            cfg["ga4"].update(d["ga4"])
    return cfg


# ---- HTTP -----------------------------------------------------------------------

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None                                  # a redirect would forward the Authorization header to another host


SYSTEM_CA = "/etc/ssl/cert.pem"                  # the Mac's own list of trusted certificate authorities


def _ssl_context():
    """The default HTTPS context. A Python from python.org ships with no certificates until its Install Certificates step has been run, and then every
    HTTPS call fails with "unable to get local issuer certificate". When this Python found none, use the system's list instead (the same trust a browser or curl uses)."""
    import ssl
    ctx = ssl.create_default_context()
    try:
        if not ctx.cert_store_stats().get("x509_ca") and os.path.isfile(SYSTEM_CA):
            ctx.load_verify_locations(SYSTEM_CA)
    except (OSError, ssl.SSLError):
        pass
    return ctx


_NO_REDIRECT = urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler(context=_ssl_context()))
SNAPSHOT_NAMES = {"meta": ("facebook", "instagram")}   # a source that writes more than one snapshot


def snapshots_of(name):
    return SNAPSHOT_NAMES.get(name, (name,))


def _urllib_transport(method, url, headers, data, timeout):
    import urllib.error
    import urllib.request
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with _NO_REDIRECT.open(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, b""                      # the body is never read, so it can never be logged
    except Exception as e:
        import ssl
        if isinstance(getattr(e, "reason", e), ssl.SSLCertVerificationError):
            raise IntegrationError("this Python cannot check the service's certificate: run its Install Certificates.command, or use /usr/bin/python3")
        raise IntegrationError("network error: could not reach the service")


TRANSPORT = _urllib_transport                   # tests swap in a fake with the same signature


def _status_text(code):
    if code == 401:
        return "token expired or rejected (HTTP 401): sign in again"
    if code == 403:
        return "permission denied (HTTP 403): check the scopes or access"
    if code == 404:
        return "not found (HTTP 404): check the id in the env file or config"
    if code == 429:
        return "rate limited (HTTP 429): will retry on the next refresh"
    if code >= 500:
        return f"the service is having trouble (HTTP {code})"
    return f"request rejected (HTTP {code})"


def request(method, url, *, headers=None, params=None, json_body=None, form=None):
    """JSON in, JSON out. Retries 429 and 5xx with backoff. Secrets go in headers or a form body,
    never in the URL."""
    if not url.startswith("https://"):
        raise IntegrationError("refusing a non-https address")
    if params:
        if any(SECRET_PARAM.search(str(k)) for k in params):
            raise IntegrationError("refusing to put a secret in a URL")
        url += ("&" if "?" in url else "?") + urlencode(params, doseq=True)
    hdrs = {"Accept": "application/json", **(headers or {})}
    data = None
    if json_body is not None:
        data = json.dumps(json_body).encode()
        hdrs["Content-Type"] = "application/json"
    elif form is not None:
        data = urlencode(form).encode()
        hdrs["Content-Type"] = "application/x-www-form-urlencoded"
    delay = 1
    for attempt in range(4):
        status, raw = TRANSPORT(method, url, hdrs, data, TIMEOUT)
        if status in (429, 500, 502, 503, 504) and attempt < 3:
            SLEEP(delay)
            delay *= 2
            continue
        break
    if status >= 400:
        raise IntegrationError(_status_text(status), status)
    try:
        return json.loads(raw) if raw else {}
    except ValueError:
        raise IntegrationError("the service sent something that is not JSON")


def fmt_int(n):
    return f"{int(n):,}"


def pct_change(now, prior):
    if not prior:
        return "new" if now else "no change"
    return f"{(now - prior) / prior * 100:+.0f}%"
