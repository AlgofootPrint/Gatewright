# Submission form answers: Gatewright

**Project name:** Gatewright

**One-liner:** Write a business rule in plain words. Gatewright compiles it into the smallest TapeOut circuit it can find, checks it against every possible input, tapes it out on X Layer from your wallet, and lets anyone prove a live circuit with `eval()`.

**Access link:** https://13-2-12.tapekit.org/
**Repository:** https://github.com/AlgofootPrint/Gatewright
**Demo video:** <VIDEO_URL>
**Processor contract address:** `0x10Af08Dc3A03076D6E58054392c357bA22873C24` (TapeOut CPU #12, X Layer mainnet)
**Circuit ID:** `12` (`12.2.12.tape`). This is the treasury spend guard: 10 NAND gates, 6 inputs, 2 outputs, and its `eval()` matches the rule on 64/64 inputs.
**Tape-out tx:** https://www.oklink.com/xlayer/tx/0x6c3cc7ca8845453cc058d1c4efffff8bbf3c7332029740248e55912dae68c0ae

## Product / service
Gatewright is a compiler and proving workbench for TapeOut. Users declare yes/no facts and write verdict rules (`approve = within_budget and (not over_limit or cfo_signed)`). Gatewright builds four candidate NAND netlists (direct, Quine–McCluskey sum-of-products, product-of-sums, and a per-output mix), shares common logic, and keeps the cheapest. It then checks that netlist against the rule for every input before tape-out is allowed.

Users can rehearse the tape-out on mainnet for free: Gatewright runs the real processor's `tapeout()` through `eth_call`. They can then tape out from their own wallet. Gatewright re-reads the live circuit with `eval()` to confirm it row by row.

Change review, a working preview of the paid Studio tier, compares two versions of a rule in every situation and states exactly which situations now get a different decision.

The Prove tab reads the truth table of any circuit on X Layer, decompiles it into an editable rule, and reports whether it matches yours, with counterexamples if it doesn't. Exports: a Solidity `PolicyGuard` (tested to compile), a viem client, and the TAP-02 netlist.

## Target users and how to reach them
* DAO treasuries and multisig teams: binding, visible spend policies. Reached through treasury-tool communities and X Layer/OKX ecosystem programs.
* Online stores and marketplaces: refund rules customers can inspect. Reached through app directories and a hosted verdict API.
* Parametric insurers and co-ops: payout triggers published before sale. Reached through insurtech accelerators.
* Exchanges and token issuers: access tiers a regulator can audit. Reached through compliance partners.
* TapeOut builders: one-line circuits instead of hand-wired NANDs. Reached through TapeOut developer channels.

## Revenue model
Free Workbench to grow the number of verifiable circuits. Studio at $29 per team per month: private rulebooks, version history, change review (a proof of exactly which inputs a new version decides differently), call alerts, and a hosted DeWEB verdict page. Assurance from $490 per policy: signed equivalence reports, managed tape-out and NAND sourcing, logic-engineer review.

## Why users pay and keep using it
Policies change every quarter. Each change needs a new circuit and proof of what changed. That recurring version, review and monitoring work is what teams pay for. The compiler also saves money directly: on our templates, minimisation uses 33–57 % fewer NAND transistors than a direct gate-by-gate translation.

## TapeOut ecosystem features used
TapeOut CPU factory (`0x1f09daefa827f02cbb40967cc91b259763760761`: `cpuCount`, `cpuAt`). Processor `tapeout`, `eval`, `circuitInfo`, `ownerOf`, `nextId`, `TAPEOUT_FEE` and the `TapedOut` event. The NAND transistor contract (`NAND`, `mintPrice`, `protocolFee`, `balanceOf`, `mint`). The TAP-02 netlist format. DeWEB publishing to a circuit's ERC-6551 container through SiteRegistry, using `@taperelay/client` and TapeKit hosting at `<id>-2-<cpu>.tapekit.org`. `<id>.2.<cpu>.tape` circuit names.

## What is new
Everything in this repository was built during the event.

### Live on X Layer DeWEB
* App: **https://13-2-12.tapekit.org/** (served from X Layer by the tape:// gateway; every byte is stored in SiteRegistry under circuit #13's container `0x833849666DdA3d2796c4000cC88FbAcFc276754d`).
* Second circuit, the **refund auto-approval** template: circuit **#13** on CPU 12 (processor `0x10Af08Dc3A03076D6E58054392c357bA22873C24`), 12 NAND gates, live `eval()` matches the rule on 32/32 inputs. Tape-out tx `0x4a15511d06219332dec0cc7e210fd4757f83f96fd71f027fd6bc5c41a4a138a1`.
* Name `13.2.12.tape` activated through DomainBinding, tx `0x27a194ce9bfd2482ff1e6f07afbca8585c981e782af40d05591d2eedb05cd8e7`.

### Web version and waitlist
* **https://getgatewright.vercel.app** serves the same app plus the early-access waitlist (`/waitlist.html`), which DeWEB cannot host because sign-ups need a server. Waitlist buttons in the DeWEB app link here, and "Open the app" on the waitlist links back to DeWEB.
