#!/usr/bin/env bash
# Read-only journal audit, permitted during running supervisor.
# Does not reconcile on-chain or assert that a concurrent send cannot happen.
set -euo pipefail
set +x
[[ "${CODESPACES:-}" == true && $# -eq 0 ]]
node --input-type=module <<'NODE'
import {DatabaseSync} from "node:sqlite";
import {lstatSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
const root=join(homedir(),".dardo-custody","hybrid-multivenue-release-v1","runtime-v4");
const s=lstatSync(root);
if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&511)!==448)throw Error("Private directory required");
const file=name=>{const p=join(root,name),s=lstatSync(p);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&511)!==384)throw Error("Private artifact required");return p;};
const plan=JSON.parse(readFileSync(file("operational-plan.json"),"utf8"));
const db=new DatabaseSync(file("owner.sqlite"),{readOnly:true});
try{
 const rows=db.prepare("SELECT review AS reviewId,signature,mint,state,slot FROM receipts ORDER BY rowid DESC LIMIT 64").all();
 const stats=db.prepare("SELECT count(*) AS attempts,coalesce(sum(CASE WHEN state='PENDING' THEN 1 ELSE 0 END),0) AS pending FROM receipts").get();
 console.log(JSON.stringify({kind:"DARDO_V4_OWNER_RECEIPT_AUDIT",...stats,receipts:rows,leaseExpiresAt:plan.owner.expiresAt,leaseExpired:Date.now()>=plan.owner.expiresAt,readOnly:true,chainWrites:0,journalWrites:0,warning:"Journal snapshot only; no on-chain reconciliation or proof against concurrent sends"}));
}finally{db.close();}
NODE
