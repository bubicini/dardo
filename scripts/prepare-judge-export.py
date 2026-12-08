#!/usr/bin/env python3
"""Prepare a PRIVATE, source-only judge review snapshot. No publish, network, or secret output."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import tempfile

SOURCE = "af8544fc7055864ce45130666775dd5828129c64"
os.umask(0o077)
def git(*args):
    return subprocess.check_output(["git", *args])
root = Path(git("rev-parse", "--show-toplevel").decode().strip())
os.chdir(root)
assert git("rev-parse", SOURCE+"^{commit}").decode().strip() == SOURCE
# Deliberate review snapshot, not a mirror. Omit all history, private runbooks,
# deployment/custody scripts, runtime files, CI, and founder handoff.
root_files = {"Anchor.toml","Cargo.toml","Cargo.lock","package.json","pnpm-lock.yaml",
              "pnpm-workspace.yaml","rust-toolchain.toml","playwright.config.cjs",".gitignore"}
docs = {"docs/DARDO_R28_TECHNICAL_ARCHITECTURE.md","docs/DARDO_R28_MAINNET_ROADMAP.md",
        "docs/DARDO_R28_TECHNICAL_EVIDENCE.md","docs/PROTOCOL_SPEC.md",
        "docs/RISK_MODEL.md","docs/INVARIANTS.md","docs/THREAT_MODEL.md"}
scripts = {"scripts/product-story-offline.sh","scripts/build-program.sh",
           "scripts/build-fixture.sh","scripts/check-toolchain.sh","scripts/bootstrap-sbpfv3-linux.sh",
           "scripts/bootstrap-solana-linux.sh","scripts/reconcile-submission-devnet.mjs"}
prefixes = ("apps/web/","packages/","programs/","services/","tests/","reference/","docs/licenses/")
deny = re.compile(r"(^|/)(\.env[^/]*|\.git|\.keys|\.dardo[^/]*|node_modules|target|\.next|\.vercel)(/|$)|\.(pem|key|p12|pfx|age|sqlite3?|db|log|csv|zip|tar|gz)$",re.I)
# The exact historical ELF fixture is deliberately excluded, not regenerated.
text_extensions = {".ts",".tsx",".mjs",".mts",".js",".cjs",".rs",".toml",".json",".css",".md",".svg",".txt",".yaml",".yml",".html",".lock",".py",".sh"}
asset = "apps/web/public/r07/dardo-logotipo.png"
out = Path(tempfile.mkdtemp(prefix="dardo-submission-review-", dir=str(Path.home())))
stage = out/"source"
stage.mkdir()
manifest=[]
excluded=[]
flags=[]
patterns = {
 "private-key-header": re.compile(r"-----BEGIN (?:[A-Z ]*PRIVATE KEY|OPENSSH PRIVATE KEY)-----"),
 "credential-token": re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{25,}|sb_secret_[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16})\b"),
 "embedded-rpc-key": re.compile(r"[?&](?:api[-_]?key|token)=[A-Za-z0-9_-]{16,}",re.I),
 "credential-literal": re.compile(r"""(?i)\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|password|private[_-]?key)\b\s*["']?\s*[:=]\s*["'][A-Za-z0-9+/_=-]{20,}["']"""),
 "possible-solana-keypair": re.compile(r"\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]"),
 "url-basic-auth": re.compile(r"https?://[^/\s:@]+:[^/\s@]+@"),
}
def scan(path, raw):
    if path == asset:
        if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
            flags.append({"path":path,"kind":"invalid-png"})
        return
    try:
        s=raw.decode("utf-8")
    except UnicodeDecodeError:
        flags.append({"path":path,"kind":"non-text"})
        return
    for kind, rx in patterns.items():
        for match in rx.finditer(s):
            flags.append({"path":path,"kind":kind,"line":s.count("\n",0,match.start())+1})
for entry in git("ls-tree","-r","-z",SOURCE).split(b"\0"):
    if not entry: continue
    meta, p = entry.split(b"\t",1)
    mode, typ, oid = meta.decode().split()
    path = p.decode("utf-8")
    allowed = path in root_files or path in docs or path in scripts or path.startswith(prefixes)
    if not allowed or deny.search(path):
        excluded.append(path)
        continue
    if typ != "blob" or mode not in ("100644","100755"):
        raise SystemExit("Unsafe git entry: "+path)
    pp = PurePosixPath(path)
    if pp.is_absolute() or ".." in pp.parts or any(x.startswith(".git") and x != ".gitignore" for x in pp.parts):
        raise SystemExit("Unsafe path")
    if path not in root_files and path != asset and pp.suffix not in text_extensions:
        excluded.append(path)
        continue
    raw=git("cat-file","blob",oid)
    if len(raw)>5_000_000:
        raise SystemExit("Oversized file: "+path)
    scan(path,raw)
    dest=stage/path
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_bytes(raw)
    if mode=="100755": dest.chmod(0o700)
    manifest.append({"path":path,"gitBlob":oid,"sha256":hashlib.sha256(raw).hexdigest()})
readme="""# Dardo Protocol — hackathon source review
**Spot liquidity exists. Perps should too.**

Dardo builds capital-efficient perpetuals infrastructure for Solana's emerging assets.
[Interactive Alpha R32](https://dardo-alpha.vercel.app/) ·
[Devnet program](https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet)

This is a curated, history-free source review snapshot of accepted R32
(af8544fc7055864ce45130666775dd5828129c64), not an operational deployment.
Alpha uses virtual SOL and synthetic chart history; the separate private Devnet
pilot finalized 100x long and short open-and-close cycles. No Mainnet execution
or external audit is claimed.

## Source map
- programs/adaptive-perps: Rust/Anchor on-chain custody, positions, risk and settlement.
- packages/sdk and packages/idl: protocol interface and quote math.
- services/hybrid: authenticated oracle, risk/clearing, keeper and execution gateway.
- services/market-data and services/live: native market data processing and supported swap sources.
- apps/web: frozen Alpha trading, market discovery, Pool and protocol experience.
- tests and reference: source tests and reference math.
- docs: technical architecture, risk model, invariants, evidence and roadmap.

## Evidence
Bounded owner reconciliation, 2026-12-08 08:23 UTC: 6,484 unique successful
finalized Devnet transactions (6,470 oracle, four trading, ten protocol).
This is a minimum, not trading volume or user traction. The full report was
checked offline for consistency, not freshly reverified over RPC.
The original R32 acceptance passed 45 functional and four Chromium tests,
TypeScript and production build. This export has not yet been independently
built or tested. See apps/web/app/r07/alpha/devnet-evidence.json and the
technical evidence document for scope and receipt links.

## Local Alpha review (no wallet, RPC credentials or funds)
Use Linux, Node 22–24 and pnpm 10.33.0:
    corepack pnpm install --frozen-lockfile
    corepack pnpm exec playwright install chromium --only-shell
    bash scripts/product-story-offline.sh alpha
For manual interaction: corepack pnpm --filter @adaptive-perps/web dev
The live waitlist requires server configuration and is not needed for offline review.
The operational scripts, private runbooks and historical binary fixture are
intentionally omitted; full live/validator workflows are not promised by this export.
Do not run Devnet or Mainnet workers or deployment utilities for this review.

## Architecture and roadmap
Shared SOL backing, isolated margin and funded reserves are the current base.
Broader internal netting, external counterparties and authorized spot hedging
are active Mainnet roadmap work, not deployed capabilities. See docs/DARDO_R28_TECHNICAL_ARCHITECTURE.md.

## Attribution and rights
The protocol-specific logic was developed during the hackathon using Rust,
Anchor, Solana SDKs, Helius RPC/WebSockets, Next.js, React, TypeScript,
Lightweight Charts, SQLite, Supabase, Vercel, LiteSVM and Playwright.
GeckoTerminal and DEX Screener supply Alpha reference data. Third-party
dependencies and notices retain their respective terms. Source made available
for judging; no new open-source license is asserted by this export.
Token and wallet marks remain the property of their respective owners.
"""
(stage/"README.md").write_text(readme,encoding="utf-8")
(stage/"SOURCE_MANIFEST.json").write_text(json.dumps({"sourceCommit":SOURCE,"files":manifest},indent=2)+"\n",encoding="utf-8")
report={"sourceCommit":SOURCE,"included":len(manifest),"excluded":len(excluded),"flags":flags,"excludedPaths":excluded,"stage":str(stage),"published":False,"licenseReviewPending":True}
(out/"PRIVATE_REVIEW.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
print("DARDO_REVIEW_STAGE="+str(stage))
print("DARDO_SOURCE_COMMIT="+SOURCE)
print("DARDO_INCLUDED="+str(len(manifest))+" EXCLUDED="+str(len(excluded)))
print("DARDO_SCAN_FLAGS="+str(len(flags)))
for flag in flags[:80]:
    print("REVIEW",flag["kind"],flag["path"],"line",flag.get("line","n/a"))
print("DARDO_PRIVATE_REVIEW_REPORT="+str(out/"PRIVATE_REVIEW.json"))
print("DARDO_STAGE_ONLY published=false independentSecretScanPending=true licenseReviewPending=true")
