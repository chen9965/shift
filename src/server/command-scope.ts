import { lstat, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { StoredSession } from './protocol.js';
import { scrubCommandEnv } from './approval-policy.js';

type Session = Pick<StoredSession,'mode'|'workspacePath'|'executionPath'>;
type Temp = { path:string; dev:number; ino:number };
const scratch = new WeakMap<AbortSignal,Promise<Temp>>();
const inside = (base:string, file:string) => {
  const rel = path.relative(base,file);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+path.sep);
};

async function newTemp(base:string, cwd:string):Promise<Temp> {
  const parent = await realpath(tmpdir());
  if (inside(base,parent) || inside(cwd,parent))
    throw new Error('隔离命令需要位于工作区之外的临时目录。');
  const dir = await mkdtemp(path.join(parent,'shift-cmd-'));
  const {dev,ino} = await lstat(dir);
  return {path:dir,dev,ino};
}
async function privateDir(t:Temp) {
  const st = await lstat(t.path);
  return st.dev===t.dev && st.ino===t.ino && st.isDirectory() &&
    st.uid===process.geteuid?.() && !(st.mode & 0o077) && await realpath(t.path)===t.path;
}

// Only remove scratch that this turn created. No user-selected path is ever deleted.
export async function releaseCommandTemp(signal:AbortSignal) {
  const pending=scratch.get(signal);
  scratch.delete(signal);
  if (!pending) return;
  const t=await pending.catch(()=>null);
  if (!t) return;
  if (!await privateDir(t)) throw new Error('命令临时目录身份改变，已保留现场。');
  await rm(t.path,{recursive:true,force:false});
}

export function guardRequested(session:Session, verify:boolean) {
  return process.env.SHIFT_LINUX_WRITE_GUARD !== undefined &&
    (session.mode==='isolated' || (session.mode==='plan' && verify));
}

export async function commandLaunch(session:Session, verify:boolean, cwd:string, program:string,
  args:string[], signal:AbortSignal) {
  const env=scrubCommandEnv(process.env);
  delete env.SHIFT_LINUX_WRITE_GUARD;
  if (session.mode==='isolated') {
    // A spawned program may consult PWD or Git environment variables instead of getcwd().
    for (const k of Object.keys(env)) if (/^(?:PWD|OLDPWD|INIT_CWD|GIT_DIR|GIT_COMMON_DIR|GIT_WORK_TREE|GIT_INDEX_FILE)$/i.test(k)) delete env[k];
    env.PWD=cwd;
    env.GIT_OPTIONAL_LOCKS='0';
  }
  if (!guardRequested(session,verify)) return {program,args,env,guarded:false};
  const helper=process.env.SHIFT_LINUX_WRITE_GUARD;
  if (process.platform!=='linux' || !helper || !path.isAbsolute(helper) || !session.workspacePath ||
      session.executionPath!==cwd)
    throw new Error('写入保护配置不可用，已阻止启动命令。');
  const origin=await realpath(session.workspacePath);
  const file=await lstat(helper);
  if (await realpath(cwd)!==cwd || await realpath(helper)!==helper ||
      !file.isFile() || !(file.mode & 0o111) || file.mode & 0o022 ||
      inside(cwd,helper) || inside(origin,helper) ||
      (session.mode==='isolated' && inside(cwd,origin)))
    throw new Error('写入保护程序或工作目录无效，已阻止启动命令。');
  let pending=scratch.get(signal);
  if (!pending) {
    pending=newTemp(origin,cwd);
    scratch.set(signal,pending);
  }
  const temp=await pending;
  if (!await privateDir(temp)) throw new Error('命令临时目录已改变，已阻止启动命令。');
  const dir=temp.path;
  Object.assign(env,{PWD:cwd,TMPDIR:dir,TEMP:dir,TMP:dir,HOME:dir,
    XDG_CACHE_HOME:path.join(dir,'cache'),XDG_CONFIG_HOME:path.join(dir,'config'),
    PYTHONPYCACHEPREFIX:path.join(dir,'pycache'),npm_config_cache:path.join(dir,'npm-cache'),
    GIT_OPTIONAL_LOCKS:'0'});
  return {program:helper,args:[session.mode==='isolated'?'isolated':'verify',origin,dir,'--',program,...args],
    env,guarded:true};
}
