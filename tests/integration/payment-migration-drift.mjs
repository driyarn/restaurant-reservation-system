import assert from 'node:assert/strict';

// Called by the isolated SQL runner immediately before Task 7 is installed.
// Each DO block receives the real predecessor definition with one target
// fragment removed or duplicated; neither mutation may be silently installed.
export async function verifyPaymentMigrationDrift(db, migration) {
 const blocks=[...migration.matchAll(/do \$migration\$[\s\S]*?end \$migration\$;/g)].map(match=>match[0]);
 const markers=[
  ['if total>1000000000 then'],
  ['perform pg_advisory_xact_lock(7281941);','hold_expires_at,idempotency_key,pricing_model',
   "case when eid is not null and price>0 then now()+interval '30 minutes' end,key,quote->>'pricing_model'",
   "if p_action='complete_booking' and received<b.total_centavos", "if b.kind='event' and received+n>=b.total_centavos then",
   "values(b.id,b.total_centavos-received,'paymongo','creating',p_payload->>'idempotency_key',now()+interval '30 minutes',a)",
   'insert into public.payments(booking_id,amount_centavos,method,status,idempotency_key,expires_at,created_by)',
   "or pay.method='paymongo' then raise exception 'FORBIDDEN: online refund"],
  ['perform pg_advisory_xact_lock(7281941);'],
  ["values(b.id,pay.amount_centavos,'paymongo','paid'", "if b.kind='event' and not extra then"],
  ["pay.method<>'paymongo'", "values(pay.id,b.id,n,'paymongo',"],
  ["pay.method<>'paymongo'", "coalesce(p_payload->>'checkout_url','') !~ '^https://checkout\\.paymongo\\.com/'"]
 ];
 assert.equal(blocks.length,markers.length);
 const helper=migration.match(/create function pg_temp\.table_payment_replace[\s\S]*?end \$guard\$;/)?.[0];
 await db.exec('begin');
 try {
  if(helper)await db.exec(helper);
  let rejected=0;
  for(const [index,block] of blocks.entries()) {
   const expression=block.match(/pg_get_functiondef\('([^']+)'::regprocedure\)/);
   const result=await db.query(`select ${expression[0]} as definition`);
   const definition=result.rows[0].definition.replaceAll('\r\n','\n');
   for(const marker of markers[index]) {
    assert.equal(definition.split(marker).length-1,1,`fixture marker in ${expression[1]}`);
    for(const mode of ['missing','duplicate']) {
     const changed=mode==='missing'?definition.replace(marker,'/* removed fragment */'):definition+`\n/* duplicate fragment: ${marker} */`;
     const sql=block.replace(expression[0],`'${changed.replaceAll("'","''")}'`);
     await db.exec('savepoint drift');
     let error;
     try {await db.exec(sql);}catch(caught){error=caught;}
     await db.exec('rollback to savepoint drift');
     assert.match(error?.message||'Migration accepted drift',/Unexpected .*fragment|Unexpected quote/,`${expression[1]} ${mode}: ${marker}`);
     rejected++;
    }
   }
   // Windows input and LF input must both install the entire block.
   for(const source of [definition,definition.replaceAll('\n','\r\n')]) {
    await db.exec('savepoint newline');
    await db.exec(block.replace(expression[0],`'${source.replaceAll("'","''")}'`));
    await db.exec('rollback to savepoint newline');
   }
  }
  console.log(`Payment migration drift: ${rejected} missing/duplicate fragments rejected; 12 LF/CRLF block installations passed.`);
 }finally{await db.exec('rollback');}
}
