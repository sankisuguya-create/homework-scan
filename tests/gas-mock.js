/* 読み込み係（gas/Loader.gs）を、Google なしで動かす。網・一時保存・プロパティ・シートは何回呼んでも残り、GAS の中の変数は呼ぶたびに消える */
const fs = require("fs"), path = require("path"), vm = require("vm"), zlib = require("zlib"), crypto = require("crypto"), assert = require("assert");
const ROOT = path.join(__dirname, ".."), read = p => fs.readFileSync(path.join(ROOT, p), "utf8"), NAMES = ["server.js", "Index.html"];
const sha = t => crypto.createHash("sha256").update(t).digest("hex");
const REAL = Object.fromEntries(NAMES.map(n => [n, read("dist/auto/" + n)]));
const make = (ver, at, text) => ({ rel: { ver, at, files: Object.fromEntries(NAMES.map(n => [n, sha(text[n])])) }, text });
const bytes = b => [...b].map(x => x > 127 ? x - 256 : x), buf = a => typeof a === "string" ? Buffer.from(a, "utf8") : Buffer.from(a.map(x => x & 255));
const blob = b => ({ getBytes: () => bytes(b), getDataAsString: () => b.toString("utf8"), b });

/* n＝往復の数え役（tests/speed.test.js）。sheet＝シートへの往復、cells＝読んだマスの数 */
function sheetOf(name, n) {
  const hit = (k, c) => { n[k] = (n[k] || 0) + 1; if (c) n.cells = (n.cells || 0) + c; };
  const s = { v: [], getName: () => name, getLastRow: () => { hit("sheet"); let n = s.v.length; while (n && s.v[n - 1].every(x => x === "" || x == null)) n--; return n; }, getMaxRows: () => 1000, getMaxColumns: () => 26, setFrozenRows() {}, insertColumnsAfter() {},
    getRange: (r, c, n = 1, w = 1) => { assert.ok(r >= 1 && n >= 1 && w >= 1, name + " の範囲が読めない"); const g = {
      getValues: () => (hit("sheet", n * w), 0) || Array.from({ length: n }, (_, i) => Array.from({ length: w }, (_, j) => (s.v[r - 1 + i] || [])[c - 1 + j] ?? "")),
      setValues: a => { hit("sheet"); assert.strictEqual(a.length, n); a.forEach((row, i) => { assert.strictEqual(row.length, w); while (s.v.length < r + i) s.v.push([]); row.forEach((x, j) => { s.v[r - 1 + i][c - 1 + j] = x; }); }); return g; },
      clearContent: () => g.setValues(Array.from({ length: n }, () => Array(w).fill(""))), setNumberFormat: () => g, setFontWeight: () => g }; return g; } };
  return s;
}
function world(...sets) {
  const w = { main: sets[sets.length - 1], sets: Object.fromEntries(sets.map(s => [s.rel.ver, s])), cache: {}, props: {}, sheets: {}, n: {}, got: [], reads: 0, down: {}, email: "tanaka@edu.nishi.or.jp" };
  const reply = (code, t = "") => ({ getResponseCode: () => code, getContentText: () => t });
  const net = url => {
    w.got.push(url);
    if (url === "https://raw.githubusercontent.com/sankisuguya-create/homework-scan/main/release.json") { if (w.down.raw) throw new Error("止まっている"); return reply(200, typeof w.main === "string" ? w.main : JSON.stringify(w.main.rel)); }
    const m = /^https:\/\/cdn\.jsdelivr\.net\/gh\/sankisuguya-create\/homework-scan@([0-9a-f]{40})\/dist\/auto\/([\w.]+)$/.exec(url); assert.ok(m, url);
    return w.down.cdn ? reply(503) : w.sets[m[1]] ? reply(200, w.sets[m[1]].text[m[2]]) : reply(404);
  };
  const put = (o, k, v, max) => { assert.ok(Buffer.byteLength(String(v)) <= max, k + " が大きすぎる"); o[k] = String(v); }, cache = w.cache;
  const out = s => ({ s, icon: "", getContent: () => s, setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; }, setFaviconUrl(u) { this.icon = u; return this; } });
  const book = { getUrl: () => "https://docs.test/", getSheetByName: n => { w.n.sheet = (w.n.sheet || 0) + 1; return w.sheets[n] || null; }, insertSheet: n => (w.sheets[n] = sheetOf(n, w.n)), getSheets: () => Object.values(w.sheets), deleteSheet() {} };
  w.call = (f, ...a) => {
    const ctx = vm.createContext({
      console: { log: s => { w.log = (w.log || "") + s + "\n"; }, error: () => {} },
      UrlFetchApp: { fetch: (u, o) => { assert.deepStrictEqual(Object.keys(o), ["muteHttpExceptions"]); return net(u); }, fetchAll: l => l.map(o => { assert.deepStrictEqual(Object.keys(o).sort(), ["muteHttpExceptions", "url"]); return net(o.url); }) },
      CacheService: { getScriptCache: () => ({ get: k => { w.reads++; w.n.cache = (w.n.cache || 0) + 1; return w.cache[k] ?? null; }, getAll: l => { w.reads++; w.n.cache = (w.n.cache || 0) + 1; return Object.fromEntries(l.filter(k => k in w.cache).map(k => [k, w.cache[k]])); }, put: (k, v) => { w.n.cache = (w.n.cache || 0) + 1; put(w.cache, k, v, 1e5); }, putAll: o => { w.n.cache = (w.n.cache || 0) + 1; Object.keys(o).forEach(k => put(w.cache, k, o[k], 1e5)); }, remove: k => { w.n.cache = (w.n.cache || 0) + 1; delete w.cache[k]; }, removeAll: l => { w.n.cache = (w.n.cache || 0) + 1; l.forEach(k => { delete w.cache[k]; }); } }) },
      PropertiesService: { getScriptProperties: () => { w.propReads = (w.propReads || 0) + 1; return { getProperty: k => w.props[k] ?? null, getProperties: () => ({ ...w.props }), setProperty: (k, v) => put(w.props, k, v, 9216), setProperties: o => Object.keys(o).forEach(k => put(w.props, k, o[k], 9216)), deleteProperty: k => { delete w.props[k]; } }; } },
      LockService: { getScriptLock: () => ({ tryLock: () => !w.busy, waitLock() {}, releaseLock() {} }) },
      ScriptApp: { getService: () => ({ getUrl: () => "https://hw.test/exec" }) }, SpreadsheetApp: { getActive: () => book, flush: () => { w.n.flush = (w.n.flush || 0) + 1; } },
      Session: { getActiveUser: () => ({ getEmail: () => w.email }) },
      HtmlService: { createHtmlOutput: out, XFrameOptionsMode: {} },
      Utilities: { DigestAlgorithm: {}, Charset: {}, computeDigest: (_, t) => bytes(crypto.createHash("sha256").update(t, "utf8").digest()), newBlob: d => blob(buf(d)), gzip: b => blob(zlib.gzipSync(b.b)), ungzip: b => blob(zlib.gunzipSync(b.b)), base64Encode: a => buf(a).toString("base64"), base64Decode: s => bytes(Buffer.from(s, "base64")) },
    });
    if (w.left) vm.runInContext(w.left, ctx);
    vm.runInContext(read("gas/Loader.gs"), ctx);
    const r = ctx[f](...a); return r === undefined || (r && r.getContent) ? r : JSON.parse(JSON.stringify(r));
  };
  w.open = (e) => w.call("doGet", e).getContent();
  w.later = () => { delete w.cache["hw:rel"]; };
  w.wipe = () => { w.cache = {}; };
  return w;
}
module.exports = { world, make, REAL, NAMES, sha, ROOT, read };
