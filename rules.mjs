import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openKnowledgeImageV5, verifyKnoloReceiptBundleV1 } from '@knolo/core';

export const sources = [
  ['01-replay', 'sequence replay watermark'], ['02-units', 'carton conversion'],
  ['03-inspection', 'returns quarantine'], ['04-dock', 'inbound transit'],
  ['05-claims', 'owner reservations'], ['06-quote', 'split shipment shortfall'],
  ['07-count', 'physical reconciliation'], ['08-parcel', 'parcel picking contract'],
  ['09-sealed', 'sealed picking contract'], ['10-together', 'together picking contract'],
  ['11-wave', 'shared dispatch objective']
];
export const idAt = i => 'SC' + String(i + 1).padStart(2, '0');
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const read = path => JSON.parse(readFileSync(path, 'utf8'));
const path = file => new URL('./proof/' + file, import.meta.url);

export function shippedEvidence() {
  return {
    image: readFileSync(path('skills.v5')),
    pin: read(path('pin.json')),
    bundles: sources.map((_, i) => readFileSync(path('receipts/' + idAt(i) + '.json')))
  };
}

function terms(text, tag) {
  const entries = text.split(/\r?\n/).filter(l => l.startsWith(tag + ' '));
  assert.equal(entries.length, 1, 'expected exactly one ' + tag);
  return JSON.parse(entries[0].slice(tag.length + 1));
}

export function parseContract(text, expected) {
  const rule = terms(text, 'DispatchRule');
  assert.deepEqual(Object.keys(rule).sort(), ['allowSplit', 'service', 'step', 'version']);
  assert.equal(rule.version, 1);
  assert.equal(rule.service, expected);
  assert(['piece', 'carton'].includes(rule.step));
  assert.equal(typeof rule.allowSplit, 'boolean');
  return rule;
}

// Trust the receiver's local pin and query set. No rule text supplied by the sender is executed.
export function resolve({ image, pin, bundles }) {
  assert.equal(sha(image), pin.sha256, 'untrusted image');
  const pack = openKnowledgeImageV5(image);
  assert.equal(pack.stateRoot, pin.stateRoot, 'wrong state');
  assert.equal(bundles.length, sources.length, 'incomplete evidence');
  const contracts = new Map(), evidence = [];
  let priority;
  for (const [i, [dir, query]] of sources.entries()) {
    const id = idAt(i);
    const bundle = JSON.parse(bundles[i]);
    const report = verifyKnoloReceiptBundleV1(bundle, image);
    assert(report.ok && report.integrity === 'record-and-replay' && report.decision === 'allow');
    assert.equal(report.principal, 'box:reader');
    const r = bundle.receipt;
    assert.equal(r.imageId, 'shiftcheck');
    assert.equal(r.query, query, id + ' requires its own query');
    assert.equal(r.match, 'all');
    assert.equal(r.hitCount, 1);
    assert.equal(r.returned.length, 1);
    const { objectId, start, end } = r.returned[0];
    assert.deepEqual(r.queryResult.hits, [{ objectId, kind: 'chunk' }]);
    assert.deepEqual(r.authorization.allowedHits, r.queryResult.hits);
    const object = pack.getObject(objectId);
    assert.equal(object.kind, 'chunk');
    assert.equal(object.meta.path, 'skills/' + dir + '/SKILL.md');
    const text = new TextDecoder('utf-8', {fatal: true}).decode(object.bytes);
    assert(text.includes('# ' + id + ' '));
    assert.equal(start, 0);
    assert.equal(end, object.bytes.byteLength, 'partial evidence for ' + id);
    if (i >= 7 && i < 10) {
      const key = dir.slice(3);
      contracts.set(key, parseContract(text, key));
    } else if (i === 10) {
      const rule = terms(text, 'WaveRule');
      assert.deepEqual(Object.keys(rule).sort(), ['priority', 'version']);
      assert.equal(rule.version, 1);
      assert.deepEqual([...rule.priority].sort(), ['complete', 'pieces']);
      priority = rule.priority;
    }
    evidence.push({ id, objectId, receiptId: report.receiptId, bundleSha256: sha(bundles[i]) });
  }
  return { contracts, priority, evidence, pin };
}
