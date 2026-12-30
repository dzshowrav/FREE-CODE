#!/usr/bin/env bash
set -euo pipefail

# Pre-bundles latest SHA-256-verified Termux Dev Server packages (Apache2, Nginx,
# Lighttpd, PHP-FPM, php-gd, MariaDB, Composer, OpenSSL) plus Adminer / phpMyAdmin
# into app/src/main/assets/devserver/ during CI single-APK release builds.
# Note: cloudflared (~6.5 MB) is intentionally on-demand 1-tap install (next26.md).
#
# Usage:
#   scripts/fetch-devserver-pack.sh [full] [arm64-v8a|x86_64|armeabi-v7a|x86]

EDITION="${1:-full}"
ABI="${2:-arm64-v8a}"

if [[ "$EDITION" != "full" && "$EDITION" != "hybrid" ]]; then
  echo "Usage: $0 [full] [arm64-v8a|x86_64|armeabi-v7a|x86]" >&2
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
OUT_DIR="${REPO_ROOT}/app/src/main/assets/devserver"
CACHE_DIR="${FREECODE_DEVSERVER_CACHE:-${REPO_ROOT}/.gradle/devserver-pack-cache/${TERMUX_ARCH}}"
mkdir -p "${OUT_DIR}/packages" "${OUT_DIR}/dbui" "${CACHE_DIR}"

# Clean previous pack outputs before regenerating manifest
rm -f "${OUT_DIR}/packages/"*.deb "${OUT_DIR}/dbui/"*

python3 - "$EDITION" "$ABI" "$TERMUX_ARCH" "$OUT_DIR" "$CACHE_DIR" <<'PY'
import gzip
import hashlib
import json
import os
import re
import shutil
import sys
import urllib.parse
import urllib.request
from pathlib import Path

edition, abi, termux_arch, out_dir_s, cache_dir_s = sys.argv[1:6]
out_dir = Path(out_dir_s)
cache_dir = Path(cache_dir_s)

ALLOWED_HOSTS = {
    "packages.termux.dev",
    "github.com",
    "api.github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "www.phpmyadmin.net",
    "files.phpmyadmin.net",
}

def auth_headers(url: str):
    h = {"User-Agent": "FREE-CODE-PackBuilder/1.0"}
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if token and host == "api.github.com":
        h["Authorization"] = f"Bearer {token}"
    return h

MIRROR_BASE = "https://packages.termux.dev/apt/termux-main"
PACKAGES_INDEX_URL = f"{MIRROR_BASE}/dists/stable/main/binary-{termux_arch}/Packages.gz"

# Core packages bundled by edition (matches next24.md Section 1)
if edition == "hybrid":
    ROOT_PACKAGES = ["apache2", "nginx", "lighttpd", "php-fpm", "php-gd", "composer", "openssl-tool"]
    DB_UI = ["adminer"]
else:
    ROOT_PACKAGES = ["apache2", "nginx", "lighttpd", "php-fpm", "php-gd", "mariadb", "composer", "openssl-tool"]
    DB_UI = ["adminer", "phpmyadmin"]

# Packages already shipped inside Termux bootstrap core (do not duplicate unnecessarily)
BOOTSTRAP_BASE_SKIP = {
    "apt",
    "bash",
    "bzip2",
    "ca-certificates",
    "command-not-found",
    "coreutils",
    "curl",
    "dash",
    "debianutils",
    "diffutils",
    "dos2unix",
    "dpkg",
    "ed",
    "findutils",
    "gawk",
    "gpgv",
    "grep",
    "gzip",
    "inetutils",
    "less",
    "libandroid-glob",
    "libandroid-selinux",
    "libandroid-support",
    "libassuan",
    "libbz2",
    "libc++",
    "libcurl",
    "libevent",
    "libgcrypt",
    "libgmp",
    "libgpg-error",
    "libiconv",
    "libidn2",
    "liblz4",
    "liblzma",
    "libmpfr",
    "libnghttp2",
    "libnghttp3",
    "libnpth",
    "libsmartcols",
    "libssh2",
    "libunistring",
    "lsof",
    "nano",
    "ncurses",
    "ncurses-ui-libs",
    "net-tools",
    "openssl",
    "patch",
    "pcre2",
    "procps",
    "psmisc",
    "readline",
    "sed",
    "tar",
    "termux-am",
    "termux-am-socket",
    "termux-exec",
    "termux-keyring",
    "termux-licenses",
    "termux-tools",
    "unzip",
    "util-linux",
    "xxhash",
    "xz-utils",
    "zlib",
    "zstd",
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
    with urllib.request.urlopen(req, timeout=60) as resp:
        final_url = resp.geturl()
        assert_safe_url(final_url)
        with tmp.open("wb") as out:
            shutil.copyfileobj(resp, out, length=65536)
    actual = sha256_file(tmp)
    if expected_sha256 and actual != expected_sha256:
        tmp.unlink(missing_ok=True)
        raise ValueError(f"SHA-256 mismatch for {url}: expected {expected_sha256}, got {actual}")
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
        pkg = current["Package"]
        index[pkg] = current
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
        visiting.add(real)
        meta = index[real]
        for clause in meta.get("Depends", "").split(","):
            clause = clause.strip()
            if not clause:
                continue
            # Prefer first alternative in "foo | bar"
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

print(f"[fetch-devserver-pack] Resolving {edition} ({abi} / {termux_arch})...")
index_gz = cache_dir / "Packages.gz"
fetch_url(PACKAGES_INDEX_URL, index_gz)
with gzip.open(index_gz, "rt", encoding="utf-8", errors="replace") as gz:
    index, provides_map = parse_packages_index(gz.read())

resolved = resolve_deps(ROOT_PACKAGES, index, provides_map)
if not resolved:
    raise RuntimeError("No Termux packages resolved from index")

packages_manifest = []
for pkg_name in resolved:
    meta = index[pkg_name]
    rel_deb = meta["Filename"].lstrip("/")
    if ".." in rel_deb or "\\" in rel_deb:
        raise ValueError(f"Unsafe deb path in index: {rel_deb}")
    expected_sha = meta["SHA256"].strip().lower()
    fname = sanitize_filename(f"{pkg_name}_{meta.get('Version', 'latest')}.deb")
    cached_deb = cache_dir / fname
    actual_sha = fetch_url(f"{MIRROR_BASE}/{rel_deb}", cached_deb, expected_sha256=expected_sha)
    dst_deb = out_dir / "packages" / fname
    shutil.copy2(cached_deb, dst_deb)
    packages_manifest.append({
        "name": pkg_name,
        "version": meta.get("Version", ""),
        "path": f"packages/{fname}",
        "sha256": actual_sha,
        "size": dst_deb.stat().st_size,
    })
    print(f"  + {pkg_name} {meta.get('Version', '')} ({dst_deb.stat().st_size // 1024} KiB)")

dbui_manifest = []

# Latest single-file Adminer from official GitHub release
adminer_meta_url = "https://api.github.com/repos/vrana/adminer/releases/latest"
assert_safe_url(adminer_meta_url)
with urllib.request.urlopen(
    urllib.request.Request(adminer_meta_url, headers=auth_headers(adminer_meta_url)),
    timeout=30,
) as resp:
    adminer_rel = json.loads(resp.read().decode("utf-8"))
adminer_asset = None
for asset in adminer_rel.get("assets", []):
    aname = asset.get("name", "")
    if re.fullmatch(r"adminer-[0-9.]+\.php", aname):
        adminer_asset = asset
        break
if not adminer_asset:
    raise RuntimeError("Could not locate adminer-<version>.php in latest vrana/adminer release")
adminer_ver = adminer_rel.get("tag_name", "").lstrip("v")
adminer_file = cache_dir / sanitize_filename(adminer_asset["name"])
adminer_sha = fetch_url(adminer_asset["browser_download_url"], adminer_file)
dst_adminer = out_dir / "dbui" / "adminer.php"
shutil.copy2(adminer_file, dst_adminer)
dbui_manifest.append({
    "id": "adminer",
    "version": adminer_ver,
    "path": "dbui/adminer.php",
    "kind": "file",
    "sha256": adminer_sha,
    "size": dst_adminer.stat().st_size,
})
print(f"  + adminer {adminer_ver} ({dst_adminer.stat().st_size // 1024} KiB)")

# Latest phpMyAdmin (full edition only) via official version.json (no GitHub rate limit)
if "phpmyadmin" in DB_UI:
    pma_ver_url = "https://www.phpmyadmin.net/home_page/version.json"
    assert_safe_url(pma_ver_url)
    with urllib.request.urlopen(
        urllib.request.Request(pma_ver_url, headers=auth_headers(pma_ver_url)),
        timeout=30,
    ) as resp:
        pma_info = json.loads(resp.read().decode("utf-8"))
    pma_ver = str(pma_info.get("version", "")).strip()
    if not re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", pma_ver):
        raise RuntimeError(f"Unexpected phpMyAdmin version format: {pma_ver!r}")
    pma_tar_url = f"https://files.phpmyadmin.net/phpMyAdmin/{pma_ver}/phpMyAdmin-{pma_ver}-english.tar.gz"
    pma_file = cache_dir / sanitize_filename(f"phpMyAdmin-{pma_ver}-english.tar.gz")
    pma_sha = fetch_url(pma_tar_url, pma_file)
    dst_pma = out_dir / "dbui" / "phpmyadmin.tar.gz"
    shutil.copy2(pma_file, dst_pma)
    dbui_manifest.append({
        "id": "phpmyadmin",
        "version": pma_ver,
        "path": "dbui/phpmyadmin.tar.gz",
        "kind": "tar.gz",
        "sha256": pma_sha,
        "size": dst_pma.stat().st_size,
    })
    print(f"  + phpmyadmin {pma_ver} ({dst_pma.stat().st_size // 1024} KiB)")

# Compute deterministic bundle SHA-256 across all packages & DB UI assets
bundle_hasher = hashlib.sha256()
for entry in packages_manifest + dbui_manifest:
    bundle_hasher.update(f"{entry['path']}:{entry['sha256']}\n".encode("utf-8"))
bundle_sha256 = bundle_hasher.hexdigest()

manifest = {
    "schemaVersion": 1,
    "edition": edition,
    "abi": abi,
    "bundled": ROOT_PACKAGES + DB_UI,
    "dbUi": DB_UI,
    "bundleSha256": bundle_sha256,
    "packages": packages_manifest,
    "dbUiAssets": dbui_manifest,
}
manifest_path = out_dir / "devserver-pack.json"
manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
print(f"[fetch-devserver-pack] Wrote {manifest_path} (bundleSha256={bundle_sha256[:12]}...)")
PY
