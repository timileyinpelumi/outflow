// Minimal Solana RPC reads.
export interface RpcEnv {
  SOLANA_RPC_URL?: string;
}

async function rpc(env: RpcEnv, method: string, params: unknown[]) {
  const res = await fetch(env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j: any = await res.json();
  if (j.error) throw new Error(`RPC ${method}: ${j.error.message}`);
  return j.result;
}

/** Up to 20 largest token accounts and their balances (whole tokens). */
export async function largestAccounts(env: RpcEnv, mint: string): Promise<{ address: string; amount: number }[]> {
  const r = await rpc(env, 'getTokenLargestAccounts', [mint, { commitment: 'confirmed' }]);
  return (r.value as any[]).map((a) => ({ address: a.address, amount: Number(a.uiAmountString ?? a.uiAmount) }));
}

/** Token accounts owned by `owner` for `mint` (a pool's vault). */
export async function accountsOwnedBy(env: RpcEnv, owner: string, mint: string): Promise<string[]> {
  const r = await rpc(env, 'getTokenAccountsByOwner', [owner, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  return (r.value as any[]).map((a) => a.pubkey);
}

/** Resolve wallet owners for a batch of SPL token accounts in one RPC call. */
export async function tokenAccountOwners(env: RpcEnv, tokenAccounts: string[]): Promise<Map<string, string>> {
  const owners = new Map<string, string>();
  if (!tokenAccounts.length) return owners;
  const r = await rpc(env, 'getMultipleAccounts', [tokenAccounts, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  const values = (r?.value ?? []) as any[];
  tokenAccounts.forEach((addr, i) => {
    const owner = values[i]?.data?.parsed?.info?.owner;
    if (typeof owner === 'string' && owner) owners.set(addr, owner);
  });
  return owners;
}
