import test from "node:test";
import assert from "node:assert/strict";
import { SQLiteRepository } from "../packages/database/repository.mjs";
import { beta2Routes } from "../packages/beta2-routes.mjs";

async function setup() {
  const repo = await SQLiteRepository.open(":memory:");
  const route = await beta2Routes(repo, { APP_URL: "http://localhost:3000" }, true);
  await repo.run(
    "INSERT INTO collectible_catalog(slug,payload,checked) VALUES (?,?,?)",
    "FixtureGift-77",
    JSON.stringify({ slug:"FixtureGift-77", collection:"Fixture Gift", number:77, model:"Blue" }),
    Date.now(),
  );
  return { repo, route };
}
async function call(route, {path,method="GET",input={}}) {
  let response;
  const handled = await route({
    path, method, u:{id:"demo"},
    q:{headers:{authorization:"Bearer "+"a".repeat(64)}},
    r:{}, json:(_res,status,data)=>{response={status,data};},
    body:async()=>input, admin:()=>false,
  });
  assert.equal(handled,true);
  return response;
}

test("authenticated crash API starts TEST round and stores selected catalog gift as reference", async () => {
  const {repo,route}=await setup();
  const created=await call(route,{path:"/api/v1/crash/rounds",method:"POST",input:{clientSeed:"client-test-77",selectedGiftSlug:"FixtureGift-77"}});
  assert.equal(created.status,201);
  assert.equal(created.data.mode,"TEST");
  assert.ok(Number.isSafeInteger(created.data.serverNow));
  assert.equal(created.data.assetUse,"DISPLAY_REFERENCE_ONLY");
  assert.equal(created.data.round.selectedGift.slug,"FixtureGift-77");
  assert.equal(created.data.round.status,"RUNNING");
  assert.equal("serverSeed" in created.data.round,false);
  const current=await call(route,{path:"/api/v1/crash/current"});
  assert.equal(current.data.round.id,created.data.round.id);
  assert.ok(Number.isSafeInteger(current.data.serverNow));
  assert.equal(current.data.round.reveal,undefined);
  await repo.run("UPDATE crash_rounds SET ends_at=0 WHERE id=?",created.data.round.id);
  const completed=await call(route,{path:"/api/v1/crash/current"});
  assert.equal(completed.data.round.status,"CRASHED");
  assert.ok(completed.data.round.reveal.serverSeed);
  const proof=await call(route,{path:"/api/v1/crash/verify",method:"POST",input:{reveal:completed.data.round.reveal}});
  assert.equal(proof.data.valid,true);
  const history=await call(route,{path:"/api/v1/crash/history"});
  assert.equal(history.data.items.length,1);
  assert.equal(history.data.items[0].status,"CRASHED");
  await repo.close();
});

test("crash API rejects catalog slugs not in verified metadata", async () => {
  const {repo,route}=await setup();
  const result=await call(route,{path:"/api/v1/crash/rounds",method:"POST",input:{clientSeed:"seed-2",selectedGiftSlug:"MissingGift-999"}});
  assert.equal(result.status,404);
  assert.equal(result.data.error,"Подарок отсутствует в проверенном каталоге");
  await repo.close();
});

test("crash API rejects malformed client seeds and keeps history private by user", async () => {
  const {repo,route}=await setup();
  const invalid=await call(route,{path:"/api/v1/crash/rounds",method:"POST",input:{clientSeed:"bad seed!"}});
  assert.equal(invalid.status,400);
  assert.match(invalid.data.error,/Client seed/);
  await call(route,{path:"/api/v1/crash/rounds",method:"POST",input:{clientSeed:"valid-seed"}});
  const other=await route({
    path:"/api/v1/crash/history",method:"GET",u:{id:"another-user"},
    q:{headers:{authorization:"Bearer "+"b".repeat(64)}},r:{},
    json:(_res,status,data)=>{globalThis.__crashRouteResponse={status,data};},
    body:async()=>({}),admin:()=>false,
  });
  assert.equal(other,true);
  assert.deepEqual(globalThis.__crashRouteResponse.data.items,[]);
  delete globalThis.__crashRouteResponse;
  await repo.close();
});
