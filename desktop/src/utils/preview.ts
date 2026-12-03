export type PreviewTarget =
  | { sessionId: string; seq: number; path?: string }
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
