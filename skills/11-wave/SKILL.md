# SC11 • Shared dispatch objective
A wave contains distinct order owners bidding for the same stock at one closed watermark. SC06 quotes are individual ceilings. Never sum these as a joint commitment. For each admissible quantity consume that order's protected claim first, then the common free balance. Zero is always an option. Claims outside the wave and unused portions stay locked.

Maximize complete orders, then pieces sent. Resolve ties by comparing shipped quantities in the original request order, preferring the larger quantity at the first difference. This is a synthetic service policy. It prioritizes completed deliveries over throughput.

WaveRule {"version":1,"priority":["complete","pieces"]}
