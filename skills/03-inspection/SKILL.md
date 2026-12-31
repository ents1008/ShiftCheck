# SC03 • Returns quarantine and inspection release
A return at the door enters the on-site inspection bin Q. It increases physical stock, never cleared stock C. A HOLD moves unreserved pieces from C to Q. A PASS moves inspected pieces from Q to C. A SCRAP removes pieces from Q. Never release more than Q, never quarantine a protected reservation, and never count a return slip as a second receipt. A failed transition stops the entire replay. Ask for the missing inspection movement before committing stock.

Example: C=12, Q=2. RETURN 4 brings Q to 6 and leaves C=12. PASS 3 brings C to 15 and Q to 3. SCRAP 1 gives a physical count of 17, of which at most 15 can ship.
