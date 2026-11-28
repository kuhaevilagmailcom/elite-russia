import { rawAddress } from "./ton-proof.mjs";

const NETWORK_IDS = Object.freeze({ mainnet: "-239", testnet: "-3" });

function providerNetwork(endpoint, declared) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw Error("TON_RPC_URL должен быть корректным HTTPS URL");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw Error("TON_RPC_URL должен использовать HTTPS без встроенных credentials или query secrets");
  }
  const host = url.hostname.toLowerCase();
  const inferred = host === "toncenter.com"
    ? "mainnet"
    : host === "testnet.toncenter.com"
      ? "testnet"
      : null;
  const selected = declared || inferred;
  if (!["mainnet", "testnet"].includes(selected)) {
    throw Error("Для собственного TON RPC явно задайте TON_RPC_NETWORK");
  }
  if (inferred && inferred !== selected) {
    throw Error("TON_RPC_NETWORK не совпадает с сетью TON RPC endpoint");
  }
  return selected;
}

async function defaultClientFactory({ endpoint, apiKey }) {
  const { TonClient } = await import("@ton/ton");
  return new TonClient({ endpoint, ...(apiKey ? { apiKey } : {}) });
}

async function defaultAddressFactory(address) {
  const { Address } = await import("@ton/ton");
  return Address.parseRaw(address);
}

/**
 * Read-only native TON balance lookup. This service never creates transactions
 * and never reads or changes the marketplace's internal GRAM ledger.
 */
export class TonBalanceService {
  constructor({
    network = "testnet",
    rpcNetwork,
    endpoint = "",
    apiKey = "",
    clientFactory = defaultClientFactory,
    addressFactory = defaultAddressFactory,
    now = Date.now,
  } = {}) {
    if (!Object.hasOwn(NETWORK_IDS, network)) throw Error("Unsupported TON network");
    this.network = network;
    this.rpcNetwork = rpcNetwork;
    this.endpoint = endpoint;
    this.apiKey = apiKey;
    this.clientFactory = clientFactory;
    this.addressFactory = addressFactory;
    this.now = now;
  }

  async getBalance(connection) {
    if (!connection || typeof connection !== "object") throw Error("Кошелёк не подключён");
    const address = rawAddress(connection.address);
    if (!Number.isSafeInteger(Number(connection.verified)) || Number(connection.verified) <= 0) {
      throw Error("TON Proof для этого кошелька не подтверждён");
    }
    if (connection.network !== NETWORK_IDS[this.network]) {
      throw Error("Сеть подключённого кошелька не совпадает с TON_NETWORK");
    }
    if (typeof this.endpoint !== "string" || !this.endpoint.trim()) {
      throw Error("TON_RPC_URL не настроен");
    }
    const selectedProviderNetwork = providerNetwork(this.endpoint, this.rpcNetwork);
    if (selectedProviderNetwork !== this.network) {
      throw Error("Сеть TON RPC не совпадает с сетью подключённого кошелька");
    }

    let client;
    let addressObject;
    try {
      [client, addressObject] = await Promise.all([
        this.clientFactory({ endpoint: this.endpoint, apiKey: this.apiKey }),
        this.addressFactory(address),
      ]);
    } catch {
      throw Error("Не удалось инициализировать TON RPC");
    }

    let value;
    try {
      value = await client.getBalance(addressObject);
    } catch {
      throw Error("TON RPC недоступен или не смог прочитать баланс");
    }
    const balance = typeof value === "bigint"
      ? value
      : typeof value === "string" && /^\d+$/.test(value)
        ? BigInt(value)
        : null;
    if (balance === null || balance < 0n) throw Error("TON RPC вернул некорректный баланс");

    return {
      address,
      network: this.network,
      balanceNano: balance.toString(),
      currency: "TON",
      decimals: 9,
      checkedAt: this.now(),
    };
  }
}
