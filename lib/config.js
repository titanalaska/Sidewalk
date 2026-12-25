// Where the app talks to. SNOW_URL is set after Matt deploys the backend
// (deployment @1 "foundation-1", 9/30/26; @2 "maps-1", 10/1/26; @4 "pairings-1", 10/1/26; "shiftlog-1" and "sheets-1" next; "handoff-1" 10/5/26;
// "roster-1" 10/6/26; "roster-2" = cold-rated + emergency contact on the self card, and bootstrap carries one's own card; "roster-3" 10/8/26 = where one lives, Valley or Anchorage, on the self card; "curbs-1" 10/8/26 = the curb roll-up: a site's
// "Curb ..." lines are tapped as 1-5 "Curbs" items, so phone and server must agree on the walks; "outlines-1" 10/9/26 = outlines on
// demand: bootstrap and getZones answer `slim: true` with zones that have no ring and one point per site; "dispatch-1" 11/9/26 = the dispatcher
// mark, a yes/no on a roster card that makes that sign-in an admin, sent to admin phones only; "times-1" 11/11/26 = times: a site's
// Arrived / Left and each person's shift Start / End, tapped or typed by the dispatcher, with the Clock rows on every shift-log read
// and a Crew times sheet beside the route sheets); "concrete-1" 11/12/26 = new concrete: a zone flag `new_concrete` kept by the server; "crewcurbs-1" 11/13/26 = Curbs for the crew: a site flag `crew_curbs` kept by the server; "sitedone-1" 11/13/26 = Site done + Site treated: whole-site taps kept by the server; "boardbulk-1" 11/18/26 = Board bulk: `boardBatch`, one admin action that clears the Board or a route, adds several people and undoes a clear; "crewstats-1" 11/19/26 = Crew stats: `getCrewStats`, one admin read of a person's winter.  "cards-1" 11/24/26 = Crew cards: `getCrewCards`, one read of every crew card. "checknight-1" 11/24/26 = Check night: a start may carry `check`, Make it a storm (`to_storm`) writes a `stormed` Log row, and the shared walk rules, route sheets and handoff read both. "machines-1" 11/24/26 = Site card machine lines: a card may carry `machines` (one line per Bobcat / Snowrator: unit, attachment, operator, minutes) and bootstrap names the admin (`admin_name`). "nightsheet-1" 11/25/26 = the end-of-night sheet: a Site card may carry `shoveled`, `ice_melt_bags` and `sand_buckets` (a left-out one keeps the saver's own answer), and the route sheet prints them in a table. "spanish-1" 11/25/26 = typed words in the reader's language: `translate`, one call open to everyone signed in, answers the Spanish (or English) of typed notes and zone names from the Translations tab and Google. "notify-1" 11/26/26 = snow alerts: `savePush` / `dropPush` (a phone turns its alerts on or off), `notifyCrew` (the dispatcher's send), and `push_key` / `push_ids` at sign-in, `push_phones` / `push_count` / `last_notice` for admins. "crewrestore-1" 11/27/26 = a crew card's way back: `restoreCrew`, one admin action (Matt's Roster, Archived, Restore). "noattach-1" 11/28/26 = a Bobcat machine line needs no attachment, and nothing prints or copies one. "btpanel-1" 11/28/26 (built 11/18/26) = For BT: `btPosted`, one action that marks a site's current pass posted in BT (rows in a BtPosts tab the first mark makes), `getShiftLog` answers `btposts`, and a site may carry `bt_job`. "trello-1" 12/1/26 = route sheets to Trello: `trelloPreview` and `sendTrello` (Matt and the dispatcher), and `getShiftLog` answers `trello` (the newest storm's TrelloSends rows, no Trello id) to admins. A new backend version is a new
// deployment VERSION on the same id, so this URL does not change on updates.
// EXPECTED_BACKEND must match the backend's VERSION, or the app warns.
var SNOW_CONFIG = {
  // 12/4/26: moved to a new Apps Script project; Google swallowed calls to the old one (design 2026-12-04).
  SNOW_URL: 'https://script.google.com/macros/s/AKfycbz6o0ZynbDoaKom5sgbWwOdhqW4nbfIxdO1yj2Np_x5YxHavk5J8Pt7AFrNi3qScQ0D5g/exec',
  INV_URL: 'https://script.google.com/macros/s/AKfycbyudFaJ0dsSYMo_uO8KF5WTvJrB-l3eppbTHenmbcPRO19qhcVg8_YJR5boDIsCU1QC/exec',
  // stormcontrols-1 (11/27/26): the storm controls and Hand off now are the dispatcher's (auth.js DISPATCH), and an alert send
  // that reaches nobody writes nothing. A changed shape on the server, so the label moves.
  // noattach-1 (11/28/26): a Bobcat line needs no attachment (the Site card sends none). A changed shape, so the label moved.
  // btpanel-1 (11/28/26): For BT's posted mark (`btPosted`, `btposts` on the poll) and a site's `bt_job`. A new action, so the label moves.
  // trello-1 (12/1/26): route sheets to Trello (`trelloPreview`, `sendTrello`, the poll's `trello` rows). New actions, so the label moves.
  // titancopy-1 (12/3/26): every saved route-sheet PDF is copied to the office's SharePoint; an admin's poll carries `titan`, the copy's state (lib/titanline.js).
  // training-1 (12/9/26): crew training: the bank, the day and season record, the training screens' server calls (lib/training*.js).
  // hubkeys-1 (12/4/26): hub keys: makeHubKey / cancelHubKey / getHubKeys (Matt only) and a read-only hub_key sign-in.
  // bthours-1 (12/8/26): crew hours from BuilderTrend: `saveBtHours` (the laptop's read), `getWeekHours` (admins), a card's BT names. New actions, so the label moves.
  // classtools-1 (12/12/26): training class tools: Here filed per day, the admin's getTraining carries the day and season sheet rows and the Trello rows,
  // the training records to Trello. A changed shape, so the label moves.
  // pastfill-1 (12/15/26): typed passes and quarter bags.
  // materials-1 (12/17/26): the season material counter: getMaterials (admins) and a person's bags / buckets on Stats.
  // classmode-1 (12/17/26): training class mode: getClass and the trainer's class actions.
  // overtime-1 (12/19/26): the H2B overtime email: getWeekHours carries `overtime` for Matt only, and setOtSettings (owner).
  // remind-1 (12/21/26): the crew reminder: a Left may carry `left_at`, and saveAmounts saves only bags and buckets.
  // heatoff-1 (12/23/26): heat off: site records and the poll carry which sites have no heat, and Log rows may carry `heat`.
  EXPECTED_BACKEND: 'heatoff-1',
};
