import { requestApi } from '@/services/api';
export type PreviewTarget =
  | { sessionId: string; seq: number; path?: string; displayName?: string }
  | {sessionId:string; turnId:string; anchor:number; path:string; line?:number}
  | { sessionId: string; baseline: string; path: string }
  | { title: string; text: string; language: string };

export function previewKind(language: string) {
  const type = language.split(/[.\\/]/).at(-1)?.toLowerCase();
  if (type === 'html' || type === 'htm' || type === 'svg') return 'visual';
  if (type === 'md' || type === 'markdown' || type === 'mdown') return 'markdown';
  if (type === 'json') return 'json';
  return 'source';
}

export const isVisualFile = (path?:string) => !!path && (previewKind(path)==='visual' || /\.(png|jpe?g|gif|webp)$/i.test(path));
export interface PreviewContent {title:string; text:string; language:string; image?:string}
export async function readPreview(target:PreviewTarget, signal:AbortSignal):Promise<PreviewContent> {
  if ('text' in target) return target;
  const action = 'seq' in target ? 'artifacts/' + target.seq + '/preview'
    : 'turnId' in target ? 'file-references/open' : 'changes/preview?' + new URLSearchParams({path:target.path,baseline:target.baseline});
  const file = await requestApi<{path:string;text?:string;image?:string}>('/api/sessions/' + encodeURIComponent(target.sessionId) + '/' + action,
    {signal,...('turnId' in target ? {method:'POST',body:JSON.stringify({path:target.path,turnId:target.turnId,seq:target.anchor,preview:true})} : {})});
  const title = ('seq' in target && target.displayName) || file.path;
  return { title, language:file.path, text:file.text ?? '', image:file.image };
}
