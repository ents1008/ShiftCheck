# SC08 • Parcel picking contract
During a synthetic single-delivery trial, the parcel carrier will take one complete delivery only. If the full request cannot ship now, keep the owner's reservation intact. All quantities are individual pieces.

DispatchRule {"version":1,"service":"parcel","step":"piece","allowSplit":false}
