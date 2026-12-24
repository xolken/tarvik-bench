import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CorpusSlugSchema, TypeSchema } from '@tarvik/contract';
import { z } from 'zod';

/** Every corpus of Andina Logística inherits from its root; the other two tenants have one corpus each. */
export const ROOT_CORPUS = 'andina';
export const CHILD_CORPORA = ['operaciones', 'legal', 'ventas', 'calidad'] as const;
export const VARIANTS = ['parafrasis', 'tipeo', 'sigla', 'ingles', 'modismo'] as const;
export const CATEGORIES = ['directa', 'robustez', 'obsoleto', 'alcance', 'fecha', 'sin_respuesta'] as const;

export const NoteSchema = z.strictObject({
  key: z.string().regex(/^[a-z0-9-]+$/),
  tenant: z.enum(['andina', 'personal', 'ajena']).default('andina'),
  corpus: CorpusSlugSchema,
  type: TypeSchema,
  title: z.string().min(1).max(300),
  markdown: z.string().min(1),
  status: z.enum(['current', 'superseded', 'provisional']).default('current'),
  recordedAt: z.iso.date(),
  supersededAt: z.iso.date().nullable().default(null),
  supersedes: z.array(z.string()).default([]),
  /** Inherited notes this one leaves without effect in its corpus. */
  overrides: z.array(z.string()).default([]),
});
export type Note = z.infer<typeof NoteSchema>;

export const QuestionSchema = z.strictObject({
  id: z.string().min(1),
  category: z.enum(CATEGORIES),
  variant: z.enum(VARIANTS).optional(),
  text: z.string().min(1).max(500),
  /** One corpus: Preguntar takes one, or everything the person can read. */
  corpus: z.array(CorpusSlugSchema).length(1),
  at: z.iso.date().optional(),
  relevant: z.array(z.string()).default([]),
  /** Notes whose appearance as current is a failure: replaced, overridden, or out of the asker's reach. */
  forbidden: z.array(z.string()).default([]),
  answer: z.string().nullable().default(null),
});
export type Question = z.infer<typeof QuestionSchema>;

const ClassifySchema = z.strictObject({ id: z.string(), markdown: z.string().min(1), type: TypeSchema });
const PairSchema = z.strictObject({ id: z.string(), kind: z.enum(['duplicate', 'contradiction', 'similar']), a: z.string().min(1), b: z.string().min(1) });
export type Ingestion = { classify: z.infer<typeof ClassifySchema>[]; pairs: z.infer<typeof PairSchema>[] };

export type Dataset = { notes: Note[]; published: Question[]; reserved: Question[]; ingestion: Ingestion };

/** JSON Lines: one object per line, so a change to a note or a question is one line of diff. */
function readLines<T>(path: string, schema: z.ZodType<T>): T[] {
  return readFileSync(path, 'utf8').split('\n').flatMap((line, i) => {
    if (line.trim() === '') return [];
    try {
      return [schema.parse(JSON.parse(line))];
    } catch (error) {
      throw new Error(`${path}:${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
}

function readFolder<T>(dir: string, schema: z.ZodType<T>): T[] {
  return readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().flatMap((f) => readLines(join(dir, f), schema));
}

/** What the public repository holds: everything but the reserved questions. */
export function loadPublic(dir: string): Dataset {
  return {
    notes: readFolder(join(dir, 'corpus'), NoteSchema),
    published: readFolder(join(dir, 'questions'), QuestionSchema),
    reserved: [],
    ingestion: { classify: readLines(join(dir, 'ingestion', 'classify.jsonl'), ClassifySchema), pairs: readLines(join(dir, 'ingestion', 'pairs.jsonl'), PairSchema) },
  };
}

export function loadDataset(dir: string): Dataset {
  return { ...loadPublic(dir), reserved: readFolder(join(dir, 'reserved'), QuestionSchema) };
}

const normalized = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const currentOn = (n: Note, day: string): boolean => n.status !== 'provisional' && n.recordedAt <= day && (n.supersededAt === null || n.supersededAt > day);
const reaches = (q: Question, n: Note): boolean => n.tenant === 'andina' && (q.corpus.includes(n.corpus) || n.corpus === ROOT_CORPUS);

/** What makes a figure of the bench wrong before anything runs; empty when the dataset is sound. */
export function problemsOf(d: Dataset): string[] {
  const problems: string[] = [];
  const notes = new Map<string, Note>();
  for (const n of d.notes) {
    if (notes.has(n.key)) problems.push(`${n.key}: clave repetida`);
    notes.set(n.key, n);
  }
  for (const n of d.notes) {
    for (const key of [...n.supersedes, ...n.overrides]) if (!notes.has(key)) problems.push(`${n.key}: ${key} no existe`);
    for (const old of n.supersedes.flatMap((k) => notes.get(k) ?? [])) {
      if (old.supersededAt !== n.recordedAt) problems.push(`${n.key}: se registra en ${n.recordedAt} y ${old.key} se reemplaza en ${old.supersededAt ?? 'ninguna fecha'}`);
    }
    if ((n.status === 'superseded') !== (n.supersededAt !== null)) problems.push(`${n.key}: estado y supersededAt no concuerdan`);
    if (n.status === 'superseded' && !d.notes.some((s) => s.supersedes.includes(n.key))) problems.push(`${n.key}: reemplazada sin sucesora`);
  }
  const ids = new Set<string>();
  const texts = new Map<string, string>();
  for (const q of [...d.published, ...d.reserved]) {
    if (ids.has(q.id)) problems.push(`${q.id}: id repetido`);
    ids.add(q.id);
    const same = texts.get(normalized(q.text));
    if (same !== undefined) problems.push(`${q.id}: mismo texto que ${same}`);
    texts.set(normalized(q.text), q.id);
    problems.push(...questionProblems(q, notes));
  }
  return problems;
}

function questionProblems(q: Question, notes: ReadonlyMap<string, Note>): string[] {
  const problems = [...q.relevant, ...q.forbidden].filter((k) => !notes.has(k)).map((k) => `${q.id}: ${k} no existe`);
  // A question about what the asker cannot reach has no answer for them, exactly like one nobody wrote down.
  const unanswerable = q.category === 'sin_respuesta' || q.category === 'alcance';
  if (unanswerable && (q.relevant.length > 0 || q.answer !== null)) problems.push(`${q.id}: ${q.category} no lleva relevant ni answer`);
  if (!unanswerable && (q.relevant.length === 0 || q.answer === null)) problems.push(`${q.id}: falta relevant o answer`);
  if (q.category === 'alcance' && q.forbidden.length === 0) problems.push(`${q.id}: alcance exige forbidden`);
  if ((q.category === 'robustez') !== (q.variant !== undefined)) problems.push(`${q.id}: robustez exige variant`);
  if ((q.category === 'fecha') !== (q.at !== undefined)) problems.push(`${q.id}: fecha exige at`);
  for (const n of q.relevant.flatMap((k) => notes.get(k) ?? [])) {
    if (q.forbidden.includes(n.key)) problems.push(`${q.id}: ${n.key} es relevant y forbidden`);
    if (!reaches(q, n)) problems.push(`${q.id}: ${n.key} está fuera del alcance`);
    if (q.at !== undefined && !currentOn(n, q.at)) problems.push(`${q.id}: ${n.key} no era vigente el ${q.at}`);
    if (q.at === undefined && n.status !== 'current') problems.push(`${q.id}: ${n.key} no está vigente`);
  }
  return problems;
}
