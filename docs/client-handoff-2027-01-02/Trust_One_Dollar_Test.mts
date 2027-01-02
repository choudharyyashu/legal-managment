import assert from 'node:assert/strict';
const h:any=await import('./isolated-harness.js');
const {prisma,api,tokens,newClient,newMatter,test,finish,run}=await h.startIsolated();
const BL=tokens.billing,SA=tokens.super_admin;
const month=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);
const [y,mo]=month.split('-').map(Number);const next=new Date(Date.UTC(y,mo,1)).toISOString().slice(0,7);
const status=async(b:number,m=month)=>{const r=await api('GET',`/reconciliation/status?reconciliationMonth=${m}&bankStatementBalance=${b}&depositsInTransit=0&outstandingChecks=0`,BL);assert.equal(r.status,200,r.message);return r.data};
const certify=(body:object,m=month)=>api('POST','/reconciliation',BL,{reconciliationMonth:m,...body});
const clear=(transactionId:string,m=month)=>api('PUT','/reconciliation/clearance',BL,{reconciliationMonth:m,transactionId,cleared:true});
let checkId='';
await test('$8,000 bank less one $3,000 open check gives $5,000 everywhere; a $1 difference blocks certification',async()=>{
 assert.equal((await status(0)).items.length,0);
 const c=await newClient('Trust Example');const m=await newMatter(c.id,'pa-civ','One dollar');
 for(const [k,a] of [['deposits',8000],['disbursements',3000]] as const){const r=await api('POST',`/trust/${k}`,BL,{matterId:m.id,amount:a,sourceReference:`${k}-${run}`,purpose:'Refund to client'});assert.equal(r.status,201,r.message)}
 const first=await status(8000);const dep=first.items.find((i:any)=>Number(i.amount)===8000),chk=first.items.find((i:any)=>Number(i.amount)===-3000);if(!(dep&&chk))console.log("INFO items",JSON.stringify(first.items),month);assert.ok(dep&&chk);checkId=chk.id;
 assert.equal((await clear(dep.id)).status,200);
 const s=await status(8000);assert.deepEqual([s.outstandingChecks,s.adjustedBankBalance,s.reconciliationVariance,s.isBalanced],[3000,5000,0,true]);
 for(const bank of [8001,7999]){const off=await status(bank);assert.equal(off.isBalanced,false);const r=await certify({bankStatementBalance:bank,depositsInTransit:0,outstandingChecks:3000});console.log(`INFO  bank $${bank}: difference $${off.reconciliationVariance}, certification refused: ${r.status} ${r.code}`);assert.ok(r.status>=400);assert.equal(r.code,'RECONCILIATION_UNBALANCED')}
 assert.equal(await prisma.threeWayReconciliation.count(),0);
 const ok=await certify({bankStatementBalance:8000,depositsInTransit:0,outstandingChecks:3000});assert.equal(ok.status,201,ok.message);console.log('INFO  bank $8000: certified, 201');
});
await test('The check clears in the next month without a second posting',async()=>{
 const before=[await prisma.trustTransaction.count(),await prisma.generalLedgerEntry.count()];
 assert.equal((await clear(checkId,next)).status,200);
 const s=await status(5000,next);assert.deepEqual([s.outstandingChecks,s.adjustedBankBalance,s.isBalanced],[0,5000,true]);
 assert.deepEqual([await prisma.trustTransaction.count(),await prisma.generalLedgerEntry.count()],before);
 console.log(`INFO  trust entries ${before[0]} and ledger lines ${before[1]}, the same before and after`);
});
await finish();
