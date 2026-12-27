/**
 * Birch Family Cloud Backend — Reusable Google Apps Script Web App
 *
 * One single deployment powers ANY app in birch-family-project with:
 *  1. Namespaced cross-device JSON storage (`app` + `key`, automatic chunking for large
 *     documents, and atomic lock-protected `kv-patch` merges so multiple devices can
 *     edit simultaneously without overwriting each other).
 *  2. Server-side Gemini API proxy (`gemini-generate` & `gemini-tts`) using a single
 *     GEMINI_API_KEY stored privately in Apps Script PropertiesService—no browser ever
 *     needs to paste a key and no secret is ever committed to GitHub.
 *  3. Optional FAMILY_PASSCODE protection stored privately in Script Properties.
 *
 * One-time setup in Apps Script Editor -> Project Settings -> Script Properties:
 *   - GEMINI_API_KEY   : your Google AI Studio / Gemini API key
 *   - FAMILY_PASSCODE  : (recommended!) short family passcode e.g. "birch2026"
 */

var INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
var CHUNK_SIZE = 7500; // Safely below PropertiesService's 9 KB per-value limit
var DEFAULT_MODEL_FALLBACKS = [
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
];
var DEFAULT_TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getProps() {
  return PropertiesService.getScriptProperties();
}

function getServerConfig() {
  var props = getProps();
  return {
    apiKey: String(props.getProperty('GEMINI_API_KEY') || '').trim(),
    passcode: String(props.getProperty('FAMILY_PASSCODE') || '').trim(),
  };
}

function verifyPasscode(supplied, cfg) {
  if (!cfg.passcode) return true;
  return String(supplied || '').trim() === cfg.passcode;
}

function sanitizePart(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
}

function propPrefix(app, key) {
  var a = sanitizePart(app);
  var k = sanitizePart(key || 'default');
  if (!a || !k) return null;
  return 'APP:' + a + ':' + k;
}

function readChunkedDoc(props, prefix) {
  var metaRaw = props.getProperty(prefix + ':META');
  if (!metaRaw) return { exists: false, value: null, rev: 0, updatedAt: 0 };
  try {
    var meta = JSON.parse(metaRaw);
    var chunks = Number(meta.chunks || 0);
    var text = '';
    for (var i = 0; i < chunks; i += 1) {
      text += props.getProperty(prefix + ':C' + i) || '';
    }
    return {
      exists: true,
      value: text ? JSON.parse(text) : null,
      rev: Number(meta.rev || 0),
      updatedAt: Number(meta.updatedAt || 0),
    };
  } catch (e) {
    return { exists: false, value: null, rev: 0, updatedAt: 0 };
  }
}

function writeChunkedDoc(props, prefix, value) {
  var prev = readChunkedDoc(props, prefix);
  var prevMetaRaw = props.getProperty(prefix + ':META');
  var prevChunks = 0;
  try {
    if (prevMetaRaw) prevChunks = Number(JSON.parse(prevMetaRaw).chunks || 0);
  } catch (e) { /* ignore */ }

  var json = JSON.stringify(value);
  var nextChunks = Math.max(1, Math.ceil(json.length / CHUNK_SIZE));
  var nextRev = prev.rev + 1;
  var now = Date.now();
  var batch = {};
  batch[prefix + ':META'] = JSON.stringify({ chunks: nextChunks, rev: nextRev, updatedAt: now });
  for (var i = 0; i < nextChunks; i += 1) {
    batch[prefix + ':C' + i] = json.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
  }
  props.setProperties(batch);

  // Clean up any leftover chunks if the document shrank
  for (var j = nextChunks; j < prevChunks; j += 1) {
    props.deleteProperty(prefix + ':C' + j);
  }
  return { value: value, rev: nextRev, updatedAt: now };
}

function deleteChunkedDoc(props, prefix) {
  var metaRaw = props.getProperty(prefix + ':META');
  var chunks = 0;
  try {
    if (metaRaw) chunks = Number(JSON.parse(metaRaw).chunks || 0);
  } catch (e) { /* ignore */ }
  props.deleteProperty(prefix + ':META');
  for (var i = 0; i < chunks; i += 1) {
    props.deleteProperty(prefix + ':C' + i);
  }
}

/** Applies dot-path sets and deletes onto an object safely (for concurrent multi-device updates). */
function applyPathOps(doc, ops) {
  var root = (doc && typeof doc === 'object' && !Array.isArray(doc)) ? doc : {};
  for (var i = 0; i < ops.length; i += 1) {
    var op = ops[i];
    if (!op || !Array.isArray(op.path) || !op.path.length) continue;
    var cur = root;
    for (var p = 0; p < op.path.length - 1; p += 1) {
      var seg = String(op.path[p]);
      if (seg === '__proto__' || seg === 'constructor' || seg === 'prototype') { cur = null; break; }
      if (!cur[seg] || typeof cur[seg] !== 'object' || Array.isArray(cur[seg])) {
        cur[seg] = {};
      }
      cur = cur[seg];
    }
    if (!cur) continue;
    var leaf = String(op.path[op.path.length - 1]);
    if (leaf === '__proto__' || leaf === 'constructor' || leaf === 'prototype') continue;
    if (op.op === 'delete') {
      delete cur[leaf];
    } else if (op.op === 'array-upsert') {
      if (!Array.isArray(cur[leaf])) cur[leaf] = [];
      var item = op.value;
      var idKey = String(op.idKey || 'id');
      var idx = -1;
      for (var k = 0; k < cur[leaf].length; k += 1) {
        if (cur[leaf][k] && cur[leaf][k][idKey] === item[idKey]) { idx = k; break; }
      }
      if (idx >= 0) cur[leaf][idx] = item;
      else cur[leaf].push(item);
    } else if (op.op === 'array-remove') {
      if (Array.isArray(cur[leaf])) {
        var rmKey = String(op.idKey || 'id');
        cur[leaf] = cur[leaf].filter(function (x) { return !x || x[rmKey] !== op.idValue; });
      }
    } else {
      cur[leaf] = op.value;
    }
  }
  return root;
}

function doGet(e) {
  var cfg = getServerConfig();
  var params = (e && e.parameter) || {};
  var action = String(params.action || 'status');

  if (action === 'status') {
    return jsonResponse({
      ok: true,
      service: 'birch-family-cloud',
      version: 1,
      hasGeminiKey: Boolean(cfg.apiKey),
      requiresPasscode: Boolean(cfg.passcode),
    });
  }

  if (!verifyPasscode(params.passcode, cfg)) {
    return jsonResponse({ ok: false, error: 'Family passcode required.', authRequired: true });
  }

  if (action === 'kv-get') {
    var prefix = propPrefix(params.app, params.key);
    if (!prefix) return jsonResponse({ ok: false, error: 'Invalid app or key.' });
    var doc = readChunkedDoc(getProps(), prefix);
    return jsonResponse({
      ok: true,
      exists: doc.exists,
      value: doc.value,
      rev: doc.rev,
      updatedAt: doc.updatedAt,
      hasGeminiKey: Boolean(cfg.apiKey),
      requiresPasscode: Boolean(cfg.passcode),
    });
  }

  return jsonResponse({ ok: false, error: 'Unknown GET action.' });
}

function doPost(e) {
  var cfg = getServerConfig();
  var req;
  try {
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    req = JSON.parse(rawBody);
  } catch (err) {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body.' });
  }

  var action = String((req && req.action) || '');
  if (action === 'status') {
    return jsonResponse({
      ok: true,
      service: 'birch-family-cloud',
      version: 1,
      hasGeminiKey: Boolean(cfg.apiKey),
      requiresPasscode: Boolean(cfg.passcode),
    });
  }

  if (!verifyPasscode(req && req.passcode, cfg)) {
    return jsonResponse({ ok: false, error: 'Incorrect or missing family passcode.', authRequired: true });
  }

  if (action === 'kv-get') {
    var getPrefix = propPrefix(req.app, req.key);
    if (!getPrefix) return jsonResponse({ ok: false, error: 'Invalid app or key.' });
    var doc = readChunkedDoc(getProps(), getPrefix);
    return jsonResponse({
      ok: true,
      exists: doc.exists,
      value: doc.value,
      rev: doc.rev,
      updatedAt: doc.updatedAt,
      hasGeminiKey: Boolean(cfg.apiKey),
      requiresPasscode: Boolean(cfg.passcode),
    });
  }

  if (action === 'kv-set' || action === 'kv-patch' || action === 'kv-delete') {
    return handleKvWrite(action, req);
  }

  if (action === 'gemini-generate') {
    return handleGeminiGenerate(req, cfg);
  }

  if (action === 'gemini-tts') {
    return handleGeminiTts(req, cfg);
  }

  if (action === 'gemini-test') {
    return handleGeminiTest(req, cfg);
  }

  return jsonResponse({ ok: false, error: 'Unknown action: ' + action });
}

function handleKvWrite(action, req) {
  var prefix = propPrefix(req.app, req.key);
  if (!prefix) return jsonResponse({ ok: false, error: 'Invalid app or key.' });

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return jsonResponse({ ok: false, error: 'Cloud storage busy, please retry.' });
  }
  try {
    var props = getProps();
    if (action === 'kv-delete') {
      deleteChunkedDoc(props, prefix);
      return jsonResponse({ ok: true, deleted: true });
    }
    if (action === 'kv-set') {
      var saved = writeChunkedDoc(props, prefix, req.value);
      return jsonResponse({ ok: true, value: saved.value, rev: saved.rev, updatedAt: saved.updatedAt });
    }
    // kv-patch: atomic partial update preserving other devices' concurrent fields
    var existing = readChunkedDoc(props, prefix);
    var base = existing.exists && existing.value ? existing.value : (req.defaultValue || {});
    var ops = Array.isArray(req.ops) ? req.ops : [];
    var merged = applyPathOps(base, ops);
    var patched = writeChunkedDoc(props, prefix, merged);
    return jsonResponse({ ok: true, value: patched.value, rev: patched.rev, updatedAt: patched.updatedAt });
  } finally {
    lock.releaseLock();
  }
}

function parseInteractionsText(j) {
  if (!j || typeof j !== 'object') return '';
  var steps = Array.isArray(j.steps) ? j.steps : [];
  var texts = [];
  for (var i = 0; i < steps.length; i += 1) {
    if (steps[i] && steps[i].type === 'model_output' && Array.isArray(steps[i].content)) {
      for (var k = 0; k < steps[i].content.length; k += 1) {
        var c = steps[i].content[k];
        if (c && c.type === 'text' && typeof c.text === 'string') texts.push(c.text);
      }
    }
  }
  if (texts.length) return texts.join('\n').trim();
  var outputs = Array.isArray(j.outputs) ? j.outputs : [];
  for (var m = 0; m < outputs.length; m += 1) {
    if (outputs[m] && typeof outputs[m].text === 'string') texts.push(outputs[m].text);
  }
  return texts.join('\n').trim();
}

function parseInteractionsAudioBase64(j) {
  if (!j || typeof j !== 'object') return null;
  var steps = Array.isArray(j.steps) ? j.steps : [];
  var found = null;
  for (var i = 0; i < steps.length; i += 1) {
    if (steps[i] && steps[i].type === 'model_output' && Array.isArray(steps[i].content)) {
      for (var k = 0; k < steps[i].content.length; k += 1) {
        var c = steps[i].content[k];
        if (c && c.type === 'audio' && typeof c.data === 'string') found = c.data;
      }
    }
  }
  return found;
}

function extractErr(bodyText, status) {
  var msg = 'HTTP ' + status;
  try {
    var parsed = JSON.parse(bodyText);
    var obj = Array.isArray(parsed) ? parsed[0] : parsed;
    if (obj && obj.error && obj.error.message) msg = obj.error.message;
    else if (obj && obj.message) msg = obj.message;
  } catch (e) { /* ignore */ }
  return msg;
}

function handleGeminiGenerate(req, cfg) {
  if (!cfg.apiKey) {
    return jsonResponse({ ok: false, error: 'GEMINI_API_KEY is not set in Apps Script Script Properties yet.' });
  }
  var preferred = String(req.model || 'gemini-4-carbon');
  var fallbacks = Array.isArray(req.fallbacks) && req.fallbacks.length ? req.fallbacks : DEFAULT_MODEL_FALLBACKS;
  var tries = [preferred].concat(fallbacks.filter(function (m) { return m !== preferred; }));
  var attempts = [];

  for (var i = 0; i < tries.length; i += 1) {
    var model = tries[i];
    try {
      var bodyPayload = {
        model: model,
        input: req.input !== undefined ? req.input : String(req.userPrompt || ''),
      };
      if (req.systemInstruction) bodyPayload.system_instruction = String(req.systemInstruction);
      if (req.schema) {
        bodyPayload.response_format = {
          type: 'text',
          mime_type: 'application/json',
          schema: req.schema,
        };
      }
      var res = UrlFetchApp.fetch(INTERACTIONS_URL, {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-goog-api-key': cfg.apiKey },
        payload: JSON.stringify(bodyPayload),
        muteHttpExceptions: true,
      });
      var code = res.getResponseCode();
      var body = res.getContentText();
      if (code < 200 || code >= 300) {
        attempts.push(model + ': ' + extractErr(body, code));
        if ((code === 429 || code === 503 || code === 404) && i < tries.length - 1) continue;
        return jsonResponse({ ok: false, error: attempts.join(' -> ') });
      }
      var text = parseInteractionsText(JSON.parse(body));
      return jsonResponse({ ok: true, text: text, model: model });
    } catch (e) {
      attempts.push(model + ': ' + String(e));
    }
  }
  return jsonResponse({ ok: false, error: attempts.join(' -> ') || 'Gemini request failed.' });
}

function handleGeminiTts(req, cfg) {
  if (!cfg.apiKey) {
    return jsonResponse({ ok: false, error: 'GEMINI_API_KEY is not set in Apps Script Script Properties yet.' });
  }
  var text = String(req.text || '').trim();
  if (!text) return jsonResponse({ ok: false, error: 'Missing TTS text.' });
  var voice = String(req.voice || 'laomedeia');
  var style = String(req.style || '').trim();
  var lastErr = 'TTS failed';

  for (var i = 0; i < DEFAULT_TTS_MODELS.length; i += 1) {
    var model = DEFAULT_TTS_MODELS[i];
    try {
      var contentItem = { type: 'text', text: text };
      if (style) contentItem.annotations = [{ type: 'speech_metadata', style: style }];
      var res = UrlFetchApp.fetch(INTERACTIONS_URL, {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-goog-api-key': cfg.apiKey },
        payload: JSON.stringify({
          model: model,
          input: [{ type: 'user_input', content: [contentItem] }],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ voice: voice }] },
        }),
        muteHttpExceptions: true,
      });
      var code = res.getResponseCode();
      var body = res.getContentText();
      if (code < 200 || code >= 300) {
        lastErr = model + ': ' + extractErr(body, code);
        if ((code === 429 || code === 503) && i < DEFAULT_TTS_MODELS.length - 1) continue;
        return jsonResponse({ ok: false, error: lastErr });
      }
      var b64 = parseInteractionsAudioBase64(JSON.parse(body));
      if (b64) return jsonResponse({ ok: true, audioBase64: b64, model: model });
      lastErr = model + ': no audio returned';
    } catch (e) {
      lastErr = model + ': ' + String(e);
    }
  }
  return jsonResponse({ ok: false, error: lastErr });
}

function handleGeminiTest(req, cfg) {
  return handleGeminiGenerate({
    model: String(req.model || 'gemini-4-carbon'),
    systemInstruction: 'Return JSON only.',
    userPrompt: 'Say a cheerful 6-word welcome for the Birch Family Hub.',
    schema: { type: 'object', properties: { reply: { type: 'string' } }, required: ['reply'] },
  }, cfg);
}
