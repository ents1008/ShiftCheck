# SC05 • Owner reservations and shipment consumption
Maintain one claim R per order, inside cleared stock C. Free stock is C minus all claims. RESERVE moves free pieces into a claim without changing C. CANCEL releases only that owner's claim. SHIP uses the named owner's claim first, then free stock. Reduce C by the shipped amount. Reject any operation that consumes somebody else's claim, creates a negative balance or cancels more than is held. Owner identifiers are case sensitive. No silent substitution.

Example: C=15, A holds 7 and B holds 3. Free=5. Shipping 9 for A consumes 7 held and 2 free. C becomes 6. B still holds 3 and free is 3. A cannot ship 4 more.
