// Offline staged state audit. No signer, network, journal writes or live installation.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,readFileSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {createHash,createPrivateKey,createPublicKey} from 'node:crypto';
const req=(x,m)=>{if(!x)throw Error(m)}, safe=n=>Number.isSafeInteger(n)&&n>=0;
const sha=b=>createHash('sha256').update(b).digest('hex');
const minAttempts=3496,expectedExpiry=1796557424481;
const root=process.argv[2],dbs=[];
function file(p){const s=lstatSync(p);req(s.isFile()&&s.uid===process.getuid()&&(s.mode&511)===384,'Private staged file required');return p;}
function open(p){const d=new DatabaseSync(file(p),{readOnly:true});dbs.push(d);req(d.prepare('PRAGMA quick_check').all().every(x=>Object.values(x)[0]==='ok'),'SQLite integrity failure');return d;}
function signerCheck(path){const a=JSON.parse(readFileSync(file(path),'utf8'));req(Array.isArray(a)&&a.length===64&&a.every(n=>Number.isInteger(n)&&n>=0&&n<=255),'Invalid worker key encoding');const bytes=Buffer.from(a);const pk=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),bytes.subarray(0,32)]),format:'der',type:'pkcs8'});const derived=createPublicKey(pk).export({format:'der',type:'spki'}).subarray(-32);req(derived.equals(bytes.subarray(32)),'Worker key integrity failure');return derived;}
function base58(b){const chars='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';let n=BigInt('0x'+b.toString('hex')),out='';while(n){out=chars[Number(n%58n)]+out;n/=58n;}for(const x of b){if(x!==0)break;out='1'+out;}return out;}
try{
 req(process.argv.length===3&&isAbsolute(root),'Absolute stage required');const s=lstatSync(root);req(s.isDirectory()&&s.uid===process.getuid()&&(s.mode&511)===448,'Private stage required');
 const custody=join(root,'.dardo-custody'),runtime=join(custody,'hybrid-multivenue-release-v1','runtime-v4'),bytes=n=>readFileSync(file(join(runtime,n))),read=n=>JSON.parse(bytes(n));
 const manifestBytes=bytes('manifest.json'),manifest=JSON.parse(manifestBytes),manifestSha=sha(manifestBytes),plan=read('operational-plan.json');
 const owner=read('owner-approval.json'),oracle=read('oracle-approval.json'),keeper=read('keeper-approval.json');
 req(manifest.version===4&&manifest.network==='devnet'&&manifest.markets.length===3&&plan.version===1,'Invalid V4 manifest/plan');
 for(const [role,v] of Object.entries({owner,oracle,keeper})){req(bytes(role+'-approval.json').equals(Buffer.from(JSON.stringify(plan[role])))&&v.manifestSha===manifestSha&&v.expiresAt===expectedExpiry,'Wrong or stale operational snapshot');}
 req(oracle.ownerApprovalId===owner.id&&keeper.ownerApprovalId===owner.id&&oracle.pilotMint==='2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM'&&oracle.maxWrites===4000&&oracle.budgetLamports===40000000,'Unexpected pilot authorization');
 const oracleKey=base58(signerCheck(join(custody,'dardo-oracle-keypair.json'))),keeperKey=base58(signerCheck(join(custody,'dardo-keeper-keypair.json')));
 req(oracleKey==='d3at7TwCocq3EnkvERgoSpxwZUiQUwuXSnNaZx6HWKh'&&keeperKey==='C5WZ4RBfiAxQPBfFZmv7yXPPAV19FqXUjHErVwg4PSXZ','Worker identity mismatch');
 const o=open(join(runtime,'oracle.sqlite')),w=open(join(runtime,'owner.sqlite')),k=open(join(runtime,'keeper.sqlite')),g=open(join(root,'helius.sqlite'));
 req(o.prepare('SELECT hash FROM config').get()?.hash===sha(JSON.stringify({approval:oracle,actor:oracleKey,deployment:manifest.deployment})),'Oracle approval hash mismatch');
 const a=o.prepare('SELECT count(*) attempts,coalesce(sum(fee),0) fees FROM attempts').get(),b=w.prepare('SELECT count(*) attempts FROM receipts').get(),c=k.prepare('SELECT count(*) attempts,coalesce(sum(reserved),0) reserved FROM attempts').get();
 req(safe(a.attempts)&&a.attempts>=minAttempts&&a.attempts<=4000&&a.fees===a.attempts*10000&&safe(b.attempts)&&safe(c.attempts),'Stale or invalid journal counters');
 const unresolved={oracle:o.prepare("SELECT count(*) n FROM attempts WHERE state IN ('PENDING','CONFIRMED','FAILED') AND signature NOT IN (SELECT signature FROM nonexecuted)").get().n,owner:w.prepare("SELECT count(*) n FROM receipts WHERE state='PENDING'").get().n,keeper:k.prepare("SELECT count(*) n FROM attempts WHERE state='PENDING'").get().n};
 const cycle=Date.parse('2026-12-03T06:00:00Z'),billing=g.prepare('SELECT * FROM billing WHERE start=?').get(cycle),totals=g.prepare('SELECT calls,credits,bytes FROM checkpoints_usage WHERE cycle=?').get(cycle),usage=g.prepare('SELECT coalesce(sum(calls),0) calls,coalesce(sum(credits),0) credits,coalesce(sum(bytes),0) bytes FROM usage WHERE cycle=?').get(cycle);
 req(billing?.ceiling===10000000&&billing.baseline===48758&&billing.ends===Date.parse('2027-01-03T06:00:00Z')&&totals&&['calls','credits','bytes'].every(x=>safe(totals[x])&&totals[x]===usage[x])&&totals.credits+billing.baseline>=507705,'Stale or inconsistent Helius ledger');
 console.log(JSON.stringify({kind:'DARDO_V4_MAC_STAGE_AUDIT',oracle:a,owner:b,keeper:c,unresolved,remainingOracleWrites:4000-a.attempts,localCredits:totals.credits+billing.baseline,leaseExpired:Date.now()>=owner.expiresAt,workerKeyIntegrity:true,sqliteIntegrity:true,executionAuthorized:false,liveCustodyInstalled:false}));
}catch(e){console.error('DARDO_V4_MAC_STAGE_BLOCKED: '+(/^[A-Za-z0-9 /_-]{1,100}$/.test(e?.message??'')?e.message:'staged artifact invalid'));process.exitCode=1;}finally{for(const d of dbs)d.close();}
