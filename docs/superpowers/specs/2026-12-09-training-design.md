# Training: quizzes in Shovel Command (design, 12/9/26)

Matt, 12/9/26: "let's go full go with training in the app." The crew took the 12/9 shoveler training
(Groundwork `training/shovelers-2026-12-09.html`, "Thursday morning there is a short test on this").
The quizzes were first built in Jotform (English and Spanish, one form each). This moves them into
Shovel Command, where everyone already signs in, the app already speaks Spanish, and Matt already
approves the crew.

## What the crew sees

- **Where:** a Training screen under Crew. Crew and leads: their Crew tab gets a switch,
  **Cards | Quiz**. Matt and the dispatcher: the Crew switch gets a fifth button,
  **Board | Roster | Cards | Log | Quiz** ("Quiz" / "Examen": "Training" did not fit 320 px). No new bottom tab (the bar is
  full at 320 px). A switch button is never narrower than its word: five that do not fit one line take a second line.
- **Length:** up to 20 questions a quiz (Matt, 12/9/26), only what a source says; no filler.
- **Pictures** (Matt, 12/9/26: "you can do photos with questions"): a question may show a picture, and answers may be
  pictures (labelled 1, 2, 3). v1 pictures are drawn in lib/training.js (PICS: map zone colours from lib/mapview.js,
  safety chains, a loaded trailer), with no words in them and no files to fetch. Matt's own photos can follow
  (no customer names or addresses: the repo is public).
- **List:** one row per quiz: its name, how many questions, and this person's best result
  (Passed ✓ with the score, Not passed with the score, or Not taken).
- **Taking a quiz:** all questions on one page, one tap per answer, big buttons (gloves).
  Submit is refused until every question is answered ("Answer every question first").
- **Grading:** on the phone. Pass mark **80%** (every quiz). The result shows the score,
  Passed or Not passed, and every question with the right answer and one line of why.
  Wrong answers are marked. **Try again** is always allowed; the best result counts.
- **Language:** the quiz text follows the ES / EN switch. Every quiz is written in both
  (Mexican Spanish, tú). The app's own Spanish button words are used for its buttons
  (Llegué, Salí, Despejado, Tratado, Sitio terminado, Mapa, Problema, Tarjeta del sitio).
  Quiz text sits under `data-no-es`: it is chosen by language, never translated word by word.

## What Matt sees

- The same list, plus **Who passed**: a table of every crew member against every quiz
  (✓ score, ✗ score, or —), names first, read once per opening (getTraining).
- Phase 2, not now: a pass mark on the crew card.

## The quizzes (lib/training.js, v1)

| id | Quiz | Source |
|---|---|---|
| `night` | Storm night basics | the 12/9 training page (safety, time, gear, pre-trip, end of shift) |
| `app` | Shovel Command | the app, the 12/9 page section 2 |
| `melt` | Ice melt and the Chapin spreader | 12/9 page section 3, the Chapin walk-behind manual |
| `clock` | BuilderTrend: clock and photos | 12/9 page section 4, the office's costing notes |
| `btpost` | BuilderTrend: the snow post | the For BT panel (lib/btnote.js btRows) |
| `trailer` | Trailer: hook up, load, haul | Titan Trailer Guide |

A quiz is data: `{ id, v, title: {en, es}, questions: [{ q: {en, es}, pic?, a: [{en, es, pic?}...], ok: index, why: {en, es} }] }`.
Answers are turned round by a fixed amount per question so the right one is not nearly always in the same place.
`v` moves when a quiz's questions change, so an old result is shown as "older version".

## Saving results

- One row per finished attempt: `{ quiz, v, score, total, passed, lang, answers, done_at }`.
  The server adds who (from the token) and when.
- **New backend actions** (training-1):
  - `saveTraining { result }`: anyone signed in. Appends to a **Training** tab
    (the first save makes it). Refused: unknown quiz shape, score > total, not a number.
  - `getTraining {}`: anyone signed in gets their own rows; admins get everyone's.
- **Until the server has them** (or with no signal): the result is kept on this phone
  (`snow-training-out`, named once) and shown as "Saved on this phone, sends later".
  Each Training opening sends what is waiting, oldest first, and stops at the first refusal.
  The phone's own results are always shown, so the list works with no signal.
- Each queued result carries the id of the person who took it, and is sent only while that
  same person is signed in (a shared truck phone never sends one person's quiz under another's name).
- Sign-out wipes this phone's copy of the read (`snow-training`), never the unsent queue.

## Not in v1

Timed quizzes, shuffling, assigning quizzes to people, pass marks on crew cards, retiring the Jotform forms.
