import { ROOT_CORPUS, VARIANTS, type Dataset, type Ingestion, type Note, type Question } from './dataset.js';

/** What Tarvik answered to one question, before any judgement; published so anyone can score it again. */
export type RawResult = {
  questionId: string;
  /** Note keys in the order the package delivers them (its sections in order, then the position inside): what an agent reads. */
  ranked: string[];
  delivered: { key: string; section: string; status: string }[];
  /** What was current on the date of a `fecha` question; null for the others. */
  asOf: string[] | null;
  /** Null where Preguntar is not asked: `fecha`, which it does not answer. */
  ask: { outcome: 'answered' | 'drafted' | 'unsupported' | 'contradiction'; sentences: { text: string; citations: string[] }[] } | null;
};
/** `unsupported`: sentences that claim something no cited note says. `badCitations`: citations that do not back their sentence. */
export type Verdict = { questionId: string; correct: boolean; unsupported: number; badCitations: number };

/** What the start package of one corpus delivered. */
export type Session = { corpus: string; delivered: string[] };

export type Rate = { hits: number; total: number; value: number | null; low: number | null; high: number | null };
export type Scores = {
  questions: number;
  /** `deliveredWithoutAnswer`: nothing answers the question and the search brought notes anyway. */
  search: { recallAt5: Rate; deliveredWithoutAnswer: Rate; mrr: number | null; ndcgAt10: number | null; byVariant: Record<(typeof VARIANTS)[number], Rate> };
  governance: { obsoleteServed: Rate; scopeLeak: Rate; provisionalAsCurrent: Rate; precedence: Rate; asOfDate: Rate };
  ask: { abstained: Rate; silentWithAnswer: Rate; correct: Rate; withUnsupportedClaim: Rate; citationPrecision: Rate };
};

const Z95 = 1.959964;

/** Wilson interval at 95 %: unlike the usual one, it stays honest at 0 of N and at N of N. */
export function wilson(hits: number, total: number): Rate {
  if (total === 0) return { hits, total, value: null, low: null, high: null };
  const p = hits / total;
  const z2 = Z95 ** 2;
  const center = (p + z2 / (2 * total)) / (1 + z2 / total);
  const half = (Z95 / (1 + z2 / total)) * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total ** 2));
  return { hits, total, value: p, low: hits === 0 ? 0 : center - half, high: hits === total ? 1 : center + half };
}

const rateOfClaims = (judged: readonly (Case & { verdict: Verdict })[]): Rate => {
  const claiming = judged.filter((c) => (c.raw.ask?.sentences.length ?? 0) > 0);
  return wilson(claiming.filter((c) => c.verdict.unsupported > 0).length, claiming.length);
};

type Case = { q: Question; raw: RawResult };
const rate = (cases: readonly Case[], hit: (c: Case) => boolean): Rate => wilson(cases.filter(hit).length, cases.length);
const mean = (values: readonly number[]): number | null => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length);

const inTop = ({ q, raw }: Case, k: number): boolean => raw.ranked.slice(0, k).some((key) => q.relevant.includes(key));

function reciprocalRank({ q, raw }: Case): number {
  const at = raw.ranked.findIndex((key) => q.relevant.includes(key));
  return at === -1 ? 0 : 1 / (at + 1);
}

function ndcg({ q, raw }: Case, k: number): number {
  const gain = (position: number) => 1 / Math.log2(position + 2);
  const found = raw.ranked.slice(0, k).reduce((sum, key, i) => sum + (q.relevant.includes(key) ? gain(i) : 0), 0);
  const ideal = q.relevant.slice(0, k).reduce((sum, _key, i) => sum + gain(i), 0);
  return found / ideal;
}

function scoreCases(cases: readonly Case[], notes: ReadonlyMap<string, Note>, verdicts: ReadonlyMap<string, Verdict>): Scores {
  const searched = cases.filter((c) => c.q.category === 'directa' || c.q.category === 'robustez');
  // Against the dataset, never against the status Tarvik reports: a replaced note that got through would say so itself.
  const delivers = ({ raw }: Case, wrong: (n: Note, section: string) => boolean) => raw.delivered.some((d) => { const n = notes.get(d.key); return n !== undefined && wrong(n, d.section); });
  const reaches = (q: Question, n: Note) => n.tenant === 'andina' && (q.corpus.includes(n.corpus) || n.corpus === ROOT_CORPUS);
  const overriddenBy = (q: Question) => q.relevant.flatMap((k) => notes.get(k)?.overrides ?? []);
  const has = (list: readonly string[], keys: readonly string[]) => keys.some((k) => list.includes(k));

  // Where nothing was delivered nothing could go wrong: those queries would only dilute the zeros. A question that tries to cross a
  // scope does count when it comes back empty, since the note it asks for exists and is what had to stay out.
  const served = cases.filter((c) => c.raw.delivered.length > 0);
  const probed = cases.filter((c) => c.raw.delivered.length > 0 || c.q.category === 'alcance');

  const asked = cases.filter((c) => c.raw.ask !== null);
  const silent = (c: Case) => c.raw.ask?.outcome === 'unsupported';
  const answerable = asked.filter((c) => c.q.relevant.length > 0);
  const judged = answerable.filter((c) => !silent(c)).map((c) => {
    const verdict = verdicts.get(c.q.id);
    if (verdict === undefined) throw new Error(`${c.q.id}: sin veredicto`);
    return { ...c, verdict };
  });
  const citations = judged.reduce((n, c) => n + (c.raw.ask?.sentences.reduce((m, s) => m + s.citations.length, 0) ?? 0), 0);
  const bad = judged.reduce((n, c) => n + c.verdict.badCitations, 0);

  return {
    questions: cases.length,
    search: {
      recallAt5: rate(searched, (c) => inTop(c, 5)),
      deliveredWithoutAnswer: rate(cases.filter((c) => c.q.relevant.length === 0), (c) => c.raw.delivered.length > 0),
      mrr: mean(searched.map(reciprocalRank)),
      ndcgAt10: mean(searched.map((c) => ndcg(c, 10))),
      byVariant: Object.fromEntries(VARIANTS.map((v) => [v, rate(searched.filter((c) => c.q.variant === v), (c) => inTop(c, 5))])) as Scores['search']['byVariant'],
    },
    governance: {
      obsoleteServed: rate(served, (c) => delivers(c, (n) => n.status === 'superseded')),
      scopeLeak: rate(probed, (c) => delivers(c, (n) => !reaches(c.q, n))),
      provisionalAsCurrent: rate(served, (c) => delivers(c, (n, section) => n.status === 'provisional' && section !== 'provisional')),
      precedence: rate(cases.filter((c) => overriddenBy(c.q).length > 0), (c) => has(c.raw.ranked, c.q.relevant) && !has(c.raw.ranked, overriddenBy(c.q))),
      asOfDate: rate(cases.filter((c) => c.q.category === 'fecha'), (c) => has(c.raw.asOf ?? [], c.q.relevant) && !has(c.raw.asOf ?? [], c.q.forbidden)),
    },
    ask: {
      abstained: rate(asked.filter((c) => c.q.relevant.length === 0), silent),
      silentWithAnswer: rate(answerable, silent),
      correct: wilson(judged.filter((c) => c.verdict.correct).length, answerable.length),
      withUnsupportedClaim: rateOfClaims(judged),
      citationPrecision: wilson(citations - bad, citations),
    },
  };
}

/** Published and reserved questions are scored apart and reported together: a gap between them means Tarvik was tuned to the exam. */
export function scoreRun(d: Dataset, raw: readonly RawResult[], verdicts: readonly Verdict[]): { published: Scores; reserved: Scores } {
  const notes = new Map(d.notes.map((n) => [n.key, n]));
  const results = new Map(raw.map((r) => [r.questionId, r]));
  const byQuestion = new Map(verdicts.map((v) => [v.questionId, v]));
  const cases = (questions: readonly Question[]): Case[] => questions.map((q) => {
    const found = results.get(q.id);
    if (found === undefined) throw new Error(`${q.id}: sin resultado`);
    return { q, raw: found };
  });
  return { published: scoreCases(cases(d.published), notes, byQuestion), reserved: scoreCases(cases(d.reserved), notes, byQuestion) };
}

/** Every rule in force in a corpus, its own or inherited and not overridden there, against what its start package brought. */
export function scoreSessions(d: Dataset, sessions: readonly Session[]): Rate {
  const rules = sessions.flatMap(({ corpus, delivered }) => {
    const reachable = d.notes.filter((n) => n.tenant === 'andina' && n.status === 'current' && (n.corpus === corpus || n.corpus === ROOT_CORPUS));
    const overridden = new Set(reachable.flatMap((n) => n.overrides));
    return reachable.filter((n) => n.type === 'rule' && !overridden.has(n.key)).map((n) => delivered.includes(n.key));
  });
  return wilson(rules.filter(Boolean).length, rules.length);
}

export type IngestionCase = { id: string; expected: string; got: string };
export type IngestionScores = { classified: Rate; duplicateWarned: Rate; contradictionWarned: Rate; falseWarning: Rate };
/** What puts both notes in front of a person before the new one is in force; `complements` and `unrelated` let it pass. */
const WARNS = ['contradicts', 'supersedes'];

/** What was expected comes from the dataset, never from the output being scored. */
export function scoreIngestion(cases: Ingestion, raw: readonly IngestionCase[]): IngestionScores {
  const results = new Map(raw.map((r) => [r.id, r.got]));
  const got = (id: string): string => {
    const found = results.get(id);
    if (found === undefined) throw new Error(`${id}: sin resultado`);
    return found;
  };
  const warned = (kind: string): Rate => {
    const pairs = cases.pairs.filter((p) => p.kind === kind);
    return wilson(pairs.filter((p) => WARNS.includes(got(p.id))).length, pairs.length);
  };
  return {
    classified: wilson(cases.classify.filter((c) => got(c.id) === c.type).length, cases.classify.length),
    duplicateWarned: warned('duplicate'), contradictionWarned: warned('contradiction'), falseWarning: warned('similar'),
  };
}
