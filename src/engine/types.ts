export type PageKind = 'landing' | 'quiz' | 'funnel';
/** path: реклама и страница, на которую она ведёт, одним анализом. */
export type Kind = PageKind | 'creative' | 'path';
/** Куда ведёт реклама. */
export type Dest = 'landing' | 'quiz' | 'onboarding';
export type Side = 'ad' | 'page' | 'link';
export type Device = 'phone' | 'desktop';
export type Box = { x: number; y: number; w: number; h: number };

/** Факт измерен на странице, вывод следует из измерений, гипотезу нужно проверить тестом. */
export type Certainty = 'fact' | 'inference' | 'hypothesis';
export type Level = 'high' | 'medium' | 'low';
export type Status = 'new' | 'accepted' | 'dismissed' | 'done';

export type Profile = {
  name: string; product: string; offer: string; country: string; language: string;
  audience: string; price: number | null; period: string; currency: string; income: number | null; culture: string;
  /** Как всё устроено, со слов компании. Относится к одному анализу, в общем профиле его нет. */
  about?: string;
};

export type Block = Box & { id: string; tag: string; name: string; text: string };
export type El = Box & {
  id: string; block: string; tag: string; text: string; size: number; weight: number;
  role: 'h1' | 'heading' | 'text' | 'action' | 'input' | 'image';
  contrast: number | null; color: string; bg: string; filled: boolean;
  type: string; name: string; required: boolean; form: string; nav: boolean; fixed: boolean;
};
export type Scan = { w: number; h: number; view: number; title: string; text: string; blocks: Block[]; els: El[]; overlay: string | null; progress: boolean };

/** Правка, которую движок временно применяет к живой странице, чтобы снять вариант «Как лучше». */
export type Op =
  | { op: 'text'; el: string; value: string }
  | { op: 'hide'; el: string }
  | { op: 'style'; el: string; css: Record<string, string> }
  | { op: 'list'; el: string; items: string[] }
  | { op: 'insert'; el: string; where: 'before' | 'after' | 'start'; type: 'button' | 'note' | 'price' | 'progress' | 'placeholder'; value: string; like?: string };

export type Source = { name: string; url: string };
export type Draft = {
  rule: string; certainty: Certainty; level: Level; title: string;
  remove: string; replace: string; why: string;
  evidence: [string, string][]; source?: Source; factor?: string;
  targets: string[]; patch: Op[]; by?: 'rule' | 'ai';
  /** Соседние элементы, которые должны попасть в кадр, но не отмечаются как проблема. */
  frame?: string[];
  /** Экран убирают целиком: вместо «после» показываем следующий. */
  skipTo?: number;
};
/** gap: отмечено место, где чего-то не хватает, а не лишний элемент. */
export type Shot = { file: string; w: number; h: number; marks: Box[]; gap?: boolean };
export type Finding = Omit<Draft, 'targets' | 'patch' | 'frame'> & {
  /** Утверждённые факты о рынке из базы знаний, которые относятся к этому совету. */
  facts?: { text: string; source: Source }[];
  /** Постоянный адрес совета внутри разбора: проверка и экран. */
  key?: string;
  id: string; n: number; screen: number; status: Status; box: Box; before: Shot; after: Shot | null; where: string;
};
/** at: номер экрана. У проверок квиза целиком его нет. */
export type Check = { side?: Side; rule: string; name: string; weight: number; ok: boolean; at?: number };
/** Расход на Claude за один разбор. */
export type Usage = { input: number; output: number; usd: number };
/** Обезличенные цифры одной страницы за 30 дней. depth от 0 до 1. */
export type ServiceId = 'posthog' | 'ga4' | 'plausible';
export type PageStat = { visitors: number; phone: number; desktop: number; depth: number | null; seconds: number | null };
export type Traffic = { service: ServiceId; pages: (PageStat | null)[]; error?: string };
export type Screen = {
  n: number; title: string; url: string; file: string; w: number; h: number; view: number;
  /** Только в общем анализе: это кадр рекламы или экран страницы. */
  side?: 'ad' | 'page';
  visits: number | null; role?: 'start' | 'question' | 'info' | 'offer' | 'contact' | 'result' | 'step';
};
/** Где покажут креатив. От этого зависят форма кадра и места, которые закрывают кнопки приложения. */
export type Spot = 'feed' | 'story' | 'youtube' | 'display';
/** w и h: настоящий размер файла клиента, до уменьшения. at: секунда видео. */
export type Frame = { w: number; h: number; at?: number };
export type CreativeInput = { spot: Spot; video: boolean; text: string; frames: Frame[]; to?: Dest };
/** Текст рядом с рекламой. button это название кнопки из списка площадки. */
export type AdCopy = { angle: string; headline: string; text: string; button: string; why: string };
export type Copies = { issues: string[]; better: AdCopy | null; options: AdCopy[] };
/** Связь между рекламой и страницей. value от 1 до 5, 0: судить не по чему. */
export type Thread = { id: string; name: string; value: number; ad: string; page: string; why: string };
/** 0 не подходит, 3 подходит лучше всего. Это оценка самого креатива, а не статистика показов. */
export type Fit = 0 | 1 | 2 | 3;
export type Audience = {
  who: string; ages: Fit[]; ageWhy: string;
  /** -2 в основном женщины, 0 поровну, 2 в основном мужчины. */
  gender: number; genderWhy: string;
  /** Границы покупательной способности, от 0 до 3. */
  spend: [number, number]; spendWhy: string; interests: string[]; miss: string;
};
export type People = Pick<Audience, 'who' | 'ages' | 'ageWhy' | 'gender' | 'genderWhy' | 'spend' | 'spendWhy'>;
export type Path = {
  to: Dest; sum: string; first: 'ad' | 'page' | 'both' | 'none'; firstWhy: string; threads: Thread[]; audience: People; gap: string;
  journey: { stage: 'ad' | 'click' | 'first_screen' | 'next_step'; thought: string; risk: 'none' | 'some' | 'high' }[]; checks: Check[];
};
export type Mark = { name: string; value: number; why: string };
export type Creative = {
  input: CreativeInput; seen: string; message: string; marks: Mark[]; audience: Audience;
  match: { level: 'yes' | 'partly' | 'no' | 'unknown'; why: string };
  variants: { who: string; headline: string; picture: string; why: string }[]; limited: boolean;
  /** У старых анализов текстов нет. */
  copy?: Copies;
};
export type Result = { creative?: Creative; path?: Path; screens: Screen[]; findings: Finding[]; checks: Check[]; ready: number; ai: 'off' | 'ok' | 'failed'; notes: string[]; version?: number; usage?: Usage; traffic?: Traffic };

export type StepInput = { title: string; url: string; visits: number | null };
export type RunInput = { kind: PageKind; device: Device; title: string; steps: StepInput[]; about?: string };
export type RunState = 'queued' | 'running' | 'done' | 'failed';
export type Run = Omit<RunInput, 'about' | 'kind'> & { kind: Kind; id: string; profile: Profile; state: RunState; stage: string; error: string | null; createdAt: string; demo: boolean; result: Result | null };
