# Demo video script (2:50)

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Hero: "Write the rule. Ship it as silicon." The live chain chip pulses. | "Refund rules, treasury approvals, insurance payouts: people fight about the logic later. TapeOut can freeze that logic in a circuit on X Layer that anyone can check. But nobody who owns those rules can design circuits. Gatewright fixes that." |
| 0:15–0:35 | Workbench → Treasury spend guard. Point at the rule text. | "This is a treasury policy in plain words: six facts, two verdicts. No Verilog, no gate wiring." |
| 0:35–1:00 | Metrics: 10 NAND, −57 %, 64/64. Then the schematic. | "Gatewright tries four circuit forms and keeps the cheapest correct one: 10 NAND gates instead of 23. Every gate is a transistor you pay for. Then it checks all 64 input combinations before tape-out is allowed." |
| 1:00–1:20 | Flip over_limit, cfo_signed and ceo_signed. Signals travel through the schematic and the verdicts change. | "Flip a fact and watch the signal move through the real netlist. Over the limit without both signatures, it escalates." |
| 1:20–1:45 | Fab: live fee bill, then **Rehearse on mainnet · free**. Result: "would become circuit #N". | "Fees are read live from the CPU: about 0.002 OKB in total. The free rehearsal runs the real processor's tapeout on mainnet through eth_call. It accepts the netlist and tells us the circuit ID it would assign. Then one click tapes it out from your own wallet." |
| 1:45–2:15 | Prove: CPU 12 · #1 → truth table read from chain → decompiled rule → Open in workbench → **Equivalent**. | "Prove works on any circuit on X Layer. Gatewright calls eval for every input, rebuilds the truth table, and decompiles it into a readable rule. Load it, prove again, and it is equivalent on every input. If someone swaps a circuit, you get counterexamples." |
| 2:15–2:35 | Exports: Solidity guard → TypeScript → netlist. | "Contracts enforce the circuit with a generated Solidity guard. Apps call it with viem. The whole app can also be hosted on DeWEB." |
| 2:35–2:50 | Who it's for → Pricing. | "DAOs, stores, insurers and exchanges. The Workbench is free. Teams pay for version history, change review and audit evidence. Gatewright: write the rule, ship it as silicon." |
