import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quote } from './quote.mjs';
const fresh = () => JSON.parse(readFileSync(new URL('case.json', import.meta.url)));
const at = (s, n) => s.events.find(e => e.seq === n);
const append = (s, op, qty, ref) => {
  s.watermark = 11;
  s.events = s.events.filter(e => e.seq < 11);
  s.events.push({seq: 11, id: 'end', op, qty, unit: 'EA', ...(ref ? {ref} : {})});
};

test('watermark 10: physical, eligible, and requested differ', () => {
  const s = fresh(), clone = structuredClone(s);
  const {trace, ...decision} = quote(s);
  assert.equal(trace.length, 10);
  assert.deepEqual(s, clone);
  assert.deepEqual(decision, {depot:'Bay-7', sku:'Spool-6', watermark:10, order:'LARK',
    unit:'EA', duplicates:1, physical:22, cleared:17, quarantine:5, inbound:12,
    reserved:8, free:9, held:4, eligible:13, decision:'SPLIT', send:13, shortfall:1, backlog:1});
});
test('late receipt changes the answer only at the next watermark', () => {
  const s = fresh(); s.watermark = 11;
  const q = quote(s);
  assert.deepEqual([q.decision, q.inbound, q.send, q.shortfall], ['FULL', 0, 14, 0]);
});
test('no split leaves the whole request open', () => {
  const s = fresh(); s.request.partial = false;
  const q = quote(s);
  assert.deepEqual([q.decision, q.send, q.shortfall, q.backlog], ['WAIT', 0, 1, 14]);
});
test('reordered JSON keys and reverse arrival have the same meaning', () => {
  const s = fresh(); s.events.reverse();
  const i = s.events.findIndex(e => e.id === 'b');
  s.events[i] = Object.fromEntries(Object.entries(s.events[i]).reverse());
  assert.deepEqual(quote(s), quote(fresh()));
});
test('a truck alone cannot ship', () => {
  const s = fresh(); s.watermark = 1;
  assert.equal(quote(s).decision, 'WAIT');
});
test('a pick consumes its own claim first', () => {
  const s = fresh(); append(s, 'SHIP', 6, 'LARK');
  const q = quote(s);
  assert.deepEqual([q.held, q.free, q.eligible, q.reserved], [0,7,7,4]);
});
test('scrap and cancel affect different balances', () => {
  const s = fresh(); append(s, 'SCRAP', 5);
  assert.equal(quote(s).physical, 17);
  assert.equal(quote(s).eligible, 13);
  append(s, 'CANCEL', 4, 'TERN');
  assert.equal(quote(s).physical, 22);
  assert.equal(quote(s).eligible, 17);
});
test('limits and order independence across 700 deterministic quotes', () => {
  for (let n=1; n<=35; n++) for (let w=1; w<=10; w++) for (const partial of [true, false]) {
    const s = fresh(); s.watermark=w; s.request = {order:n%2 ? 'LARK':'TERN', pieces:n, partial};
    const q = quote(s);
    assert.equal(q.send + q.backlog, n);
    assert.equal(q.free + q.reserved + q.quarantine, q.physical);
    assert(q.send <= q.eligible && q.eligible <= q.cleared);
    assert(partial || q.send === 0 || q.send === n);
    s.events.unshift(...s.events.splice(0, n % s.events.length));
    assert.deepEqual(quote(s), q);
  }
});
for (const [title, rule, mutate] of [
  ['lost event','SC01', s => s.events.splice(1,1)],
  ['edited duplicate','SC01', s => s.events[3].qty++],
  ['same ID, new slot','SC01', s => at(s,3).id='a'],
  ['two IDs, same slot','SC01', s => s.events[3].id='alt'],
  ['unknown op','SC01', s => at(s,5).op='BORROW'],
  ['mixed stream','SC01', s => at(s,1).sku='other'],
  ['wrong unit','SC02', s => at(s,5).unit='PALLET'],
  ['fraction','SC02', s => at(s,1).qty=5.1],
  ['zero load','SC02', s => at(s,1).qty=0],
  ['bad carton','SC02', s => s.piecesPerCarton=-1],
  ['quantity overflow','SC02', s => at(s,1).qty=Number.MAX_SAFE_INTEGER],
  ['balance overflow','SC02', s => append(s,'RETURN', Number.MAX_SAFE_INTEGER)],
  ['holding protected units','SC03', s => append(s,'HOLD',10)],
  ['excess release','SC03', s => append(s,'PASS',6)],
  ['wrong truck','SC04', s => append(s,'DOCK',1,'TRUCK')],
  ['overdelivery','SC04', s => append(s,'DOCK',13,'VAN')],
  ['overbooking','SC05', s => append(s,'RESERVE',10,'SPARROW')],
  ['cancel another claim','SC05', s => append(s,'CANCEL',1,'lark')],
  ['steal last reserved piece','SC05', s => append(s,'SHIP',14,'LARK')],
  ['unconfirmed split flag','SC06', s => delete s.request.partial],
  ['physical mismatch','SC07', s => at(s,10).qty=23],
]) test('refuse: ' + title, () => {
  const s = fresh(); mutate(s);
  const q = quote(s);
  assert.equal(q.decision, 'STOP');
  assert(q.reason.startsWith(rule), q.reason);
  assert(!('send' in q));
});
