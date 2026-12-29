# SPDX-License-Identifier: MPL-2.0
"""Build a relocatable distribution for each pinned Node runtime."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SUMS = {name: h for h, name in (line.split() for line in
        (ROOT / 'tools/node-sums.txt').read_text().splitlines())}


def build(filename, staging, out):
    version, platform = filename[5:].split('-', 1)
    target = platform.removesuffix('.tar.xz').removesuffix('.zip')
    system, arch, *_ = target.split('-')
    win = system == 'win'
    suffix = '.exe' if win else ''
    name = 'CrispEmu-' + target
    print('Building', name, flush=True)
    with tempfile.TemporaryDirectory() as temp:
        dest = Path(temp) / name
        runtime = dest / 'runtime'
        runtime.mkdir(parents=True)
        archive = Path(temp) / filename
        subprocess.run(['curl', '--fail', '--retry', '3', '--silent', '--show-error',
                        '-o', archive, f'https://nodejs.org/dist/{version}/{filename}'], check=True)
        with archive.open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != SUMS[filename]:
                raise ValueError('Runtime checksum mismatch for ' + filename)
        folder = filename.removesuffix('.tar.xz').removesuffix('.zip')
        members = {'LICENSE': 'LICENSE', 'node.exe' if win else 'bin/node': 'node' + suffix}
        if win:
            with zipfile.ZipFile(archive) as z:
                for source, output in members.items():
                    (runtime / output).write_bytes(z.read(folder + '/' + source))
        else:
            with tarfile.open(archive, 'r:xz') as tar:
                for source, output in members.items():
                    with tar.extractfile(folder + '/' + source) as f, (runtime / output).open('wb') as dst:
                        shutil.copyfileobj(f, dst)
            (runtime / 'node').chmod(0o755)
        env = dict(os.environ, GOOS='windows' if win else system,
                   GOARCH='amd64' if arch == 'x64' else arch, CGO_ENABLED='0')
        launcher = dest / ('crispemu' + suffix)
        subprocess.run(['go', 'build', '-trimpath', '-o', launcher, 'tools/launcher.go'], env=env, check=True)
        goroot = Path(subprocess.check_output(['go', 'env', 'GOROOT'], text=True).strip())
        # Homebrew uses libexec as GOROOT and keeps LICENSE in its parent.
        license_path = goroot / 'LICENSE'
        if not license_path.exists() and goroot.name == 'libexec':
            license_path = goroot.parent / 'LICENSE'
        shutil.copy(license_path, dest / 'GO-LICENSE')
        shutil.copytree(staging, dest / 'app')
        shutil.copy('tools/launcher.go', dest)
        shutil.copy('README.md', dest)
        if target == 'linux-x64' and os.uname().sysname == 'Linux' and os.uname().machine == 'x86_64':
            subprocess.run([launcher, 'trace', '--at', '2'], check=True, stdout=subprocess.DEVNULL)
            echo = subprocess.check_output([launcher, 'pc', '--demo', '--guest-ms', '8', '--serial-in', '4:88'])
            if echo != b'386 demo ready\r\nX':
                raise ValueError('Unexpected PC output')
        if win:
            return Path(shutil.make_archive(str(out / name), 'zip', temp, name))
        result = out / (name + '.tar.gz')
        with tarfile.open(result, 'w:gz', compresslevel=3) as bundle:
            bundle.add(dest, arcname=name)
        return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--target', help='Build only this target, e.g. darwin-arm64')
    args = parser.parse_args()
    os.chdir(ROOT)
    targets = [f for f in SUMS if not args.target or f.endswith(('-' + args.target + '.tar.xz', '-' + args.target + '.zip'))]
    if not targets:
        parser.error('Unknown target')
    out = ROOT / 'dist'
    out.mkdir()
    with tempfile.TemporaryDirectory() as temp:
        stage = Path(temp) / 'CrispEmu'
        subprocess.run(['node', 'vendor.js', stage, 'pc-emulator'], check=True)
        results = [Path(shutil.make_archive(str(out / 'CrispEmu-portable'), 'zip', temp, stage.name))]
        results.extend(build(f, stage, out) for f in targets)
        with (out / 'SHA256SUMS').open('w') as sums:
            for path in results:
                with path.open('rb') as f:
                    print(hashlib.file_digest(f, 'sha256').hexdigest(), path.name, sep='  ', file=sums)


if __name__ == '__main__':
    main()
