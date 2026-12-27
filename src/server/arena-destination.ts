import { constants } from 'node:fs';
import { access, lstat, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';

// A detached worktree can be more permissive than the checkout receiving its
// patch. Check the real destination as the current user, without trial writes.
// This is an early diagnostic only. The regular apply path still checks the
// exact base, staged contents, approval and visible paths at adoption time.
export type Probe = {
  canonical:(dir:string)=>Promise<string>;
  stat:(file:string)=>Promise<{isSymbolicLink():boolean;isFile():boolean;isDirectory():boolean}>;
  access:(file:string,mode:number)=>Promise<void>;
};
const system:Probe={canonical:realpath,stat:lstat,access};
export async function canReturnChanges(root:string, files:Iterable<string>, probe:Probe=system) {
  try {
    if(!isAbsolute(root)||relative(root,await probe.canonical(root)))return false;
    const directoryCache=new Map<string,boolean>();
    const checked=new Set<string>();
    async function writable(dir:string) {
      if(checked.has(dir))return;
      await probe.access(dir,constants.W_OK|constants.X_OK);
      checked.add(dir);
    }
    for(const file of files){
      if(!file || isAbsolute(file) || file.includes('\\') || file.includes('\0'))return false;
      const parts=file.split('/');
      if(parts.some(x=>!x || x==='..' || x==='.' || /^\.git$/i.test(x)))return false;
      let dir=root;
      for(let i=0;i<parts.length;i++){
        const entry=join(dir,parts[i]!);
        const last=i===parts.length-1;
        if(!last && directoryCache.has(entry)) {
          if(!directoryCache.get(entry))break;
          dir=entry;continue;
        }
        let meta;
        try {meta=await probe.stat(entry)}
        catch(e){
          if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;
          await writable(dir);
          if(!last)directoryCache.set(entry,false);
          break;
        }
        if(meta.isSymbolicLink())return false;
        if(last){
          if(!meta.isFile())return false;
          await writable(dir);
          await probe.access(entry,constants.W_OK);
        }else{
          if(!meta.isDirectory())return false;
          dir=entry;directoryCache.set(dir,true);
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}
