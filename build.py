#!/usr/bin/env python3
"""Validate local extension references and make a source bundle; never installs it."""
from pathlib import Path
import argparse
import ast
import hashlib
import json
import re
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
EXT = ROOT / 'extension'
PACKAGE_ROOTS = {'extension', 'native', 'README.md', '连接本机AI.command'}
# Keep the release layout stable for users updating an unpacked installation.
ARCHIVE_ROOT = 'X统一助手 2'

def validate():
    manifest = json.loads((EXT / 'manifest.json').read_text())
    paths = [manifest['background']['service_worker'], manifest['options_page'], manifest['action']['default_popup']]
    paths += list(manifest.get('icons', {}).values())
    for entry in manifest.get('content_scripts', []):
        paths += entry.get('js', []) + entry.get('css', [])
    for value in paths:
        assert (EXT / value).is_file(), 'Missing manifest resource: ' + value
    scripts = list(EXT.rglob('*.js'))
    for script in scripts:
        result = subprocess.run(['node', '--check', str(script)], capture_output=True, text=True)
        if result.returncode:
            raise ValueError(result.stderr)
        source = script.read_text()
        for specifier in re.findall(r'(?:import\s+(?:[^;\n]+?\s+from\s+)?|export\s+[^;\n]+?\s+from\s+)[\'"](\.[^\'"]+)[\'"]', source):
            assert (script.parent / specifier).is_file(), f'Missing import: {script.relative_to(EXT)} -> {specifier}'
    for html in EXT.rglob('*.html'):
        for value in re.findall(r'<(?:script|link)\b[^>]*\b(?:src|href)=[\'"]([^\'"]+)', html.read_text()):
            if ':' not in value and not value.startswith('#'):
                resource = value.split('?')[0]
                resolved = EXT / resource.lstrip('/') if resource.startswith('/') else html.parent / resource
                assert resolved.is_file(), f'Missing HTML resource: {html.name} -> {value}'
    for source in (ROOT / 'native').glob('*.py'):
        ast.parse(source.read_text(), filename=str(source))
    return {'manifest_resources': len(paths), 'javascript_files': len(scripts), 'status': 'PASS'}

def package():
    version = json.loads((EXT / 'manifest.json').read_text())['version']
    target = ROOT.parent / f'X统一助手-{version}.zip'
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
        # 只打包安装所需内容；验证截图、测试、历次报告和 backups/ 不进安装包。
        for path in sorted(ROOT.rglob('*')):
            relative = path.relative_to(ROOT)
            if relative.parts[0] not in PACKAGE_ROOTS:
                continue
            if not path.is_file() or any(part in {'.DS_Store', '__pycache__', 'test-results', '.pytest_cache'} for part in relative.parts):
                continue
            if path.suffix in {'.pyc', '.pyo'}:
                continue
            archive.write(path, str(Path(ARCHIVE_ROOT) / relative))
    return {'file': str(target), 'bytes': target.stat().st_size, 'sha256': hashlib.sha256(target.read_bytes()).hexdigest()}

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--zip', action='store_true', help='After validation, create ZIP alongside this folder')
    args = parser.parse_args()
    print(json.dumps(validate(), ensure_ascii=False))
    if args.zip:
        print(json.dumps(package(), ensure_ascii=False))
