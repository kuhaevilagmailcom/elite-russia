import test from "node:test";
import assert from "node:assert/strict";
import {Market} from "../core.mjs";
import {AsyncMarket} from "../core-async.mjs";
import {SQLiteRepository} from "../packages/database/repository.mjs";
import {marketFee, MARKET_FEE_BPS} from "../packages/market-fee.mjs";
test("1% fee uses integer minimal units and rounds down",()=>{
  assert.equal(MARKET_FEE_BPS,100);
  assert.equal(marketFee(99n),0n);
  assert.equal(marketFee(12345678901n),123456789n);
  assert.throws(()=>marketFee(-1n));
  assert.throws(()=>marketFee(100));
});
test("sync quote and settlement agree on 1% with ledger conservation",()=>{
  const m=new Market(":memory:",true);
  const g=m.market()[0], before=m.balance("seller").available;
  const q=m.quote("demo",{id:g.listing,version:g.version});
  assert.equal(q.fee,String(g.price/100n));
  assert.equal(q.sellerProceeds,String(g.price-g.price/100n));
  assert.equal(q.total,String(g.price));
  const result=m.mutate("demo","fee-sync-quote","quote-buy",{id:q.id});
  assert.equal(result.fee,q.fee);
  assert.equal(m.balance("seller").available-before,BigInt(q.sellerProceeds));
  assert.ok(m.integrity().ok);
});
test("async quote and settlement use the same fee policy",async()=>{
  const repo=await SQLiteRepository.open();
  try{
    const m=new AsyncMarket(repo,true);
    await m.initialize();
    const g=(await m.market())[0], before=(await m.balance("seller")).available;
    const q=await m.quote("demo",{id:g.listing,version:g.version});
    const result=await m.mutate("demo","fee-async-quote","quote-buy",{id:q.id});
    assert.equal(q.fee,String(g.price/100n));
    assert.equal(result.fee,q.fee);
    assert.equal((await m.balance("seller")).available-before,BigInt(q.sellerProceeds));
    assert.ok((await m.integrity()).ok);
  }finally{await repo.close();}
});
