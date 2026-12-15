"use client";
import { useSyncExternalStore } from "react";
import {
  createPublicClient, createWalletClient, custom, http, parseAbi, parseUnits, formatUnits, isAddress,
  type Address, type EIP1193Provider,
} from "viem";
import { mainnet, sepolia } from "viem/chains";

/* Which network the site talks to.
   Default (public build): Ethereum mainnet, address empty until launch, so the site says "not live yet".
   Testing: put NEXT_PUBLIC_PUNCH_NETWORK=sepolia in web/.env.local (never committed). */
const NETWORKS = {
  mainnet: { chain: mainnet, address: "" as Address | "", rpc: "https://ethereum-rpc.publicnode.com", explorer: "https://etherscan.io" },
  sepolia: { chain: sepolia, address: "0xe48c277513113be99133870210f90fc9c6c26523" as Address, rpc: "https://ethereum-sepolia-rpc.publicnode.com", explorer: "https://sepolia.etherscan.io" },
};
export const NET = NETWORKS[process.env.NEXT_PUBLIC_PUNCH_NETWORK === "sepolia" ? "sepolia" : "mainnet"];
export const IS_TESTNET = NET.chain.id !== mainnet.id;
export const LIVE = NET.address !== "";
export const TOTAL = 1_000_000_000n * 10n ** 18n;

const abi = parseAbi([
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function burn(uint256 value)",
  "function transfer(address to, uint256 value) returns (bool)",
]);
const reader = createPublicClient({ chain: NET.chain, transport: http(NET.rpc) });

/* ---- tiny shared store: header button and coin section see the same wallet ---- */
type State = { account?: Address; balance?: bigint; supply?: bigint; busy?: string; error?: string; lastTx?: string; lastKind?: "burn" | "send"; via?: "email" | "browser" };
let state: State = {};
const subs = new Set<() => void>();
const set = (patch: State) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
export const usePunch = () =>
  useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => state, () => state);

/* The wallet in use: an email/Google wallet (set by EmailLogin) or else the browser's own wallet (MetaMask etc.). */
let chosen: EIP1193Provider | undefined;
const eth = () => chosen ?? (typeof window !== "undefined" ? (window as unknown as { ethereum?: EIP1193Provider }).ethereum : undefined);

export async function setWallet(provider: EIP1193Provider | undefined) {
  chosen = provider;
  if (!provider) { set({ account: undefined, via: undefined, balance: undefined, lastTx: undefined, error: undefined }); return; }
  const [account] = await provider.request({ method: "eth_requestAccounts" });
  set({ account, via: "email", error: undefined });
  await refresh();
}

/* blockNumber: read both numbers at the same block, so load-balanced RPC nodes can't disagree */
export async function refresh(blockNumber?: bigint) {
  if (!LIVE) return;
  const address = NET.address as Address;
  try {
    const [supply, balance] = await Promise.all([
      reader.readContract({ address, abi, functionName: "totalSupply", blockNumber }),
      state.account ? reader.readContract({ address, abi, functionName: "balanceOf", args: [state.account], blockNumber }) : Promise.resolve(undefined),
    ]);
    set({ supply, balance });
  } catch { set({ error: "Could not read the blockchain. Check your connection and try again." }); }
}

async function onRightNetwork(provider: EIP1193Provider) {
  const hex = `0x${NET.chain.id.toString(16)}` as const;
  if ((await provider.request({ method: "eth_chainId" })) === hex) return;
  await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
}

let listening = false;
export async function connect() {
  const provider = eth();
  if (!provider) { set({ error: "No wallet found. Install MetaMask, or open this page in your wallet app's browser." }); return; }
  try {
    set({ busy: "connect", error: undefined });
    const [account] = await provider.request({ method: "eth_requestAccounts" });
    set({ account, via: "browser" });
    if (!listening) {
      listening = true;
      provider.on?.("accountsChanged", (a: Address[]) => { set({ account: a[0], balance: undefined }); refresh(); });
    }
    await refresh();
  } catch { set({ error: "Connection was cancelled." }); }
  finally { set({ busy: undefined }); }
}

function parseAmount(amount: string): bigint | undefined {
  let value: bigint;
  try { value = parseUnits(amount.trim(), 18); } catch { set({ error: "Enter a number, like 1000." }); return; }
  if (value <= 0n) { set({ error: "Enter an amount above zero." }); return; }
  if (state.balance !== undefined && value > state.balance) { set({ error: "That is more PUNCH than you hold." }); return; }
  return value;
}

/* Sends one PUNCH transaction from the user's own wallet; the site never sees a key. */
async function act(what: "burn" | "send", call: (w: ReturnType<typeof createWalletClient>) => Promise<`0x${string}`>) {
  const provider = eth();
  if (!provider || !state.account || !LIVE) return false;
  try {
    set({ busy: what, error: undefined, lastTx: undefined, lastKind: what });
    await onRightNetwork(provider);
    const hash = await call(createWalletClient({ account: state.account, chain: NET.chain, transport: custom(provider) }));
    set({ busy: "confirm", lastTx: hash });
    const receipt = await reader.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("reverted");
    await refresh(receipt.blockNumber);
    return true;
  } catch (e) {
    const msg = (e as { shortMessage?: string }).shortMessage ?? "";
    set({
      lastTx: undefined,
      error: /rejected|denied/i.test(msg) ? "You cancelled it in your wallet." : `The ${what} did not go through. No PUNCH moved.`,
    });
    return false;
  } finally { set({ busy: undefined }); }
}

export async function burn(amount: string) {
  const value = parseAmount(amount);
  return value !== undefined && act("burn", (w) => w.writeContract({ address: NET.address as Address, abi, functionName: "burn", args: [value], account: state.account!, chain: NET.chain }));
}

export async function send(to: string, amount: string) {
  const dest = to.trim();
  if (!isAddress(dest)) { set({ error: "That is not a wallet address. It starts with 0x and has 42 characters." }); return false; }
  if (dest.toLowerCase() === NET.address.toLowerCase()) { set({ error: "That is the PUNCH contract itself. Coins sent there are lost forever." }); return false; }
  if (state.account && dest.toLowerCase() === state.account.toLowerCase()) { set({ error: "That is your own address." }); return false; }
  const value = parseAmount(amount);
  return value !== undefined && act("send", (w) => w.writeContract({ address: NET.address as Address, abi, functionName: "transfer", args: [dest, value], account: state.account!, chain: NET.chain }));
}

export async function addToWallet() {
  const provider = eth();
  if (!provider || !LIVE) return;
  try {
    await onRightNetwork(provider);
    await provider.request({
      method: "wallet_watchAsset",
      params: { type: "ERC20", options: { address: NET.address as Address, symbol: "PUNCH", decimals: 18, image: `${location.origin}/punch/coin-256.png` } },
    });
  } catch { /* user closed the prompt */ }
}

export const fmt = (v?: bigint) =>
  v === undefined ? "…" : Number(formatUnits(v, 18)).toLocaleString("en-US", { maximumFractionDigits: 2 });
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
