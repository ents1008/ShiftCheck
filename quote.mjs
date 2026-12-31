import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

class Stop extends Error {}
function requireThat(value, why) {
  if (!value) throw new Stop(why);
}
const key = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const whole = (n, min = 1) => Number.isSafeInteger(n) && n >= min;
const obj = v => v && typeof v === 'object' && !Array.isArray(v);
const keys = (v, fields) => obj(v) && Object.keys(v).sort().join(' ') === fields;

export function quote(input) {
  try { return replay(input); }
  catch (e) {
    if (!(e instanceof Stop)) throw e;
    return { decision: 'STOP', reason: e.message };
  }
}

function replay(input) {
  requireThat(keys(input, 'depot events piecesPerCarton request sku watermark'), 'SC01: snapshot fields');
  const { depot, sku, watermark, piecesPerCarton, request, events } = input;
  requireThat(key(depot) && key(sku) && whole(watermark) && Array.isArray(events), 'SC01: stream');
  requireThat(whole(piecesPerCarton), 'SC02: carton size');
  requireThat(keys(request, 'order partial pieces') && key(request.order)
    && whole(request.pieces) && typeof request.partial === 'boolean', 'SC06: request');
  const ids = new Map(), slots = new Map();
  let duplicates = 0;
  for (const e of events) {
    requireThat(obj(e) && whole(e.seq), 'SC01: bad position');
    if (e.seq > watermark) continue;
    const { seq, id, op, ref, qty, unit } = e;
    const tagged = ['ADVISE', 'DOCK', 'RESERVE', 'CANCEL', 'SHIP'].includes(op);
    requireThat(keys(e, tagged ? 'id op qty ref seq unit' : 'id op qty seq unit')
      && key(id) && key(op) && (!tagged || key(ref)), 'SC01: fields at ' + seq);
    requireThat(whole(qty, op === 'COUNT' ? 0 : 1) && ['CT', 'EA'].includes(unit), 'SC02: units at ' + seq);
    const amount = qty * (unit === 'CT' ? piecesPerCarton : 1);
    requireThat(whole(amount, 0), 'SC02: overflow at ' + seq);
    const signature = JSON.stringify([seq, op, ref, qty, unit]);
    if (ids.has(id)) {
      requireThat(ids.get(id) === signature, 'SC01: conflicting ID ' + id);
      duplicates++;
      continue;
    }
    requireThat(!slots.has(seq), 'SC01: duplicate position ' + seq);
    ids.set(id, signature);
    slots.set(seq, { id, op, ref, amount });
  }

  const claims = new Map(), trucks = new Map(), trace = [];
  let cleared = 0, quarantine = 0, reserved = 0, inbound = 0;
  for (let seq = 1; seq <= watermark; seq++) {
    requireThat(slots.has(seq), 'SC01: missing position ' + seq);
    const { id, op, ref, amount: n } = slots.get(seq);
    const own = claims.get(ref) ?? 0, truck = trucks.get(ref) ?? 0;
    const free = cleared - reserved;
    const check = (ok, rule) => requireThat(ok, rule + ': invalid ' + op + ' at ' + seq);
    switch (op) {
      case 'ADVISE': trucks.set(ref, truck + n); inbound += n; break;
      case 'DOCK':
        check(truck >= n, 'SC04');
        trucks.set(ref, truck - n); inbound -= n; cleared += n; break;
      case 'RETURN': quarantine += n; break;
      case 'HOLD': check(free >= n, 'SC03'); cleared -= n; quarantine += n; break;
      case 'PASS': check(quarantine >= n, 'SC03'); quarantine -= n; cleared += n; break;
      case 'SCRAP': check(quarantine >= n, 'SC03'); quarantine -= n; break;
      case 'RESERVE':
        check(free >= n, 'SC05');
        claims.set(ref, own + n); reserved += n; break;
      case 'CANCEL':
        check(own >= n, 'SC05');
        claims.set(ref, own - n); reserved -= n; break;
      case 'SHIP': {
        check(own + free >= n, 'SC05');
        const used = Math.min(own, n);
        claims.set(ref, own - used); reserved -= used; cleared -= n; break;
      }
      case 'COUNT':
        requireThat(n === cleared + quarantine,
          'SC07: expected ' + (cleared + quarantine) + ', observed ' + n + ' at ' + seq);
        break;
      default: throw new Stop('SC01: unknown operation at ' + seq);
    }
    check(whole(cleared + quarantine, 0) && whole(inbound, 0), 'SC02');
    trace.push({ seq, id, op, pieces: n, cleared, quarantine, reserved, inbound });
  }
  const free = cleared - reserved, held = claims.get(request.order) ?? 0, eligible = free + held;
  const shortfall = Math.max(0, request.pieces - eligible);
  const send = !shortfall ? request.pieces : request.partial ? eligible : 0;
  return { depot, sku, watermark, order: request.order, unit: 'EA', duplicates,
    physical: cleared + quarantine, cleared, quarantine, inbound, reserved, free, held, eligible,
    decision: !shortfall ? 'FULL' : send ? 'SPLIT' : 'WAIT', send, shortfall,
    backlog: request.pieces - send, trace };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = quote(JSON.parse(readFileSync(process.argv[2] ?? new URL('case.json', import.meta.url), 'utf8')));
    console.log(JSON.stringify(result, null, 2));
    if (result.decision === 'STOP') process.exitCode = 2;
  } catch {
    console.error('STOP: cannot read the JSON snapshot');
    process.exitCode = 2;
  }
}
