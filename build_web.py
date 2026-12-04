#!/usr/bin/env python3
"""Build the web frontend (packages/app -> packages/app/dist) only.

Usage: python build_web.py [--install]

Source-mode `start_dev_server.py` serves web assets directly from
`packages/app/dist` (see `packages/cli/src/app-assets.ts`), so frontend edits
only need this Vite bundle step instead of rebuilding the full TUI/CLI binary
via `build_tui.py`.

Restart `startopencode.py` (port 4097) after building because `app-assets.ts`
indexes `packages/app/dist` once at server startup.
"""

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APP = ROOT / "packages" / "app"


def bun_command() -> list[str]:
    exe = shutil.which("bun")
    if exe is None:
        sys.exit("bun not found on PATH")
    # .cmd/.bat shims must go through cmd.exe on Windows
    if exe.lower().endswith((".cmd", ".bat")):
        return ["cmd", "/c", exe]
    return [exe]


def run(args: list[str], cwd: Path) -> None:
    print(f"$ {' '.join(args)}  (cwd={cwd})")
    result = subprocess.run([*bun_command(), *args], cwd=cwd)
    if result.returncode != 0:
        raise SystemExit(f"command failed (exit code {result.returncode}): {' '.join(args)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build packages/app web assets into packages/app/dist")
    parser.add_argument("--install", action="store_true", help="Run `bun install` at repo root first")
    opts = parser.parse_args()

    if opts.install:
        run(["install"], ROOT)

    run(["run", "build"], APP)
    print("Web build complete. Output in: packages\\app\\dist\\")
    print("Restart startopencode.py (port 4097) for the server to pick up new asset filenames.")


if __name__ == "__main__":
    main()
