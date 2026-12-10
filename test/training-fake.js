// A small fake of the snow server for the crew's Training screen (Task 9, 12/9/26). It answers what the real server answers:
// bootstrap, getTraining (Code.js getTraining_: a crew phone gets ITS OWN answer / fresh / check rows and the pass mark, an admin gets
// every row), trainAnswers (Code.js trainAnswers_: 1 to 30 answers, each checked against the real bank, one block written, first answer
// wins at read time), and trainCheck / trainFresh / trainPassMark (admin only: a crew phone is refused as auth.js says).
// Version 'training-1', every reply names its action. Made-up people only (the repo is public). A helper module, never a spec file.
const bank = require('../lib/trainbank.js');
const CrewTraining = require('../lib/training.js');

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
};

function world(o = {}) {
  return {
    crew: [person('C01', 'Abel Stone'), person('C02', 'Bea Marsh'), person('C03', 'Lena Cole', { is_lead: true }), person('C04', 'Dana Park')],
    rows: o.rows || [],          // every Training row, newest last (kind answer / fresh / check / pass)
    seq: Math.max(0, ...(o.rows || []).map((r) => r.seq || 0)),   // new rows always come after the seeded ones, whatever numbers the seed used
    mark: null,                  // the pass mark (a 'pass' row is written for it, as the server does)
    received: [],                // every answer a phone SENT: { who, quiz, level, num, said, try }
    answerCalls: 0,              // trainAnswers calls, answered or not
    readCalls: 0,                // getTraining calls
    refused: [],                 // { who, action } a crew phone asked for an admin action
    holdAnswersMs: 0,            // the fake sits on trainAnswers this long before it answers
    networkAnswers: 0,           // the next N trainAnswers calls fail like no signal ('abort')
    networkReads: 0,             // the next N getTraining calls fail like no signal
    pending: {},                 // crew_id -> true: that card is not added yet (every call answers pending_card)
    ...o.extra,
  };
}

function stamp(state) { state.seq++; return state.seq; }
const atNow = () => '2026-12-12T09:40:00-09:00';
const bad = (reason, v) => ({ ok: false, code: 'invalid', reason, ...v });

function snowFake(state) {
  return async (body) => {
    const v = { version: 'training-1', action: body.action };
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
    if (body.action === 'getPost') return { ok: true, post: null, ...v };
    if (body.action === 'getTraining') {
      state.readCalls++;
      if (state.networkReads > 0) { state.networkReads--; return 'abort'; }
      const mark = CrewTraining.passMark(state.rows);
      if (admin) return { ok: true, rows: state.rows.slice(), mark, staff: [], ...v };
      return { ok: true, rows: state.rows.filter((r) => (r.kind === 'answer' || r.kind === 'fresh' || r.kind === 'check') && r.crew_id === me.crew_id).map(pub), mark, ...v };
    }
    if (body.action === 'trainAnswers') {
      state.answerCalls++;
      if (state.holdAnswersMs) await new Promise((r) => setTimeout(r, state.holdAnswersMs));
      if (state.networkAnswers > 0) { state.networkAnswers--; return 'abort'; }
      if (!me.crew_id) return bad('No crew card', v);
      const items = body.answers;
      if (!Array.isArray(items) || items.length < 1 || items.length > 30) return bad('Send 1 to 30 answers', v);
      const recs = [];
      for (const it of items) {
        const q = bank.QUIZZES.find((x) => x.id === (it && it.quiz));
        if (!q) return bad('Unknown quiz', v);
        if (typeof it.level !== 'number' || !Object.prototype.hasOwnProperty.call(q.levels, it.level)) return bad('Unknown level', v);
        if (typeof it.num !== 'number' || !q.levels[it.level].some((s) => s.n === it.num)) return bad('Unknown statement', v);
        if (typeof it.said !== 'boolean') return bad('Said must be yes or no', v);
        if (typeof it.try !== 'number' || it.try !== Math.floor(it.try) || it.try < 1 || it.try > 50) return bad('Try must be a whole number from 1 to 50', v);
        recs.push({ kind: 'answer', crew_id: me.crew_id, quiz: it.quiz, level: it.level, num: it.num, said: it.said, try: it.try, at: atNow() });
      }
      recs.forEach((r) => {
        state.rows.push({ id: 'TR-' + stamp(state), seq: state.seq, ...r });
        state.received.push({ who: me.crew_id, quiz: r.quiz, level: r.level, num: r.num, said: r.said, try: r.try });
      });
      return { ok: true, written: recs.length, ...v };
    }
    // The trainer's actions: auth.js ADMIN lists them, so a crew or lead phone is refused before the action runs.
    if (['trainCheck', 'trainFresh', 'trainPassMark'].includes(body.action)) {
      if (!admin) { state.refused.push({ who: me.crew_id, action: body.action }); return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v }; }
      if (body.action === 'trainPassMark') {
        state.mark = body.mark;
        state.rows.push({ id: 'TR-' + stamp(state), seq: state.seq, kind: 'pass', mark: body.mark, at: atNow() });
        return { ok: true, written: 1, mark: body.mark, ...v };
      }
      if (body.action === 'trainCheck') {
        const row = { id: 'TR-' + stamp(state), seq: state.seq, kind: 'check', crew_id: body.crew_id, item: body.item, on: body.on, at: atNow(), by_name: me.name };
        state.rows.push(row);
        return { ok: true, written: 1, record: pub(row), ...v };
      }
      const ts = CrewTraining.tries(state.rows, body.crew_id, body.quiz, body.level, bank), cur = ts[ts.length - 1];
      if (!cur.finished) return bad("That try isn't finished yet.", v);
      const row = { id: 'TR-' + stamp(state), seq: state.seq, kind: 'fresh', crew_id: body.crew_id, quiz: body.quiz, level: body.level, try: cur.n + 1, at: atNow(), by_name: me.name };
      state.rows.push(row);
      return { ok: true, written: 1, record: pub(row), ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the fake: ' + body.action, ...v };
  };
}

module.exports = { world, snowFake, WHO, person };
