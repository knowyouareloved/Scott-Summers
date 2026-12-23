// The Upstream card attacked by somebody who did not build it.
//
// Each test here is a fault that was found by trying to break the matcher, the sums, the user's
// answers or the reading of the company file, written down before it was repaired. The company
// figures used are the made-up ones of tests/snapshot-fixture.js; the names are real.
import { test, eq, ok } from './harness.js';
import { createEngine } from '../src/engine/engine.js';
import { fold, matchCompany } from '../src/engine/upstream.js';
import { syntheticSnapshot } from './snapshot-fixture.js';

const csv = rows => ['Date,Description,Amount', ...rows.map(([d, t, a]) => `${d},"${String(t).replaceAll('"', '""')}",${a}`)].join('\n');
const engineWith = (rows, snapshot = syntheticSnapshot()) => {
  const engine = createEngine();
  engine.setSnapshot(snapshot);
  return { engine, ...engine.ingest([{ name: 'a.csv', text: csv(rows) }]) };
};
const sure = text => { const m = matchCompany(text); return m?.level === 'sure' ? m.code : null; };

test('patrol: a character nobody can see does not cut a word in two (ラ + zero width + イオン is still Lion)', () => {
  const unseen = ['\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF', '\u00AD', '\u200E', '\u200F', '\u202A', '\u202E', '\u2066', '\u2069', '\u0000', '\u0007', '\u007F'];
  for (const c of unseen) {
    const code = `U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    eq(sure(`ラ${c}イオン`), null, `${code} between ラ and イオン made a shop called Lion count for AEON:`);
    eq(sure(`P${c}AEONIA`), null, `${code} inside PAEONIA:`);
    eq(sure(`イ${c}オ${c}ン`), '8267', `${code} inside the name itself hides it:`);
    eq(sure(`${c}ローソン${c} 赤坂`), '2651', `${code} around a name:`);
    eq(fold(`a${c}b`), 'AB', code);
  }
  eq(sure('ラ イオン'), '8267', 'a space that can be seen still separates');
  eq(fold(fold('ラ\u200Bイ\u00ADオン')), fold('ラ\u200Bイ\u00ADオン'), 'folding twice changes nothing more');
});
