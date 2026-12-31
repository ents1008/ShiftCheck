import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { quote } from './quote.mjs';
import { read, resolve, shippedEvidence, sha } from './rules.mjs';

function better(a, b, priority) {
  if (!b) return true;
  for (const key of priority) if (a[key] !== b[key]) return a[key] > b[key];
  for (let i = 0; i < a.sent.length; i++)
    if (a.sent[i] !== b.sent[i]) return a.sent[i] > b.sent[i];
  return false;
}

function options(q, order, rule, size) {
  const step = rule.step === 'carton' ? size : 1;
  const limit = Math.min(q.eligible, order.pieces);
  const amounts = [0];
  for (let n = step; n <= limit; n += step)
    if (n === order.pieces || (order.partial && rule.allowSplit)) amounts.push(n);
  return amounts;
}

// With the same free-stock spend, any suffix has the same choices. Each owner occurs once.
export function allocate(snapshot, wave, policy) {
  assert.deepEqual(Object.keys(wave).sort(), ['firstService', 'others']);
  assert(Array.isArray(wave.others) && wave.others.length < 12, 'wave limit is 12 orders');
  const first = quote(snapshot);
  assert(first.decision !== 'STOP', first.reason);
  const orders = [{ ...snapshot.request, service: wave.firstService }, ...wave.others];
  const seen = new Set();
  let states = new Map([[0, { complete: 0, pieces: 0, sent: [] }]]);
  const rows = [];
  for (const order of orders) {
    const { service, ...request } = order;
    const q = quote({ ...snapshot, request });
    assert(q.decision !== 'STOP', q.reason);
    assert(!seen.has(q.order), 'duplicate order');
    seen.add(q.order);
    assert(request.pieces <= 256, 'maximum 256 pieces per order');
    const rule = policy.contracts.get(service);
    assert(rule, 'missing carrier contract');
    const amounts = options(q, request, rule, snapshot.piecesPerCarton);
    const next = new Map();
    for (const [spent, best] of states) for (const n of amounts) {
      const cost = spent + Math.max(0, n - q.held);
      if (cost > first.free) continue;
      const candidate = { complete: best.complete + Number(n === request.pieces),
        pieces: best.pieces + n, sent: [...best.sent, n] };
      if (better(candidate, next.get(cost), policy.priority)) next.set(cost, candidate);
    }
    states = next;
    rows.push({ order: q.order, service, demand: request.pieces, held: q.held,
      solo: amounts.at(-1), eligible: q.eligible });
  }
  let best;
  for (const s of states.values()) if (better(s, best, policy.priority)) best = s;
  const decisions = rows.map((row, i) => {
    const send = best.sent[i], fromClaim = Math.min(send, row.held);
    return { ...row, send, fromClaim, fromFree: send - fromClaim, backlog: row.demand - send,
      status: send === row.demand ? 'FULL' : send ? 'SPLIT' : 'WAIT' };
  });
  const total = key => decisions.reduce((n, x) => n + x[key], 0);
  const freeLeft = first.free - total('fromFree'), protectedLeft = first.reserved - total('fromClaim');
  assert(freeLeft >= 0 && protectedLeft >= 0 && freeLeft + protectedLeft + best.pieces === first.cleared);
  return { depot: first.depot, sku: first.sku, watermark: first.watermark, unit: first.unit,
    physical: first.physical, quarantine: first.quarantine, cleared: first.cleared, free: first.free,
    reserved: first.reserved, soloTotal: total('solo'), send: best.pieces, completed: best.complete,
    freeLeft, protectedLeft, decisions };
}

export function issue(snapshot, wave, supplied = shippedEvidence()) {
  const policy = resolve(supplied);
  return { version: 'shiftcheck-wave-v1', inputSha256: sha(JSON.stringify([snapshot, wave])),
    pin: policy.pin, evidence: policy.evidence, plan: allocate(snapshot, wave, policy) };
}

export function checkHandoff(snapshot, wave, claim) {
  const expected = issue(snapshot, wave);
  assert.deepEqual(claim, expected, 'handoff differs from receiver replay');
  return expected.plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [mode = 'demo', journal = 'case.json', orders = 'wave.json', file = 'proof/handoff.json', ...extra] = process.argv.slice(2);
    assert(['demo', 'issue', 'check'].includes(mode) && extra.length === 0, 'use demo, issue or check');
    const snapshot = read(journal), wave = read(orders);
    if (mode === 'issue') console.log(JSON.stringify(issue(snapshot, wave), null, 2));
    else if (mode === 'check') {
      const plan = checkHandoff(snapshot, wave, read(file));
      console.log('MATCH • ' + plan.send + ' EA allocated, ' + plan.completed + ' orders complete');
    } else {
      const { plan } = issue(snapshot, wave);
      console.table(plan.decisions);
      console.log('Independent quotes: ' + plan.soloTotal + ' EA. Joint dispatch: ' + plan.send +
        ' EA. Free remaining: ' + plan.freeLeft + '. Protected remaining: ' + plan.protectedLeft + '.');
    }
  } catch (e) {
    console.error('STOP • ' + e.message.split('\n')[0]);
    process.exitCode = 2;
  }
}
