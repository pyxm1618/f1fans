"""Scan user-delivered local public artifacts, not media contents or third-party databases."""
from pathlib import Path
dist=Path('dist')
if not (dist/'index.html').is_file():
    raise SystemExit('Build dist first')
restricted=['api.openf1.org','api.jolpi.ca','api.met.no','recording_url','__fixture.js','original test','原创合成 · 仅本机验收','starting_grid?session_key','transcription_url','f1-prod-secret']
scanned=0
for p in dist.rglob('*'):
    if p.is_file() and p.suffix in ('.html','.css','.js','.json','.xml'):
        body=p.read_text(encoding='utf8')
        for needle in restricted:
            if needle in body:raise SystemExit(f'Unexpected restricted marker {needle}: {p}')
        scanned+=1
print(f'{scanned} HTML/JS/CSS/JSON/XML artifacts: restricted-source and synthetic-data deny list clean.')
