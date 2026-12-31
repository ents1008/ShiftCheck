# SC10 • Together picking contract
The synthetic consolidation route allows one delivery per order. Accept only the full requested quantity, even when a buyer permits a split. If stock is insufficient leave the entire order open and protect its reservation. No inspection bin or incoming truck can cover a gap.

DispatchRule {"version":1,"service":"together","step":"piece","allowSplit":false}
