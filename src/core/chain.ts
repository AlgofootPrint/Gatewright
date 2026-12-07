// X Layer mainnet (chain 196) access for TapeOut: read-only by default, writes only through
// the user's own injected wallet (OKX Wallet, MetaMask, Rabby...). Gatewright never holds keys.
import {
  createPublicClient, createWalletClient, custom, decodeFunctionResult, encodeFunctionData, fallback, http, parseAbi, parseEventLogs,
  type Address, type Hex, type PublicClient,
} from 'viem'
import { xLayer } from 'viem/chains'
import { packInput, unpackOutput } from './compile'

export const FACTORY: Address = '0x1f09daefa827f02cbb40967cc91b259763760761'
export const DEFAULT_CPU = 12
export const EXPLORER = 'https://www.oklink.com/xlayer'
export const RPCS = ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com']

export const abi = parseAbi([
  'function cpuCount() view returns (uint256)',
  'function cpuAt(uint256) view returns (address)',
  'function name() view returns (string)',
  'function nextId() view returns (uint256)',
  'function TAPEOUT_FEE() view returns (uint256)',
  'function transistorsContract() view returns (address)',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable returns (uint256)',
  'function eval(uint256 id, bytes input) view returns (bytes)',
  'function circuitInfo(uint256 id) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount)',
  'function ownerOf(uint256) view returns (address)',
  'event TapedOut(uint256 indexed circuitId, address indexed author, uint32 gateCount, uint32 nState)',
  'function NAND() view returns (uint256)',
  'function balanceOf(address, uint256) view returns (uint256)',
  'function mintPrice() view returns (uint256)',
  'function protocolFee() view returns (uint256)',
  'function mint(uint256 id, uint256 amount) payable',
])

let client: PublicClient | null = null
export function pub(): PublicClient {
  client ??= createPublicClient({
    chain: xLayer,
    transport: fallback(RPCS.map((u) => http(u, { batch: { batchSize: 8, wait: 16 }, retryCount: 3, retryDelay: 300, timeout: 15_000 }))),
  }) as PublicClient
  return client
}

const read = <T>(address: Address, functionName: string, args: readonly unknown[] = []) =>
  pub().readContract({ address, abi, functionName: functionName as never, args: args as never }) as Promise<T>

export interface CpuInfo {
  index: number; address: Address; name: string; nextId: bigint
  tapeoutFee: bigint; transistors: Address; nandId: bigint; mintPrice: bigint; protocolFee: bigint
}

export async function cpuCount(): Promise<number> {
  return Number(await read<bigint>(FACTORY, 'cpuCount'))
}

export async function cpuInfo(index: number): Promise<CpuInfo> {
  const address = await read<Address>(FACTORY, 'cpuAt', [BigInt(index)])
  const [name, nextId, tapeoutFee, transistors] = await Promise.all([
    read<string>(address, 'name'), read<bigint>(address, 'nextId'),
    read<bigint>(address, 'TAPEOUT_FEE'), read<Address>(address, 'transistorsContract'),
  ])
  const [nandId, mintPrice, protocolFee] = await Promise.all([
    read<bigint>(transistors, 'NAND'), read<bigint>(transistors, 'mintPrice'), read<bigint>(transistors, 'protocolFee'),
  ])
  return { index, address, name, nextId, tapeoutFee, transistors, nandId, mintPrice, protocolFee }
}

/** Live cost to tape out `gates` NANDs when `have` are already in the wallet (mint = n*price + protocolFee). */
export function tapeoutCost(cpu: CpuInfo, gates: number, have = 0n) {
  const need = BigInt(gates) > have ? BigInt(gates) - have : 0n
  const mint = need ? need * cpu.mintPrice + cpu.protocolFee : 0n
  return { need, mint, total: mint + cpu.tapeoutFee }
}

export interface CircuitInfo { nIn: number; nOut: number; nState: number; gateCount: number; owner: Address }

export async function circuitInfo(cpu: Address, id: bigint): Promise<CircuitInfo> {
  const [[nIn, nOut, nState, gateCount], owner] = await Promise.all([
    read<readonly [number, number, number, number]>(cpu, 'circuitInfo', [id]),
    read<Address>(cpu, 'ownerOf', [id]),
  ])
  return { nIn: Number(nIn), nOut: Number(nOut), nState: Number(nState), gateCount: Number(gateCount), owner }
}

/** Runs eval() on-chain for every input vector. Returns outputs packed LSB-first per row. */
export async function evalAll(
  cpu: Address, id: bigint, nIn: number, nOut: number,
  onProgress?: (done: number, total: number) => void, signal?: AbortSignal,
): Promise<number[]> {
  const total = 1 << nIn
  const rows = new Array<number>(total)
  let done = 0
  const CHUNK = 8
  const evalOne = async (x: number): Promise<Hex> => {
    for (let attempt = 0; ; attempt++) {
      try { return await read<Hex>(cpu, 'eval', [id, packInput(x, nIn)]) }
      catch (e) {
        if (attempt >= 4 || signal?.aborted) throw e
        await new Promise((r) => setTimeout(r, 350 * 2 ** attempt)) // public RPCs rate-limit bursts
      }
    }
  }
  for (let start = 0; start < total; start += CHUNK) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const xs = Array.from({ length: Math.min(CHUNK, total - start) }, (_, k) => start + k)
    const outs = await Promise.all(xs.map(evalOne))
    outs.forEach((o, k) => { rows[xs[k]] = unpackOutput(o, nOut) })
    done += xs.length
    onProgress?.(done, total)
  }
  return rows
}

// ---------- wallet (user-signed) ----------
type Eip1193 = { request(args: { method: string; params?: unknown[] }): Promise<unknown> }
export function injected(): Eip1193 | null {
  const w = window as unknown as { okxwallet?: Eip1193; ethereum?: Eip1193 }
  return w.okxwallet ?? w.ethereum ?? null
}

export async function connectWallet(): Promise<Address> {
  const eth = injected()
  if (!eth) throw new Error('No browser wallet found. Install OKX Wallet or MetaMask to tape out.')
  const [account] = (await eth.request({ method: 'eth_requestAccounts' })) as Address[]
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0xc4' }] })
  } catch (e) {
    if ((e as { code?: number }).code === 4902) {
      await eth.request({
        method: 'wallet_addEthereumChain',
        params: [{ chainId: '0xc4', chainName: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: [RPCS[0]], blockExplorerUrls: [EXPLORER] }],
      })
    } else throw e
  }
  return account
}

export async function nandBalance(cpu: CpuInfo, who: Address) {
  return read<bigint>(cpu.transistors, 'balanceOf', [who, cpu.nandId])
}

export type TapeoutStep =
  | { kind: 'mint'; need: bigint; hash?: Hex }
  | { kind: 'tapeout'; hash?: Hex }
  | { kind: 'done'; circuitId: bigint; hash: Hex }

export async function tapeout(
  cpu: CpuInfo, account: Address, hex: Hex, nIn: number, nOut: number, gates: number,
  onStep: (s: TapeoutStep) => void,
): Promise<{ circuitId: bigint; hash: Hex }> {
  const eth = injected()
  if (!eth) throw new Error('No browser wallet found.')
  const wallet = createWalletClient({ account, chain: xLayer, transport: custom(eth) })
  const p = pub()
  const have = await nandBalance(cpu, account)
  const { need, mint } = tapeoutCost(cpu, gates, have)
  if (need > 0n) {
    onStep({ kind: 'mint', need })
    const { request } = await p.simulateContract({ account, address: cpu.transistors, abi, functionName: 'mint', args: [cpu.nandId, need], value: mint })
    const hash = await wallet.writeContract(request)
    onStep({ kind: 'mint', need, hash })
    const r = await p.waitForTransactionReceipt({ hash })
    if (r.status !== 'success') throw new Error('Minting NAND transistors reverted')
  }
  onStep({ kind: 'tapeout' })
  const { request } = await p.simulateContract({ account, address: cpu.address, abi, functionName: 'tapeout', args: [hex, nIn, nOut], value: cpu.tapeoutFee })
  const hash = await wallet.writeContract(request)
  onStep({ kind: 'tapeout', hash })
  const receipt = await p.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success') throw new Error('tapeout() reverted')
  const ev = parseEventLogs({ abi, logs: receipt.logs, eventName: 'TapedOut' })[0]
  if (!ev) throw new Error('Taped out, but no TapedOut event was found in the receipt')
  const circuitId = (ev.args as { circuitId: bigint }).circuitId
  onStep({ kind: 'done', circuitId, hash })
  return { circuitId, hash }
}

export const short = (a: string) => a.slice(0, 6) + '…' + a.slice(-4)
export const okb = (wei: bigint, dp = 6) => {
  const s = (Number(wei) / 1e18).toFixed(dp)
  return s.replace(/\.?0+$/, '') || '0'
}

/**
 * Free rehearsal: runs the real processor's tapeout() via eth_call with state overrides (a throwaway sender
 * holding OKB, and a stub NAND-transistor contract that answers 1). The processor's own netlist checks run
 * unchanged; nothing is signed or sent. Returns the circuit ID the processor would assign.
 */
const REHEARSAL_SENDER: Address = '0x000000000000000000000000000000000000dEaD'
const TRANSISTOR_STUB: Hex = ('0x7f' + '1'.padStart(64, '0') + '600052' + '60206000f3') as Hex
export async function rehearseTapeout(cpu: CpuInfo, hex: Hex, nIn: number, nOut: number): Promise<bigint> {
  const { data } = await pub().call({
    account: REHEARSAL_SENDER, to: cpu.address, value: cpu.tapeoutFee,
    data: encodeFunctionData({ abi, functionName: 'tapeout', args: [hex, nIn, nOut] }),
    stateOverride: [
      { address: REHEARSAL_SENDER, balance: 10n ** 18n },
      { address: cpu.transistors, code: TRANSISTOR_STUB },
    ],
  })
  if (!data) throw new Error('The processor returned no data')
  return decodeFunctionResult({ abi, functionName: 'tapeout', data }) as bigint
}
