# ShiftCheck • Three plausible promises. Nine pieces promised twice.

A [Knolo Lane 3](https://github.com/HiveForensics-AI/knolo-core/issues/294) example for two agents sharing one inventory snapshot. A sales assistant quotes each customer separately. A dispatch assistant must turn those quotes into **one feasible pick list**. All data and service terms are synthetic.

| Order | Requested | Protected for this order | Quoted alone | Ship together | Source |
|---|---:|---:|---:|---:|---|
| LARK | 14 | 4 | 13 | **4** | 4 protected |
| TERN | 10 | 4 | 10 | **10** | 4 protected + 6 free |
| OWL | 3 | 0 | 3 | **3** | 3 free |
| Total | 27 | 8 | **26** | **17** | 8 protected + 9 free |

The scanner counted 22 spools. Five await inspection. Twelve more are still on the truck. The three independent estimates all draw from the same nine unreserved pieces. Giving LARK all 13 first would leave both smaller orders incomplete. The policy maximizes complete orders, then total pieces. The joint plan completes two, uses all 17 cleared pieces and leaves a backlog of ten for LARK.

## Reproduce in Node 22+

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run demo
npm run check
npm test
npm run contrast
```

Only dependency installation needs registry access on a cold cache. The rest runs locally with no model, GPU, daemon, API key or port. The lockfile selects Knolo Box 0.1.2, MCP 0.2.4, CLI 6.2.11 and Core 6.2.8.

**Try the counterfactual.** `npm run contrast` replaces only [the parcel rule](skills/08-parcel/SKILL.md) with a [single-delivery trial](contrast/parcel.md) in a temporary publisher. It creates a new V5 image, mounts it over MCP, exports, verifies and cites 11 new receipts, then uses the same receiver code, journal and order list. The answer changes from **4 / 10 / 3** to **0 / 10 / 3**. Four pieces stay protected for LARK. The original receiver rejects this otherwise valid handoff under its old pin. The checked-in proof stays unchanged.

## What the receiver checks

1. Pin a local copy of [the image](proof/skills.v5) and its [expected roots](proof/pin.json) independently of the sender. Rebuild from the eleven allowlisted cards with `npm test`. This checks the export report, re-reads all eleven texts through the official stdio MCP server and checks an unrelated query has no hits.
2. Replay the [portable queries](proof/receipts) against those bytes. Require the correct query, reader principal, authorization, single exact result, path and full byte range. A valid receipt for the wrong route is refused. [Full CLI verify and cite outputs](proof/reports.json) are included.
3. Read SC08–SC11 directly from the verified image. The receiver accepts a small closed data format for piece or carton increments, permission to split, and the order of allocation priorities. It never executes text from a card. SC01–SC07 document the fixed ledger semantics implemented in [quote.mjs](quote.mjs).
4. Recalculate from the receiver's journal and orders. Check the whole [handoff](proof/handoff.json), including every allocation, input hash, receipt reference and pin. A valid retrieval alone cannot prove arithmetic, identity, real inventory or permission to dispatch. The input digest uses Node JSON serialization of the two parsed objects. Keep key and array order when exchanging fixtures.

```sh
node dispatch.mjs issue case.json wave.json > proposed.json
node dispatch.mjs check case.json wave.json proposed.json
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify proof/receipts/SC08.json --pack proof/skills.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite proof/receipts/SC08.json --pack proof/skills.v5
```

Change one quantity in the proposal and check it again. A mismatch prints STOP on stderr, exits 2 and outputs no pick list. The receiver trusts its own local distribution. These are replay checks, with no sender authentication, locking, persistence or physical writes. Two concurrent waves still require an external reservation system.

- SHA-256 `c4b34809c94b61acfc023450425bccdc97ea0f9b6aa9d6cdfbd457cc7e10f7ee`
- stateRoot `sha256-b1bfa33fae1bb597c2b5de8f72ec77bf3cfe90e1ae12ff712d8c798f95997c6c`
- The [SC06 receipt](proof/receipt.json), [verify](proof/verify.json), [cite](proof/cite.json) and [solo trace](proof/decision.json) remain available for a single-order walkthrough. `npm run rebuild` deliberately replaces the local proof. Use it only to publish a changed pack and refresh the pins.

## Change the orders

[case.json](case.json) supplies the first order and the shared event journal. [wave.json](wave.json) sets its service and the other buyers. Set `others` to `[]` and vary `firstService`. For the same 14-piece request, `parcel` offers 13, `sealed` offers two cartons of six, and `together` waits. A buyer can forbid partial delivery on any service. Set the watermark to 11 to admit the second unload. Change the count at 10 to 23 to see the receiver stop.

Each owner can appear once. This demo bounds the exact search to 12 orders of up to 256 pieces each. At each order, [the planner](dispatch.mjs) keeps the best prefix for each quantity of free stock spent. Future owners cannot use earlier owners' claims, so equal spends have identical remaining choices. Ties prefer larger dispatches in request order. [The independent test](dispatch.test.mjs) compares 1,728 small three-order scenarios with exhaustive enumeration, including all route and split-flag combinations for eight demand profiles. This is a synthetic correctness test.

Run `node quote.mjs` for the original single-buyer ledger trace. Its quantity is a ceiling before carrier terms and competition for stock. Only the wave workflow checks the eleven receipts and computes a joint plan.

## Reuse on another synthetic journal

Start from [case.json](case.json). Each file covers one depot, one SKU, one fixed carton size and an empty opening balance. The caller supplies a complete prefix ending at a closed watermark. Fields are exact. Identifiers accept 1–64 ASCII letters, digits, hyphens or underscores. Use safe positive integers, zero only for counts. Quantities use EA or CT. The request uses pieces and a required boolean partial flag. Unknown, conflicting or missing records within the prefix produce STOP and process exit code 2.

| Operation | Required ref | Meaning |
|---|---|---|
| ADVISE / DOCK | Consignment | Add inbound / receive against it |
| RETURN / HOLD | None | Add to inspection / move free stock to inspection |
| PASS / SCRAP | None | Clear / dispose of inspected stock |
| RESERVE / CANCEL | Order | Protect free stock / release that claim |
| SHIP | Order | Use own claim first, then free stock |
| COUNT | None | Reconcile the on-site total, never overwrite it |

Out of scope are concurrent writes, lot expiry, changing carton factors and attribution of individual returns. This is a read-only demonstration. Reconcile the actual source before making a dispatch commitment.

Original code, synthetic journal and rule text by Cedar Finch with AI assistance. [Apache-2.0](LICENSE).
