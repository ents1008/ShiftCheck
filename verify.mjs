import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, copyFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { quote } from './quote.mjs';
import { sources, idAt } from './rules.mjs';
import { issue, checkHandoff } from './dispatch.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'shiftcheck-'));
const box = 'box/bin/knolo-box.mjs', cli = 'cli/bin/knolo.mjs', mcp = 'mcp/bin/knolo-mcp.mjs';
const bin = name => join(root, 'node_modules', '@knolo', name);
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const write = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const options = {
  cwd: scratch, windowsHide: true, timeout: 30000,
  env: { HOME:scratch, USERPROFILE:scratch, TEMP:scratch, TMP:scratch, TMPDIR:scratch,
    ...(process.env.SystemRoot ? {SystemRoot:process.env.SystemRoot} : {}) }
};
const run = (name, ...args) => execFileSync(process.execPath, [bin(name), ...args], {...options, encoding:'utf8', stdio:['ignore','pipe','pipe']});
const dirs = sources.map(x => x[0]);
const prompts = sources.map(x => x[1]);
const contrast = process.argv.includes('--contrast');
const dist = join(contrast ? scratch : root,'proof');
const sourcePath = dir => contrast && dir === '08-parcel'
  ? join(root,'contrast','parcel.md') : join(root,'skills',dir,'SKILL.md');
const image = join(dist,'skills.v5'), policy = join(dist,'policy.json'), bundle = join(dist,'receipt.json');
const pinfile = join(dist,'pin.json');
const rebuild = contrast || process.argv.includes('--rebuild');
const receiver = join(scratch,'receiver.json'), audit = join(scratch,'audit');

function build() {
  const cfg = join(scratch,'publisher.json'), skills = join(scratch,'skills');
  const managed = join(scratch,'managed'), out = join(scratch,'export');
  mkdirSync(managed);
  for (const d of dirs) {
    mkdirSync(join(skills,d), { recursive:true });
    const source = readFileSync(sourcePath(d),'utf8');
    writeFileSync(join(skills,d,'SKILL.md'), source.replaceAll('\r\n','\n'));
  }
  run(box, 'init','--config',cfg,'--skills',skills,'--managed-skills',managed,'--agent','publisher');
  run(box, 'build','--config',cfg);
  run(box, 'export','--config',cfg,'--scope','skills','--out',out,'--license','Apache-2.0');
  const report = read(join(out,'export-report.json'));
  assert(report.ok && !report.findings.length && !report.overrides.length);
  assert.equal(report.images.length,1);
  const {sha256,stateRoot,chunks} = report.images[0];
  assert.equal(chunks, dirs.length);
  const built = join(out,'skills.v5');
  assert.equal(sha(readFileSync(built)),sha256);
  const pin = {sha256,stateRoot};
  if (rebuild) {
    mkdirSync(dist,{recursive:true});
    copyFileSync(built,image);
    copyFileSync(join(scratch,'.knolo','box','policy.json'),policy);
    write(pinfile,pin);
  } else assert.deepEqual(pin,read(pinfile),'Fresh source build differs from the supplied pin');
  console.log('Box export: 11 chunks, no findings or overrides. SHA-256 ' + pin.sha256);
  return pin;
}

async function exercise(pin) {
  mkdirSync(audit);
  const copy = join(scratch,'received.v5');
  copyFileSync(image,copy);
  const pol = join(scratch,'policy.json');
  copyFileSync(policy,pol);
  write(receiver, {agentId:'receiver', auditDir:audit, mounts:[{
    id:'shiftcheck',path:copy,policyPath:pol,principal:'box:reader',agents:['receiver'],...pin
  }]});
  const child = spawn(process.execPath,[bin(mcp),'--config',receiver],{...options,stdio:['pipe','pipe','inherit']});
  const closed = once(child,'close');
  const lines = createInterface({input:child.stdout, crlfDelay:Infinity})[Symbol.asyncIterator]();
  const send = msg => child.stdin.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n');
  let id = 0;
  async function rpc(method, params) {
    send({id:++id,method,params});
    for (;;) {
      const line = await lines.next();
      assert(!line.done,'MCP closed before response');
      const response = JSON.parse(line.value);
      if (response.id !== id) continue;
      assert(!response.error,JSON.stringify(response.error));
      assert(!response.result.isError,JSON.stringify(response.result.content));
      return response.result;
    }
  }
  const tool = async (name,args={}) => (await rpc('tools/call',{name,arguments:args})).structuredContent;
  try {
    await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'shiftcheck-demo',version:'2.0.0'}});
    send({method:'notifications/initialized'});
    const status = await tool('knolo_status');
    assert.equal(status.mounts.length,1);
    assert.equal(status.mounts[0].status,'ready');
    const {results:[check]} = await tool('knolo_verify',{imageId:'shiftcheck'});
    assert(check.valid && check.stateRoot === pin.stateRoot && check.byteSha256 === pin.sha256);
    const evidence = [];
    for (const [i, query] of prompts.entries()) {
      const {hits} = await tool('knolo_search',{query,limit:3});
      assert.equal(hits.length,1,query);
      const h = hits[0];
      assert(h && h.match === 'all' && h.stateRoot === pin.stateRoot,query);
      const {imageId, objectId, stateRoot, receiptId} = h;
      const {content} = await tool('knolo_get',{imageId,objectId,stateRoot});
      const rule = idAt(i);
      assert(content.includes('# '+rule), 'wrong evidence for '+query);
      const source = readFileSync(sourcePath(dirs[i]),'utf8').replaceAll('\r\n','\n').trim();
      assert(content.includes(source), 'source drift: '+rule);
      evidence.push({rule,query,objectId,receiptId});
    }
    assert.equal((await tool('knolo_search',{query:'xenolith'})).hits.length,0);
    console.log('MCP: ready, verified, 11/11 rule lookups and 1/1 no-hit control.');
    return evidence;
  } finally {
    child.stdin.end();
    const [code] = await closed;
    assert.equal(code,0,'MCP failed to shut down');
  }
}

function prove(path) {
  const command = action => JSON.parse(run(cli,'receipt',action,path,'--pack',image));
  const verify = command('verify'), cite = command('cite');
  assert.equal(cite.version,'knolo-verified-answer-v1');
  assert.equal(cite.bundleSha256,'sha256-'+sha(readFileSync(path)));
  assert.equal(cite.pack.byteSha256,sha(readFileSync(image)));
  return {verify,cite};
}

async function main() {
  const pin = build();
  assert.equal(sha(readFileSync(image)),pin.sha256);
  run(cli,'verify',image);
  const evidence = await exercise(pin);
  const receipts = join(dist,'receipts');
  if (rebuild) mkdirSync(receipts,{recursive:true});
  const reports = {};
  for (const [i,item] of evidence.entries()) {
    const file = join(receipts, idAt(i)+'.json');
    if (rebuild) run(cli,'receipt','export',item.receiptId,'--config',receiver,'--out',file);
    const report = prove(file);
    assert.equal(report.verify.receiptId,read(file).receipt.receiptId);
    assert.equal(report.verify.decision,'allow');
    reports[idAt(i)] = report;
  }
  if (rebuild) write(join(dist,'reports.json'),reports);
  assert.deepEqual(reports,read(join(dist,'reports.json')));
  const snapshot = read(join(root,'case.json')), wave = read(join(root,'wave.json'));
  const handoff = join(dist,'handoff.json');
  if (contrast) {
    const before = issue(snapshot,wave);
    const after = issue(snapshot,wave,{ image:readFileSync(image), pin,
      bundles: sources.map((_,i)=>readFileSync(join(receipts,idAt(i)+'.json'))) });
    assert.equal(before.inputSha256,after.inputSha256);
    assert.notEqual(before.pin.sha256,after.pin.sha256);
    assert.deepEqual(after.plan.decisions.map(d=>d.send),[0,10,3]);
    assert.equal(after.plan.protectedLeft,4);
    assert.throws(()=>checkHandoff(snapshot,wave,after),/differs/);
    console.log('Same journal and orders. Changing SC08 alone changes 4/10/3 to 0/10/3. Old receiver refuses new handoff.');
    console.log('Temporary alternate pin:',pin.sha256);
    return;
  }
  if (rebuild) write(handoff,issue(snapshot,wave));
  const plan = checkHandoff(snapshot,wave,read(handoff));
  assert.deepEqual(plan.decisions.map(d=>d.send),[4,10,3]);
  console.log('All 11 supplied receipts verified and cited. Independent replay agrees on 4 + 10 + 3.');
  const hit = evidence[5];
  const live = join(scratch,'fresh.json');
  run(cli,'receipt','export',hit.receiptId,'--config',receiver,'--out',live);
  const current = prove(live);
  assert.equal(current.cite.pack.stateRoot,pin.stateRoot);
  const decision = quote(read(join(root,'case.json')));
  assert.equal(decision.decision,'SPLIT');
  assert.equal(decision.send,13);
  if (rebuild) {
    copyFileSync(join(receipts,'SC06.json'),bundle);
    write(join(dist,'verify.json'),current.verify);
    write(join(dist,'cite.json'),current.cite);
    write(join(dist,'decision.json'),{...decision,rule:hit.rule,query:hit.query,objectId:hit.objectId,
      receiptId:hit.receiptId,bundleSha256:current.cite.bundleSha256});
  }
  const saved = prove(bundle);
  for (const key of ['verify','cite']) assert.deepEqual(saved[key],read(join(dist,key+'.json')));
  const record = read(bundle).receipt;
  const proof = read(join(dist,'decision.json'));
  assert.equal(record.receiptId,proof.receiptId);
  assert.equal(proof.objectId,hit.objectId);
  assert.equal(record.query,hit.query);
  assert.equal(record.hitCount,1);
  assert.equal(record.queryResult.hits[0].objectId,hit.objectId);
  assert.deepEqual(proof,{...decision,rule:hit.rule,query:hit.query,objectId:hit.objectId,
    receiptId:record.receiptId,bundleSha256:saved.cite.bundleSha256});
  const wrong = read(bundle);
  wrong.pack.byteSha256 = '0'.repeat(64);
  const negative = join(scratch,'mismatched.json');
  write(negative,wrong);
  assert.throws(() => run(cli,'receipt','verify',negative,'--pack',image), e => e.status > 0 && /digest mismatch/i.test(String(e.stderr)));
  assert.equal(readdirSync(audit).filter(f => f.endsWith('.json')).length,12);
  console.log('Both receipts verified and cited. Mismatched bundle rejected. SPLIT 13 EA, backlog 1 EA.');
}
try {
  await main();
} finally {
  rmSync(scratch,{recursive:true,force:true});
}
