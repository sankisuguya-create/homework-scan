// 速さの試験：node --test tests/speed.test.js（先に python3 build.py）。秒は学校の実機でしか測れないので、シートとの往復の回数と、読むマスの数を見張る
const test = require("node:test"), assert = require("node:assert/strict");
const { world, make, REAL } = require("./gas-mock.js"), A = "a".repeat(40);
const day = d => new Date(Date.now() + 9 * 36e5 - d * 864e5).toISOString().slice(0, 10), TODAY = day(0);
const row = (d, no, c = "○ 8:12") => [d, String(no), c, "", "", "", "", "", "", "", ""];
/* 35人・約1年分。today＝きょうの行を入れるか */
function school(today = true) {
  const w = world(make(A, "2026-12-27T01:00:00Z", REAL)); w.call("hwCheck");
  for (let i = 1; i <= 35; i++) w.sheets["名簿"].v.push([`${90000000 + i}@kyoiku.edu.nishi.or.jp`, "3", "1", String(i), "あお" + i + " はると"]);
  for (let d = 200; d >= (today ? 0 : 1); d--) { w.sheets["日の品目"].v.push([day(d), "1", "漢字ドリル"]); for (let i = 1; i <= 35; i++) w.sheets["記録"].v.push(row(day(d), i)); }
  w.api = (f, ...a) => { for (const k in w.n) delete w.n[k]; return w.call("hwCall", A, f, a); };
  w.forget = k => Object.keys(w.cache).forEach(x => { if (!x.startsWith("hw:") && (!k || x.startsWith(k))) delete w.cache[x]; });
  return w;
}
let q = 0; const tap = (no, op = "rest", date = TODAY) => ({ id: "t-speed-" + (++q), date, no, slot: 1, op, at: Date.now(), via: "teacher" });
/* 一時保存を捨て、全部を読み直した時の答え */
const fresh = (w, f, ...a) => { const keep = { ...w.cache }; w.forget(); const r = w.api(f, ...a); w.cache = Object.assign(w.cache, keep); return r; };

test("毎日の操作は、記録が何年分たまっても、きょうの行だけを読む", () => {
  const w = school(); w.api("apiToday"); w.api("apiTeacherHome");
  const at = (name, sheet, cells, f, ...a) => { w.api(f, ...a); assert.ok((w.n.sheet || 0) <= sheet && (w.n.cells || 0) <= cells, `${name}: 往復 ${w.n.sheet}・マス ${w.n.cells}`); };
  at("係の15秒ごと", 0, 0, "apiToday"); w.forget("hstate"); at("係の1分ごと", 3, 400, "apiToday");
  at("先生のホーム", 3, 400, "apiTeacherHome"); at("先生の25秒ごと", 3, 400, "apiTeacherDay", "");
  at("係の印", 7, 400, "apiMark", [tap(1), tap(9), tap(20)], Date.now(), {}); at("先生の印", 7, 400, "apiMark", [tap(2)], Date.now(), { onlyDay: true });
  w.forget("hstate"); w.api("apiToday"); assert.ok(w.n.cache <= 3, "一時保存の往復 " + w.n.cache);
  w.forget("t:"); w.forget("hstate"); w.api("apiToday"); assert.ok(w.n.cache <= 6 && w.n.sheet <= 24, `切れた直後：一時保存 ${w.n.cache}・シート ${w.n.sheet}`);
});
test("見出しは6時間に1回だけ確かめる", () => {
  const w = school(); w.forget(); w.api("apiTeacherHome"); const first = w.n.sheet; w.forget("t:"); w.api("apiTeacherHome"); assert.ok(first - w.n.sheet >= 10, `${first} → ${w.n.sheet}`);
});
test("きょうの行の場所がずれても、読み落とさない", () => {
  const w = school(false), rec = w.sheets["記録"].v, same = why => { w.forget("hstate"); assert.deepEqual(w.api("apiTeacherDay", "").cells, fresh(w, "apiTeacherDay", "").cells, why); };
  const on = () => Object.values(w.api("apiTeacherDay", "").cells).filter(c => c.state).length;
  same("きょうの行がまだ無い"); w.api("apiMark", [tap(5, "rest", day(3))], Date.now(), {}); same("前の日を直した");
  rec.push(row(day(40), 60)); same("前の日の行が後から足された"); assert.equal(on(), 0);
  w.api("apiMark", [tap(1, "on"), tap(2, "forgot")], Date.now(), {}); same("きょうの印"); assert.equal(on(), 2);
  rec.push(row(day(41), 61)); w.api("apiMark", [tap(3, "on")], Date.now(), {}); same("間に前の日の行"); assert.equal(on(), 3);
  rec.splice(1, 1); same("上の行を消した"); assert.equal(on(), 3);
  rec.splice(1, 0, row(day(300), 1), row(day(300), 2)); same("上に行を足した"); assert.equal(on(), 3);
  rec.splice(1, rec.length - 1, ...rec.slice(1).reverse()); same("並べ替えた"); assert.equal(on(), 3);
  w.api("apiMark", [tap(1, "off"), tap(4, "on")], Date.now(), {}); same("並べ替えた後の印"); assert.equal(on(), 3);
  const keys = rec.slice(1).map(r => r[0] + "|" + r[1]); assert.equal(new Set(keys).size, keys.length, "同じ児童の行が二重");
});
test("鍵を離す前に書き終え、その後で一時保存を消す", () => {
  const w = school(); w.api("apiTeacherHome"); w.log2 = [];
  const cache = w.cache; w.cache = new Proxy(cache, { deleteProperty: (o, k) => { w.log2.push("消す " + k); return delete o[k]; } });
  w.n = new Proxy(w.n, { set: (o, k, v) => { if (k === "flush") w.log2.push("書き終える"); o[k] = v; return true; } });
  w.call("hwCall", A, "apiSaveDay", [TODAY, [{ slot: 2, name: "計算ドリル" }]]);
  assert.equal(w.log2[0], "書き終える"); assert.ok(w.log2.includes("消す t:日の品目") && w.log2.includes("消す hstate")); assert.equal(w.call("hwCall", A, "apiToday", []).items[0].name, "計算ドリル");
});
test("「現在の状態に更新」は、シートを手で直した分を、その後の確認でも出す", () => {
  const w = school(); w.api("apiTeacherHome"); w.sheets["日の品目"].v.find(r => r[0] === TODAY)[2] = "音読カード";
  assert.equal(w.api("apiTeacherDay", "").items[0].name, "漢字ドリル"); w.api("apiTeacherHome", false, true);
  assert.equal(w.api("apiTeacherDay", "").items[0].name, "音読カード"); assert.equal(w.api("apiToday").items[0].name, "音読カード");
});
