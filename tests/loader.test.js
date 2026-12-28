// 読み込み係（Apps Script に貼る gas/Loader.gs）の試験：node --test tests/loader.test.js（先に python3 build.py）
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
const { world, make, REAL, NAMES, sha, ROOT, read } = require("./gas-mock.js"), A = "a".repeat(40), B = "b".repeat(40);
const small = tag => ({ "server.js": `function hwOpen_(){ return HtmlService.createHtmlOutput(HW_NOW.text["Index.html"]); } function hwTables_(){} function apiWho(x){ return "${tag}" + (x || ""); } function secret_(){ return 1; }`, "Index.html": "宿題 " + tag });
const one = () => make(A, "2026-12-27T01:00:00Z", small("1")), two = () => make(B, "2026-12-27T02:00:00Z", small("2")), real = () => world(make(A, "2026-12-27T01:00:00Z", REAL));

test("本物の配る物で、開いて、読んで、書ける", () => {
  const w = real(); w.call("hwCheck"); assert.match(w.log, /動きます.*自動/); assert.ok(w.sheets["名簿"] && w.sheets["座席"] && w.sheets["記録"]);
  const o = w.call("doGet", { parameter: { view: "teacher" } }), s = o.getContent(); assert.match(s, /<title>宿題チェック/);
  assert.deepEqual(JSON.parse(/var BOOT = (.*);/.exec(s)[1]), { view: "teacher", role: "staff", v: 8, rel: A, url: "https://hw.test/exec", old: false }); assert.ok(!s.includes("<?!="));
  assert.equal(o.icon, `https://cdn.jsdelivr.net/gh/sankisuguya-create/homework-scan@${A}/icon.png`); assert.ok(fs.existsSync(path.join(ROOT, "icon.png")));
  w.sheets["名簿"].v.push(["90000001@kyoiku.edu.nishi.or.jp", 3, 1, 1, "あお はると"]); w.wipe();
  assert.equal(w.call("hwCall", A, "apiSetup", [1]).roster[0].name, "あお はると");
  assert.deepEqual(w.call("hwCall", A, "apiSaveSeats", [[[1, 40, 100]]]).seats, [[1, 40, 100]]); assert.deepEqual(w.sheets["座席"].v[1], ["1", "40", "100"]);
  assert.ok(Object.entries(w.props).reduce((n, [k, v]) => n + k.length + v.length, 0) < 450000);
});
test("だれが呼べるかは、読み込み係を通しても変わらない", () => {
  const w = real(), kid = "90000001@kyoiku.edu.nishi.or.jp"; w.call("hwCheck"); w.sheets["名簿"].v.push([kid, 3, 1, 1, "あお はると"]); w.wipe();
  w.email = kid; assert.match(w.open(), /このアカウントでは開けません/); for (const n of ["apiToday", "apiSetup", "apiSeats"]) assert.throws(() => w.call("hwCall", A, n, []), /開けません/, n);
  w.sheets["係"].v.push([kid, "2099-03-31", ""]); w.wipe(); assert.match(w.open({ parameter: { view: "teacher" } }), /"view":"helper","role":"helper"/);
  assert.equal(w.call("hwCall", A, "apiToday", []).v, 8); for (const n of ["apiSetup", "apiSeats", "apiSaveSettings", "apiStats"]) assert.throws(() => w.call("hwCall", A, n, []), /先生/, n);
  w.email = ""; assert.match(w.open(), /確かめられません/); assert.throws(() => w.call("hwCall", A, "apiToday", []), /no-email/);
});
test("画面からの呼び出しは、いつもは一時保存を1回読むだけ", () => {
  const w = real(); w.open(); w.got.length = 0; w.reads = w.propReads = 0;
  const s = w.sets[A].text["server.js"]; assert.ok(s.length > 50000); w.call("hwCall", A, "apiSetup", []); const whole = w.reads;
  const n = world(one()); n.open(); n.got.length = 0; n.reads = n.propReads = 0; assert.equal(n.call("hwCall", A, "apiWho", ["!"]), "1!");
  assert.deepEqual([n.reads, n.propReads, n.got.length, w.propReads, w.got.length], [1, 0, 0, 0, 0]); assert.ok(whole >= 1); assert.match(w.cache[`hw:${A}:server.js:0`], /^1\|/);
});
test("新しい版が出たら替わる。開いたままの画面は、その画面の版で動く", () => {
  const w = world(one()); assert.equal(w.open(), "宿題 1"); w.sets[B] = w.main = two(); assert.equal(w.open(), "宿題 1"); w.later(); assert.equal(w.open(), "宿題 2");
  assert.equal(w.call("hwCall", A, "apiWho", []), "1"); w.wipe(); assert.equal(w.call("hwCall", A, "apiWho", []), "1"); assert.equal(w.call("hwCall", B, "apiWho", []), "2");
  for (const v of ["c".repeat(40), "", "main", null]) assert.throws(() => w.call("hwCall", v, "apiWho", []), /新しくなりました/); assert.ok(!w.got.some(u => u.includes("cccc")));
  w.wipe(); w.down = { cdn: 1 }; assert.throws(() => w.call("hwCall", A, "apiWho", []), /新しくなりました/); assert.equal(w.call("hwCall", B, "apiWho", []), "2");
});
test("指紋の合わない物は動かさず、最後に動いた版で開く", () => {
  const w = world(one()); w.open(); const t = two(); t.text = { ...t.text, "server.js": 'function hwOpen_(){ throw new Error("改変") }' };
  w.sets[B] = w.main = t; w.later(); assert.equal(w.open(), "宿題 1"); assert.ok(!Object.keys(w.cache).some(k => k.includes(B + ":")));
  const n = world(t); assert.match(n.open(), /指紋が合わない/); assert.ok(!n.props.HW_COPY);
});
test("GitHub・jsDelivr が止まっても、最後に動いた版で開く", () => {
  const w = world(one()); w.open(); w.wipe(); w.down = { raw: 1, cdn: 1 }; assert.equal(w.open(), "宿題 1"); w.wipe(); assert.equal(w.call("hwCall", A, "apiWho", []), "1");
  w.wipe(); w.props["copy:server.js:0"] = "こわれた"; assert.match(w.open(), /開けません/); const n = world(one()); n.down = { raw: 1 }; assert.match(n.open(), /GitHub に届きません/);
});
test("古い一覧・壊れた一覧が返っても、版は戻らない", () => {
  const w = world(one(), two()); w.open(); w.main = w.sets[A]; w.later(); assert.equal(w.open(), "宿題 2");
  for (const bad of ["", "{}", '{"ver":"main"}', JSON.stringify({ ...one().rel, files: { "server.js": "x" } })]) { w.main = bad; w.later(); assert.equal(w.open(), "宿題 2"); }
});
test("固定：HW_PIN の版で止まり、消すと自動に戻る", () => {
  const w = world(one()); w.open(); w.sets[B] = w.main = two(); w.later(); w.open(); w.props.HW_PIN = A; assert.equal(w.open(), "宿題 1"); w.call("hwCheck"); assert.match(w.log, /固定中/); assert.ok(w.log.includes(B));
  delete w.props.HW_PIN; w.later(); assert.equal(w.open(), "宿題 2"); w.props.HW_PIN = "main"; assert.match(w.open(), /HW_PIN/);
});
test("画面から呼べるのは api で始まる関数だけ", () => { const w = world(one()); w.open(); for (const n of ["secret_", "eval", "hwCheck", "hwTables_", "apiNone", "constructor", "doGet"]) assert.throws(() => w.call("hwCall", A, n, []), /ありません/, n); });
test("前の形のファイルが残っていれば、hwCheck が消すように言う", () => { const w = world(one()); w.left = "var API_VER = 7;"; assert.throws(() => w.call("hwCheck"), /消してから/); });
test("戻せる版は20まで。1件9KBに収まる", () => { const l = Array.from({ length: 25 }, (_, i) => make(i.toString(16).padStart(40, "0"), `2026-12-27T01:${10 + i}:00Z`, small(String(i)))), w = world(l[0]); l.forEach(s => { w.sets[s.rel.ver] = w.main = s; w.later(); w.open(); }); assert.equal(JSON.parse(w.props.HW_LIST).length, 20); });
test("release.json の指紋は、配る物の中身と一致する。許可の一覧に、使う物がそろっている", () => {
  const out = path.join(os.tmpdir(), "hw-release-" + process.pid + ".json"); try { execFileSync("node", [path.join(ROOT, "scripts/release.js"), A, out]); const r = JSON.parse(fs.readFileSync(out, "utf8")); assert.equal(r.ver, A); for (const n of NAMES) assert.equal(r.files[n], sha(REAL[n])); } finally { fs.rmSync(out, { force: true }); }
  const m = JSON.parse(read("gas/appsscript.json")), code = REAL["server.js"] + read("gas/Loader.gs"); assert.equal(m.webapp.executeAs, "USER_DEPLOYING"); assert.equal(m.webapp.access, "DOMAIN");
  assert.deepEqual(m.oauthScopes.map(s => s.split("/").pop()).sort(), ["script.external_request", "spreadsheets", "userinfo.email"]); assert.ok(!/DriveApp|GmailApp|MailApp|CalendarApp|DocumentApp|ScriptApp\.(newTrigger|getOAuthToken)/.test(code)); // 使う物を増やす時は、許可も足して貼り直しになる
});
