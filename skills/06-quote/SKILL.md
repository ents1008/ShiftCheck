# SC06 • Split shipment shortfall at handoff
For a requested number D of pieces on order X, eligible = cleared − total reservations + reservations of X. Never add quarantine, pending inbound or an expected inspection. Quote FULL if eligible ≥ D. Otherwise quote SPLIT only when partial dispatch is explicitly enabled and eligible > 0. For SPLIT send eligible now. In all other cases quote WAIT and send zero. Shortfall = max(0, D − eligible). Backlog = D − send now. A no-split backlog can exceed the shortfall. Report both. A quote does not write a shipment or alter any claim.

Example: D=14 and eligible=11 yields SPLIT 11, shortfall 3, backlog 3. With partial dispatch disabled the answer is WAIT 0, shortfall 3, backlog 14. State the stream and watermark with every recommendation.
