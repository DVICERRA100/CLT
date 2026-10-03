"""Package the validated builder source, original sources, and focused evidence."""
from pathlib import Path
import argparse,hashlib,json,zipfile
root=Path(__file__).resolve().parent
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output-dir',type=Path,default=root.parent/'deliverables')
args=parser.parse_args()
out=args.output_dir
out.mkdir(exist_ok=True)
manifest_path=root/'qa'/'builder-release-evidence.json'
if not manifest_path.exists():
    raise SystemExit('Integrated release evidence is missing; no package created.')
evidence=json.loads(manifest_path.read_text())
if evidence.get('ready') is not True:
    raise SystemExit('Integrated acceptance is not yet ready; no package created.')
resolution_path=root/'qa'/'live-desktop-release'/'results.json'
if not resolution_path.exists() or json.loads(resolution_path.read_text()).get('ready') is not True:
    raise SystemExit('Desktop live building acceptance is not yet ready; no package created.')
resolution=json.loads(resolution_path.read_text())
runtime_hashes=resolution.get('runtimeSourceHashes',{})
if not runtime_hashes:
    raise SystemExit('Verified runtime/source snapshot is missing; no package created.')
for name,digest in runtime_hashes.items():
    if hashlib.sha256((root/name).read_bytes()).hexdigest()!=digest:
        raise SystemExit(f'Source changed after verified code freeze: {name}')
hashes=json.loads((root/'qa'/'builder-source-hashes.json').read_text())
for name,digest in hashes.items():
    if hashlib.sha256((root/name).read_bytes()).hexdigest()!=digest:
        raise SystemExit(f'Protected source file changed: {name}')
required=['AGENTS.md','REBUILD-INTENT.md','LIVE-DESKTOP-INTENT.md','LIVE-DESKTOP-VERIFICATION.md',
          'AUDIT-RESOLUTION-INTENT.md','AUDIT-RESOLUTION.md',
          'BUILDER-VERIFICATION.md','visualizer/index.html','visualizer/legacy.html',
          'visualizer/builder-app.mjs','visualizer/builder-model.mjs','visualizer/builder-build.mjs',
          'visualizer/builder-canvas.mjs','visualizer/builder-assist.mjs','visualizer/builder-store.mjs',
          'visualizer/builder-assist-worker.mjs','visualizer/builder-session.mjs','visualizer/server.mjs',
          'visualizer/vendor/three.module.js','visualizer/vendor/three.core.js',
          'visualizer/vendor/OrbitControls.js','visualizer/vendor/THREE-LICENSE.txt',
          'qa/builder-main.png','qa/builder-comparison.png','qa/builder-release-evidence.json',
          'qa/audit-resolution/baseline/results.json','qa/live-desktop-release/results.json']
for name in required:
    if not (root/name).is_file():raise SystemExit(f'Missing deliverable: {name}')
path=out/'sterling-house-builder-v3.zip'
excluded={'.venv','node_modules','__pycache__','.git','.DS_Store'}
keep_images={'qa/builder-main.png','qa/builder-comparison.png'}
fresh_images={str(p.relative_to(root)) for p in (root/'qa/live-desktop-release').glob('*.png')}
keep_images.update(fresh_images)
# Historical reports embed their own screenshot galleries. Keep them in the
# original workspace, while the portable release carries current QA evidence.
excluded_reports={'qa/ux-audit-2026-10-02/guided-workflow-review.html',
                  'qa/ux-audit-2026-10-02/guided-workflow-review.pdf'}
files=[]
for item in sorted(root.rglob('*')):
    rel=item.relative_to(root)
    if item.is_symlink() or not item.is_file() or any(part in excluded for part in rel.parts):continue
    if item.suffix in {'.zip','.pyc'}:continue
    if str(rel) in excluded_reports:continue
    # Keep original PDFs and all source/data/test/docs. Historical generated imagery
    # is redundant and would exceed the requested 20 MB bundle limit.
    if item.suffix.lower() in {'.png','.jpg','.jpeg','.webp','.gif','.mp4','.webm'} and str(rel) not in keep_images:continue
    files.append((item,Path('sterling-clt-foundation')/rel))
with zipfile.ZipFile(path,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
    for source,destination in files:z.write(source,destination)
if path.stat().st_size>=20_000_000:
    path.unlink()
    raise SystemExit('Bundle exceeds the requested 20 MB cap; reduce generated evidence only.')
with zipfile.ZipFile(path) as z:
    assert z.testzip() is None
    names=set(z.namelist())
    assert all('sterling-clt-foundation/'+name in names for name in required)
    # Verify the delivered bytes, not just the working directory's originals.
    for name,digest in hashes.items():
        assert hashlib.sha256(z.read('sterling-clt-foundation/'+name)).hexdigest()==digest
    for name,digest in runtime_hashes.items():
        assert hashlib.sha256(z.read('sterling-clt-foundation/'+name)).hexdigest()==digest
    source_pdfs=list((root/'sources').glob('*.pdf'))
    for source in source_pdfs:
        name='sterling-clt-foundation/'+str(source.relative_to(root))
        assert hashlib.sha256(z.read(name)).digest()==hashlib.sha256(source.read_bytes()).digest()
report={'path':str(path),'bytes':path.stat().st_size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
        'files':len(files),'sourceHashesVerified':len(hashes),'runtimeFilesVerified':len(runtime_hashes),
        'originalPdfsVerified':len(source_pdfs),
        'freshScreenshotsIncluded':len(fresh_images),
        'runtimeAssetsIncluded':True,'zipIntegrity':'passed',
        'omittedHistoricalReports':sorted(excluded_reports)}
(out/'package-manifest.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report,indent=2))
