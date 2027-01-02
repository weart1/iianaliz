import type { PlanId } from '../engine/plans';
import type { Change, Gate, Score, AiPart } from '../engine/learn';
import type { Sample, Tunes } from '../engine/brain';
import type { Device, Finding, Kind, Profile, Screen } from '../engine/types';

export type Role = 'owner' | 'admin' | 'expert' | 'engineer' | 'support';
export const ROLES: Record<Role, [string, string]> = {
  owner: ['Владелец', 'Может всё'], admin: ['Администратор', 'Согласия, журнал, одобрение версий'], expert: ['Эксперт', 'Проверяет советы и ведёт базу знаний'],
  engineer: ['Инженер ИИ', 'Собирает наборы и версии, но не одобряет их'], support: ['Поддержка', 'Видит статусы и перезапускает, но не открывает данные клиента']
};
export type Perm = 'data' | 'retry' | 'review' | 'examples' | 'build' | 'approve' | 'rollback' | 'facts' | 'consents' | 'journal' | 'team';
export const CAN: Record<Perm, Role[]> = {
  data: ['owner', 'admin', 'expert', 'engineer'], retry: ['owner', 'admin', 'support'], review: ['owner', 'expert'], examples: ['owner', 'expert', 'engineer', 'admin'], build: ['owner', 'engineer'],
  approve: ['owner', 'admin'], rollback: ['owner', 'admin', 'engineer'], facts: ['owner', 'expert'], consents: ['owner', 'admin'], journal: ['owner', 'admin'], team: ['owner']
};
export const can = (role: Role, p: Perm) => CAN[p].includes(role);

export type Grade = 'right' | 'inexact' | 'wrong' | 'useless' | 'invented' | 'missed';
export type TargetState = 'finding' | 'passed' | 'failed';
/** Кнопки оценки для каждого вида карточки: подпись и пояснение. */
export const GRADES: Record<TargetState, [Grade, string, string][]> = {
  finding: [['right', 'Верно', 'Проблема есть, совет годится'], ['inexact', 'Неточно', 'Проблема есть, но совет нужно поправить'], ['wrong', 'Неверно', 'Такой проблемы здесь нет'], ['useless', 'Бесполезно', 'Верно, но ничего не даст'], ['invented', 'Выдумано', 'Есть факт или число, которых нет на странице']],
  passed: [['right', 'Согласиться', 'Проблемы действительно нет'], ['missed', 'Проблема есть', 'Проверка её пропустила']],
  failed: [['right', 'Верно', 'Проблема есть'], ['wrong', 'Неверно', 'Проблемы нет']]
};
export const REASONS: Record<Exclude<Grade, 'right'>, string[]> = {
  inexact: ['Плохая формулировка замены', 'Не тот элемент', 'Не учтён рынок', 'Влияние оценено неверно'],
  wrong: ['Элемент понят неправильно', 'На странице это уже есть', 'Для этого рынка это норма', 'Порог слишком строгий'],
  useless: ['Слишком мелко', 'Не влияет на решение человека', 'Повторяет другой совет'],
  invented: ['Выдумано число или срок', 'Выдумано свойство товара', 'Выдуман отзыв или факт'],
  missed: ['Порог слишком мягкий', 'Элемент не замечен', 'Элемент понят неправильно']
};
export const GRADE_TITLE: Record<Grade, string> = { right: 'Верно', inexact: 'Неточно', wrong: 'Неверно', useless: 'Бесполезно', invented: 'Выдумано', missed: 'Пропущено' };

export type Me = { id: number; login: string; name: string; role: Role; need: 'password' | 'totp' | null; totp: boolean };
export type Next = { title: string; text: string; button?: string; to?: string; action?: string };
export type Alert = { text: string; to: string };

export type Views = {
  me: { state: 'setup' | 'out' | 'in'; needCode?: boolean; me?: Me };
  overview: { alerts: Alert[]; next: Next; stats: { runs: number; failed: number; useful: number | null; graded: number; usd: number; budget: number | null }; days: { day: string; done: number; failed: number }[]; live: number; trial: number | null };
  runs: { id: string; kind: Kind; title: string | null; state: string; stage: string; error: string | null; version: number | null; usd: number | null; seconds: number | null; createdAt: string; demo: boolean; findings: number; graded: number }[];
  queue: { items: { run: string; key: string; name: string; where: string; state: TargetState; why: string }[]; left: number; mine: number; later: number; solo: boolean; kappa: number | null; pairs: number };
  task: { run: { id: string; title: string; kind: Kind; device: Device; profile: Profile; screens: Screen[] }; key: string; rule: string; state: TargetState; name: string; screen: number | null; finding?: Finding; why: string; next: { run: string; key: string } | null; left: number };
  training: { consent: boolean; graded: number; train: number; trainSites: number; exam: number; examSites: number; waiting: number; medium: number; lastSet: SetRow | null; fresh: number; next: Next; live: number; ai: boolean };
  examples: { items: { id: number; run: string; site: string; country: string; niche: string; name: string; expected: boolean; advice: string; fix: string | null; trust: 'high' | 'medium'; excluded: boolean; at: string }[]; exam: number; examSites: number; excluded: number };
  versions: { items: VersionRow[]; rules: { id: string; name: string; unit?: string; value?: number; min?: number; max?: number; step?: number; live?: number }[]; instructions: string; running: { n: number; done: number; all: number } | null; sets: SetRow[]; ai: boolean };
  facts: { items: FactRow[]; rules: { id: string; name: string }[] };
  consents: { allowed: boolean; at: string | null; history: { allowed: boolean; at: string }[]; examples: number; excluded: number; versions: number[] };
  journal: { id: number; at: string; who: string; role: string; action: string; detail: string }[];
  clients: { id: number; email: string; plan: PlanId; products: number; used: number; runs: number; createdAt: string; lastAt: string }[];
  feedback: { id: number; email: string; plan: PlanId; want: string; improve: string; at: string }[];
  team: { id: number; login: string; name: string; role: Role; active: boolean; totp: boolean; temporary: boolean; createdAt: string; self: boolean }[];
};
export type SetRow = { id: number; total: number; sites: number; author: string; at: string; gone: number };
export type ExamRow = { base: number; tasks: number; at: string; score: Score; gates: Gate[]; ai: AiPart | null; passed: boolean; current: boolean };
export type VersionRow = {
  n: number; parent: number | null; state: 'draft' | 'trial' | 'live' | 'old' | 'rejected'; note: string; author: string; at: string; liveAt: string | null; set: SetRow | null; changes: Change[]; samples: number; newText: boolean;
  exam: ExamRow | null; approvals: { name: string; at: string }[]; trial: { runs: number; days: number; added: number; removed: number; done: boolean } | null; release: Gate[]; approve: { ok: boolean; text: string }; tainted: number;
};
export type FactRow = { id: number; rule: string; ruleName: string; text: string; country: string; language: string; niche: string; sourceName: string; sourceUrl: string; validUntil: string; state: 'draft' | 'approved' | 'archived'; author: string; expired: boolean; own: boolean };
export type Config = { tune: Tunes; instructions: string; samples: Sample[] };
