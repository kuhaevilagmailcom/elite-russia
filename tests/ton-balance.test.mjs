import test from "node:test";
import assert from "node:assert/strict";
import { TonBalanceService } from "../packages/blockchain/ton-balance.mjs";

const address = "0:" + "ab".repeat(32);
const connection = { address, network: "-3", verified: Date.now() };

function service(overrides = {}) {
  const calls = [];
  const instance = new TonBalanceService({
    network: "testnet",
    rpcNetwork: "testnet",
    endpoint: "https://testnet.toncenter.com/api/v2/jsonRPC",
    apiKey: "sandbox-api-key",
    clientFactory: async (config) => {
      calls.push(config);
      return { getBalance: async (value) => {
        assert.deepEqual(value, { raw: address });
        return 1_234_567_890n;
      }};
    },
    addressFactory: async (value) => ({ raw: value }),
    now: () => 123456,
    ...overrides,
  });
  return { instance, calls };
}

test("read-only balance returns exact native TON nanounits and selected network", async () => {
  const { instance, calls } = service();
  assert.deepEqual(await instance.getBalance(connection), {
    address,
    network: "testnet",
    balanceNano: "1234567890",
    currency: "TON",
    decimals: 9,
    checkedAt: 123456,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].endpoint, "https://testnet.toncenter.com/api/v2/jsonRPC");
  assert.equal(calls[0].apiKey, "sandbox-api-key");
});

test("balance lookup rejects unverified wallets and network mismatches before RPC", async () => {
  const { instance, calls } = service();
  await assert.rejects(() => instance.getBalance({ ...connection, verified: 0 }), /не подтверждён/);
  await assert.rejects(() => instance.getBalance({ ...connection, network: "-239" }), /не совпадает/);
  assert.equal(calls.length, 0);
});

test("balance lookup fails closed when provider is missing or uses another network", async () => {
  const missing = service({ endpoint: "" }).instance;
  await assert.rejects(() => missing.getBalance(connection), /TON_RPC_URL не настроен/);
  const mismatch = service({
    endpoint: "https://toncenter.com/api/v2/jsonRPC",
  }).instance;
  await assert.rejects(() => mismatch.getBalance(connection), /не совпадает/);
});

test("custom RPC requires explicit network and HTTPS; credentials cannot be embedded in URL", async () => {
  const custom = service({
    endpoint: "https://rpc.example.test/jsonRPC",
    rpcNetwork: "",
  }).instance;
  await assert.rejects(() => custom.getBalance(connection), /TON_RPC_NETWORK/);
  const insecure = service({ endpoint: "http://testnet.toncenter.com/api/v2/jsonRPC" }).instance;
  await assert.rejects(() => insecure.getBalance(connection), /HTTPS/);
  const embeddedSecret = service({ endpoint: "https://rpc.example.test/jsonRPC?api_key=secret" }).instance;
  await assert.rejects(() => embeddedSecret.getBalance(connection), /query secrets/);
});

test("provider numeric responses are rejected instead of losing integer precision", async () => {
  const invalid = service({
    clientFactory: async () => ({ getBalance: async () => 1.25 }),
  }).instance;
  await assert.rejects(() => invalid.getBalance(connection), /некорректный баланс/);
});
