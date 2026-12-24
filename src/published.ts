import { createHash } from 'node:crypto';
import type { Dataset } from './dataset.js';
import { scoreIngestion, scoreRun, scoreSessions, type IngestionCase, type IngestionScores, type Rate, type RawResult, type Scores, type Session, type Verdict } from './score.js';

/** How the judge did in its own test, right before grading this run. */
export type JudgeTest = { badAccepted: number; goodRejected: number; claimsMissed: number; citationsMissed: number; falseAlarms: number };
export type Meta = { date: string; commit: string; data: string; /** Version of the scorer; the runs before the seal have none. */ scorer?: string; models: Record<string, string | null>; costUsd: number };
type Output = { raw: RawResult[]; sessions: Session[]; ingestion: IngestionCase[]; verdicts: Verdict[] };
export type FullResult = Output & { meta: Meta; judgeTest?: JudgeTest };
export type AllScores = { published: Scores; reserved: Scores; sessions: Rate; ingestion: IngestionScores };
export type PublishedResult = FullResult & { scores: AllScores };

const onlyPublic = (d: Dataset): Dataset => ({ ...d, reserved: [] });

/** Seals the data anyone can see, so a result says which version of it was used. */
export function publicVersion({ notes, published, ingestion }: Dataset): string {
  return createHash('sha256').update(JSON.stringify({ notes, published, ingestion })).digest('hex').slice(0, 12);
}

/** Seals the scorer by its source: a figure is only comparable with what the same scorer says. */
export const scorerVersion = (source: string): string => createHash('sha256').update(source).digest('hex').slice(0, 12);

const scoresOf = (d: Dataset, o: Output): AllScores => ({ ...scoreRun(d, o.raw, o.verdicts), sessions: scoreSessions(d, o.sessions), ingestion: scoreIngestion(d.ingestion, o.ingestion) });

/** The raw output of the published questions; of the reserved ones, only how many went well. */
export function toPublished(d: Dataset, full: FullResult): PublishedResult {
  const open = new Set(d.published.map((q) => q.id));
  const isOpen = ({ questionId }: { questionId: string }) => open.has(questionId);
  return { ...full, meta: { ...full.meta, data: publicVersion(d) }, scores: scoresOf(d, full), raw: full.raw.filter(isOpen), verdicts: full.verdicts.filter(isOpen) };
}

export type Check = { status: 'same' } | { status: 'different'; figures: string[] } | { status: 'other_data' } | { status: 'other_scorer' };

/** Scores a published result again from its raw output. The figures of the reserved questions cannot be checked from outside. */
export function checkResult(d: Dataset, result: PublishedResult, scorer: string): Check {
  if (result.meta.data !== publicVersion(d)) return { status: 'other_data' };
  if (result.meta.scorer !== scorer) return { status: 'other_scorer' };
  const again = scoresOf(onlyPublic(d), result);
  const figures = (['published', 'sessions', 'ingestion'] as const).filter((name) => JSON.stringify(again[name]) !== JSON.stringify(result.scores[name]));
  return figures.length === 0 ? { status: 'same' } : { status: 'different', figures };
}
