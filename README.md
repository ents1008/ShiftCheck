# ShiftCheck • Can we ship 14 spools?

A warehouse handoff demo for the [Knolo challenge, Lane 3](https://github.com/HiveForensics-AI/knolo-core/issues/294). Seven original, synthetic rules in a pinned V5 image let a second agent find the dispatch policy over local MCP. A separate deterministic calculator turns an out-of-order journal into an auditable answer. No model, account, GPU or remote data is needed.

**Bay-7, Spool-6, through event 10.** The scanner shows 22 pieces on site. Five are awaiting inspection. Of the 17 cleared, four belong to another order, four are held for LARK and nine are free. LARK can take **13 of 14**. Send 13, leave one open. Twelve more are inbound. The duplicated unload counts once. The second unload at position 11 is too late for this quote.

Change `partial` to false in a copy of [case.json](case.json) and the answer becomes WAIT with a backlog of 14, still short by only one. Move the watermark to 11 and all 14 can go. Change the count at 10 to 23 and the calculator stops with the discrepancy.

## Try it

Run from this directory in Node 22+. The first two commands need no installed packages.

```sh
node quote.mjs case.json
node --test quote.test.mjs
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Only dependency installation needs registry access on a cold cache. The lockfile selects Box 0.1.2, MCP 0.2.4, CLI 6.2.11 and Core 6.2.8. The demo launches local binaries with private temporary home directories, an allowlist of seven source files and an empty managed-skills directory. No user configuration is mounted. The receiver reads a copy over stdio. No port is opened.

## Verify the included evidence directly

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify proof/receipt.json --pack proof/skills.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite proof/receipt.json --pack proof/skills.v5
```

- SHA-256 `bceb6236e4953994da267f3a9a10ee1fde44bdd4f9aadad621d60b1664b5ef39`
- stateRoot `sha256-5ad3cb645637da3ceb90b1d4067c99419e3b3a0a7c6b57299485af6c3ee723c5`
- Saved [verify output](proof/verify.json), [cite output](proof/cite.json), [decision trace](proof/decision.json) and [policy](proof/policy.json).

The saved query `split shipment shortfall` resolves to [SC06](skills/06-quote/SKILL.md). The trace links the object, receipt and bundle digest. A receipt verifies the search result and its authorization against the pinned bytes. It cannot establish that the journal is authentic or the policy is correct. The arithmetic is independently executable. No actual inventory is changed.

`npm test` rebuilds into scratch space, compares the pin, reads all seven rule texts back through MCP, checks a no-hit query, exports a fresh receipt, verifies and cites both bundles, and requires a mismatched pin to be rejected. The packaged receipt remains unchanged. A fresh query gets its own timestamp and receipt. Use `npm run rebuild` only to deliberately replace the local proof after changing the sources, then update the pins here. The workflow follows Knolo's [pack guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md) and [receipt guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md).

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
