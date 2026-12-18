// A small fake of the snow server for the crew's Training screen (Task 9, 12/9/26). It answers what the real server answers:
// bootstrap, getTraining (Code.js getTraining_: a crew phone gets ITS OWN answer / fresh / check rows and the pass mark, an admin gets
// every row), trainAnswers (Code.js trainAnswers_: 1 to 30 answers, each checked against the real bank, one block written, first answer
// wins at read time), and trainCheck / trainFresh / trainPassMark (admin only: a crew phone is refused as auth.js says).
// Version 'classmode-1', every reply names its action. Made-up people only (the repo is public). A helper module, never a spec file.
const bank = require('../lib/trainbank.js');
const CrewTraining = require('../lib/training.js');
const CrewTrainClass = require('../lib/trainclass.js');

const PUBLIC = ['id', 'seq', 'kind', 'crew_id', 'quiz', 'level', 'num', 'said', 'try', 'at', 'item', 'on', 'by_name'];
const pub = (r) => Object.fromEntries(PUBLIC.filter((k) => r[k] !== undefined).map((k) => [k, r[k]]));
const person = (id, name, extra) => ({ id, name, rev: 1, phone: '', is_lead: false, photo_thumb: null, ...extra });

// tokens -> who they are (a lead resolves to role 'lead' with a crew id; the dispatcher is an admin WITH a crew id)
const WHO = {
  'tok-abel': { name: 'Abel Stone', role: 'crew', crew_id: 'C01' },
  'tok-bea': { name: 'Bea Marsh', role: 'crew', crew_id: 'C02' },
  'tok-lena': { name: 'Lena Cole', role: 'lead', crew_id: 'C03' },
  'tok-matt': { name: 'Matthew', role: 'admin', crew_id: null },
  'tok-disp': { name: 'Dana Park', role: 'admin', crew_id: 'C04' },
  'tok-mattcard': { name: 'Mira Holt', role: 'admin', crew_id: 'C23' },
};
const ADMIN_PROFILES = ['P-admin'];   // the approved Inventory profile names Matt's own card signs in with (the server reads ADMIN_NAMES)

// Code.js staffIds_: a card marked Dispatcher, or one whose sign-in is an approved admin profile. Sorted ids.
function staffIds(crew) {
  return crew.filter((c) => c.dispatch === true || (c.profile_id && ADMIN_PROFILES.includes(c.profile_id))).map((c) => c.id).sort();
}
const listedIds = (crew) => CrewTraining.listed(crew, staffIds(crew)).map((c) => c.id);

function world(o = {}) {
  return {
    // C04 = the dispatcher (a card marked Dispatcher; it stands for the brief's C09). C23 = Matt's own card (its sign-in is an approved admin
    // profile). C30 = a card still waiting for Add to crew. None of the three is on the training list.
    crew: [person('C01', 'Abel Stone'), person('C02', 'Bea Marsh'), person('C03', 'Lena Cole', { is_lead: true }), person('C04', 'Dana Park', { dispatch: true }),
      person('C23', 'Mira Holt', { profile_id: 'P-admin' }), person('C30', 'Cass Reed', { pending: true })],
    rows: o.rows || [],          // every Training row, newest last (kind answer / fresh / check / pass)
    seq: Math.max(0, ...(o.rows || []).map((r) => r.seq || 0)),   // new rows always come after the seeded ones, whatever numbers the seed used
    mark: null,                  // the pass mark (a 'pass' row is written for it, as the server does)
    received: [],                // every answer a phone SENT: { who, quiz, level, num, said, try }
    answerCalls: 0,              // trainAnswers calls, answered or not
    readCalls: 0,                // getTraining calls
    refused: [],                 // { who, action } a crew phone asked for an admin action
    gateAnswers: null,           // a promise that holds trainAnswers (see holdAnswers / releaseAnswers); null = not held
    releaseAnswers: null,        // opens the gate and clears its 30 s safety timer
    holdAnswersMs: 0,            // the fake sits on trainAnswers this long before it answers
    networkAnswers: 0,           // the next N trainAnswers calls fail like no signal ('abort')
    networkClass: 0,             // the next N getClass calls fail like no signal
    networkReads: 0,             // the next N getTraining calls fail like no signal
    holdReadsMs: 0,              // the fake sits on getTraining this long, its reply already made (a read that left before a tap)
    sheetsFailed: [],            // [{ day, at }]: the admin reply's sheets_failed (Code.js trainingSheetsFailed_ works it out; final review M3)
    sent: [],                    // every trainCheck / trainFresh / trainPassMark body an admin phone sent (token left out)
    holdAdminMs: 0,              // the fake sits on those three this long before it answers
    refuseNext: null,            // a reason: the next of those three answers invalid with it
    pending: {},                 // crew_id -> true: that card is not added yet (every call answers pending_card)
    ...o.extra,
  };
}

function stamp(state) { state.seq++; return state.seq; }
const atNow = () => '2026-12-12T09:40:00-09:00';
// The fake's server clock stands at atNow(). F1: an answer is filed under its tap time when CrewTraining.filedAt finds it believable
// (a dating-by-arrival fake would hide the bug); every answer row also says when it arrived (got_at), as the server does.
const NOW_MS = Date.parse('2026-12-12T09:40:00-09:00');
const isoAK = (ms) => new Date(ms - 9 * 3600 * 1000).toISOString().slice(0, 19) + '-09:00';
const bad = (reason, v) => ({ ok: false, code: 'invalid', reason, ...v });

// ---- class mode (Task 4, 12/17/26): the server's getClass / classOpen / classMove / classShow / classEnd, through the SAME shared CrewTrainClass
// (state, answerProblem). Rows are kind 'class' in state.rows, as in the Training tab; a held phone is one ticked Here today. The fake keeps
// no cache (the server's cache is its own business): every call works from the rows.
const dayOfAt = (at) => String(at).slice(0, 10);
function classHereIds(state, now) { return listedIds(state.crew).filter((id) => CrewTraining.hereOn(state.rows, id, dayOfAt(now))); }
function classTryOf(state, id, quiz, level) { const ts = CrewTraining.tries(state.rows, id, quiz, level, bank); return ts[ts.length - 1]; }
function classView(state, me, now, admin) {
  const st = CrewTrainClass.state(state.rows, now);
  if (!st) return null;
  const here = classHereIds(state, now), id = me.crew_id, held = !!id && here.includes(id);
  const stmts = CrewTraining.statements(bank, st.quiz, st.level).map((x) => x.n);
  const triedBy = (x) => classTryOf(state, x, st.quiz, st.level).answers;
  const answered = st.num === null ? here.filter((x) => stmts.every((n) => triedBy(x)[n])).length : here.filter((x) => triedBy(x)[st.num]).length;
  const mine = held ? classTryOf(state, id, st.quiz, st.level) : null;
  const out = { class_id: st.class_id, quiz: st.quiz, level: st.level, num: st.num, shown: st.shown, held, my_try: mine ? mine.n : null,
    my_said: mine && st.num !== null && mine.answers[st.num] ? mine.answers[st.num].said : null, answered, here_count: here.length };
  if (admin && st.num === null) out.results = classResults(state, st, here);
  return out;
}
// Code.js classResults_ (Task 5 gives the fake the real counts): of the Here people, those whose class try (here: their newest try on the
// level) is finished, those of them at or over the pass mark, and the statement missed most (ties: the lowest n). Counts only, no ids.
function classResults(state, st, here) {
  const mark = CrewTraining.passMark(state.rows), out = { passed: 0, finished: 0, here_count: here.length, most_missed: null }, missed = {};
  here.forEach((id) => {
    const t = classTryOf(state, id, st.quiz, st.level);
    if (!t) return;
    t.missed.forEach((n) => { missed[n] = (missed[n] || 0) + 1; });
    if (!t.finished) return;
    out.finished++;
    if (t.right >= CrewTraining.passNeeds(mark, t.total)) out.passed++;
  });
  Object.keys(missed).map(Number).sort((a, b) => a - b).forEach((n) => {
    if (!out.most_missed || missed[n] > out.most_missed.missed) out.most_missed = { n, missed: missed[n] };
  });
  return out;
}
function classRow(state, st, act, num, me, now) {
  const row = { id: 'TR-' + stamp(state), seq: state.seq, kind: 'class', class_id: st.class_id, act, quiz: st.quiz, level: st.level, num, at: now, by_name: me.name };
  state.rows.push(row);
  return row;
}

function snowFake(state) {
  const atNow = () => state.at || '2026-12-12T09:40:00-09:00';   // a spec may set w.at to move the fake's server clock (rows it files carry it)
  return async (body) => {
    const v = { version: 'classmode-1', action: body.action };
    const me = WHO[body.token];
    if (!me) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    const admin = me.role === 'admin';
    const own = state.crew.find((c) => c.id === me.crew_id);
    // handle_: a card that is not added yet gets pending_card for everything but saveMyCard
    if (me.crew_id && state.pending[me.crew_id]) return { ok: false, code: 'pending_card', name: me.name, reason: 'Waiting for Matt to add you.', card: { id: me.crew_id, name: me.name, pending: true }, ...v };
    const crewFor = () => (admin ? state.crew : state.crew.map((c) => ({ id: c.id, name: c.name, phone: c.phone, photo_thumb: null, is_lead: c.is_lead })));
    if (body.action === 'bootstrap') {
      const out = { ok: true, me, sites: [], routes: [], zones: [], crew: crewFor(), post: null, ...v };
      if (admin) Object.assign(out, { moves: [], callouts: [], gear: [] }); else out.card = { id: own.id, name: own.name, pending: false, phone: null, photo_thumb: 'data:image/png;base64,iVBORw0KGgo=', seasons: null, card_line: null };
      return out;
    }
    if (body.action === 'getCrew') return { ok: true, crew: crewFor(), ...v };
    if (body.action === 'getPost') state.postCalls = (state.postCalls || 0) + 1;
    if (body.action === 'getPost') return { ok: true, post: state.post || null, ...v };   // a spec sets w.post = { shift, routes: [{ lead, members }] }
    if (body.action === 'getTraining') {
      state.readCalls++;
      if (state.networkReads > 0) { state.networkReads--; return 'abort'; }
      const mark = CrewTraining.passMark(state.rows);
      // The reply is made now, from the rows as they stand; a hold only delays it (so a row written meanwhile is not in it).
      const out = admin
        ? { ok: true, rows: state.rows.filter((r) => r.kind !== 'sheet'), mark, staff: staffIds(state.crew), sheets_failed: state.sheetsFailed.map((f) => ({ ...f })), trello_failed: (state.trello_failed || []).map((f) => ({ ...f })), ...v }
        : { ok: true, rows: state.rows.filter((r) => (r.kind === 'answer' || r.kind === 'fresh' || r.kind === 'check') && r.crew_id === me.crew_id).map(pub), mark, ...v };
      if (state.holdReadsMs) await new Promise((r) => setTimeout(r, state.holdReadsMs));
      return out;
    }
    if (body.action === 'getClass') {
      state.classCalls = (state.classCalls || 0) + 1;
      if (state.networkClass > 0) { state.networkClass--; return 'abort'; }
      return { ok: true, class: classView(state, me, atNow(), admin), ...v };
    }
    if (['classOpen', 'classMove', 'classShow', 'classEnd'].includes(body.action)) {
      if (!admin) { state.refused.push({ who: me.crew_id, action: body.action }); return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v }; }
      const now = atNow();
      if (body.action === 'classOpen') {
        const q = bank.QUIZZES.find((x) => x.id === body.quiz);
        if (!q) return bad('Unknown quiz', v);
        if (typeof body.level !== 'number' || !Object.prototype.hasOwnProperty.call(q.levels, body.level)) return bad('Unknown level', v);
        const first = CrewTraining.statements(bank, body.quiz, body.level)[0].n;
        state.classSeq = (state.classSeq || 0) + 1;
        const st = { class_id: 'CL-' + state.classSeq, quiz: body.quiz, level: body.level };
        classRow(state, st, 'open', first, me, now);
        // The server's rule at the open: a Here person whose current try holds ANY answer gets a fresh one (the class try).
        classHereIds(state, now).forEach((id) => {
          const cur = classTryOf(state, id, body.quiz, body.level);
          if (Object.keys(cur.answers).length) state.rows.push({ id: 'TR-' + stamp(state), seq: state.seq, kind: 'fresh', crew_id: id, quiz: body.quiz, level: body.level, try: cur.n + 1, at: now, by_name: me.name });
        });
        return { ok: true, class: classView(state, me, now, admin), ...v };
      }
      const st = CrewTrainClass.state(state.rows, now);
      if (!st || st.class_id !== body.class_id) return { ok: false, code: 'conflict', reason: 'That class has ended', ...v };
      if (body.action === 'classEnd') { classRow(state, st, 'end', st.num, me, now); return { ok: true, class: null, ...v }; }
      let num = st.num;
      if (body.action === 'classMove') {
        num = body.num;
        if (!(num === null || CrewTraining.statements(bank, st.quiz, st.level).some((x) => x.n === num))) return bad('Unknown statement', v);
      }
      classRow(state, st, body.action === 'classMove' ? 'move' : 'show', num, me, now);
      return { ok: true, class: classView(state, me, now, admin), ...v };
    }
    if (body.action === 'trainAnswers') {
      state.answerCalls++;
      if (state.holdAnswersMs) await new Promise((r) => setTimeout(r, state.holdAnswersMs));
      if (state.gateAnswers) await state.gateAnswers;   // held until the test releases it (no clock): the test says when the save may return
      if (state.networkAnswers > 0) { state.networkAnswers--; return 'abort'; }
      if (!me.crew_id) return bad('No crew card', v);
      const items = body.answers;
      if (!Array.isArray(items) || items.length < 1 || items.length > 30) return bad('Send 1 to 30 answers', v);
      // The class gate (Code.js trainAnswers_): a phone ticked Here while a class is live may send only what the class has reached.
      const cst = CrewTrainClass.state(state.rows, atNow());
      if (cst && classHereIds(state, atNow()).includes(me.crew_id) && items.some((it) => CrewTrainClass.answerProblem(cst, it))) return { ok: false, code: 'class', reason: 'Wait for Matt', ...v };
      const recs = [];
      for (const it of items) {
        const q = bank.QUIZZES.find((x) => x.id === (it && it.quiz));
        if (!q) return bad('Unknown quiz', v);
        if (typeof it.level !== 'number' || !Object.prototype.hasOwnProperty.call(q.levels, it.level)) return bad('Unknown level', v);
        if (typeof it.num !== 'number' || !q.levels[it.level].some((s) => s.n === it.num)) return bad('Unknown statement', v);
        if (typeof it.said !== 'boolean') return bad('Said must be yes or no', v);
        if (typeof it.try !== 'number' || it.try !== Math.floor(it.try) || it.try < 1 || it.try > 50) return bad('Try must be a whole number from 1 to 50', v);
        recs.push({ kind: 'answer', crew_id: me.crew_id, quiz: it.quiz, level: it.level, num: it.num, said: it.said, try: it.try, at: isoAK(CrewTraining.filedAt(it.tapped_at, NOW_MS)), got_at: atNow() });
      }
      recs.forEach((r, i) => {
        state.rows.push({ id: 'TR-' + stamp(state), seq: state.seq, ...r });
        state.received.push({ who: me.crew_id, quiz: r.quiz, level: r.level, num: r.num, said: r.said, try: r.try, tapped_at: items[i].tapped_at, at: r.at });
      });
      return { ok: true, written: recs.length, ...v };
    }
    // The trainer's actions: auth.js ADMIN lists them, so a crew or lead phone is refused before the action runs. Replies as Code.js
    // trainCheck_ / trainFresh_ / trainPassMark_ answer.
    if (['trainCheck', 'trainFresh', 'trainPassMark'].includes(body.action)) {
      if (!admin) { state.refused.push({ who: me.crew_id, action: body.action }); return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v }; }
      const { token, ...sent } = body;
      state.sent.push(sent);
      state.inflight = (state.inflight || 0) + 1; state.maxInflight = Math.max(state.maxInflight || 0, state.inflight);   // two calls at once would show here
      if (state.holdAdminMs) await new Promise((r) => setTimeout(r, state.holdAdminMs));
      state.inflight--;
      if (state.refuseNext) { const reason = state.refuseNext; state.refuseNext = null; return bad(reason, v); }
      if (body.action === 'trainPassMark') {
        const m = body.mark;
        if (!(m === null || (typeof m === 'number' && m === Math.floor(m) && m >= 1 && m <= 100))) return bad('The pass mark is a whole number from 1 to 100, or blank', v);
        if (CrewTraining.passMark(state.rows) === m) return { ok: true, written: 0, mark: m, ...v };
        state.mark = m;
        state.rows.push({ id: 'TR-' + stamp(state), seq: state.seq, kind: 'pass', mark: m, at: atNow(), by_name: me.name });
        return { ok: true, written: 1, mark: m, ...v };
      }
      if (body.action === 'trainCheck') {
        if (!bank.CHECKOFFS.some((c) => c.id === body.item)) return bad('Unknown check-off item', v);
        if (typeof body.on !== 'boolean') return bad('On must be yes or no', v);
        if (typeof body.crew_id !== 'string' || !listedIds(state.crew).includes(body.crew_id)) return bad('Not on the training list', v);
        // Here is judged per day, as Code.js trainCheck_ does (materials-1): only a row filed on the server's today stands. Other items: the newest ever.
        const standing = body.item === 'here'
          ? CrewTraining.hereOn(state.rows, body.crew_id, atNow().slice(0, 10))
          : state.rows.filter((r) => r.kind === 'check' && r.crew_id === body.crew_id && r.item === body.item).sort((a, b) => a.seq - b.seq).pop() || null;
        if ((standing ? standing.on === true : false) === body.on) return { ok: true, written: 0, record: standing ? pub(standing) : null, ...v };
        const row = { id: 'TR-' + stamp(state), seq: state.seq, kind: 'check', crew_id: body.crew_id, item: body.item, on: body.on, at: atNow(), by_name: me.name };
        const live = body.item === 'here' && body.on ? CrewTrainClass.state(state.rows, atNow()) : null;
        state.rows.push(row);
        if (live) {   // ticked Here mid-class: a try that holds any answer is left behind for a fresh one
          const cur = classTryOf(state, body.crew_id, live.quiz, live.level);
          if (Object.keys(cur.answers).length) state.rows.push({ id: 'TR-' + stamp(state), seq: state.seq, kind: 'fresh', crew_id: body.crew_id, quiz: live.quiz, level: live.level, try: cur.n + 1, at: atNow(), by_name: me.name });
        }
        return { ok: true, written: 1, record: pub(row), ...v };
      }
      const q = bank.QUIZZES.find((x) => x.id === body.quiz);
      if (!q) return bad('Unknown quiz', v);
      if (typeof body.level !== 'number' || !Object.prototype.hasOwnProperty.call(q.levels, body.level)) return bad('Unknown level', v);
      if (typeof body.crew_id !== 'string' || !listedIds(state.crew).includes(body.crew_id)) return bad('Not on the training list', v);
      const ts = CrewTraining.tries(state.rows, body.crew_id, body.quiz, body.level, bank), cur = ts[ts.length - 1];
      if (!cur.finished) return bad("That try isn't finished yet.", v);
      const row = { id: 'TR-' + stamp(state), seq: state.seq, kind: 'fresh', crew_id: body.crew_id, quiz: body.quiz, level: body.level, try: cur.n + 1, at: atNow(), by_name: me.name };
      state.rows.push(row);
      return { ok: true, written: 1, record: pub(row), ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the fake: ' + body.action, ...v };
  };
}

// Holds every trainAnswers call until releaseAnswers(); a 30 s safety timer frees a hung test and is cleared on release.
function holdAnswers(w) {
  let timer; w.gateAnswers = new Promise((r) => { w.releaseAnswers = () => { clearTimeout(timer); r(); }; timer = setTimeout(r, 30000); });
}

module.exports = { classView, world, snowFake, WHO, person, staffIds, holdAnswers };
