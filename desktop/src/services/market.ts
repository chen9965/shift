import { requestApi } from './api';
import type { Session, Skill } from '@/types/protocol';

export interface Source {
  repository: string;
  label?: string;
  description?: string | null;
  stars?: number;
  source: string;
}
export interface Hit {
  repository: string;
  name: string;
  installs: number | null;
  source: string;
}
export interface DiscoverPage {
  skills: Hit[];
  page: number;
  hasNext: boolean;
  observedAt: number;
  source: string;
}
export interface SearchPage {
  skills: Hit[];
  observedAt: number;
  source?: string;
}
export interface Collection extends Source {
  revision: string | null;
  skills: { name: string; description: string; ambiguous: boolean }[];
}
export type InstallState = 'available' | 'enabled' | 'disabled' | 'removed';
export interface Employee extends Skill {
  version: string;
  repository: string;
  state: InstallState;
  license: string | null;
  origin: 'github' | 'local' | 'registry';
}
export interface Detail extends Omit<Employee, 'version'> {
  revision: string;
  instructions: string;
  licenseSource: string | null;
  authorSource: string | null;
  resources: { name: string; directory: boolean }[];
}
export interface WorkRecord {
  employee: Skill;
  taskCount: number;
  completed: number;
  failed: number;
  acceptedPatches: number;
  tasks: Session[];
}
export interface UpdateCheck {
  current: string;
  latest: string;
  detail: Detail | null;
}

function get<T>(route: string, fields: Record<string, string> = {}) {
  const params = new URLSearchParams(fields).toString();
  return requestApi<T>('/api/market/' + route + (params ? '?' + params : ''));
}

function post<T>(route: string, input: object) {
  return requestApi<T>('/api/market/' + route, { method: 'POST', body: JSON.stringify(input) });
}

export const marketApi = {
  discover: (page = 1) => get<DiscoverPage>('discover', { page: String(page) }),
  installed: () => get<Employee[]>('installed'),
  installedDetail: (id: string) => get<Detail>('installed-detail', { id }),
  update: (id: string) => get<UpdateCheck>('update', { id }),
  localSources: () => get<Source[]>('local-sources'),
  sources: (page: number) =>
    get<{ sources: Source[]; hasNext: boolean; observedAt: number }>('sources', {
      page: String(page),
    }),
  search: (q: string) => get<SearchPage>('search', { q }),
  collection: (repository: string) => get<Collection>('repository', { repository }),
  detail: (repository: string, name: string, revision?: string | null) =>
    get<Detail>('detail', { repository, name, ...(revision ? { revision } : {}) }),
  pick: () => post<Collection | null>('pick-local', {}),
  install: (d: Detail, replacesId?: string, hire = false) =>
    post<Employee>(hire ? 'hire' : 'install', {
      repository: d.repository,
      name: d.name,
      revision: d.revision,
      ...(replacesId ? { replacesId } : {}),
    }),
  state: (id: string, state: InstallState) => post<Employee>('state', { id, state }),
  report: (id: string) => get<WorkRecord>('report', { id }),
};
