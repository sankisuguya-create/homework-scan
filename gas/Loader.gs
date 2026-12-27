/* 宿題チェックの読み込み係。Apps Script に貼るのは、この1枚と appsscript.json だけ。中身（サーバー側と画面）は、GitHub から取って動かす。
   版：homework-scan の main に入ると、GitHub の自動処理が検査を通した上で release.json（版と、各ファイルの指紋）を書く。それを読んで替える
   取る順：一時保存 → jsDelivr（版で固定した URL。指紋が違えば動かさない） → だめなら、最後に動いた一式の写し（スクリプト プロパティ）
   止める・戻す：スクリプト プロパティ HW_PIN に、使いたい版（hwCheck の記録に出る）を入れる。消すと、また自動になる
   外へ出す物は無い（読むだけ。送るのは URL だけ）。元は homeroom-tools の校務盤の Loader.gs */
var HW_LOADER = 1; /* この読み込み係の版。変えたら Platform.gs の HW_NEED も上げる（先生の画面に「貼り直してください」が出る） */
var HW_REPO = "sankisuguya-create/homework-scan", HW_FILES = ["server.js", "Index.html"];
var HW_AGAIN = "宿題チェックが新しくなりました。画面を開き直してください"; /* 画面（core.js）が、この「新しくなりました」を見て、開き直すボタンを出す */
var HW_NOW = null; /* いま動いている版：{ ver, text: { 名前: 中身 }, by: 取り方 } */

function doGet(e) {
  try { hwStart_("", HW_FILES); return hwOpen_(e); }
  catch (err) {
    console.error(err && err.stack || err);
    var t = String(err && err.message || err).replace(/[<>&]/g, "");
    return HtmlService.createHtmlOutput('<p style="font:20px sans-serif;padding:24px">宿題チェックを開けません。少し待って、開き直してください。<br><small>' + t + "</small></p>").setTitle("宿題チェック");
  }
}
/* 画面からの呼び出しは、全部ここを通る。だれが呼べるかは、呼ばれた api… の1行目が確かめる（Api.gs の関門）。
   ver＝その画面の版。画面と同じ版で動かすので、開いている間に新しい版が出ても食い違わない */
function hwCall(ver, name, args) {
  if (!/^[0-9a-f]{40}$/.test(String(ver))) throw new Error(HW_AGAIN);
  hwStart_(String(ver), ["server.js"]);
  if (!/^api[A-Z]\w{0,40}$/.test(String(name)) || typeof globalThis[name] !== "function") throw new Error("サーバに " + name + " がありません");
  return globalThis[name].apply(null, Array.isArray(args) ? args : []);
}
/* 配る人がエディタで動かす：承認をもらい、足りない表を作り、いまの版を記録に出す */
function hwCheck() {
  if (typeof API_VER !== "undefined" || typeof Domain !== "undefined") throw new Error("前の形のファイルが残っています。Api・Domain・Gate・Platform・Icon・Index を消してから、もう一度実行してください");
  CacheService.getScriptCache().remove("hw:rel"); hwStart_("", HW_FILES); hwTables_();
  console.log("宿題チェックは動きます。版 " + HW_NOW.ver + "・" + HW_NOW.by + (hwProp_("HW_PIN") ? "・固定中" : "・自動"));
  console.log("戻せる版：\n" + hwList_().map(function (r) { return r.at + "  " + r.ver; }).join("\n"));
}

function hwProp_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || "").trim(); }
function hwJson_(s) { try { return JSON.parse(s); } catch (e) { return null; } }
function hwSha_(t) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join(""); }
function hwGood_(r) { return !!r && /^[0-9a-f]{40}$/.test(String(r.ver)) && !!r.files && HW_FILES.every(function (n) { return /^[0-9a-f]{64}$/.test(String(r.files[n])); }); }
function hwList_() { return (hwJson_(hwProp_("HW_LIST")) || []).filter(hwGood_); }

/* ver が空＝いちばん新しい版で開く。ver あり＝その画面の版で動かす。係の画面は15秒ごとに呼ぶので、いつもは一時保存を1回読むだけで済ませる */
function hwStart_(ver, names) {
  var rel = ver ? null : hwRelease_(), text = hwCached_(ver || rel.ver, names), by = "一時保存";
  if (!text) {
    if (ver) rel = hwList_().filter(function (r) { return r.ver === ver; })[0];
    if (!rel) throw new Error(HW_AGAIN); /* 画面が古すぎる。違う版のサーバー側では動かさない */
    try { text = hwFetch_(rel); by = "GitHub"; }
    catch (e) {
      var copy = hwCopy_(); if (!copy) throw e;
      if (ver && copy.rel.ver !== ver) throw new Error(HW_AGAIN);
      console.error(e.message + "。最後に動いた版 " + copy.rel.ver.slice(0, 7) + " で動かします");
      rel = copy.rel; text = copy.text; by = "写し"; hwPut_(rel.ver, text);
    }
  }
  HW_NOW = { ver: ver || rel.ver, text: text, by: by };
  (0, eval)(text["server.js"]);
}

/* 使う版。5分覚える。前に受け取った版より古い物は使わない（GitHub の側の一時保存で、古い物が返ることがある） */
function hwRelease_() {
  var c = CacheService.getScriptCache(), hit = hwJson_(c.get("hw:rel")), pin = hwProp_("HW_PIN"), list, why = "", rel = null;
  if (hwGood_(hit) && (!pin || pin === hit.ver)) return hit;
  list = hwList_();
  if (pin) {
    rel = list.filter(function (r) { return r.ver === pin; })[0];
    if (!rel) throw new Error("スクリプト プロパティ HW_PIN の版が、戻せる版の中にありません（hwCheck の記録に出ます。消すと自動に戻ります）");
  } else {
    try {
      var res = UrlFetchApp.fetch("https://raw.githubusercontent.com/" + HW_REPO + "/main/release.json", { muteHttpExceptions: true });
      var j = res.getResponseCode() === 200 ? hwJson_(res.getContentText("UTF-8")) : null;
      if (hwGood_(j)) rel = { ver: j.ver, at: String(j.at || ""), files: j.files }; else why = "版の一覧が読めません（" + res.getResponseCode() + "）";
    } catch (e) { why = "GitHub に届きません（" + e.message + "）"; }
    if (rel && list[0] && list[0].at > rel.at) rel = list[0];
    if (!rel) { rel = list[0]; if (!rel) throw new Error(why); console.error(why + "。前に受け取った版を使います"); }
    else if (!list[0] || list[0].ver !== rel.ver) PropertiesService.getScriptProperties().setProperty("HW_LIST", JSON.stringify([rel].concat(list.filter(function (r) { return r.ver !== rel.ver; })).slice(0, 20)));
  }
  c.put("hw:rel", JSON.stringify(rel), why ? 60 : 300);
  return rel;
}

/* 一時保存。縮めて、9万字ずつに分ける（1件10万バイトまで）。1つ目の頭に「数|」を付け、短い物は1回の読み出しで済ませる。
   入れるのは指紋を確かめた物だけ */
function hwKey_(ver, n, i) { return "hw:" + ver + ":" + n + ":" + i; }
function hwCached_(ver, names) {
  var c = CacheService.getScriptCache(), head = c.getAll(names.map(function (n) { return hwKey_(ver, n, 0); })), more = [], count = {}, out = {}, rest;
  for (var a = 0; a < names.length; a++) {
    var h = head[hwKey_(ver, names[a], 0)]; if (!h) return null;
    count[names[a]] = Number(h.slice(0, h.indexOf("|")));
    for (var i = 1; i < count[names[a]]; i++) more.push(hwKey_(ver, names[a], i));
  }
  rest = more.length ? c.getAll(more) : {};
  if (more.some(function (k) { return !rest[k]; })) return null;
  try {
    names.forEach(function (n) {
      var h = head[hwKey_(ver, n, 0)], s = h.slice(h.indexOf("|") + 1);
      for (var i = 1; i < count[n]; i++) s += rest[hwKey_(ver, n, i)];
      out[n] = hwUnzip_(s);
    });
  } catch (e) { return null; }
  return out;
}
function hwPut_(ver, text) {
  var put = {};
  HW_FILES.forEach(function (n) { var p = hwCut_(hwZip_(text[n]), 90000); p.forEach(function (s, i) { put[hwKey_(ver, n, i)] = i ? s : p.length + "|" + s; }); });
  try { CacheService.getScriptCache().putAll(put, 21600); } catch (e) { console.error("一時保存に入れられません: " + e.message); }
}
function hwFetch_(rel) {
  var res, out = {};
  try { res = UrlFetchApp.fetchAll(HW_FILES.map(function (n) { return { url: "https://cdn.jsdelivr.net/gh/" + HW_REPO + "@" + rel.ver + "/dist/auto/" + n, muteHttpExceptions: true }; })); }
  catch (e) { throw new Error("jsDelivr に届きません（" + e.message + "）"); }
  HW_FILES.forEach(function (n, i) {
    if (res[i].getResponseCode() !== 200) throw new Error("jsDelivr から " + n + " を取れません（" + res[i].getResponseCode() + "）");
    out[n] = res[i].getContentText("UTF-8");
    if (hwSha_(out[n]) !== rel.files[n]) throw new Error(n + " の指紋が合わないので、動かしません");
  });
  hwPut_(rel.ver, out);
  try { hwKeep_(rel, out); } catch (e) { console.error("写しを残せません: " + e.message); }
  return out;
}
function hwZip_(t) { return Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(t, "text/plain", "a.txt")).getBytes()); }
function hwUnzip_(s) { return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(s), "application/x-gzip", "a.gz")).getDataAsString("UTF-8"); }
function hwCut_(s, n) { var a = []; for (var i = 0; i < s.length; i += n) a.push(s.slice(i, i + n)); return a; }

/* 写し：jsDelivr が止まった時に使う、最後に動いた一式。1件9KBまでなので、8千字ずつに分ける。
   途中で切れても、指紋を見てから使うので、混ざった物は動かない */
function hwKeep_(rel, text) {
  var props = PropertiesService.getScriptProperties(), old = hwJson_(props.getProperty("HW_COPY")), lock;
  if (old && old.rel && (old.rel.ver === rel.ver || old.rel.at > rel.at)) return;
  lock = LockService.getScriptLock(); if (!lock.tryLock(0)) return; /* 同時に開いた時は、1人だけが書く */
  try {
    var put = {}, n = {};
    HW_FILES.forEach(function (f) { var p = hwCut_(hwZip_(text[f]), 8000); n[f] = p.length; p.forEach(function (s, i) { put["copy:" + f + ":" + i] = s; }); });
    put.HW_COPY = JSON.stringify({ rel: rel, n: n });
    props.setProperties(put, false);
    if (old && old.n) HW_FILES.forEach(function (f) { for (var i = n[f]; i < old.n[f]; i++) props.deleteProperty("copy:" + f + ":" + i); });
  } finally { lock.releaseLock(); }
}
function hwCopy_() {
  var all = PropertiesService.getScriptProperties().getProperties(), c = hwJson_(all.HW_COPY), text = {};
  if (!c || !hwGood_(c.rel)) return null;
  try {
    HW_FILES.forEach(function (f) {
      var s = ""; for (var i = 0; i < c.n[f]; i++) s += all["copy:" + f + ":" + i] || "";
      text[f] = hwUnzip_(s); if (hwSha_(text[f]) !== c.rel.files[f]) throw new Error(f);
    });
  } catch (e) { return null; }
  return { rel: c.rel, text: text };
}
