#!/usr/bin/env bash
set -euo pipefail

# Pre-bundles modular per-component offline Dev Server packs (`components/<id>.tar.zst`,
# fallback `.tar.xz`) with shared-library deduplication into
# app/src/<edition>/assets/devserver/ during CI builds (next25.md Phase 1).
#
# Bootstrap syncs ONLY devserver-pack.json (~5 KB) — 0 MB extracted until user/AI
# clicks Extract on a specific component! Chromium is ALWAYS download-only.
#
# Usage:
#   scripts/fetch-devserver-pack.sh <hybrid|full> [arm64-v8a|x86_64|armeabi-v7a|x86]

EDITION="${1:-}"
ABI="${2:-arm64-v8a}"

if [[ "$EDITION" != "hybrid" && "$EDITION" != "full" ]]; then
  echo "Usage: $0 <hybrid|full> [arm64-v8a|x86_64|armeabi-v7a|x86]" >&2
  exit 1
fi

case "$ABI" in
  arm64-v8a)   TERMUX_ARCH="aarch64" ;;
  x86_64)      TERMUX_ARCH="x86_64" ;;
  armeabi-v7a) TERMUX_ARCH="arm" ;;
  x86)         TERMUX_ARCH="i686" ;;
  *)
    echo "ERROR: Unsupported ABI '$ABI'" >&2
    exit 1
    ;;
esac

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${REPO_ROOT}/app/src/${EDITION}/assets/devserver"
COMP_DIR="${OUT_DIR}/components"
CACHE_DIR="${FREECODE_DEVSERVER_CACHE:-${REPO_ROOT}/.gradle/devserver-pack-cache/${TERMUX_ARCH}}"
mkdir -p "${COMP_DIR}" "${CACHE_DIR}"

# Clean previous outputs
rm -rf "${OUT_DIR}/packages" "${OUT_DIR}/dbui" "${COMP_DIR}"
rm -f "${OUT_DIR}/devserver-pack.tar.zst" "${OUT_DIR}/devserver-pack.tar.xz" "${OUT_DIR}/devserver-pack.tar.gz"
mkdir -p "${COMP_DIR}"

python3 - "$EDITION" "$ABI" "$TERMUX_ARCH" "$OUT_DIR" "$CACHE_DIR" <<'PY'
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.parse
import urllib.request
import zipfile
from collections import Counter
from pathlib import Path

edition, abi, termux_arch, out_dir_s, cache_dir_s = sys.argv[1:6]
out_dir = Path(out_dir_s)
comp_dir = out_dir / "components"
cache_dir = Path(cache_dir_s)

ALLOWED_HOSTS = {
    "packages.termux.dev",
    "packages-cf.termux.dev",
    "github.com",
    "api.github.com",
    "codeload.github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "www.phpmyadmin.net",
    "files.phpmyadmin.net",
}

def auth_headers(url: str):
    h = {"User-Agent": "FREE-CODE-PackBuilder/3.0"}
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if token and host == "api.github.com":
        h["Authorization"] = f"Bearer {token}"
    return h

MIRROR_BASE = "https://packages.termux.dev/apt/termux-main"
PACKAGES_INDEX_URL = f"{MIRROR_BASE}/dists/stable/main/binary-{termux_arch}/Packages.gz"
X11_MIRROR_BASE = "https://packages-cf.termux.dev/apt/termux-x11"
X11_INDEX_URL = f"{X11_MIRROR_BASE}/dists/x11/main/binary-{termux_arch}/Packages.gz"

# Modular component specs (next25.md)
TERMUX_COMPONENTS = [
    ("apache2", "Apache2", "webserver", ["apache2"], ["bin/httpd"]),
    ("nginx", "Nginx", "webserver", ["nginx"], ["bin/nginx"]),
    ("php-core", "PHP 8.5 + FPM + Composer", "php", ["php-fpm", "php-gd", "composer", "openssl-tool"], ["bin/php", "bin/php-fpm", "bin/composer", "bin/openssl"]),
    ("sqlite", "SQLite", "database", ["sqlite"], ["bin/sqlite3"]),
]
DBUI_COMPONENTS = ["adminer"]
INCLUDE_PLAYWRIGHT = False

if edition == "full":
    TERMUX_COMPONENTS += [
        ("lighttpd", "Lighttpd", "webserver", ["lighttpd"], ["bin/lighttpd"]),
        ("caddy", "Caddy", "webserver", ["caddy"], ["bin/caddy"]),
        ("mariadb", "MariaDB", "database", ["mariadb"], ["bin/mariadbd"]),
        ("postgresql", "PostgreSQL", "database", ["postgresql", "php-pgsql"], ["bin/postgres"]),
        ("redis", "Redis", "database", ["redis", "php-redis"], ["bin/redis-server"]),
        ("valkey", "Valkey", "database", ["valkey"], ["bin/valkey-server"]),
        ("memcached", "Memcached", "database", ["memcached"], ["bin/memcached"]),
    ]
    DBUI_COMPONENTS += ["phpmyadmin", "phpredisadmin"]
    if abi == "arm64-v8a":
        DBUI_COMPONENTS.append("pgweb")
    INCLUDE_PLAYWRIGHT = True

# Root packages stay inside their owning component (never duplicated or moved into shared-libs!)
OWNER_PINNED_ROOTS = {
    "apache2", "nginx", "lighttpd", "caddy", "php", "php-fpm", "php-gd",
    "php-pgsql", "php-redis", "php-sodium", "php-apcu", "composer", "openssl-tool",
    "mariadb", "postgresql", "sqlite", "redis", "valkey", "memcached",
}
OWNER_BY_PKG = {
    "php": "php-core",
    "php-fpm": "php-core",
    "php-gd": "php-core",
    "php-sodium": "php-core",
    "php-apcu": "php-core",
    "composer": "php-core",
    "openssl-tool": "php-core",
    "apache2": "apache2",
    "nginx": "nginx",
    "lighttpd": "lighttpd",
    "caddy": "caddy",
    "mariadb": "mariadb",
    "postgresql": "postgresql",
    "php-pgsql": "postgresql",
    "sqlite": "sqlite",
    "redis": "redis",
    "php-redis": "redis",
    "valkey": "valkey",
    "memcached": "memcached",
}

BOOTSTRAP_BASE_SKIP = {
    "apt", "bash", "bzip2", "ca-certificates", "command-not-found", "coreutils", "curl",
    "dash", "debianutils", "diffutils", "dos2unix", "dpkg", "ed", "findutils", "gawk",
    "gpgv", "grep", "gzip", "inetutils", "less", "libandroid-glob", "libandroid-selinux",
    "libandroid-support", "libassuan", "libbz2", "libc++", "libcurl", "libevent",
    "libgcrypt", "libgmp", "libgpg-error", "libiconv", "libidn2", "liblz4", "liblzma",
    "libmpfr", "libnghttp2", "libnghttp3", "libnpth", "libsmartcols", "libssh2",
    "libunistring", "lsof", "nano", "ncurses", "ncurses-ui-libs", "net-tools", "openssl",
    "patch", "pcre2", "procps", "psmisc", "readline", "sed", "tar", "termux-am",
    "termux-am-socket", "termux-exec", "termux-keyring", "termux-licenses", "termux-tools",
    "unzip", "util-linux", "xxhash", "xz-utils", "zlib", "zstd",
}

def assert_safe_url(url: str) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https":
        raise ValueError(f"Refusing non-HTTPS URL: {url}")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_HOSTS:
        raise ValueError(f"Host not in allowlist: {host} ({url})")

def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()

def fetch_url(url: str, dest: Path, expected_sha256: str = "") -> str:
    assert_safe_url(url)
    if dest.exists():
        actual = sha256_file(dest)
        if not expected_sha256 or actual == expected_sha256:
            return actual
        dest.unlink()
    req = urllib.request.Request(url, headers=auth_headers(url))
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    with urllib.request.urlopen(req, timeout=90) as resp:
        assert_safe_url(resp.geturl())
        with tmp.open("wb") as out:
            shutil.copyfileobj(resp, out, length=65536)
    actual = sha256_file(tmp)
    if expected_sha256 and actual != expected_sha256:
        tmp.unlink(missing_ok=True)
        raise ValueError(f"SHA-256 mismatch for {url}")
    tmp.replace(dest)
    return actual

def parse_packages_index(raw_text: str):
    index = {}
    provides_map = {}
    current = {}
    for line in raw_text.splitlines():
        if not line.strip():
            if "Package" in current and "Filename" in current and "SHA256" in current:
                pkg = current["Package"]
                index[pkg] = current
                for prov in current.get("Provides", "").split(","):
                    parts = prov.strip().split()
                    if not parts:
                        continue
                    pname = parts[0].split("(")[0].strip()
                    if pname:
                        provides_map.setdefault(pname, pkg)
            current = {}
            continue
        if line.startswith((" ", "\t")):
            continue
        if ":" in line:
            k, v = line.split(":", 1)
            current[k.strip()] = v.strip()
    if "Package" in current and "Filename" in current and "SHA256" in current:
        index[current["Package"]] = current
    return index, provides_map

def resolve_deps(roots, index, provides_map):
    ordered = []
    seen = set()
    visiting = set()
    def visit(name: str):
        name = name.strip()
        if not name or name in BOOTSTRAP_BASE_SKIP:
            return
        real = name if name in index else provides_map.get(name)
        if not real or real in seen or real in visiting or real in BOOTSTRAP_BASE_SKIP:
            return
        if real.startswith("chromium"):
            return
        visiting.add(real)
        for clause in index[real].get("Depends", "").split(","):
            clause = clause.strip()
            if not clause:
                continue
            alt = clause.split("|")[0].strip()
            dep = re.split(r"[\s(]", alt, maxsplit=1)[0].strip()
            visit(dep)
        visiting.discard(real)
        seen.add(real)
        ordered.append(real)
    for r in roots:
        visit(r)
    return ordered

def sanitize_filename(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._+-]", "_", name)
    if not cleaned or ".." in cleaned or "/" in cleaned or "\\" in cleaned:
        raise ValueError(f"Unsafe filename: {name}")
    return cleaned

def copy_tree_merge(src: Path, dst: Path):
    for root, dirs, files in os.walk(src, followlinks=False):
        rel = Path(root).relative_to(src)
        target_dir = dst / rel
        target_dir.mkdir(parents=True, exist_ok=True)
        for d in dirs:
            sp = Path(root) / d
            tp = target_dir / d
            if sp.is_symlink():
                if tp.exists() or tp.is_symlink():
                    if tp.is_dir() and not tp.is_symlink():
                        shutil.rmtree(tp)
                    else:
                        tp.unlink()
                os.symlink(os.readlink(sp), tp)
        for name in files:
            sp = Path(root) / name
            tp = target_dir / name
            if tp.exists() or tp.is_symlink():
                if tp.is_dir() and not tp.is_symlink():
                    shutil.rmtree(tp)
                else:
                    tp.unlink()
            if sp.is_symlink():
                os.symlink(os.readlink(sp), tp)
            else:
                shutil.copy2(sp, tp)

def extract_deb_data_into(deb_path: Path, stage_root: Path):
    with tempfile.TemporaryDirectory(prefix="fc-deb-") as td:
        td_path = Path(td)
        with deb_path.open("rb") as f:
            if f.read(8) != b"!<arch>\n":
                raise ValueError(f"Invalid ar header in {deb_path}")
            data_tar = None
            while True:
                hdr = f.read(60)
                if len(hdr) < 60:
                    break
                name = hdr[:16].decode("ascii", errors="ignore").strip().rstrip("/")
                size = int(hdr[48:58].decode("ascii", errors="ignore").strip() or "0")
                if name.startswith("data.tar"):
                    data_tar = td_path / name
                    with data_tar.open("wb") as out:
                        rem = size
                        while rem > 0:
                            chunk = f.read(min(65536, rem))
                            if not chunk:
                                break
                            out.write(chunk)
                            rem -= len(chunk)
                    break
                f.seek(size + (size % 2), os.SEEK_CUR)
        if not data_tar:
            raise ValueError(f"No data.tar.* in {deb_path}")
        unpack_dir = td_path / "u"
        unpack_dir.mkdir(parents=True, exist_ok=True)
        subprocess.run(["tar", "-xf", str(data_tar), "--no-same-owner", "--no-same-permissions", "-C", str(unpack_dir)], check=True)
        for prefix_rel in ("data/data/com.termux/files/usr", "data/data/dev.freecode.app/files/usr"):
            src = unpack_dir / prefix_rel
            if src.exists():
                copy_tree_merge(src, stage_root)

def strip_runtime_bloat(stage_root: Path):
    for rel in ("share/doc", "share/man", "share/info", "share/gtk-doc", "include", "lib/pkgconfig", "lib/cmake", "mysql-test", "sql-bench", "share/mysql/test", "share/mariadb/test"):
        p = stage_root / rel
        if p.exists():
            shutil.rmtree(p, ignore_errors=True)
    lib_dir = stage_root / "lib"
    if lib_dir.exists():
        for root, _, files in os.walk(lib_dir):
            for name in files:
                if name.endswith((".a", ".la")):
                    try:
                        (Path(root) / name).unlink()
                    except OSError:
                        pass
    loc_dir = stage_root / "share/locale"
    if loc_dir.exists():
        for child in list(loc_dir.iterdir()):
            if child.name not in ("en", "en_US", "en_GB") and not child.name.startswith("en_"):
                if child.is_dir():
                    shutil.rmtree(child, ignore_errors=True)
                else:
                    child.unlink(missing_ok=True)
    for bad in ("bin/chromium", "bin/chromium-browser", "lib/chromium"):
        bp = stage_root / bad
        if bp.exists() or bp.is_symlink():
            if bp.is_dir() and not bp.is_symlink():
                shutil.rmtree(bp, ignore_errors=True)
            else:
                bp.unlink(missing_ok=True)

def extract_safe_tar_gz(tar_path: Path, dst_dir: Path):
    dst_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="fc-dbui-") as td:
        td_path = Path(td)
        with tarfile.open(tar_path, "r:gz") as tf:
            for member in tf.getmembers():
                if member.issym() or member.islnk() or member.isdev():
                    continue
                target = (td_path / member.name).resolve()
                if not str(target).startswith(str(td_path.resolve()) + os.sep) and target != td_path.resolve():
                    continue
                tf.extract(member, td_path)
        children = list(td_path.iterdir())
        src = children[0] if len(children) == 1 and children[0].is_dir() else td_path
        copy_tree_merge(src, dst_dir)

def dir_size_bytes(root: Path) -> int:
    total = 0
    for r, _, files in os.walk(root, followlinks=False):
        for name in files:
            p = Path(r) / name
            if not p.is_symlink():
                try:
                    total += p.stat().st_size
                except OSError:
                    pass
    return total

USE_ZSTD = shutil.which("zstd") is not None
PACK_EXT = "tar.zst" if USE_ZSTD else "tar.xz"

def pack_component(comp_id: str, stage_root: Path):
    strip_runtime_bloat(stage_root)
    uncomp = dir_size_bytes(stage_root)
    arc_name = f"{comp_id}.{PACK_EXT}"
    arc_path = comp_dir / arc_name
    with tempfile.TemporaryDirectory(prefix="fc-pack-") as td:
        raw_tar = Path(td) / f"{comp_id}.tar"
        subprocess.run(["tar", "-cf", str(raw_tar), "-C", str(stage_root), "."], check=True)
        if USE_ZSTD:
            subprocess.run(["zstd", "-T0", "-19", "-f", "-o", str(arc_path), str(raw_tar)], check=True)
        else:
            with arc_path.open("wb") as out_f:
                subprocess.run(["xz", "-T0", "-9e", "-f", "-c", str(raw_tar)], stdout=out_f, check=True)
    comp_bytes = arc_path.stat().st_size
    sha = sha256_file(arc_path)
    print(f"  [packed] {comp_id:14s} {uncomp / (1024*1024):5.1f} MB -> {comp_bytes / (1024*1024):5.1f} MB ({PACK_EXT})")
    return f"components/{arc_name}", sha, comp_bytes, uncomp

print(f"[fetch-devserver-pack] Building modular v3 pack for {edition} ({abi} / {termux_arch})...")
index_gz = cache_dir / "Packages.gz"
fetch_url(PACKAGES_INDEX_URL, index_gz)
with gzip.open(index_gz, "rt", encoding="utf-8", errors="replace") as gz:
    index, provides_map = parse_packages_index(gz.read())

# Resolve each Termux component's dependency list and deduplicate shared libs
comp_deps = {}
pkg_counts = Counter()
for cid, _label, _cat, roots, _req in TERMUX_COMPONENTS:
    deps = resolve_deps(roots, index, provides_map)
    comp_deps[cid] = deps
    for p in set(deps):
        pkg_counts[p] += 1

shared_pkgs = sorted(p for p, c in pkg_counts.items() if c >= 2 and p not in OWNER_PINNED_ROOTS)
shared_set = set(shared_pkgs)

def download_deb(pkg_name: str) -> Path:
    meta = index[pkg_name]
    rel_deb = meta["Filename"].lstrip("/")
    if ".." in rel_deb or "\\" in rel_deb:
        raise ValueError(f"Unsafe deb path: {rel_deb}")
    fname = sanitize_filename(f"{pkg_name}_{meta.get('Version', 'latest')}.deb")
    cached = cache_dir / fname
    fetch_url(f"{MIRROR_BASE}/{rel_deb}", cached, expected_sha256=meta["SHA256"].strip().lower())
    return cached

manifest_components = []

# 1. shared-libs component (auto-extracted once on first user/AI component extract)
if shared_pkgs:
    with tempfile.TemporaryDirectory(prefix="fc-shared-") as td:
        root = Path(td)
        for p in shared_pkgs:
            extract_deb_data_into(download_deb(p), root)
        arc_rel, sha, cbytes, ubytes = pack_component("shared-libs", root)
        manifest_components.append({
            "id": "shared-libs",
            "label": "Shared Runtime Libraries",
            "category": "core",
            "archive": arc_rel,
            "sha256": sha,
            "compressedBytes": cbytes,
            "uncompressedBytes": ubytes,
            "dependsOn": [],
            "requiredBinaries": [],
            "hidden": True,
        })

# 2. Each Termux server/php/db component
for cid, label, cat, roots, req_bins in TERMUX_COMPONENTS:
    own_pkgs = [
        p for p in comp_deps[cid]
        if p not in shared_set and OWNER_BY_PKG.get(p) in (None, cid)
    ]
    uses_shared = any(p in shared_set for p in comp_deps[cid])
    with tempfile.TemporaryDirectory(prefix=f"fc-{cid}-") as td:
        root = Path(td)
        for p in own_pkgs:
            extract_deb_data_into(download_deb(p), root)
        missing = [r for r in req_bins if not (root / r).exists()]
        if missing:
            raise RuntimeError(f"Component {cid} missing required binaries: {missing}")
        arc_rel, sha, cbytes, ubytes = pack_component(cid, root)
        manifest_components.append({
            "id": cid,
            "label": label,
            "category": cat,
            "archive": arc_rel,
            "sha256": sha,
            "compressedBytes": cbytes,
            "uncompressedBytes": ubytes,
            "dependsOn": ["shared-libs"] if uses_shared and shared_pkgs else [],
            "requiredBinaries": req_bins,
            "hidden": False,
        })

# 3. DB UI components
if "adminer" in DBUI_COMPONENTS:
    url = "https://api.github.com/repos/vrana/adminer/releases/latest"
    assert_safe_url(url)
    with urllib.request.urlopen(urllib.request.Request(url, headers=auth_headers(url)), timeout=30) as resp:
        rel = json.loads(resp.read().decode("utf-8"))
    asset = next((a for a in rel.get("assets", []) if re.fullmatch(r"adminer-[0-9.]+\.php", a.get("name", ""))), None)
    if not asset:
        raise RuntimeError("Adminer release asset not found")
    dl = cache_dir / sanitize_filename(asset["name"])
    fetch_url(asset["browser_download_url"], dl)
    with tempfile.TemporaryDirectory(prefix="fc-adm-") as td:
        root = Path(td)
        dst = root / "share/freecode-devserver/dbui/adminer/index.php"
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(dl, dst)
        os.chmod(dst, 0o644)
        arc_rel, sha, cbytes, ubytes = pack_component("adminer", root)
        manifest_components.append({
            "id": "adminer",
            "label": "Adminer",
            "category": "dbui",
            "archive": arc_rel,
            "sha256": sha,
            "compressedBytes": cbytes,
            "uncompressedBytes": ubytes,
            "dependsOn": ["php-core"],
            "requiredBinaries": ["share/freecode-devserver/dbui/adminer/index.php"],
            "hidden": False,
        })

if "phpmyadmin" in DBUI_COMPONENTS:
    with urllib.request.urlopen(urllib.request.Request("https://www.phpmyadmin.net/home_page/version.json", headers=auth_headers("https://www.phpmyadmin.net/home_page/version.json")), timeout=30) as resp:
        pma_ver = str(json.loads(resp.read().decode("utf-8")).get("version", "")).strip()
    if not re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", pma_ver):
        raise RuntimeError(f"Unexpected phpMyAdmin version: {pma_ver!r}")
    dl = cache_dir / sanitize_filename(f"phpMyAdmin-{pma_ver}-english.tar.gz")
    fetch_url(f"https://files.phpmyadmin.net/phpMyAdmin/{pma_ver}/phpMyAdmin-{pma_ver}-english.tar.gz", dl)
    with tempfile.TemporaryDirectory(prefix="fc-pma-") as td:
        root = Path(td)
        extract_safe_tar_gz(dl, root / "share/freecode-devserver/dbui/phpmyadmin")
        arc_rel, sha, cbytes, ubytes = pack_component("phpmyadmin", root)
        manifest_components.append({
            "id": "phpmyadmin",
            "label": "phpMyAdmin",
            "category": "dbui",
            "archive": arc_rel,
            "sha256": sha,
            "compressedBytes": cbytes,
            "uncompressedBytes": ubytes,
            "dependsOn": ["php-core"],
            "requiredBinaries": ["share/freecode-devserver/dbui/phpmyadmin/index.php"],
            "hidden": False,
        })

if "phpredisadmin" in DBUI_COMPONENTS:
    url = "https://api.github.com/repos/erikdubbelboer/phpRedisAdmin/releases/latest"
    assert_safe_url(url)
    with urllib.request.urlopen(urllib.request.Request(url, headers=auth_headers(url)), timeout=30) as resp:
        pra_tag = json.loads(resp.read().decode("utf-8")).get("tag_name", "v1.30.0")
    dl = cache_dir / sanitize_filename(f"phpRedisAdmin-{pra_tag}.tar.gz")
    fetch_url(f"https://codeload.github.com/erikdubbelboer/phpRedisAdmin/tar.gz/refs/tags/{pra_tag}", dl)
    with tempfile.TemporaryDirectory(prefix="fc-pra-") as td:
        root = Path(td)
        extract_safe_tar_gz(dl, root / "share/freecode-devserver/dbui/phpredisadmin")
        arc_rel, sha, cbytes, ubytes = pack_component("phpredisadmin", root)
        manifest_components.append({
            "id": "phpredisadmin",
            "label": "phpRedisAdmin",
            "category": "dbui",
            "archive": arc_rel,
            "sha256": sha,
            "compressedBytes": cbytes,
            "uncompressedBytes": ubytes,
            "dependsOn": ["php-core"],
            "requiredBinaries": ["share/freecode-devserver/dbui/phpredisadmin/index.php"],
            "hidden": False,
        })

if "pgweb" in DBUI_COMPONENTS:
    url = "https://api.github.com/repos/sosedoff/pgweb/releases/latest"
    assert_safe_url(url)
    with urllib.request.urlopen(urllib.request.Request(url, headers=auth_headers(url)), timeout=30) as resp:
        rel = json.loads(resp.read().decode("utf-8"))
    asset = next((a for a in rel.get("assets", []) if a.get("name") == "pgweb_linux_arm64.zip"), None)
    if not asset:
        raise RuntimeError("pgweb_linux_arm64.zip not found")
    dl = cache_dir / sanitize_filename(f"pgweb_{rel.get('tag_name', 'latest')}_arm64.zip")
    fetch_url(asset["browser_download_url"], dl)
    with tempfile.TemporaryDirectory(prefix="fc-pgw-") as td:
        root = Path(td)
        bin_dir = root / "bin"
        bin_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(dl, "r") as zf:
            entry = next((n for n in zf.namelist() if n.endswith("pgweb_linux_arm64")), None)
            if not entry:
                raise RuntimeError("pgweb_linux_arm64 missing inside zip")
            dst = bin_dir / "pgweb"
            with zf.open(entry) as sf, dst.open("wb") as df:
                shutil.copyfileobj(sf, df)
            os.chmod(dst, 0o755)
        arc_rel, sha, cbytes, ubytes = pack_component("pgweb", root)
        manifest_components.append({
            "id": "pgweb",
            "label": "pgweb (PostgreSQL UI)",
            "category": "dbui",
            "archive": arc_rel,
            "sha256": sha,
            "compressedBytes": cbytes,
            "uncompressedBytes": ubytes,
            "dependsOn": [],
            "requiredBinaries": ["bin/pgweb"],
            "hidden": False,
        })

# 4. Playwright JS wrapper ONLY (never Chromium!)
if INCLUDE_PLAYWRIGHT:
    try:
        x11_gz = cache_dir / "x11-Packages.gz"
        fetch_url(X11_INDEX_URL, x11_gz)
        with gzip.open(x11_gz, "rt", encoding="utf-8", errors="replace") as gz:
            x11_idx, _ = parse_packages_index(gz.read())
        pw_meta = x11_idx.get("playwright")
        if pw_meta:
            pw_deb = cache_dir / sanitize_filename(f"playwright_{pw_meta.get('Version', 'latest')}.deb")
            fetch_url(f"{X11_MIRROR_BASE}/{pw_meta['Filename'].lstrip('/')}", pw_deb, expected_sha256=pw_meta["SHA256"].strip().lower())
            with tempfile.TemporaryDirectory(prefix="fc-pw-") as td:
                root = Path(td)
                extract_deb_data_into(pw_deb, root)
                arc_rel, sha, cbytes, ubytes = pack_component("playwright-js", root)
                manifest_components.append({
                    "id": "playwright-js",
                    "label": "Playwright JS Wrapper",
                    "category": "browser",
                    "archive": arc_rel,
                    "sha256": sha,
                    "compressedBytes": cbytes,
                    "uncompressedBytes": ubytes,
                    "dependsOn": [],
                    "requiredBinaries": [],
                    "hidden": False,
                })
    except Exception as exc:
        print(f"  ! WARN: playwright-js skipped ({exc})")

bundle_hasher = hashlib.sha256()
total_comp = 0
total_uncomp = 0
for c in manifest_components:
    bundle_hasher.update(f"{c['id']}:{c['sha256']}\n".encode("utf-8"))
    total_comp += c["compressedBytes"]
    total_uncomp += c["uncompressedBytes"]

manifest = {
    "schemaVersion": 3,
    "edition": edition,
    "abi": abi,
    "format": PACK_EXT,
    "bundleSha256": bundle_hasher.hexdigest(),
    "totalCompressedBytes": total_comp,
    "totalUncompressedBytes": total_uncomp,
    "bundled": [c["id"] for c in manifest_components if not c["hidden"]],
    "dbUi": DBUI_COMPONENTS,
    "components": manifest_components,
}
mp = out_dir / "devserver-pack.json"
mp.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
print(
    f"[fetch-devserver-pack] Wrote modular v3 {mp} — "
    f"{len(manifest_components)} components, "
    f"{total_uncomp / (1024*1024):.1f} MB raw -> {total_comp / (1024*1024):.1f} MB compressed"
)
PY
