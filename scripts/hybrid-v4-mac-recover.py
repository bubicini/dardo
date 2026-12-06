#!/usr/bin/env python3
"""One locked, inactive Mac staging inspection. No signers or service launch."""
import fcntl
import getpass
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time

def require(ok, message):
    if not ok:
        raise ValueError(message)

def private(path, directory=True):
    s=path.lstat()
    require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==(0o700 if directory else 0o600), 'Private staged artifact required')
    return path

def stage_path(home, raw):
    base=private(home/'.dardo-v4-migration')
    p=Path(raw)
    require(p.is_absolute() and p.parent==base and re.fullmatch(r'stage\.[A-Za-z0-9]{8}',p.name), 'Explicit private stage path required')
    private(p)
    root=p/'.dardo-custody'/'hybrid-multivenue-release-v1'/'runtime-v4'
    for d in (p/'.dardo-custody',root.parent,root):
        private(d)
    private(p/'helius.sqlite',False)
    return p,root

def locked(stage):
    fd=os.open(stage,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        s=os.fstat(fd)
        require(s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o700,'Private stage lock required')
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        return fd
    except BaseException:
        os.close(fd)
        raise

def main():
    require(sys.platform=='darwin' and (len(sys.argv)==2 or (len(sys.argv)==3 and sys.argv[2]=='--warmup-plan')) and sys.stdin.isatty() and not os.environ.get('CODESPACES') and not os.environ.get('VERCEL'),'Run on local Mac only')
    warmup_plan=len(sys.argv)==3
    stage,root=stage_path(Path.home(),sys.argv[1])
    fd=locked(stage)
    try:
        cwd=Path(__file__).resolve().parent.parent
        env={'PATH':os.environ['PATH'],'HOME':str(Path.home()),'DARDO_HELIUS_BUDGET_DB':str(stage/'helius.sqlite'),'DARDO_V4_STAGE_LOCK_FD':str(fd)}
        def run(name,*args):
            subprocess.run(['node','--experimental-strip-types',str(cwd/'scripts'/name),*map(str,args)],cwd=cwd,env=env,check=True,pass_fds=(fd,))
        run('hybrid-v4-mac-audit.mjs',stage)
        owner=json.loads(private(root/'owner-approval.json',False).read_text())
        require(isinstance(owner['expiresAt'],int),'Invalid lease expiry')
        if time.time()*1000<owner['expiresAt']:
            print('DARDO_V4_MAC_RECOVERY_BLOCKED: previous lease not yet expired; no RPC or journal changes')
            return 1
        key=os.environ.get('HELIUS_API_KEY','').strip()
        if not key:
            key=getpass.getpass('Existing Helius API key (hidden, never saved): ').strip()
        require(1<=len(key)<=256 and not any(c.isspace() for c in key),'Invalid Helius API key')
        env['HELIUS_API_KEY']=key
        if warmup_plan:
            run('hybrid-v4-mac-warmup-plan.mjs',root)
            return 0
        run('hybrid-v4-expired-oracle-recovery.mjs',root,'--apply')
        run('hybrid-multivenue-renewal-check.mjs',root,'--recovery-read-only')
        print('DARDO_V4_MAC_RECOVERY_INSPECTED executionAuthorized=false liveCustodyInstalled=false')
        return 0
    finally:
        os.close(fd)

if __name__=='__main__':
    try:
        sys.exit(main())
    except (ValueError,OSError,KeyError,subprocess.CalledProcessError,KeyboardInterrupt):
        print('DARDO_V4_MAC_RECOVERY_BLOCKED: preserve stage; do not launch or retry blindly',file=sys.stderr)
        sys.exit(1)
