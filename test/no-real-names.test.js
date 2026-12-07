// titanalaska/Sidewalk is a PUBLIC repo. Test fixtures use made-up people (Alex Test, Ben Bravo, Zed Zander...),
// never the roster. On 12/4/26 three real crew members' names were found in fixtures and one comment (put in
// 11/24-12/2); they came out 12/6/26. This guard keeps them out.
//
// The real names never enter this repo: they are read from a roster snapshot OUTSIDE it (SNOW_ROSTER_JSON, or the
// default below), and a hit is reported by initials and file only. With no snapshot on the machine the scan is
// skipped and says so; the matcher's own tests below always run.
const { test } = require('node:test');
const assert = require('node:assert');
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ROSTER = process.env.SNOW_ROSTER_JSON || path.join(os.homedir(), 'shovel-training-work', 'v4', 'snapshot', 'v4-snapshot.json');
// Matt's own card: his name goes on his work by his choice (the specs say "Matt Walsh"), so it is not guarded.
const OWNER_IDS = ['C23'];

// A real name to guard: two or more words, each starting with a capital (a junk card like "s test" is skipped).
function guardable(name) {
  const words = String(name || '').trim().split(/\s+/);
  return words.length >= 2 && words.every((w) => /^[A-Z]/.test(w));
}

// The spellings that would give a real person away: the full name as typed, or a short form of the first name
// (3+ letters it starts with, so Benjamin -> Ben) followed by the last name. A different first name with the
// same last name (Rosa Smith for Ann Smith) is not a hit: a shared surname alone does not name anyone.
function findsName(text, name) {
  const words = name.trim().split(/\s+/);
  if (text.includes(name.trim())) return true;
  const first = words[0], last = words[words.length - 1];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('\\b([A-Z][a-z]{2,}) ' + esc(last) + '\\b', 'g');
  let m;
  while ((m = re.exec(text))) { if (first.startsWith(m[1])) return true; }
  return false;
}

const initials = (name) => name.trim().split(/\s+/).map((w) => w[0]).join('.') + '.';

test('the matcher: a full name and a short first name with the last name are hits; another first name is not', () => {
  // Made-up people only.
  const name = 'Benedict Quorran';
  assert.strictEqual(findsName("by_name: 'Benedict Quorran'", name), true);         // as typed
  assert.strictEqual(findsName('Ben Quorran is sending these now.', name), true);   // Ben = a short Benedict
  assert.strictEqual(findsName('Bene Quorran-Longername', name), true);              // a hyphen still ends the word
  assert.strictEqual(findsName('Rosa Quorran', name), false);                       // same surname, other person
  assert.strictEqual(findsName('Be Quorran', name), false);                         // 2 letters is too short to count
  assert.strictEqual(findsName('Ben Quorranson', name), false);                     // a longer surname is another one
  assert.strictEqual(findsName('nothing here', name), false);
});

test('the matcher: only capitalised two-word names are guarded', () => {
  assert.deepStrictEqual(['Ann Smith', 'Mary Ann Smith', 's test', 'Matthew', 'ann Smith', ''].filter(guardable),
    ['Ann Smith', 'Mary Ann Smith']);
});

test('no real crew name is in any tracked file', (t) => {
  if (!fs.existsSync(ROSTER)) { t.skip('no roster snapshot at ' + ROSTER + ' (set SNOW_ROSTER_JSON to scan)'); return; }
  const snap = JSON.parse(fs.readFileSync(ROSTER, 'utf8'));
  let crew = snap && snap.tabs && snap.tabs.Crew;
  if (crew && !Array.isArray(crew)) crew = crew.rows || crew.records || Object.values(crew);
  assert.ok(Array.isArray(crew) && crew.length > 0, 'the roster snapshot has no Crew rows');
  const names = [...new Set(crew.filter((c) => c && !OWNER_IDS.includes(c.id) && guardable(c.name)).map((c) => c.name.trim()))];
  assert.ok(names.length >= 10, 'expected the real roster, found ' + names.length + ' names');
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
    .filter((f) => !/\.(png|jpe?g|gif|webp|ico|pdf|woff2?)$/i.test(f));
  const hits = [];
  for (const f of tracked) {
    let text;
    try { text = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { continue; }
    for (const n of names) if (findsName(text, n)) hits.push(initials(n) + ' in ' + f);
  }
  assert.deepStrictEqual(hits, []);
});
