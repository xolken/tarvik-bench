import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPublic } from './dataset.js';
import { checkResult, type PublishedResult } from './published.js';
import type { Rate } from './score.js';

/** `npm run score` in the public repository: every published figure again, from the raw output. Fails if one does not match. */
const dataset = loadPublic('data');
const files = readdirSync('results').filter((name) => name.endsWith('.json')).sort();
const nOfM = ({ hits, total }: Rate): string => `${hits} de ${total}`;
let failed = files.length === 0;
for (const name of files) {
  const result = JSON.parse(readFileSync(join('results', name), 'utf8')) as PublishedResult;
  const check = checkResult(dataset, result);
  const { search, governance, ask } = result.scores.published;
  const figures = `recall@5 ${nOfM(search.recallAt5)} · obsoletos ${nOfM(governance.obsoleteServed)} · «no sé» ${nOfM(ask.abstained)} · correctas ${nOfM(ask.correct)}`;
  const verdict = { same: 'IDÉNTICO', other_data: 'OTROS DATOS (usa el commit de esa corrida)', different: 'NO COINCIDE' }[check.status];
  console.log(`${name}: ${verdict} · ${figures}${check.status === 'different' ? ` · ${check.figures.join(', ')}` : ''}`);
  if (check.status === 'different') failed = true;
}
process.exitCode = failed ? 1 : 0;
