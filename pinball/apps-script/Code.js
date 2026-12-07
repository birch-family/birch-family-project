// Birch Family Arcade: shared leaderboard (Google Apps Script web app).
//
// A small JSON endpoint in front of one Google Sheet. The game pages on GitHub Pages call it with
// fetch(); every request must carry the family passcode. Nothing private lives in the repo:
//   Script Properties  SHEET_ID         id of the leaderboard spreadsheet (setup() creates it)
//                      FAMILY_PASSCODE  the passcode family members type in once per device
//
// GET  ?action=ping&passcode=…                         → { ok }
// GET  ?action=top&game=pinball&passcode=…             → { ok, boards: { cyber: [{ id, name, score, date }], … } }
// POST { action: 'submit', passcode, game, entries: [{ id, board, name, score, date, stats }] }
//                                                       → { ok, accepted, boards }
// (POST bodies are sent as text/plain so the browser skips the CORS preflight Apps Script can't answer.)

var GAMES = { pinball: ['cyber', 'pirate', 'lodge'] };
var TOP_N = 10;
var SHEET_NAME = 'Scores';
var HEADERS = ['timestamp', 'game', 'board', 'name', 'score', 'entryId', 'stats'];
var MAX_SCORE = 5e9;
var MAX_BATCH = 20;
var CACHE_SECONDS = 60;

function doGet(e) {
  return respond_(handle_((e && e.parameter) || {}, 'GET'));
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return respond_({ ok: false, error: 'bad-json' });
  }
  return respond_(handle_(body, 'POST'));
}

function handle_(req, method) {
  var props = PropertiesService.getScriptProperties();
  var pass = props.getProperty('FAMILY_PASSCODE');
  if (!pass || !props.getProperty('SHEET_ID')) return { ok: false, error: 'not-configured' };
  var cache = CacheService.getScriptCache();
  // slow down passcode guessing: after 25 wrong tries in 10 minutes, refuse everyone for a while
  var fails = Number(cache.get('fails') || 0);
  if (fails >= 25) return { ok: false, error: 'locked' };
  if (!safeEqual_(String(req.passcode || ''), pass)) {
    cache.put('fails', String(fails + 1), 600);
    return { ok: false, error: 'bad-passcode' };
  }
  var action = String(req.action || 'top');
  var game = String(req.game || 'pinball');
  if (action === 'ping') return { ok: true };
  if (!GAMES[game]) return { ok: false, error: 'bad-game' };
  if (action === 'top') return { ok: true, boards: top_(game) };
  if (action === 'submit' && method === 'POST') return submit_(game, req.entries);
  return { ok: false, error: 'bad-action' };
}

/** Validate one submitted entry; returns a clean copy or null. */
function cleanEntry_(game, e) {
  if (!e || typeof e !== 'object') return null;
  var board = String(e.board || '');
  if (GAMES[game].indexOf(board) < 0) return null;
  var name = String(e.name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  if (!name) return null;
  var score = Math.floor(Number(e.score));
  if (!isFinite(score) || score <= 0 || score > MAX_SCORE) return null;
  var id = String(e.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  if (id.length < 8) return null;
  var date = Number(e.date);
  if (!isFinite(date) || date <= 0) date = Date.now();
  var stats = '';
  if (e.stats && typeof e.stats === 'object') stats = JSON.stringify(e.stats).slice(0, 400);
  return { board: board, name: name, score: score, id: id, date: date, stats: stats };
}

function submit_(game, entries) {
  if (!Array.isArray(entries) || !entries.length) return { ok: false, error: 'no-entries' };
  entries = entries.slice(0, MAX_BATCH);
  var cache = CacheService.getScriptCache();
  var recent = Number(cache.get('submits') || 0);
  if (recent > 60) return { ok: false, error: 'busy' };
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sheet = sheet_();
    var last = sheet.getLastRow();
    // ids already on the sheet (a retried offline upload must not add the same score twice)
    var seen = {};
    if (last > 1) {
      var from = Math.max(2, last - 999);
      var ids = sheet.getRange(from, 6, last - from + 1, 1).getValues();
      for (var i = 0; i < ids.length; i += 1) seen[ids[i][0]] = true;
    }
    var accepted = 0;
    var rows = [];
    for (var k = 0; k < entries.length; k += 1) {
      var c = cleanEntry_(game, entries[k]);
      if (!c || seen[c.id]) continue;
      seen[c.id] = true;
      rows.push([new Date(c.date), game, c.board, c.name, c.score, c.id, c.stats]);
      accepted += 1;
    }
    if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);
    cache.put('submits', String(recent + rows.length), 600);
    cache.remove('top:' + game);
    return { ok: true, accepted: accepted, boards: top_(game) };
  } finally {
    lock.releaseLock();
  }
}

function top_(game) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('top:' + game);
  if (hit) return JSON.parse(hit);
  var boards = {};
  GAMES[game].forEach(function (b) { boards[b] = []; });
  var sheet = sheet_();
  var last = sheet.getLastRow();
  if (last > 1) {
    var rows = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
    for (var i = 0; i < rows.length; i += 1) {
      var r = rows[i];
      if (r[1] !== game || !boards[r[2]]) continue;
      var t = r[0] instanceof Date ? r[0].getTime() : Number(new Date(r[0]));
      boards[r[2]].push({ id: String(r[5]), name: String(r[3]), score: Number(r[4]), date: t });
    }
  }
  Object.keys(boards).forEach(function (b) {
    boards[b].sort(function (x, y) { return y.score - x.score || x.date - y.date; });
    boards[b] = boards[b].slice(0, TOP_N);
  });
  cache.put('top:' + game, JSON.stringify(boards), CACHE_SECONDS);
  return boards;
}

function sheet_() {
  var ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
  }
  return sh;
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function respond_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Run once from the Apps Script editor: creates the leaderboard spreadsheet (in your Drive) and
 * remembers its id. Then add FAMILY_PASSCODE under Project Settings → Script properties.
 */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('Birch Arcade Leaderboard');
  if (!id) props.setProperty('SHEET_ID', ss.getId());
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.getSheets()[0];
    sh.setName(SHEET_NAME);
    sh.clear();
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
  }
  Logger.log('Leaderboard sheet: ' + ss.getUrl());
  if (!props.getProperty('FAMILY_PASSCODE')) {
    Logger.log('Now add a script property FAMILY_PASSCODE (Project Settings → Script properties).');
  }
}
