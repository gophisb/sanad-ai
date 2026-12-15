#!/usr/bin/env python3
"""COMMANDER AI — build release archives (Python 3 standard library only).

Usage:
    python3 scripts/package_release.py [--version 1.2.0]

Creates in releases/:
    commander-ai-v<version>-source.zip   complete source tree (GitHub / Linux / Termux ready)
    commander-ai-v<version>-docs.zip     documentation & handover pack
    SHA256SUMS.txt                       checksums  (verify: sha256sum -c SHA256SUMS.txt)

Never included: .env (any .env* except .env.example), node_modules/, .next/, .git/,
releases/, generated reports in workspace/outputs/, logs, dumps, keys, symlinks.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "releases"
PREFIX = "commander-ai"
EXCLUDED_DIRS = {"node_modules", ".next", ".git", "releases", ".turbo", ".vercel", "coverage", "__pycache__", ".cache"}
EXCLUDED_NAMES = {".DS_Store", "Thumbs.db", "next-env.d.ts"}
EXCLUDED_SUFFIXES = (".tsbuildinfo", ".log", ".zip", ".sql", ".dump", ".pem", ".key")
DOCS_EXTRA = ["README.md", "LICENSE", ".env.example"]


def is_secret_env(name: str) -> bool:
    return name.startswith(".env") and name != ".env.example"


def included(rel: Path) -> bool:
    parts = rel.parts
    if any(part in EXCLUDED_DIRS for part in parts[:-1]):
        return False
    name = parts[-1]
    if name in EXCLUDED_NAMES or is_secret_env(name) or name.endswith(EXCLUDED_SUFFIXES):
        return False
    if len(parts) >= 3 and parts[0] == "workspace" and parts[1] == "outputs" and name != ".gitkeep":
        return False
    # Hosted download artifacts live in public/release/ but must not nest zips
    # inside the source archive; only the static landing page is shipped.
    if len(parts) >= 2 and parts[0] == "public" and parts[1] == "release" and name != "index.html":
        return False
    return True


def collect() -> list[Path]:
    files: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(ROOT, followlinks=False):
        base = Path(dirpath)
        dirnames[:] = sorted(d for d in dirnames if d not in EXCLUDED_DIRS and not (base / d).is_symlink())
        for name in sorted(filenames):
            path = base / name
            if path.is_symlink() or not path.is_file():
                continue
            rel = path.relative_to(ROOT)
            if included(rel):
                files.append(rel)
    return files


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def write_zip(target: Path, files: list[Path], version: str, kind: str) -> dict:
    entries = []
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for rel in files:
            data = (ROOT / rel).read_bytes()
            info = zipfile.ZipInfo.from_file(ROOT / rel, arcname=f"{PREFIX}/{rel.as_posix()}", strict_timestamps=False)
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, data, compresslevel=9)
            entries.append({"path": rel.as_posix(), "bytes": len(data), "sha256": sha256_bytes(data)})
        manifest = {
            "name": "COMMANDER AI",
            "kind": kind,
            "version": version,
            "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "files": len(entries),
            "totalBytes": sum(entry["bytes"] for entry in entries),
            "entries": entries,
        }
        archive.writestr(f"{PREFIX}/RELEASE_MANIFEST.json", json.dumps(manifest, ensure_ascii=False, indent=2))
    return manifest


def verify(target: Path) -> int:
    with zipfile.ZipFile(target) as archive:
        broken = archive.testzip()
        if broken is not None:
            raise SystemExit(f"corrupt entry in {target.name}: {broken}")
        names = archive.namelist()
    for name in names:
        rel = name[len(PREFIX) + 1:]
        parts = rel.split("/")
        if any(part in EXCLUDED_DIRS for part in parts[:-1]) or is_secret_env(parts[-1]):
            raise SystemExit(f"forbidden entry in {target.name}: {name}")
    return len(names)


def main() -> None:
    parser = argparse.ArgumentParser(description="Build COMMANDER AI release archives")
    parser.add_argument("--version", default=os.environ.get("COMMANDER_VERSION", "1.2.0"))
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)

    source_files = collect()
    for required in ["package.json", "package-lock.json", "src/lib/engine.ts", "docs/INSTALL.md", ".env.example"]:
        if Path(required) not in source_files:
            raise SystemExit(f"required file missing from the source archive: {required}")
    docs_files = [f for f in source_files if f.parts[0] == "docs"] + [Path(p) for p in DOCS_EXTRA if (ROOT / p).is_file()]

    summary = []
    for kind, files in (("source", source_files), ("docs", docs_files)):
        target = OUT / f"{PREFIX}-v{args.version}-{kind}.zip"
        manifest = write_zip(target, files, args.version, kind)
        count = verify(target)
        summary.append({"archive": target.name, "files": manifest["files"], "entries": count, "bytes": target.stat().st_size})

    sums = []
    for archive in sorted(OUT.glob("*.zip")):
        sums.append(f"{sha256_bytes(archive.read_bytes())}  {archive.name}")
    (OUT / "SHA256SUMS.txt").write_text("\n".join(sums) + "\n", encoding="utf-8")
    print(json.dumps({"version": args.version, "archives": summary, "checksums": sums}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    sys.exit(main())
