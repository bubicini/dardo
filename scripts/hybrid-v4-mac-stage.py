#!/usr/bin/env python3
"""Extract only stopped V4 operational state; never install live custody."""
import gzip
import hashlib
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sys
import tarfile
import tempfile

PREFIX = '.dardo-custody/hybrid-multivenue-release-v1/runtime-v4/'
KEYS = {'.dardo-custody/dardo-oracle-keypair.json', '.dardo-custody/dardo-keeper-keypair.json'}
REQUIRED = KEYS | {'helius.sqlite'} | {PREFIX + n for n in ('manifest.json','adaptive_perps.json','operational-plan.json','oracle-approval.json','owner-approval.json','keeper-approval.json','oracle.sqlite','owner.sqlite','keeper.sqlite')}
MAX_FILE = 128 * 1024 * 1024
MAX_TOTAL = 256 * 1024 * 1024

def require(ok, message):
    if not ok:
        raise ValueError(message)

def stage(stream, dest):
    seen, copied, total = set(), set(), 0
    with gzip.GzipFile(fileobj=stream, mode='rb') as gz:
        with tarfile.open(fileobj=gz, mode='r|') as archive:
            for member in archive:
                name = member.name.rstrip('/')
                p = PurePosixPath(name)
                require(name == str(p) and not p.is_absolute() and '..' not in p.parts and name not in seen, 'Unsafe or duplicate archive path')
                seen.add(name)
                require(len(seen) <= 10000, 'Archive member bound')
                selected = name in REQUIRED or (name.startswith(PREFIX) and re.fullmatch(r'renewal-[a-f0-9]{64}\.json', name[len(PREFIX):]))
                if name.startswith(PREFIX) and name.endswith(('-wal','-shm','-journal')):
                    raise ValueError('Unexpected operational journal sidecar')
                if not selected:
                    continue
                require(member.isfile() and 0 < member.size <= MAX_FILE, 'Invalid selected archive member')
                total += member.size
                require(total <= MAX_TOTAL, 'Archive size bound')
                target = dest.joinpath(*p.parts)
                target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                with archive.extractfile(member) as src, target.open('xb') as out:
                    os.fchmod(out.fileno(), 0o600)
                    shutil.copyfileobj(src, out, length=1024*1024)
                require(target.stat().st_size == member.size, 'Incomplete archive member')
                copied.add(name)
        while gz.read(1024*1024):
            pass
    require(REQUIRED <= copied, 'Operational archive missing required files')
    for directory, dirs, _ in os.walk(dest):
        os.chmod(directory, 0o700)
    return len(copied)

def main():
    require(len(sys.argv) == 2, 'Staging directory required')
    dest = Path(sys.argv[1])
    require(dest.is_absolute() and dest.is_dir() and not dest.is_symlink() and not any(dest.iterdir()) and dest.stat().st_uid == os.getuid() and dest.stat().st_mode & 0o777 == 0o700, 'Empty private staging directory required')
    count = stage(sys.stdin.buffer, dest)
    print('DARDO_V4_ARCHIVE_EXTRACTED files=%d executionAuthorized=false' % count)

if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('DARDO_V4_ARCHIVE_BLOCKED: invalid or incomplete archive; no live custody installed', file=sys.stderr)
        sys.exit(1)
