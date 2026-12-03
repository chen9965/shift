import type { InjectionKey } from 'vue';
export interface FileLink {
  reference: string;
  path: string;
  produced: boolean;
  receipt?: number | null;
}
export interface FileLinks {
  find: (text: string) => FileLink | undefined;
  open: (file: FileLink, line?: number) => void;
}
export const fileLinks: InjectionKey<FileLinks> = Symbol('fileLinks');
export function fileDestination(raw: string) {
  let value = raw.replace(/^<(.+)>$/, '$1');
  if (
    (/^[a-z][a-z\d+.-]*:/i.test(value) && !/^[a-z]:[\\/]/i.test(value)) ||
    /^(?:[\\/]{2}|#)|[?\n\r]/.test(value)
  )
    return null;
  const loc = value.match(/(?::(\d+)(?::\d+|[-–]\d+)?|#L(\d+)(?:-L?\d+)?)$/i);
  if (loc) value = value.slice(0, loc.index);
  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (/^\/[a-z]:[\\/]/i.test(value)) value = value.slice(1);
  if (!value || /[\x00-\x1f]/.test(value)) return null;
  return { path: value, line: loc ? Number(loc[1] ?? loc[2]) : undefined };
}
export const barePath =
  /(?:[a-z]:[\\/]|\.{1,2}[\\/])?(?:[\p{L}\p{N}_@.-]+[\\/])*[\p{L}\p{N}_@-][\p{L}\p{N}_.@-]*\.[a-z\d]{1,12}(?::\d+(?:[-–:]\d+)?|#L\d+(?:-L?\d+)?)?(?![a-z\d])/giu;
