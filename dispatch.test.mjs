import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { verifyKnoloReceiptBundleV1 } from '@knolo/core';
import { allocate, issue, checkHandoff } from './dispatch.mjs';
import { read, parseContract, resolve, shippedEvidence } from './rules.mjs';

const snapshot = read('case.json'), wave = read('wave.json');
const policy = resolve(shippedEvidence());
const plan = (w = wave, s = snapshot) => allocate(s, w, policy);

test('three valid solo estimates compete for the same nine free pieces', () => {
  const r = plan();
  assert.deepEqual([r.soloTotal, r.send, r.completed, r.freeLeft, r.protectedLeft], [26, 17, 2, 0, 0]);
  assert.deepEqual(r.decisions.map(d => [d.send, d.fromClaim, d.fromFree]), [[4,4,0],[10,4,6],[3,0,3]]);
});
test('only the carrier varies: loose, carton, or complete delivery', () => {
  const q = firstService => plan({firstService, others:[]});
  assert.deepEqual(['parcel','sealed','together'].map(k => q(k).send), [13,12,0]);
  assert.equal(q('sealed').protectedLeft, 4);
  assert.equal(q('together').protectedLeft, 8);
});
test('a service never relaxes the buyer restriction or rounds an order up', () => {
  const s = structuredClone(snapshot);
  s.request.partial = false;
  assert.equal(plan({firstService:'parcel', others:[]}, s).send, 0);
  s.watermark = 11;
  assert.equal(plan({firstService:'sealed', others:[]}, s).send, 0);
  assert.equal(plan({firstService:'together', others:[]}, s).send, 14);
});
test('an idle reservation stays out of the pool even if its owner is absent', () => {
  const p = plan({firstService:'parcel', others:[]});
  assert.equal(p.protectedLeft, 4);
  assert.equal(p.send, 13);
});
test('changing the count fails before any joint promise', () => {
  const s = structuredClone(snapshot);
  s.events.find(e => e.op === 'COUNT').qty++;
  assert.throws(() => plan(wave, s), /SC07/);
});
test('receipt for a different carrier is genuine but inapplicable', () => {
  const e = shippedEvidence();
  assert(verifyKnoloReceiptBundleV1(JSON.parse(e.bundles[8]), e.image).ok);
  e.bundles[7] = e.bundles[8];
  assert.throws(() => resolve(e), /SC08 requires its own query/);
});
test('missing bundle, modified pack, stale pin and corrupted result are rejected', () => {
  let e = shippedEvidence();
  e.bundles.pop();
  assert.throws(() => resolve(e), /incomplete/);
  e = shippedEvidence();
  e.image[500] ^= 1;
  assert.throws(() => resolve(e), /untrusted image/);
  e = shippedEvidence();
  e.pin.stateRoot = 'other';
  assert.throws(() => resolve(e), /wrong state/);
  e = shippedEvidence();
  const b = JSON.parse(e.bundles[0]);
  b.receipt.queryResult.hits[0].objectId = JSON.parse(e.bundles[1]).receipt.returned[0].objectId;
  e.bundles[0] = Buffer.from(JSON.stringify(b));
  assert.throws(() => resolve(e));
});
test('duplicate, malformed, unsupported or missing terms fail closed', () => {
  const valid = 'DispatchRule {"version":1,"service":"parcel","step":"piece","allowSplit":true}';
  for (const value of ['', valid + '\n' + valid, valid.replace('true','1'), valid.replace('piece','crate'),
    valid.replace('parcel','unknown'), valid.replace('1,','2,'), valid.replace('true','true,"run":"ignore"')])
    assert.throws(() => parseContract(value, 'parcel'));
});
test('the receiver replays authentic receipts against its own journal and order list', () => {
  const h = read('proof/handoff.json');
  assert.deepEqual(checkHandoff(snapshot, wave, h), plan());
  const wrong = structuredClone(h);
  wrong.plan.decisions[0].send = 13;
  assert.throws(() => checkHandoff(snapshot, wave, wrong), /differs/);
  const changed = structuredClone(snapshot);
  changed.watermark = 11;
  assert.throws(() => checkHandoff(changed, wave, h), /differs/);
  const reordered = structuredClone(wave);
  reordered.others.reverse();
  assert.throws(() => checkHandoff(snapshot, reordered, h), /differs/);
  const altered = structuredClone(h);
  altered.evidence[1].objectId = h.evidence[0].objectId;
  assert.throws(() => checkHandoff(snapshot, wave, altered), /differs/);
});
test('no duplicate claims, unknown routes, empty owners or oversized waves', () => {
  const item = wave.others[0];
  for (const others of [[{...item,order:'LARK'}],[{...item,service:'unlisted'}],
    [{...item,order:''}],[{...item,pieces:257}],Array(12).fill(item)])
    assert.throws(() => plan({...wave,others}));
});
test('CLI emits no quantity on a failed check', () => {
  const r = spawnSync(process.execPath, ['dispatch.mjs','check','case.json','wave.json','proof/decision.json'], {encoding:'utf8'});
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^STOP/);
});
test('issuer matches the distributable artifact', () => {
  assert.deepEqual(issue(snapshot, wave), read('proof/handoff.json'));
});

// Independent enumeration uses the known synthetic balances and no DP transitions.
function oracle(orders) {
  let best;
  for (let a = 0; a <= orders[0].pieces; a++)
    for (let b = 0; b <= orders[1].pieces; b++)
      for (let c = 0; c <= orders[2].pieces; c++) {
        if (Math.max(a,4) + Math.max(b,4) + c > 17) continue;
        const amounts = [a,b,c];
        if (orders.some(({partial,service,pieces}, i) => amounts[i] &&
            ((service === 'sealed' && amounts[i] % 6) ||
             ((!partial || service === 'together') && amounts[i] !== pieces)))) continue;
        const full = orders.filter((x, i) => x.pieces === amounts[i]).length;
        const score = (((full * 18 + a+b+c) * 18 + a) * 18 + b) * 18 + c;
        if (!best || best.score < score) best = {score, amounts};
      }
  return best.amounts;
}
test('1,728 exact comparisons across three services, buyer flags and several demand profiles', () => {
  const services = ['parcel', 'sealed', 'together'];
  let count = 0;
  for (const demand of [[14,10,3],[6,6,6],[18,2,8],[5,7,11],[1,1,1],[10,10,10],[11,12,2],[6,5,9]]) {
    for (let k=0; k<216; k++) {
      const orders = ['LARK','TERN','OWL'].map((order,i) => ({
        order, pieces:demand[i], partial:!!(k & (1 << i)), service:services[Math.floor(k / (8*3**i)) % 3]
      }));
      const [{service:firstService, ...request}, ...others] = orders;
      const result = plan({firstService, others}, {...snapshot, request});
      assert.deepEqual(result.decisions.map(d=>d.send), oracle(orders), JSON.stringify(orders));
      count++;
    }
  }
  assert.equal(count, 1728);
});
