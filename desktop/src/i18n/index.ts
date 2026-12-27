import { computed, ref } from 'vue';
import type { TeamPreset } from '@/types/protocol';

export type Locale = 'zh-CN' | 'en';

const STORAGE_KEY = 'shift-locale';

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-CN';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'zh-CN') return saved;
  } catch {
    /* ignore storage errors */
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  return nav.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
}

export const currentLocale = ref<Locale>(detectInitialLocale());

if (typeof document !== 'undefined') {
  document.documentElement.lang = currentLocale.value;
}

export function setLocale(next: Locale): void {
  currentLocale.value = next;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* ignore storage errors */
  }
}

export function toggleLocale(): Locale {
  const next: Locale = currentLocale.value === 'zh-CN' ? 'en' : 'zh-CN';
  setLocale(next);
  return next;
}

export function bi(zh: string, en: string): string {
  return currentLocale.value === 'en' ? en : zh;
}

export function useI18n() {
  const isEn = computed(() => currentLocale.value === 'en');
  return {
    locale: currentLocale,
    isEn,
    t: bi,
    setLocale,
    toggleLocale,
  };
}

export interface DreamTeamStarter {
  preset: Exclude<TeamPreset, 'arena'>;
  tagZh: string;
  tagEn: string;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  sampleGoalZh: string;
  sampleGoalEn: string;
  seatsZh: string[];
  seatsEn: string[];
  seeds: string[];
  shipActionZh: string;
  shipActionEn: string;
}

export const DREAM_TEAM_STARTERS: DreamTeamStarter[] = [
  {
    preset: 'roast-code',
    tagZh: '毒舌代码评审 + 一键修',
    tagEn: 'CODE ROAST + AUTO FIX',
    titleZh: '代码毒舌评审团',
    titleEn: 'Code Roast & Fix',
    descZh: 'Garry Tan 产品视角 + 极简架构官 + Matt Pocock TDD 同步开喷，一键切 Arena 隔离修复',
    descEn: 'Garry Tan gstack + Minimalist Architect + Matt Pocock TDD roast your repo, then 1-click Arena fix',
    sampleGoalZh: '对当前项目进行一次不留情面的全面毒舌代码与产品评审：找出最致命的架构坏味道、产品多余设计和测试盲区，给出评分卡和修复清单。',
    sampleGoalEn: 'Run a brutally honest code, architecture, and product roast on this project: expose top flaws, dead complexity, and missing tests with a scorecard and fix plan.',
    seatsZh: ['Garry Tan · gstack', '极简架构挑刺官', 'Matt Pocock · TDD'],
    seatsEn: ['Garry Tan · gstack', 'Minimalist Architect', 'Matt Pocock · TDD'],
    seeds: ['shift-garry-gstack', 'shift-arch-critic', 'shift-matt-tdd'],
    shipActionZh: '别光骂了，直接开干修掉',
    shipActionEn: 'Stop Roasting — Fix It Now',
  },
  {
    preset: 'yc-pitch',
    tagZh: '无需代码 · 创业想法审讯',
    tagEn: 'NO CODE · PITCH COMMITTEE',
    titleZh: 'YC 投委会毒舌审讯',
    titleEn: 'YC Pitch & MVP Roast',
    descZh: '从用户需求、定价和增长三个角度评审想法，再决定是否制作原型',
    descEn: 'Review demand, pricing and growth before deciding whether to build a prototype',
    sampleGoalZh: '评审我的产品点子：我想做一个给独立开发者和内容创作者用的本地像素 AI 梦之队工作台，帮他们用便宜模型并行评审代码、商业想法和爆款脚本。请毫不留情拆穿伪需求与商业短板。',
    sampleGoalEn: 'Roast my startup idea: a local open-source pixel AI dream team studio that lets solo builders run parallel code audits, startup pitch panels, and viral script critiques on cheap models. Tear down every flaw.',
    seatsZh: ['Garry Tan · 合伙人', '第一性原理投资人', '增长与定价官'],
    seatsEn: ['Garry Tan · Partner', 'First-Principles VC', 'Growth & Pricing'],
    seeds: ['shift-garry-gstack', 'shift-yc-skeptic', 'shift-growth-pricing'],
    shipActionZh: '按你们说的，立刻做出官网原型',
    shipActionEn: 'Build the Rewritten MVP Now',
  },
  {
    preset: 'content-studio',
    tagZh: '无需代码 · 爆款选题分镜',
    tagEn: 'NO CODE · VIRAL STUDIO',
    titleZh: '爆款内容工作室',
    titleEn: 'Viral Content Studio',
    descZh: '钩子导演 + 标题封面官 + 毒舌观众同步打磨，出 5 组爆款方案，一键生成完整分镜脚本',
    descEn: 'Hook Director + Title/Cover Lead + Brutal Viewer sharpen your topic into 5 viral angles + full storyboard',
    sampleGoalZh: '帮我策划一条 60 秒开源项目视频，演示多个代理如何同时找到并复现一个问题。给出前 3 秒的开场和 5 组标题封面。',
    sampleGoalEn: 'Plan a 60-second open source demo showing how parallel agents find and reproduce a bug. Suggest an opening and five title and thumbnail options.',
    seatsZh: ['黄金 3 秒导演', '标题封面增长官', '毒舌观众评委'],
    seatsEn: ['3s Hook Director', 'Title & Cover Lead', 'Candid Viewer'],
    seeds: ['shift-hook-director', 'shift-title-growth', 'shift-viewer-critic'],
    shipActionZh: '一键生成完整逐秒分镜脚本',
    shipActionEn: 'Generate Full Storyboard Script',
  },
];

export function getPresetBadge(preset?: TeamPreset | null): { label: string; short: string; tone: 'sky' | 'emerald' | 'amber' } | null {
  switch (preset) {
    case 'roast-code':
      return { label: bi('代码毒舌评审团', 'Code Roast & Fix'), short: bi('毒舌评审', 'Code Roast'), tone: 'amber' };
    case 'verify-patch':
      return { label: bi('反作弊对抗验收', 'Verify Patch Gate'), short: bi('对抗验收', 'Verify Gate'), tone: 'emerald' };
    case 'yc-pitch':
      return { label: bi('YC 投委会审讯', 'YC Pitch Panel'), short: bi('YC 审讯', 'YC Pitch'), tone: 'emerald' };
    case 'content-studio':
      return { label: bi('爆款内容工作室', 'Viral Content Studio'), short: bi('爆款工坊', 'Content Studio'), tone: 'sky' };
    case 'arena-adaptive':
      return { label: 'Shift Arena Adaptive', short: 'Arena Adaptive', tone: 'sky' };
    case 'arena-fast':
      return { label: bi('Shift Arena 极速对抗', 'Shift Arena Fast'), short: 'Arena Fast', tone: 'sky' };
    case 'arena':
      return { label: 'Shift Arena', short: 'Arena', tone: 'sky' };
    default:
      return null;
  }
}
