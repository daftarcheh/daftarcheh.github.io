#!/usr/bin/env python3
"""Build the served app from split sources.

Editable sources:
  src/app.js              — application
  src/index.shell.html    — page shell (copy to index.html when the shell changes)
  vendor/*                — mermaid + katex

Usage:
  python3 tools/build.py          # copy src/app.js → app.js
  python3 tools/build.py --check  # verify app.js matches src/app.js
  python3 tools/build.py --shell  # also copy src/index.shell.html → index.html
"""
from __future__ import annotations
import argparse
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'src' / 'app.js'
DST = ROOT / 'app.js'
SHELL_SRC = ROOT / 'src' / 'index.shell.html'
SHELL_DST = ROOT / 'index.html'

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--shell', action='store_true', help='also copy index shell')
    args = ap.parse_args()
    if not SRC.exists():
        print('missing', SRC, file=sys.stderr)
        return 1
    if args.check:
        if not DST.exists() or SRC.read_bytes() != DST.read_bytes():
            print('OUT OF SYNC: src/app.js != app.js')
            return 2
        import json
        rel = json.loads((ROOT / 'version.json').read_text(encoding='utf-8'))['release']
        for path, mark in ((DST, "APP_BUILD = '%s'"), (SHELL_DST, 'app.js?v=%s"'), (ROOT / 'sw.js', "'mizkar-%s'")):
            if mark % rel not in path.read_text(encoding='utf-8'):
                print('OUT OF SYNC: %s is not of release %s' % (path.name, rel))
                return 2
        print('ok: src/app.js matches app.js')
        return 0
    # one version in every file: a page and a code of two releases must be able to tell (see APP_BUILD in src/app.js)
    import json, re
    rel = json.loads((ROOT / 'version.json').read_text(encoding='utf-8'))['release']
    for path, rule, now in (
        (SRC, r"APP_BUILD = '[^']*'", "APP_BUILD = '%s'" % rel),
        (SHELL_SRC, r'<script src="app\.js\?v=[^"]*"', '<script src="app.js?v=%s"' % rel),
        (SHELL_SRC, r'(<meta name="app-version" content=")[^"]*', r'\g<1>%s' % rel),
    ):
        old = path.read_text(encoding='utf-8')
        new, n = re.subn(rule, now, old, count=1)
        if n != 1:
            print('no version to stamp in', path, file=sys.stderr)
            return 1
        if new != old:
            path.write_text(new, encoding='utf-8')
    shutil.copy2(SRC, DST)
    print('copied src/app.js → app.js (%d KB)' % (DST.stat().st_size // 1024))
    # the worker's cache name follows version.json, or phones keep serving the old app.js forever
    sw = ROOT / 'sw.js'
    text = sw.read_text(encoding='utf-8')
    fixed = re.sub(r"var CACHE = 'mizkar-[^']*'", "var CACHE = 'mizkar-%s'" % rel, text, count=1)
    import hashlib
    names = re.findall(r"'([^']+)'", re.search(r'var ASSETS = \[(.*?)\];', fixed, re.S).group(1))
    digest = hashlib.sha256(b''.join((ROOT / n).read_bytes() for n in names)).hexdigest()[:12]
    fixed = re.sub(r"var ASSETS_V = '[^']*'", "var ASSETS_V = '%s'" % digest, fixed, count=1)
    if fixed != text:
        sw.write_text(fixed, encoding='utf-8')
        print('sw.js cache → mizkar-%s' % rel)
    if args.shell:
        if not SHELL_SRC.exists():
            print('missing', SHELL_SRC, file=sys.stderr)
            return 1
        shutil.copy2(SHELL_SRC, SHELL_DST)
        print('copied src/index.shell.html → index.html')
    # the Obsidian plugin carries the app's own right-to-left code and fonts: rebuilt with every app build
    import importlib.util
    spec = importlib.util.spec_from_file_location('obsidian_build', ROOT / 'tools' / 'obsidian.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod.main()
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
