import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { verifyOwner } from '../dist/core/worktree.js';
import { canIsolate, isolate, workspaceHead } from '../dist/server/git.js';

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(),'shift-head-')));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
  const dir=join(root,process.platform==='win32'?'团队 notes':'团队\nnotes');
  await mkdir(dir);
  const git=(...args)=>execFileSync('git',args,{cwd:dir,windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  return {root,dir,git};
}

test('Combined Git metadata distinguishes missing, unborn, nested, detached and same-commit branches',async t=>{
  const {dir,git}=await fixture(t);
  assert.equal(await canIsolate(dir),false);
  git('init','-q','-b','feature/确认');
  assert.equal(await canIsolate(dir),false);
  await assert.rejects(isolate(dir,'unborn'),{code:'git_root_required'});
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false',
    'commit','-qm','initial','--allow-empty');
  const baseline=git('rev-parse','HEAD');
  assert.deepEqual(await workspaceHead(dir),{baseline,originalRef:'refs/heads/feature/确认'});
  assert.equal(await canIsolate(dir),true);
  const nested=join(dir,'folder');
  await mkdir(nested);
  assert.equal(await canIsolate(nested),false);
  await assert.rejects(isolate(nested,'nested'),{code:'git_root_required'});
  git('switch','--detach','-q');
  assert.equal(await canIsolate(dir),false);
  await assert.rejects(isolate(dir,'detached'),{code:'moved_branch'});
  git('switch','-q','-c','same-commit');
  assert.deepEqual(await workspaceHead(dir),{baseline,originalRef:'refs/heads/same-commit'});
  await writeFile(join(dir,'unfinished.txt'),'work\n');
  assert.equal(await canIsolate(dir),false);
  await assert.rejects(isolate(dir,'dirty'),{code:'dirty_workspace'});
});

test('Registration checks still reject a nested folder, a switched branch and a mismatched worker',async t=>{
  const {dir,root,git}=await fixture(t);
  git('init','-q','-b','main');
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false',
    'commit','-qm','initial','--allow-empty');
  const data=join(root,'data');
  const {executionPath:tree,baseline}=await isolate(dir,'owner',data);
  const ref='shift/task-owner';
  await verifyOwner(dir,tree,'owner',ref,baseline);
  await assert.rejects(verifyOwner(dir,tree,'other',ref,baseline),/registration/);
  const child=join(tree,'nested');
  await mkdir(child);
  await assert.rejects(verifyOwner(dir,child,'owner',ref,baseline));
  await writeFile(join(tree,'keep.txt'),'candidate\n');
  git('-C',tree,'switch','-q','-c','other');
  await assert.rejects(verifyOwner(dir,tree,'owner',ref,baseline),/branch/);
  await assert.rejects(isolate(dir,'owner',data),/already on branch/);
  assert.equal(await readFile(join(tree,'keep.txt'),'utf8'),'candidate\n');
});
