import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { HeadlessShift } from '../dist/mcp/runtime.js';
import { diff } from '../dist/server/git.js';

function session(state) {
  const runtime = Object.create(HeadlessShift.prototype);
  runtime.listeners = new Set();
  runtime.teams = { details: () => state };
  return runtime;
}

test('MCP immediately returns a worker approval already present before the wait', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const state = { status: 'running', tasks: [{id:'w'}], planning: [], attention: {w:{approval:true}} };
  const runtime = session(state);
  const result = runtime.waitForTerminal('already-blocked', 5000);
  const listenersAtStart = runtime.listeners.size;
  t.mock.timers.tick(250);
  assert.equal(await result, state);
  assert.equal(listenersAtStart, 0);
});

test('MCP stops immediately on existing planner approval without waiting for a poll', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const runtime = session({status:'running', tasks:[], planning:[{status:'running', sessionId:'planner-id'}]});
  runtime.store = {db:{prepare:()=>({get:id=>id === 'planner-id' ? {present:1} : undefined})}};
  const result = assert.rejects(runtime.waitForTerminal('waiting', 0, true), /Approval required/);
  const listenersAtStart = runtime.listeners.size;
  t.mock.timers.tick(250);
  await result;
  assert.equal(listenersAtStart, 0);
});

test('MCP turns a first lookup failure into a rejection and releases the listener', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const runtime = session(null);
  runtime.teams.details = () => { throw Error('lookup unavailable'); };
  await assert.rejects(runtime.waitForTerminal('missing', 500), /lookup unavailable/);
  assert.equal(runtime.listeners.size, 0);
});

test('MCP releases the poll and deadline handles after a terminal notification', async t => {
  const state = {status:'running', tasks:[], planning:[]};
  const runtime = session(state);
  const deadline = {unref() {}}, poll = {unref() {}};
  let onTimeout, onPoll;
  const cleared = [];
  t.mock.method(globalThis, 'setTimeout', fn => {onTimeout=fn; return deadline;});
  t.mock.method(globalThis, 'setInterval', fn => {onPoll=fn; return poll;});
  t.mock.method(globalThis, 'clearTimeout', h => cleared.push(h));
  t.mock.method(globalThis, 'clearInterval', h => cleared.push(h));
  let reads = 0;
  runtime.teams.details = () => {reads++;return state;};
  const pending = runtime.waitForTerminal('target', 500);
  const [notify] = runtime.listeners;
  notify('different');
  state.status = 'completed';
  notify('target');
  onTimeout(); onPoll(); notify('target');
  t.mock.restoreAll();
  assert.equal(await pending, state);
  assert.equal(reads,2);
  assert.equal(runtime.listeners.size,0);
  assert.equal(cleared.length,2);
  assert.equal(cleared[0],deadline);
  assert.equal(cleared[1],poll);
});

for (const earlyEnd of [false,true]) {
  test('Git preview ' + (earlyEnd ? 'marks premature EOF as truncated' : 'reassembles short reads without losing UTF-8 bytes'), async t => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shift-reading-'));
    t.after(()=>rm(dir, {recursive:true,force:true}));
    execFileSync('git',['init','-q','-b','main'],{cwd:dir});
    const source=path.join(dir,'hello.txt');
    await writeFile(source,'界🌏\n'.repeat(150));
    const state={executionPath:dir,baseline:null};
    const full=await diff(state);
    assert.equal(full.truncated,false);
    const sample=await open(source,'r');
    const proto=Object.getPrototypeOf(sample);
    await sample.close();
    const read=proto.read;
    let calls=0;
    t.mock.method(proto,'read',async function(buffer,offset,length,pos) {
      if (!Buffer.isBuffer(buffer) || buffer.length!==Buffer.byteLength(full.patch)) {
        return read.apply(this,arguments);
      }
      calls++;
      if (earlyEnd && pos>0) return {bytesRead:0,buffer};
      return read.call(this,buffer,offset,Math.min(length,137),pos);
    });
    const actual=await diff(state);
    t.mock.restoreAll();
    assert.equal(actual.truncated,earlyEnd);
    if(earlyEnd){
      assert.ok(full.patch.startsWith(actual.patch));
      assert.ok(Buffer.byteLength(actual.patch)>0 && Buffer.byteLength(actual.patch)<=137);
    }else{
      assert.equal(Buffer.byteLength(actual.patch),Buffer.byteLength(full.patch));
      assert.equal(actual.patch,full.patch);
    }
    assert.ok(calls>=2);
  });
}
