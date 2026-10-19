#!/usr/bin/env python3
"""Check local Markdown links and fenced shell/JSON syntax, without running examples."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
SKIP = {'node_modules', '.next', 'target', 'data', '.git', '__pycache__',
        'playwright-report', 'test-results'}
LINK = re.compile(r'(?<!!)\[[^\]\n]+\]\(([^\s)]+)(?:\s+"[^"]*")?\)')
FENCE = re.compile(r'^```(bash|sh|json)\s*\n(.*?)^```', re.MULTILINE | re.DOTALL)

def markdown_files():
    for folder in (ROOT / 'actix', ROOT / 'front'):
        for directory, children, files in os.walk(folder):
            children[:] = sorted(name for name in children if name not in SKIP)
            for name in sorted(files):
                if name.endswith('.md'):
                    yield Path(directory) / name

def validate():
    errors = []
    count = 0
    examples = 0
    bash = shutil.which('bash')
    for path in markdown_files():
        count += 1
        content = path.read_text(encoding='utf-8')
        relative = path.relative_to(ROOT)
        # Fenced source often contains link-looking examples; it is not navigation.
        prose = re.sub(r'^```[^\n]*\n.*?^```', '', content,
                       flags=re.MULTILINE | re.DOTALL)
        for match in LINK.finditer(prose):
            target = match.group(1).strip('<>')
            url = urlsplit(target)
            if url.scheme or url.netloc or not url.path:
                continue
            destination = (path.parent / unquote(url.path)).resolve()
            if not destination.exists():
                errors.append(f'{relative}: missing link target {target}')
        for match in FENCE.finditer(content):
            language, source = match.groups()
            examples += 1
            line = content[:match.start()].count('\n') + 1
            if language == 'json':
                try:
                    json.loads(source)
                except json.JSONDecodeError as exc:
                    errors.append(f'{relative}:{line}: invalid JSON: {exc}')
            elif bash:
                result = subprocess.run([bash, '-n'], input=source, text=True,
                                        capture_output=True, timeout=10, check=False)
                if result.returncode:
                    errors.append(f'{relative}:{line}: shell syntax: {result.stderr.strip()}')
    return errors, count, examples, bool(bash)

if __name__ == '__main__':
    errors, files, examples, has_bash = validate()
    for error in errors:
        print(error, file=sys.stderr)
    print(f'Checked {files} Markdown files and {examples} fenced shell/JSON examples.')
    print('Local file links only; anchors, external URLs and runtime behavior are not validated.')
    if not has_bash:
        print('Bash unavailable: shell syntax checks skipped.')
    sys.exit(bool(errors))
