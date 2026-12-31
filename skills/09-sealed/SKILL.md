# SC09 • Sealed picking contract
The synthetic pallet route takes whole cartons only. Use the SKU's carton size even when stock was booked in pieces. A customer asking for 14 pieces with a carton size of six may accept 12 or six if partial deliveries are allowed. Never round up, even with surplus stock. A complete-only order for 14 must wait. The carton constraint is on shipped pieces, regardless of which pieces came from a claim.

DispatchRule {"version":1,"service":"sealed","step":"carton","allowSplit":true}
