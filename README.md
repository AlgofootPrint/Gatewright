<p align="center"><img src="public/og.png" alt="Gatewright: write the rule, ship it as silicon" width="720"></p>

# Gatewright

**Gatewright compiles plain business rules into the smallest TapeOut circuit it can find, checks the circuit against every possible input, and tapes it out on X Layer from your own wallet.** After that, any contract or person can check a decision with one `eval()` call, and nobody can quietly change the rule.

Built for **X Layer TapeOut Accelerate**. It uses TapeOut circuits, processors and on-chain data on X Layer mainnet (chain 196).

```text
input  within_budget   "Spend fits this month's budget line"
input  over_limit      "Amount is above the single-payment limit"
input  cfo_signed      "CFO co-signed"
input  ceo_signed      "CEO co-signed"
input  vendor_listed   "Recipient is on the vendor allowlist"
input  cooldown_passed "24h since the last large payment"

output approve  = within_budget and vendor_listed and (not over_limit or (cfo_signed and ceo_signed and cooldown_passed))
output escalate = over_limit and not (cfo_signed and ceo_signed) or not vendor_listed
```

**Live on X Layer mainnet:** this rule is taped out as **circuit #12 on TapeOut CPU #12**. Processor: [`0x10Af08Dc3A03076D6E58054392c357bA22873C24`](https://www.oklink.com/xlayer/address/0x10Af08Dc3A03076D6E58054392c357bA22873C24). Tape-out transaction: [`0x6c3cc7ca…68c0ae`](https://www.oklink.com/xlayer/tx/0x6c3cc7ca8845453cc058d1c4efffff8bbf3c7332029740248e55912dae68c0ae), block 77,902,434. Circuit name: `12.2.12.tape`. Its `eval()` matches the rule on **64/64** inputs.

From this rule, Gatewright builds **10 NAND gates** instead of the 23 a direct gate-by-gate translation would use. It checks all **64/64** input combinations, and the live CPU #12 processor accepts the netlist. A real tape-out costs **0.00206 OKB**, using the fees it reads from chain.

---

## The problem

Payment approvals, refund rules, insurance payout triggers and trading-access tiers are logic that people later dispute. Today that logic lives in one of three places:

* **A backend `if` statement.** Users can't see it, and it can change without notice.
* **A smart contract.** It is visible, but auditors and operators who don't read Solidity can't follow it. Each change needs a redeploy and a new audit.
* **A PDF policy.** It is readable, but no software has to follow it.

TapeOut adds a fourth option: a **circuit** stored on X Layer that anyone can evaluate. You can't change it after tape-out, and it is cheap to call. But designing one means wiring NAND gates by hand, and every gate is a NAND transistor you pay for. So the people who own these rules (finance leads, support managers, insurers, compliance officers) can't use circuits at all.

## What Gatewright does

| Step | What happens | Where |
|---|---|---|
| **Write** | Declare yes/no facts and write verdicts with `and` / `or` / `xor` / `not`. Templates cover four real policies. Errors show inline with a line number. | `src/core/policy.ts` |
| **Minimise** | Gatewright builds four candidate circuits: direct, Quine–McCluskey sum-of-products, product-of-sums, and a mix chosen per output. It shares common logic between them and maps each to 2-input NANDs. The cheapest correct one wins. On the four templates this saves **33–57 %** of the gates a direct gate-by-gate translation would use. | `src/core/compile.ts` |
| **Verify** | Gatewright simulates the chosen netlist against the rule for **every** input (up to 4,096 rows). If any row differs, the tape-out button stays locked. | `compile()` |
| **Rehearse (free)** | The real processor's `tapeout()` runs on mainnet through `eth_call`, with a simulated sender. If the processor accepts the netlist, you see the circuit ID it would assign. Nothing is signed. | `rehearseTapeout()` |
| **Tape out** | Your wallet (OKX Wallet or MetaMask) mints any missing NAND transistors, then calls `tapeout(netlist, nIn, nOut)`. Gatewright never holds a key. | `tapeout()` |
| **Prove** | Gatewright calls the live circuit's `eval()` for every input and compares the results with the rule, row by row. The **Prove** tab does the same for *any* circuit on X Layer: it reads the truth table from chain, decompiles it into an editable rule, and lists counterexamples when the circuit doesn't match. | `evalAll()`, `decompile.ts` |
| **Change review** (Studio preview) | Gatewright puts two versions of a rule side by side and compares them in every possible situation. It reports how many situations now get a different decision, and states each change as a minimised condition, for example *approve: NO → YES when within_budget and over_limit and cfo_signed and not ceo_signed…*. It also shows the new circuit size and exports a Markdown change report. | `src/core/diff.ts` |
| **Waitlist** | `/waitlist.html` collects early-access sign-ups for Studio and Assurance (email, plan, role, first rule). Locally they go to `.data/waitlist.jsonl`. On Vercel, `api/waitlist.ts` stores them in Upstash Redis (connect it from the Vercel Marketplace) with validation, a honeypot, deduplication and a per-IP rate limit. Without storage it returns an honest error instead of pretending. | `waitlist.html`, `api/waitlist.ts` |
| **Use it** | Gatewright generates a Solidity `PolicyGuard` that calls `eval()` (tested to compile with solc 0.8.24), a viem/TypeScript client, and the raw TAP-02 netlist. Share links carry the whole rule in the URL fragment, which is never sent to a server. | `exporters.ts` |

The schematic is drawn from the real netlist. Flip a fact and you can watch the signal move through the gates, one level after another.

## TapeOut ecosystem features used

* **TapeOut CPU factory** `0x1f09daefa827f02cbb40967cc91b259763760761`: Gatewright reads `cpuCount()` and `cpuAt(i)` live. X Layer reported 500 CPUs when this was built.
* **TapeOut processors (circuit contracts)**: `tapeout(bytes,uint32,uint32)`, `eval(uint256,bytes)`, `circuitInfo`, `ownerOf`, `nextId`, `TAPEOUT_FEE`, and the `TapedOut` event.
* **NAND transistor contract** (`transistorsContract()`): `NAND()`, `mintPrice()`, `protocolFee()`, `balanceOf`, `mint`. Gatewright uses these for live cost quotes and to buy transistors.
* **TAP-02 netlist format**: Gatewright writes it and decodes it byte for byte. Its encoding of inputs and outputs, lowest bit first, matches the processor's `eval()`.
* **DeWEB / TapeKit**: `npm run build:deweb` produces a single-file build. `npm run publish:deweb` stores it in a circuit's ERC-6551 container through SiteRegistry, using `@taperelay/client`. The app is then served from `https://<id>-2-<cpu>.tapekit.org/`.
* **Circuit names**: Gatewright shows the `<id>.2.<cpu>.tape` name for each taped-out circuit.

## Who it's for and how to reach them

| Segment | Job to be done | Channel |
|---|---|---|
| DAO treasuries and on-chain teams | Make the spending policy binding and visible to every signer | Multisig and treasury-tool communities, X Layer and OKX ecosystem grants |
| Online stores and marketplaces | Auto-approve easy refunds with a rule customers can inspect | Shopify and marketplace app directories, through a hosted verdict API |
| Parametric insurers and co-ops | Publish the payout condition before the policy is sold | Insurtech accelerators and agricultural co-op networks |
| Exchanges and token issuers | Show regulators that access tiers were enforced exactly as written | Compliance tooling partners and the OKX ecosystem |
| TapeOut builders | Write circuits in one line instead of wiring NANDs by hand | TapeOut and X Layer developer channels, hackathons, TapeCode users |

## Business model

* **Workbench: free.** Compile, minimise, verify, rehearse, tape out from your own wallet, prove any circuit, and export code. More verifiable circuits on X Layer means more demand for the paid tiers.
* **Studio: $29 per team per month** (planned; **change review already works as a preview on the page**). Private rulebooks with version history. **Change review** that proves exactly which inputs a new version decides differently, which is a diff of the rule's behaviour rather than its wording. Alerts when a guarded contract's circuit is called. A hosted DeWEB verdict page for each circuit.
* **Assurance: from $490 per policy** (planned). A signed equivalence report for auditors and regulators, managed tape-out and NAND sourcing, and review by a logic engineer.

**Why teams keep paying:** policies change every quarter, and each change needs a new circuit plus proof of what changed. Version history, change review and monitoring are the parts teams use repeatedly. A one-time compile is not.

## Run it

```bash
npm install
npm run dev                # http://localhost:5173
npm test                   # 20 tests: change review, parser, compiler fuzz (400 random policies), TAP-02, decompiler, solc compile of guards
npm run check              # TypeScript, strict
npm run build              # static site in dist/
npm run build:deweb        # single-file build for DeWEB in dist-deweb/
```

Read-only commands against X Layer mainnet. These need no key and cost nothing:

```bash
npm run verify:live -- 12 1     # factory -> CPU -> circuit #1 -> eval() every input -> decompile -> re-check
npm run prove -- policies/treasury.gw 12   # the live treasury circuit matches the rule on 64/64 inputs
npm run simulate:tapeout        # the live processor accepts every template netlist; a malformed one is rejected
```

Optional commands that write to chain. Each is a dry run unless you pass `--yes`. Copy `.env.example` to `.env` first:

```bash
npm run tapeout -- policies/treasury.gw --cpu 12 --yes
npm run publish:deweb -- --circuit <id> --cpu 12 --yes
```

## Evidence (as of 7 December 2026)

```text
$ npm run prove -- policies/treasury.gw 12 --cpu 12
Circuit #12 on CPU #12 (0x10Af08Dc3A03076D6E58054392c357bA22873C24): 6 in, 2 out, 0 latches, 10 gates
Compiled netlist: 10 gates. Live eval() matches the policy on 64/64 inputs.

$ npm run simulate:tapeout
Rehearsing on CPU #12 "Tapeout" 0x10Af08Dc3A03076D6E58054392c357bA22873C24 at block 77899505
  ✓ control       malformed netlist (opcode 0x07) is rejected by the processor
  ✓ treasury       10 NAND  accepted by the live processor → would become circuit #11
  ✓ refund         12 NAND  accepted by the live processor → would become circuit #11
  ✓ parametric     24 NAND  accepted by the live processor → would become circuit #11
  ✓ access         12 NAND  accepted by the live processor → would become circuit #11

$ npm run verify:live -- 12 1
Circuit #1: 2 in, 1 out, 0 latches, 3 gates
output out0 = not in1 or not in0
Decompiled policy re-evaluates to the on-chain truth table on 4/4 inputs: PASS
```

## Architecture

```text
src/core/policy.ts     rule language -> AST, truth table
src/core/compile.ts    AIG with structural hashing, Quine–McCluskey, NAND mapping, TAP-02 encode/decode, simulator
src/core/decompile.ts  on-chain truth table -> minimised, editable rule
src/core/chain.ts      X Layer reads (viem, batched JSON-RPC), eval() sweeps, rehearsal, wallet tape-out
src/core/exporters.ts  Solidity guard, viem client, share links
src/core/diff.ts       change review: behavioural diff of two rule versions, minimised descriptions, report
src/ui/die.ts          layered schematic renderer and live signal painting
scripts/               verify-live, simulate-tapeout, tapeout, publish-deweb
```

There is no backend. Gatewright is a static app that talks to public X Layer RPC endpoints and to your own wallet.

## Limits, stated plainly

* Gatewright compiles stateless (combinational) rules only. Circuits with latches can be read but not proven, because the processor's `eval()` does not run them.
* Rules can have at most 12 facts and 8 verdicts. Exhaustive minimisation runs up to 10 facts; above that, Gatewright keeps the direct structure.
* The free rehearsal replaces the NAND transistor contract with a stub, so it tests the processor's handling of the netlist but not transistor accounting.
* Studio and Assurance are planned tiers. Change review is a working preview of Studio, and "Copy a sample change report" shows what an Assurance report contains. Accounts, billing and alerts are not built. Setting `VITE_WAITLIST_URL` adds a waitlist link to both tiers.

## License

MIT. See [LICENSE](LICENSE).

### Live on X Layer DeWEB
* App: **https://13-2-12.tapekit.org/** (served from X Layer by the tape:// gateway; every byte is stored in SiteRegistry under circuit #13's container `0x833849666DdA3d2796c4000cC88FbAcFc276754d`).
* Second circuit, the **refund auto-approval** template: circuit **#13** on CPU 12 (processor `0x10Af08Dc3A03076D6E58054392c357bA22873C24`), 12 NAND gates, live `eval()` matches the rule on 32/32 inputs. Tape-out tx `0x4a15511d06219332dec0cc7e210fd4757f83f96fd71f027fd6bc5c41a4a138a1`.
* Name `13.2.12.tape` activated through DomainBinding, tx `0x27a194ce9bfd2482ff1e6f07afbca8585c981e782af40d05591d2eedb05cd8e7`.

### Web version and waitlist
* **https://getgatewright.vercel.app** serves the same app plus the early-access waitlist (`/waitlist.html`), which DeWEB cannot host because sign-ups need a server. Waitlist buttons in the DeWEB app link here, and "Open the app" on the waitlist links back to DeWEB.
