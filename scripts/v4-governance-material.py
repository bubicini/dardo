"""Read only two governance keys from the authenticated encrypted archive in memory."""
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import tarfile

KEYS = {'.dardo-custody/dardo-admin-keypair.json': 'admin',
        '.dardo-custody/dardo-risk-keypair.json': 'risk'}
EXPECTED = '53d8821c39d7a1d347f1423a5397a9d3378759434b5733df66f45ed0a20abb11'

def require(ok, message):
    if not ok:
        raise ValueError(message)

def read_material(stream):
    seen, keys, total = set(), {}, 0
    with gzip.GzipFile(fileobj=stream, mode='rb') as gz:
        with tarfile.open(fileobj=gz, mode='r|') as archive:
            for member in archive:
                name = member.name.rstrip('/')
                p = PurePosixPath(name)
                require(name == str(p) and not p.is_absolute() and '..' not in p.parts and name not in seen, 'Invalid archive path')
                seen.add(name)
                total += member.size
                require(len(seen) <= 10000 and 0 <= member.size <= 128 * 1024 * 1024 and total <= 512 * 1024 * 1024, 'Archive bounds exceeded')
                if name not in KEYS:
                    continue
                require(member.isfile() and 0 < member.size <= 4096, 'Invalid governance key member')
                with archive.extractfile(member) as src:
                    value = json.loads(src.read(4097))
                require(isinstance(value, list) and len(value) == 64 and all(type(n) is int and 0 <= n <= 255 for n in value), 'Invalid governance key encoding')
                keys[KEYS[name]] = value
        while gz.read(1024*1024):
            pass
    require(set(keys) == set(KEYS.values()), 'Missing governance key')
    return json.dumps(keys, separators=(',', ':')).encode('utf8')

def load_material(path, age):
    # Same file descriptor is hashed and then given to age, avoiding path replacement.
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as encrypted:
        s = os.fstat(encrypted.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid == os.getuid() and 0 < s.st_size <= 64*1024*1024, 'Invalid encrypted archive')
        digest = hashlib.sha256()
        for chunk in iter(lambda: encrypted.read(1024*1024), b''):
            digest.update(chunk)
        require(digest.hexdigest() == EXPECTED, 'Wrong or stale backup hash')
        encrypted.seek(0)
        proc = subprocess.Popen([str(age), '-d'], stdin=encrypted, stdout=subprocess.PIPE)
        try:
            material = read_material(proc.stdout)
            require(proc.wait() == 0, 'Archive decryption failed')
            return material
        finally:
            proc.stdout.close()
            if proc.poll() is None:
                proc.terminate()
                proc.wait()
