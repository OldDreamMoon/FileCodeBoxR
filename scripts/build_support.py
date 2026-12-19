"""Shared, explicit Go build policy for builds, checks and releases."""

from dataclasses import asdict, dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

REPO = Path(__file__).resolve().parents[1]
LINKER_SENTINEL = b'filecodebox: unreachable dynamic-method retention sentinel'
STORAGE_BACKENDS = ('local', 's3', 'webdav', 'onedrive')


def sha_file(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


@dataclass(frozen=True)
class BuildOptions:
    sqlite: str = 'purego'
    reflection: str = 'on'
    assets: str = 'zip'
    msgpack: bool = False
    race: bool = False
    goos: str = 'linux'
    goarch: str = 'amd64'
    cc: str = ''
    extra_tags: tuple = ()


def add_build_arguments(parser):
    parser.add_argument('--sqlite', choices=['purego', 'native', 'system'], default='purego')
    parser.add_argument('--reflection', choices=['on', 'off', 'gorm', 'validator'], default='on',
                        help='on fixes both reflection roots; off is the upstream control')
    parser.add_argument('--assets', choices=['zip', 'raw'], default='zip')
    parser.add_argument('--msgpack', action='store_true', help='enable MessagePack build tag for compatibility comparisons')
    parser.add_argument('--cc', default='', help='C compiler for a native SQLite build')
    parser.add_argument('--extra-tags', default='', help='additional tags, e.g. sqlite_compat for cross-driver tests')
    parser.add_argument('--goos', choices=['linux'], default='linux')
    parser.add_argument('--goarch', choices=['amd64', 'arm64'], default='amd64')


def options_from_args(args):
    return BuildOptions(sqlite=args.sqlite, reflection=args.reflection, assets=args.assets,
                        msgpack=args.msgpack,
                        race=getattr(args, 'race', False), cc=args.cc,
                        goos=args.goos, goarch=args.goarch,
                        extra_tags=tuple(filter(None, args.extra_tags.split(','))))


def build_environment(options):
    env = dict(os.environ, GOOS=options.goos, GOARCH=options.goarch, GOAMD64='v1',
               CGO_ENABLED='1' if options.sqlite != 'purego' or options.race else '0',
               GOWORK='off', GOFLAGS='')
    if options.cc:
        env['CC'] = options.cc
    return env


def pack_frontend():
    """Match go:embed dist/* dist/assets/*, including Vite helper chunks."""
    dist = REPO / 'web/dist'
    if not (dist / 'index.html').is_file():
        raise RuntimeError('web/dist/index.html is missing; run make build-web first')
    paths = []
    for path in sorted(dist.rglob('*')):
        parts = path.relative_to(dist).parts
        # Go includes explicit glob matches even when they start with '_'.
        # Vite emits _commonjsHelpers under assets; omitting it breaks lazy
        # imports such as FileSaver despite an otherwise working homepage.
        descendants = parts[2:] if parts[0] == 'assets' else parts[1:]
        if any(part.startswith(('.', '_')) for part in descendants):
            continue
        if path.is_symlink():
            raise RuntimeError('frontend assets must not contain symlinks: ' + str(path))
        if path.is_file():
            paths.append(path)
    target = REPO / 'web/dist.zip'
    with tempfile.NamedTemporaryFile(dir=target.parent, suffix='.zip', delete=False) as output:
        temporary = Path(output.name)
    try:
        with zipfile.ZipFile(temporary, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
            for path in paths:
                info = zipfile.ZipInfo(path.relative_to(dist).as_posix(), date_time=(1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        if not target.exists() or sha_file(target) != sha_file(temporary):
            temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)
    return {'files': len(paths), 'raw_bytes': sum(p.stat().st_size for p in paths),
            'archive_bytes': target.stat().st_size, 'archive_sha256': sha_file(target)}


def tree_hashes(root):
    return {p.relative_to(root).as_posix(): sha_file(p) for p in sorted(root.rglob('*')) if p.is_file()}


def prepare_gorm(env):
    """Patch a checked module copy, never GOMODCACHE or the project's go.mod."""
    patch_dir = REPO / 'build/patches'
    spec = json.loads((patch_dir / 'gorm-hooks.json').read_text())
    if sha_file(patch_dir / spec['patch']) != spec['patch_sha256']:
        raise RuntimeError('GORM patch changed without updating its reviewed hash specification')
    module = json.loads(subprocess.check_output(
        ['go', 'list', '-mod=readonly', '-m', '-json', spec['module']], cwd=REPO, env=env, text=True))
    if module.get('Version') != spec['version'] or module.get('Replace'):
        raise RuntimeError('GORM changed: review build/patches/gorm-hooks.patch against the new upstream; '
                           'use --reflection off for an explicit unpatched control')
    if not module.get('Dir'):
        module = json.loads(subprocess.check_output(
            ['go', 'mod', 'download', '-json', spec['module'] + '@' + spec['version']],
            cwd=REPO, env=env, text=True))
    source = Path(module['Dir'])
    if sha_file(source / spec['file']) != spec['source_sha256']:
        raise RuntimeError('GORM source hash differs from the reviewed patch input')
    cache = REPO / 'bin/build-modules'
    cache.mkdir(parents=True, exist_ok=True)
    identity = spec['version'] + '-' + spec['patched_sha256'][:16]
    mirror = cache / ('gorm-' + identity)
    hashes = cache / ('gorm-' + identity + '.json')
    if mirror.exists():
        if not hashes.is_file() or tree_hashes(mirror) != json.loads(hashes.read_text()):
            raise RuntimeError('generated GORM copy was modified; remove only ' + str(mirror) + ' and rebuild')
    else:
        with tempfile.TemporaryDirectory(dir=cache, prefix='gorm-prepare-') as temporary:
            copied = Path(temporary) / 'module'
            shutil.copytree(source, copied)
            copied.chmod(0o755)
            for directory in copied.rglob('*'):
                if directory.is_dir():
                    directory.chmod(0o755)
            changed = copied / spec['file']
            changed.chmod(0o644)
            subprocess.run(['patch', '--batch', '--fuzz=0', '-p1', '-i', str(patch_dir / spec['patch'])],
                           cwd=copied, check=True, stdout=subprocess.DEVNULL)
            if sha_file(changed) != spec['patched_sha256']:
                raise RuntimeError('GORM patch output hash differs from the reviewed result')
            copied.rename(mirror)
        hashes.write_text(json.dumps(tree_hashes(mirror), sort_keys=True, indent=2) + '\n')
    # Key the modfile by both dependency files, so matrix and regression builds
    # cannot reuse a modfile from before a go get/go mod tidy operation.
    key = hashlib.sha256((REPO / 'go.mod').read_bytes() + (REPO / 'go.sum').read_bytes()).hexdigest()[:16]
    modfile = cache / ('project-' + key + '.mod')
    expected = (REPO / 'go.mod').read_text().rstrip() + '\n\nreplace ' + spec['module'] + ' ' + spec['version'] + ' => ./' + mirror.relative_to(REPO).as_posix() + '\n'
    if not modfile.exists() or modfile.read_text() != expected:
        modfile.write_text(expected)
    shutil.copyfile(REPO / 'go.sum', modfile.with_suffix('.sum'))
    return modfile, dict(spec, module_sum=module.get('Sum'), patch_sha256=sha_file(patch_dir / spec['patch']))


def check_validation_tags():
    # The official upstream tag intentionally panics if validateFn is used.
    # Catch literal usages in application code before building the release.
    for folder in ['cmd', 'internal', 'pkg']:
        for path in (REPO / folder).rglob('*.go'):
            if not path.name.endswith('_test.go') and re.search(r'["`][^"\n`]*\bvalidateFn\b', path.read_text()):
                raise RuntimeError(str(path.relative_to(REPO)) + ': validateFn requires --reflection off or an explicit registered validator')


def prepare_build(options):
    env = build_environment(options)
    tags = ['sizecheck']
    controlled_tags = {'sizecheck', 'nomsgpack', 'validator_novalidatefn', 'sqlite_native', 'libsqlite3', 'webzip'}
    if any(tag in {'opendal', 'no_opendal'} for tag in options.extra_tags):
        raise RuntimeError('OpenDAL build tags are retired; only local, s3, webdav, and onedrive are supported')
    if any(not re.fullmatch(r'[A-Za-z0-9_]+', tag) or tag in controlled_tags for tag in options.extra_tags):
        raise RuntimeError('invalid extra tag or build-policy override; use the named build options')
    tags.extend(options.extra_tags)
    if not options.msgpack:
        tags.append('nomsgpack')
    if options.reflection in ['on', 'validator']:
        check_validation_tags()
        tags.append('validator_novalidatefn')
    if options.sqlite != 'purego':
        tags.append('sqlite_native')
    if options.sqlite == 'system':
        tags.append('libsqlite3')
    metadata = {'options': asdict(options), 'storage_backends': list(STORAGE_BACKENDS),
                'go': subprocess.check_output(['go', 'version'], text=True).strip()}
    if options.assets == 'zip':
        metadata['frontend'] = pack_frontend()
        tags.append('webzip')
    flags = ['-mod=readonly', '-trimpath', '-buildvcs=false', '-tags=' + ','.join(tags)]
    if options.race:
        flags.append('-race')
    if options.reflection in ['on', 'gorm']:
        modfile, metadata['gorm_patch'] = prepare_gorm(env)
        flags.append('-modfile=' + str(modfile.relative_to(REPO)))
    metadata['tags'] = tags
    metadata['environment'] = {key: env.get(key, '') for key in ['GOOS', 'GOARCH', 'GOAMD64', 'CGO_ENABLED', 'CC', 'CGO_CFLAGS', 'CGO_LDFLAGS', 'GOWORK', 'GOFLAGS']}
    return env, flags, metadata


def inspect_server(binary, options):
    contents = Path(binary).read_bytes()
    retained = LINKER_SENTINEL in contents
    if options.reflection == 'on' and retained:
        raise RuntimeError('the linker retained the unreachable method sentinel: a new dynamic reflection root '
                           'may have disabled method elimination; investigate before accepting a larger release')
    build_info = subprocess.check_output(['go', 'version', '-m', str(binary)], text=True)
    modules = [fields[1] for line in build_info.splitlines()
               if len(fields := line.split()) >= 2 and fields[0] == 'dep']
    archived = [module for module in modules if module.startswith('github.com/apache/opendal')]
    if archived:
        raise RuntimeError('server links archived OpenDAL dependencies: ' + ', '.join(archived))
    retired_http = [module for module in modules if module == 'github.com/gin-gonic/gin']
    if retired_http:
        raise RuntimeError('server unexpectedly links retired Gin dependency: ' + ', '.join(retired_http)
                           + '; use internal/api/httpx instead')
    return {'bytes': len(contents), 'sha256': hashlib.sha256(contents).hexdigest(),
            'dynamic_method_sentinel_retained': retained, 'archived_storage_dependencies': archived}
