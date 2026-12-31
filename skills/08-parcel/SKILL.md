# SC08 • Parcel picking contract
This synthetic carrier accepts loose pieces at Bay-7. A customer who accepts partial delivery may receive any positive whole quantity up to demand. The buyer can always demand one complete delivery. Protect each reservation even if its owner receives nothing. This card only governs admissible quantities. Use SC11 for contention.

DispatchRule {"version":1,"service":"parcel","step":"piece","allowSplit":true}
