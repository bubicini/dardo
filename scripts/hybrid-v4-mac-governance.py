#!/usr/bin/env python3
"""Mac-only staged governance. Decrypted admin/risk material never written to disk."""
import getpass
import importlib.util
import os
from pathlib import Path
import resource
import shutil
import subprocess
import sys

def module(name, filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
r=module('recover','hybrid-v4-mac-recover.py')
g=module('material','v4-governance-material.py')
CONSENT='WARMUP_AND_RENEW_CLAUDIA_DEVNET_ONLY'

def main():
    r.require(sys.platform=='darwin' and sys.stdin.isatty() and not os.environ.get('CODESPACES') and not os.environ.get('VERCEL'),'Run on local Mac only')
    r.require(len(sys.argv) in (3,4),'Explicit governance mode and stage required')
    mode=sys.argv[2]
    r.require((mode=='--reconcile' and len(sys.argv)==3) or (mode in ('--plan','--renew') and len(sys.argv)==4),'Invalid governance arguments')
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    os.umask(0o077)
    stage,root=r.stage_path(Path.home(),sys.argv[1])
    lock=r.locked(stage)
    try:
        cwd=Path(__file__).resolve().parent.parent
        env={'PATH':os.environ['PATH'],'HOME':str(Path.home()),'DARDO_HELIUS_BUDGET_DB':str(stage/'helius.sqlite'),'DARDO_V4_STAGE_LOCK_FD':str(lock),'DARDO_V4_RPC_PACING':'1'}
        subprocess.run(['node','scripts/hybrid-v4-mac-audit.mjs',str(stage)],cwd=cwd,env=env,check=True,pass_fds=(lock,))
        key=os.environ.get('HELIUS_API_KEY','').strip() or getpass.getpass('Existing Helius API key (hidden, never saved): ').strip()
        r.require(1<=len(key)<=256 and not any(c.isspace() for c in key),'Invalid Helius key')
        env['HELIUS_API_KEY']=key
        cmd=['node','--experimental-strip-types','scripts/hybrid-v4-mac-governance.mjs',str(root),mode]
        if mode=='--reconcile':
            subprocess.run(cmd,cwd=cwd,env=env,check=True,pass_fds=(lock,))
            return
        if mode=='--renew':
            print('Devnet ONLY: up to 100 oracle writes in 8 minutes, plus ONE governance renewal (max fee 20000 lamports). No trading. Keep old Codespace stopped. Economics remain unverified.')
            r.require(input('Type '+CONSENT+': ')==CONSENT,'Governance consent declined')
            cmd.append(CONSENT)
        age=Path.home()/'.local/bin/age'
        if not age.is_file() or not os.access(age,os.X_OK):
            age=shutil.which('age')
        r.require(age,'Existing age binary required')
        print('Unlock the verified encrypted backup locally. Governance keys will not be written to disk.')
        material=g.load_material(Path(sys.argv[3]).expanduser(),age)
        try:
            subprocess.run(cmd,input=material,cwd=cwd,env=env,check=True,pass_fds=(lock,))
        finally:
            del material
    finally:
        os.close(lock)

if __name__=='__main__':
    try:
        main()
    except (Exception,KeyboardInterrupt):
        print('DARDO_V4_MAC_GOVERNANCE_BLOCKED: preserve stage; do not launch again or retry an uncertain signature',file=sys.stderr)
        sys.exit(1)
