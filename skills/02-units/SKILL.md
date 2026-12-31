# SC02 • Carton conversion belongs to the SKU
In this synthetic depot EA means one piece. CT means one sealed carton of the selected SKU. Freeze a positive whole piecesPerCarton for the stream. Multiply event quantities by that factor only for CT. Quantities, intermediate balances and the requested amount must be safe whole integers. Requests are always in EA. Reject decimals, negatives, unsupported labels, overflows or missing factors. Zero is allowed only for a resulting balance or a physical count. Never round a shortage down, borrow a size from a different SKU or add cartons to pieces directly.

Example: in a 6 EA carton stream, 3 CT and 2 EA supply 20 EA. A 21 EA request is one piece short. A partial shipment can break cartons in this exercise.
