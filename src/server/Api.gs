/* ==================================================================
   Api.gs — 画面から呼ぶ口（api…）。

   ■ 関門はアカウントで分ける（暗証番号は使わない）
       1. すべての api… は1行目で guard() を呼ぶ。教職員か、「係」シートに
          入れた児童（期限内）だけが通る（Gate.who）。
       2. 先生の口（名簿・免除・分析など）は teacher() で、教職員の
          アカウントでなければ何も返さない。係の児童が呼べるのは
          apiToday と apiMark（きょうの分だけ）の2つ。
       3. スプレッドシートそのものは児童に共有しない。

   ■ シートやキャッシュは P.… 経由で触る（Platform.gs）。
       ここは Apps Script の API を直接呼ばない。デモ版と検査で
       同じファイルをそのまま動かすため。
================================================================== */

/* 表の列構成・マスの字・品目のアイコンと色の決まりは Domain.gs が正本
   （Domain.SCHEMA / Domain.MARKS / Domain.GLYPH / Domain.OP / Domain.GLYPH_R /
   Domain.ITEM_ICONS / Domain.ITEM_COLORS / Domain.DEFAULT_ROWS）。
   トップレベルの var にはしない —— .gs の評価順を運用側が決めるため、
   Domain の値はすべて関数の中で使う */
var MARK_GRACE = 10;   /* 14:00 の閉室を過ぎても、少し前に押した分を受ける幅（分） */

/* やりとりの形の版。api の応答に v で載せ、一時保存した今日の状態（hstate）が前の形の時に捨てるのに使う。形を変えたら上げる。
   開いたままの画面は、その画面の版のサーバ側で動く（gas/Loader.gs）。新旧が同じシートと一時保存を使うので、
   列や表を変える時は、前の版でも読み書きできる形にする */
var API_VER = 8;

/* ── 関門 ───────────────────────────────── */
/* 教職員、または「係」シートの児童（期限内）。どちらでもなければ例外 */
function guard(){ return P.who(); }
function teacher(){
  var who = guard();
  if(who.role !== "staff") throw new Error("先生のアカウントで開いてください。");
  return who;
}

/* ── 過年度（見るだけ） ─────────────────────────
   年度替わりに、校務盤が 名簿・転入転出・免除・座席・品目 を「名簿_2026」のように写してから、今年度の分に入れ替える。
   記録・日の品目・欠席・一回の提出物は日付を持つので、年度をまたいで同じ表にたまる。
   PAST に年度を入れている間は、名簿などを写しから読み、「きょう」をその年度の終わり（3/31）として数える。
   入れるのは apiPast だけで、読む口しか動かさないので、過年度のシートには書かない */
var PAST = 0;
function pastRead(){ return {apiTeacherDay:apiTeacherDay, apiTerm:apiTerm, apiStats:apiStats, apiForms:apiForms, apiSeats:apiSeats}; }
function apiPast(year, name, args){
  teacher();
  var y = Domain.toInt(year), fn = pastRead()[String(name)], r;
  if(!fn || !pastRead().hasOwnProperty(name)) throw new Error("過年度は見るだけです。直せません。");
  if(P.years(1).indexOf(y) < 0) throw new Error(y + "年度の名簿の控えがありません。");
  args = Array.isArray(args) ? args.slice() : [];
  PAST = y;
  try{
    if(name === "apiTeacherDay"){
      var lo = y + "-04-01", d = Domain.asDate(args[0]);
      if(d && (d < lo || d > today())) throw new Error(y + "年度の日を選んでください。");
      /* 日を選ぶ前は、その年度で最後に提出物があった日 */
      var ds = d ? null : readDays();
      args = [d || Object.keys(ds).filter(function(x){ return x >= lo && x <= today() && ds[x].length; }).sort().pop() || today()];
    }
    r = fn.apply(null, args);
  }finally{ PAST = 0; }
  r.past = y;
  return r;
}
/* 年度ごとに写しを持つ表。写しに無い表は、空（品目だけは、いまの枠の色を使う） */
function yearRows(name){
  if(!PAST) return P.rows(name);
  var n = name + "_" + PAST;
  return P.has(n) ? P.rows(n) : name === "品目" ? P.rows(name) : [];
}
/* 期間を、その年度の中に収める。番号は年度で別の子になるので、前の年度の記録を今年度の児童に数えない */
function sinceYear(d){ var lo = Domain.yearStart(today()); return d && d > lo ? d : lo; }
function untilYear(d){ return PAST && d > today() ? today() : d; }

/* ── 表を読む ─────────────────────────────── */
/* 「名簿」シートが正本。並びは メアド,学年,組,番号,氏名（算数TAと同じ）。
   以前の 番号,氏名（＋任意でメアド）の行も読めるように両方を受ける。 */
function readRoster(raw){
  var mv = readMoves(raw);
  return P.cachedRows("名簿", readRosterRows, raw || PAST).map(function(s){
    var m = mv[s.no];
    if(m && m.in) s.in = m.in;
    if(m && m.out) s.out = m.out;
    return s;
  });
}
/* 転入・転出の日付（番号 → {in, out}）。番号は年度で別の子になるので、今年度の日付だけを使う
   （新しい名簿に貼り替えたあと、前の年度の転出が別の子に付かない） */
function readMoves(raw){
  var lo = Domain.yearStart(today()), by = {};
  P.cachedRows("転入転出", readMoveRows, raw || PAST).forEach(function(m){
    by[m.no] = {in: m.in >= lo ? m.in : "", out: m.out >= lo ? m.out : ""};
  });
  return by;
}
function readMoveRows(){
  return yearRows("転入転出").map(function(r){
    return {no:Domain.toInt(r[0]), in:Domain.asDate(r[1]), out:Domain.asDate(r[2])};
  }).filter(function(m){ return m.no; });
}
/* その日に学級にいる児童だけにする。名簿を画面に出す・数えるときは、必ずこれを通す */
function rosterOn(roster, date){
  return roster.filter(function(s){ return Domain.enrolled(s, date); });
}
function readRosterRows(){
  var out = [], seen = {};
  yearRows("名簿").forEach(function(r){
    var no, name, email = "";
    if(String(r[0] || "").indexOf("@") >= 0){
      email = Gate.norm(r[0]); no = Domain.toInt(r[3]); name = String(r[4] || "").trim();
    }else if(String(r[0] == null ? "" : r[0]).trim() === ""){   /* アドレスがまだ無い転入生 */
      no = Domain.toInt(r[3]); name = String(r[4] || "").trim();
    }else{
      no = Domain.toInt(r[0]); name = String(r[1] || "").trim();
      if(String(r[2] || "").indexOf("@") >= 0) email = Gate.norm(r[2]);
    }
    if(no == null || no < 1 || no > 99 || !name || seen[no]) return;
    seen[no] = true; out.push({no:no, name:name, email:email});
  });
  return out.sort(function(a, b){ return a.no - b.no; });
}
function readSlots(raw){
  return P.cachedRows("品目", readSlotsRows, raw || PAST);
}
function readSlotsRows(){
  var bySlot = {};
  yearRows("品目").forEach(function(r){
    var s = Domain.toInt(r[0]);
    if(s == null || s < 1 || s > Domain.SLOTS) return;
    bySlot[s] = {slot:s, name:String(r[1] || "").trim(),
                 icon: Domain.ITEM_ICONS.indexOf(String(r[2])) >= 0 ? String(r[2]) : Domain.ITEM_ICONS[s - 1],
                 daily: String(r[3] || "").trim() !== "",
                 color: Domain.ITEM_COLORS.indexOf(String(r[4])) >= 0 ? String(r[4]) : ""};
  });
  var out = [];
  for(var s = 1; s <= Domain.SLOTS; s++)
    out.push(bySlot[s] || {slot:s, name:"", icon:Domain.ITEM_ICONS[s - 1], daily:false, color:""});
  return out;
}
function readDays(raw){
  return P.cachedRows("日の品目", readDaysRows, raw);
}
function readDaysRows(){
  var days = {};
  P.rows("日の品目").forEach(function(r){
    var d = Domain.asDate(r[0]), s = Domain.toInt(r[1]);
    if(!d || s == null) return;
    if(!days[d]) days[d] = [];
    if(s >= 1 && s <= Domain.SLOTS) days[d].push({slot:s, name:String(r[2] || "").trim()});
  });
  Object.keys(days).forEach(function(d){ days[d].sort(function(a, b){ return a.slot - b.slot; }); });
  return days;
}
/* チェックできなかった日：{日付:true}。集計・一覧は、countDays でその日を除いてから数える */
function readSkips(raw){
  return P.cachedRows("未チェック", readSkipRows, raw);
}
function readSkipRows(){ var by = {}; P.rows("未チェック").forEach(function(r){ var d = Domain.asDate(r[0]); if(d) by[d] = true; }); return by; }
function countDays(){
  var days = readDays(), skip = readSkips(), out = {};
  Object.keys(days).forEach(function(d){ if(!skip[d]) out[d] = days[d]; });
  return out;
}
/* ── 「記録」の行 ───────────────────────────
   1日×児童ごとの1行：日付,番号,枠1…枠9。セルは「いまの状態」で上書きする。
   セルの文字："○ 8:12"「△」「忘」「*忘」（先頭の * は先生の印）、
   "消" は空白に戻した印（欠席の「休」より強い）。 */ 
function recCellParse(v){
  var m = /^(\*)?([○休忘△消])(?:\s+(\d{1,2}):(\d{2}))?$/.exec(String(v == null ? "" : v).trim());
  if(!m || !Domain.GLYPH_R[m[2]]) return null;
  return {op:Domain.GLYPH_R[m[2]], via:m[1] ? "teacher" : "tap",
          hm:m[3] == null ? null : Number(m[3]) * 60 + Number(m[4])};
}
function recCellText(op, via, atMs){
  var s = (via === "teacher" ? "*" : "") + Domain.GLYPH[op];
  if(atMs != null){ var p = Domain.jstParts(atMs); s += " " + p.h + ":" + Domain.pad(p.mi); }
  return s;
}
/* 「記録」を読むときは、まず日付・番号の2列だけ読んで対象の行を絞る（P.cols）。
   from〜to に入る行の添字を集め、その行だけ P.rowsAt で取るので、
   何年分たまっても1日分の読み込みはその日の行数に比例するだけ。
   from/to を省くと全行が対象になる（従来どおり）。 */
function recIndex(from, to){
  var head = P.cols("記録", 2), out = [];
  for(var i = 0; i < head.length; i++){
    var d = Domain.asDate(head[i][0]);
    if(!d) continue;
    if((from && d < from) || (to && d > to)) continue;
    out.push(i);
  }
  return out;
}
/* 行添字の並びを、{i: 添字, row: 行} の並びにして返す */
function recEntries(idx){
  var rows = P.rowsAt("記録", idx), out = [];
  idx.forEach(function(i){ out.push({i:i, row:rows[i]}); });
  return out;
}
/* {i,row} の並びを記録の並び（events）に直す。
   セル1つが記録1つ（セルは最後の状態を持つので並び替えは要らない）。 */
function eventsOf(entries){
  var evs = [];
  entries.forEach(function(en){
    var r = en.row; if(!r) return;
    var date = Domain.asDate(r[0]), no = Domain.toInt(r[1]);
    if(!date || !no) return;
    for(var s = 1; s <= Domain.SLOTS; s++){
      var c = recCellParse(r[1 + s]);
      if(!c) continue;
      evs.push({id:"rec-" + en.i + "-" + s, date:date, no:no, slot:s, op:c.op,
                at:c.hm == null ? "" : date + " " + Domain.hhmm(c.hm) + ":00",
                via:c.via, seq:en.i});
    }
  });
  return evs;
}
/* きょうの行だけを1回で読む。{n: 全部の行の数, at: {添字: 行}}
   記録は下に足すだけなので、きょうの行は、きょう最初に足した行より上には無い。その場所を覚えておき、そこから下だけを読む
   （何年分たまっても、15秒ごとの確認と印の保存が重くならない）。
   シートを手で直して場所がずれた時は、1つ上の行がきょうの行・その場所の行がきょうでない・行が減った、のどれかで気づき、日付の列を読み直す */
function todayKey(){ return "rec0:" + today(); }
function todayRecs(){
  var d0 = today(), key = todayKey(), hit = null, at = null, n = 0;
  function take(first){
    var up = first > 0 ? 1 : 0, got = P.since("記録", first - up), on = function(i){ return got.rows[i] && Domain.asDate(got.rows[i][0]) === d0; };
    n = got.n;
    if(up && (!got.rows.length || on(0))) return false;
    if(got.rows.length > up && !on(up)) return false;
    at = {};
    got.rows.forEach(function(r, i){ if(on(i)) at[first - up + i] = r; });
    return true;
  }
  try{ hit = /^(\d+)\|(\d+)$/.exec(P.cacheGet(key) || ""); }catch(err){}
  if(hit && take(Number(hit[1])) && n >= Number(hit[2])) return {n:n, at:at};
  var head = P.cols("記録", 2), first = 0;
  while(first < head.length && Domain.asDate(head[first][0]) !== d0) first++;
  try{ P.cachePut(key, first + "|" + head.length, 21600); }catch(err){}
  at = {};
  var want = [];
  for(var i = first; i < head.length; i++) if(Domain.asDate(head[i][0]) === d0) want.push(i);
  return {n:head.length, at:want.length ? P.rowsAt("記録", want) : at};
}
function readEvents(from, to){
  if(!PAST && from && from >= today()){
    var t = todayRecs().at;
    return from > today() ? [] : eventsOf(Object.keys(t).map(function(i){ return {i:Number(i), row:t[i]}; }));
  }
  return eventsOf(recEntries(recIndex(from, to)));
}
function readAbsences(raw){
  return P.cachedRows("欠席", readAbsenceRows, raw);
}
function readAbsenceRows(){
  return P.rows("欠席").map(function(r){ return {date:Domain.asDate(r[0]), no:Domain.toInt(r[1])}; })
    .filter(function(a){ return a.date && a.no; });
}
function readExemptions(raw){
  return P.cachedRows("免除", readExemptionRows, raw || PAST);
}
function readExemptionRows(){
  return yearRows("免除").map(function(r){
    return {from:Domain.asDate(r[0]), to:Domain.asDate(r[1]), no:Domain.toInt(r[2]),
            slot:Domain.toInt(r[3]) || 0, memo:String(r[4] || "")};
  }).filter(function(x){ return x.no; });
}
function readSettings(raw){
  return P.cachedRows("設定", readSettingRows, raw);
}
function readSettingRows(){
  var kv = {};
  P.rows("設定").forEach(function(r){ kv[String(r[0]).trim()] = String(r[1] == null ? "" : r[1]).trim(); });
  var rate = Number(kv["提出率の目安（%）"]), streak = Number(kv["続けて出ていない日の目安"]);
  return {
    ratePct: isFinite(rate) && rate > 0 && rate <= 100 ? rate : 80,
    streakMin: isFinite(streak) && streak >= 1 ? Math.round(streak) : 3,
    showNames: kv["係の画面に氏名を出す"] !== "出さない",
    from: Domain.asDate(kv["集計の開始日"] || ""),
    netIps: kv["校内のIP"] || "",
    helperLook: kv["係の画面の見た目"] === "ニューモ" ? "neumo" : "flat",
    open: readOpen(kv)
  };
}
/* 係の画面を開ける時刻と閉じる日。行が無ければ Domain.OPEN（初期値）、空の行は「決めない」 */
function readOpen(kv){
  var D = Domain.OPEN;
  var from = Domain.stampMinutes(kv["係の画面を開ける時刻"]), to = Domain.stampMinutes(kv["係の画面を閉じる時刻"]);
  if(from == null || to == null || from >= to){ from = D.from; to = D.to; }
  function list(k){ return (String(kv[k] || "").match(/\d{8}/g) || []).map(function(s){ return s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6); }); }
  return {from:from, to:to, days:kv["係の画面を閉じる日"] || "", on:list("臨時の登校日"), off:list("臨時の休み"), breaks:D.breaks.map(function(b){
    var v = kv["係の画面を閉じる：" + b[0]];
    if(v === undefined) return b.slice();
    var p = v.split("〜");
    return [b[0], (p[0] || "").trim(), (p[1] || "").trim()];
  })};
}
/* 係の児童に名簿を渡してよいか。渡せないときは {closed:true,…} を返す（先生と、開いているときは null）。
   ・時刻と日：登校日の開いている時間だけ
   ・欠席：その日「休み」になっている係には渡さない（休んだ児童が家で開けるのを防ぐ）
   ・転出：最後に登校する日を過ぎた児童には渡さない（「係」の期限も縮めるが、シートの直書きに備える）
   画面で隠すのでなく、ここで止めるので、名簿は端末に届かない */
function helperShut(who, graceMin, absences){
  if(who.role === "staff") return null;
  var rule = readSettings().open, why = Domain.shutWhy(P.now(), rule, graceMin), d0 = today(), no = 0, gone = false;
  if(!why){
    readRoster().forEach(function(s){ if(s.email && s.email === who.email){ no = s.no; gone = !Domain.enrolled(s, d0); } });
    if(gone || (absences || readAbsences()).some(function(a){ return a.date === d0 && a.no === no; })) why = {k:"absent"};
  }
  return why ? {closed:true, v:API_VER, why:why, open:rule} : null;
}

function today(){ return PAST ? (PAST + 1) + "-03-31" : Domain.jstDate(P.now()); }

/* その日の品目。
   「日の品目」に行がある日だけが数える日。行は、その日に初めて印が付いたとき
   （apiMark）か、先生が品目を決めたとき（apiSaveDay）に作る。開いただけでは作らない
   （土日や休みの日に開いても、分析の分母が増えない）。
   行が無い日は「いつも出す」の品目を下書きとして返す（draft:true）。 */
function dailyItems(slots){
  return slots.filter(function(s){ return s.daily && s.name; })
              .map(function(s){ return {slot:s.slot, name:s.name}; });
}
function itemsFor(date, days, slots, raw){
  days = days || readDays(raw); slots = slots || readSlots(raw);
  var list = days[date], draft = !list;
  if(draft) list = dailyItems(slots);
  var meta = {};
  slots.forEach(function(s){ meta[s.slot] = s; });
  return {draft:draft, items:list.map(function(it){
    var m = meta[it.slot] || {};
    return {slot:it.slot, name:it.name, icon:m.icon, color:m.color || ""};
  })};
}
/* その日の行が無ければ「いつも出す」から作る。P.lock の中で呼ぶ */
function ensureDay(date, days, slots){
  if(days[date]) return days[date];
  var list = dailyItems(slots);
  P.append("日の品目", list.length ? list.map(function(it){ return [date, it.slot, it.name]; })
                                   : [[date, 0, "提出物なし"]]);
  days[date] = list;
  return list;
}

/* 決定論的な軽量ハッシュ（キャッシュ有無に依存せず同じ内容なら同じ rev になる） */
function stateRev(obj){
  var s = JSON.stringify(obj), h = 5381;
  for(var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return "r" + (h >>> 0).toString(36);
}
var MASTER_TABLES = ["名簿", "転入転出", "品目", "設定", "免除", "日の品目", "欠席", "未チェック", "範囲", "範囲の計画"];
/* 係の画面に要る表。先生だけの表（範囲など）は読まない */
var HELPER_TABLES = ["係", "名簿", "転入転出", "品目", "設定", "免除", "日の品目", "欠席"];
/* 切れていた時の読み方。cachedRows に渡す読み方と同じ物にする */
function readers(){
  return {"係":function(){ return P.rows("係"); }, "名簿":readRosterRows, "転入転出":readMoveRows, "品目":readSlotsRows, "設定":readSettingRows,
          "免除":readExemptionRows, "日の品目":readDaysRows, "欠席":readAbsenceRows, "未チェック":readSkipRows, "範囲":readRangeRows, "範囲の計画":readPlanRows};
}
/* extra は、一緒に読む表か、一時保存の鍵 */
function preloadAll(extra){ P.preload(MASTER_TABLES.concat(extra || []), PAST ? null : readers()); }

/* ── 係の画面 ─────────────────────────────── */
/* ctx に読み込み済みの表を渡すと、読み直さない（apiMark から） */
function helperState(ctx){
  ctx = ctx || {};
  if(!ctx.days) P.preload(HELPER_TABLES, readers());
  var date = today();
  var days = ctx.days || readDays(), slots = ctx.slots || readSlots();
  var items = itemsFor(date, days, slots).items;
  var roster = rosterOn(ctx.roster || readRoster(), date);
  var events = ctx.events || readEvents(date, date);
  var absences = ctx.absences || readAbsences();
  var dv = Domain.dayView({date:date, items:items, roster:roster, events:events,
                          absences:absences, exemptions:ctx.exemptions || readExemptions()});
  var st = ctx.settings || readSettings();
  var out = {v:API_VER, date:date, wd:Domain.weekday(date), items:items,
          roster: roster.map(function(s){ return {no:s.no, name: st.showNames ? s.name : ""}; }),
          cells:dv.cells, excused:dv.excused,
          absent: absences.filter(function(a){ return a.date === date; }).map(function(a){ return a.no; }),
          open:st.open, look:st.helperLook};
  out.rev = stateRev(out);
  return out;
}
/* 係の画面を使えるのは登校日の決まった時間だけ（helperShut）。閉じている間は closed を返す。
   先生（staff）はいつでも見られる。端末側でも同じ時刻で閉じるので、
   オフラインでも「閉室中」にかわる。
   lastRev が一致し変更が無ければ {unchanged:true} のみ返す（0 RPC・最小転送）。 */
function apiToday(opened, lastRev, ip){
  P.preload(HELPER_TABLES.concat("hstate", todayKey()));   /* 一時保存を1回で読む。シートはまだ読まない（関門の前なので） */
  var who = guard();
  /* 画面を開いた記録は doGet でなく最初の1回の呼び出しで書く
     （doGet がシートを開かずに画面を返せるので、表示が早くなる） */
  if(opened) try{ log("係の画面を開いた", "", who.email); }catch(err){}
  var shut = helperShut(who);
  if(shut) return shut;
  var date = today(), st = null;
  try{
    var hit = P.cacheGet("hstate");
    if(hit){
      var parsed = JSON.parse(hit);
      if(parsed && parsed.date === date && parsed.v === API_VER) st = parsed;
    }
  }catch(err){}
  if(!st){
    st = helperState();
    try{ P.cachePut("hstate", JSON.stringify(st), 60); }catch(err){}
  }
  st = forHelper(st, who, ip);
  if(lastRev && st.rev === lastRev) return {v:API_VER, unchanged:true, rev:st.rev};
  return st;
}
/* 係に返す形にする。既定は番号だけで、氏名を付けるのは「校内と分かった端末」だけ。
   端末が伝えた外向きの IP が、先生の登録した「校内のIP」に合ったら校内とみなす
   （Apps Script はアクセス元を見られないので、IP は端末の申告。知識があれば偽れる）。
   許可の一覧は端末に送らない。names は氏名が無い理由：
     on=付けた／off=先生が表示しない設定／unset=校内のIPが未登録／net=校内と確かめられない */
function forHelper(st, who, ip){
  if(who.role === "staff") return st;
  var se = readSettings(), out = {};
  Object.keys(st).forEach(function(k){ out[k] = st[k]; });
  out.names = !se.showNames ? "off" : !se.netIps ? "unset" : Domain.ipAllowed(ip, se.netIps) ? "on" : "net";
  if(out.names !== "on") out.roster = st.roster.map(function(s){ return {no:s.no, name:""}; });
  out.rev = st.rev + "-" + out.names;   /* 校内に入った・出たときは「変わりなし」にしない */
  return out;
}
/* 画面を開いた記録を初回描画後に非同期で残すための軽量口 */
/* 係の端末が校内と確かめられず番号だけになったとき、その端末から見えた外向きの IP を残す。
   ip が空なら、IP を調べる窓口に届かなかった（フィルタで止められている・つながっていない）。
   先生の設定に一覧で出し、ボタン1つで許可に足せるようにする（原因が画面から分かるように） */
var NET_SEEN = "係の端末のIPが未登録";
function apiNetSeen(ip){
  var who = guard();
  ip = String(ip || "").trim();
  if(Domain.ip4num(ip) == null) ip = "";
  /* 同じアカウント・同じ結果は10分に1行まで（校外で開きっぱなしでも記録が膨らまない） */
  var key = "netseen|" + who.email + "|" + ip;
  try{ if(P.cacheGet(key)) return {v:API_VER, ok:true}; P.cachePut(key, "1", 600); }catch(err){}
  try{ log(NET_SEEN, ip || "IPを調べられなかった", who.email); }catch(err){}
  return {v:API_VER, ok:true};
}
function apiNetSeenList(){
  teacher();
  return {v:API_VER, list:readNetSeen()};
}
/* 操作記録の終わりの方から、未登録だった IP を IP ごとにまとめる（新しい順に8件まで）。
   people は使った係の人数。1人だけなら家の回線かもしれない、と先生が見分けるため */
function readNetSeen(){
  var by = {};
  P.tail("操作記録", 500).forEach(function(r){
    if(String(r[1]) !== NET_SEEN) return;
    var ip = Domain.ip4num(String(r[2]).trim()) == null ? "" : String(r[2]).trim();
    var at = Domain.asStamp(r[0]);
    var o = by[ip] || (by[ip] = {ip:ip, n:0, last:"", who:{}, people:0});
    o.n++;
    if(r[3] && !o.who[r[3]]){ o.who[r[3]] = true; o.people++; }
    if(at > o.last) o.last = at;
  });
  return Object.keys(by).map(function(k){ delete by[k].who; return by[k]; })
    .sort(function(a, b){ return a.last < b.last ? 1 : a.last > b.last ? -1 : 0; }).slice(0, 8);
}

function apiLogOpen(kind){
  var who = guard();
  if(kind === "teacher"){
    if(who.role !== "staff") throw new Error("先生のアカウントで開いてください。");
    try{ log("先生の画面を開いた", "", who.email); }catch(err){}
  }else{
    try{ log("係の画面を開いた", "", who.email); }catch(err){}
  }
  return {v:API_VER, ok:true};
}

/* マスの状態を変える。events は端末に貯めた分をまとめて送ってくる。
   op は「この状態にする」（on/rest/forgot/doing/off）。「次へ進める」ではないので、
   送り直しても、2台が同じマスを押しても、状態がとびとびに進んでしまうことはない。
   「記録」の「日付×番号」の行にある枠のセルを上書きする（行がなければ足す）。
   複数の PC が並行して押してもロックして順に処理するので、あとから届いた入力が
   そのマスの状態になる（あと入力が優先）。同じ記録を送り直しても同じ状態が
   上書きされるだけなので増えない。
   sentAt は端末が送った時の端末の時計。サーバの時計との差で、記録に残す時刻を直す
   （端末の時計がずれていても、押した時刻が大きくずれて残らない）。
   係が書けるのは開いている時間（＋10分の猶予）できょうの分だけ。
   きょう以外の日を直すのは先生（教職員のアカウント）だけで、今年度（4/1〜）の日に限る。 */
function apiMark(events, sentAt, opts){
  P.preload(["係"].concat(MASTER_TABLES, todayKey()));
  var who = guard();
  var isTeacher = who.role === "staff";
  var now = P.now(), date0 = today();
  var list = Array.isArray(events) ? events.slice(0, 500) : [];
  var processed = [];
  var hasAbsEv = false;
  list.forEach(function(e){
    if(e && typeof e === "object"){
      if(/^[\w-]{6,40}$/.test(String(e.id || ""))) processed.push(String(e.id));
      if(e.abs === true || e.abs === false) hasAbsEv = true;
    }
  });
  var shut = helperShut(who, MARK_GRACE);
  if(shut){
    /* 時間外の分は捨てる。欠席扱いの間の分は端末に残させる（まちがいの「休み」を直したあとで届く） */
    shut.processed = shut.why.k === "absent" ? [] : processed;
    return shut;
  }
  var skew = Number(sentAt);
  skew = isFinite(skew) && sentAt !== null && sentAt !== "" ? now - skew : 0;
  if(Math.abs(skew) > 8 * 86400000) skew = 0;
  P.preload(isTeacher ? MASTER_TABLES : HELPER_TABLES, readers());
  var rosterList = readRoster(), roster = {};
  rosterList.forEach(function(s){ roster[s.no] = s; });
  var slots = readSlots(), settings = readSettings();
  var days = null, absList = null, events = [], markDate = null, dayEvents = null;
  P.lock(function(){
    days = readDays();
    /* きょうの印だけなら、きょうの行だけを読む（todayRecs）。
       前の日を直す時は、日付・番号の2列だけ読んで行番号の地図を作り、きょうと今回変更する日の行だけ取る。
       先生は今年度（4/1〜）のどの日でも直せる。前の年度の行には二度と触らない */
    var recIdx = {}, want = [], recs, nextIdx;
    var lo = isTeacher ? Domain.yearStart(date0) : date0, asked = {};
    list.forEach(function(e){ var d = e && typeof e === "object" && Domain.asDate(e.date); if(d && d >= lo && d < date0) asked[d] = true; });
    if(!Object.keys(asked).length){
      var t = todayRecs();
      recs = t.at; nextIdx = t.n;
      Object.keys(recs).forEach(function(i){ recIdx[date0 + "|" + Domain.toInt(recs[i][1])] = Number(i); });
    }else{
    var head = P.cols("記録", 2);
    for(var hi = 0; hi < head.length; hi++){
      var hd = Domain.asDate(head[hi][0]);
      if(!hd) continue;
      recIdx[hd + "|" + Domain.toInt(head[hi][1])] = hi;
      if(hd <= date0 && hd >= lo && (hd === date0 || asked[hd])) want.push(hi);
    }
    recs = P.rowsAt("記録", want); nextIdx = head.length;
    }
    var dirty = {}, fresh = [], isFresh = {};
    var absDirty = false, absRows = null;
    if(hasAbsEv) absRows = P.rows("欠席");
    list.forEach(function(e){
      if(!e || typeof e !== "object") return;
      var id = String(e.id || "");
      if(!/^[\w-]{6,40}$/.test(id)) return;
      var date = Domain.asDate(e.date);
      if(!date || date > date0 || date < lo) return;
      if(date !== date0 && !isTeacher) return;
      var no = Domain.toInt(e.no), slot = Domain.toInt(e.slot);
      if(!roster[no] || !Domain.enrolled(roster[no], date)) return;
      if(!markDate) markDate = date;   /* 受理した記録の日（先生への day 応答に使う） */
      /* 休みの切替：{abs:true}=休み、{abs:false}=出席に戻す（児童の名前セルのタップ）
         書き換えるのは「欠席」シートだけ。マスの記録は残るので、戻すと元どおり見える */
      if(e.abs === true || e.abs === false){
        var ai = -1;
        for(var z = 0; z < absRows.length; z++){
          if(Domain.asDate(absRows[z][0]) === date && Domain.toInt(absRows[z][1]) === no){ ai = z; break; }
        }
        if(e.abs && ai < 0){ absRows.push([date, no]); absDirty = true; }
        else if(!e.abs && ai >= 0){ absRows.splice(ai, 1); absDirty = true; }
        return;
      }
      var items = date === date0 ? (days[date] || dailyItems(slots)) : days[date];
      if(!items || !items.some(function(it){ return it.slot === slot; })) return;
      if(!Domain.OP[e.op]) return;
      /* 先生の印は教師アカウントだけが立てる（児童側から 'teacher' を名乗られない） */
      var via = (e.via === "teacher" && isTeacher) ? "teacher" : "tap";
      var at = Number(e.at) + skew;
      if(!isFinite(at) || at > now + 5 * 60000 || at < now - 8 * 86400000) at = now;
      if(date === date0) ensureDay(date, days, slots);
      var key = date + "|" + no, idx = recIdx[key], row;
      if(idx == null){
        row = [date, String(no), "", "", "", "", "", "", "", "", ""];
        idx = nextIdx++; recIdx[key] = idx; recs[idx] = row; fresh.push(idx); isFresh[idx] = true;
      }else{
        row = recs[idx];
      }
      var cell = recCellText(e.op, via, date === date0 ? at : null);
      if(row[1 + slot] !== cell){
        row[1 + slot] = cell;
        /* この送信で足す行は append で書く。2つめ以降の記録で putRows すると行が二重になる */
        if(!isFresh[idx]) dirty[idx] = true;
      }
    });
    /* 変わった行は連続する並びに束ねて一度に書き戻す（9マスで1 RPC） */
    var di = Object.keys(dirty).map(Number).sort(function(a, b){ return a - b; });
    var p = 0;
    while(p < di.length){
      var q = p;
      while(q + 1 < di.length && di[q + 1] === di[q] + 1) q++;
      var run = [];
      for(var j = di[p]; j <= di[q]; j++) run.push(recs[j]);
      P.putRows("記録", di[p], run);
      p = q + 1;
    }
    P.append("記録", fresh.map(function(i){ return recs[i]; }));
    if(absDirty) P.replace("欠席", absRows);
    if(absRows){
      absList = absRows.map(function(r){
        return {date:Domain.asDate(r[0]), no:Domain.toInt(r[1])};
      }).filter(function(a){ return a.date && a.no; });
    }
    /* 応答用の events はロック内で読んだ・足した行から作る（再読しない）。
       recs には want の行と今回新しく足した行が入っている */
    var evEnt = [];
    Object.keys(recs).forEach(function(k){
      var r = recs[k];
      if(r && Domain.asDate(r[0]) === date0) evEnt.push({i:Number(k), row:r});
    });
    events = eventsOf(evEnt);
    /* 先生が直した日の events も同じ行から作る（きょうなら使い回す） */
    if(markDate){
      dayEvents = markDate === date0 ? events : eventsOf(
        Object.keys(recs).map(Number).filter(function(i){
          return recs[i] && Domain.asDate(recs[i][0]) === markDate;
        }).map(function(i){ return {i:i, row:recs[i]}; }));
    }
  });
  if(!absList) absList = readAbsences();
  /* 自分を「休み」にした係には、ここから先の名簿を返さない */
  shut = helperShut(who, MARK_GRACE, absList);
  if(shut){ shut.processed = processed; return shut; }
  var onlyDay = !!(opts && opts.onlyDay && isTeacher);
  var out = {v:API_VER, processed:processed};
  if(!onlyDay){
    var hst = helperState({days:days, slots:slots, roster:rosterList, settings:settings,
                           events:events, absences:absList});
    out.state = forHelper(hst, who, opts && opts.ip);
    try{ P.cachePut("hstate", JSON.stringify(hst), 60); }catch(err){}
  }
  /* 先生が「今日の表」から直したときは、直した日の表も一緒に返す
     （返さないと先生側は apiTeacherDay をもう1往復していた） */
  if(isTeacher && markDate)
    out.day = teacherDay(markDate, {days:days, slots:slots, roster:rosterList,
                                    events:dayEvents, absences:absList,
                                    exemptions:readExemptions()});
  return out;
}

function log(kind, detail, email){
  P.append("操作記録", [[Domain.jstStamp(P.now()), kind,
                         String(detail || "").slice(0, 200), email || ""]]);
}

/* ── 先生の画面 ───────────────────────────── */
/* マスター表はキャッシュを使う（アプリ経由の書き込み時は dropCache で即時消去される）。
   手動更新などシート直編集を取り込みたいときだけ raw=1 を渡す。
   ctx に読み込み済みの表を渡すと、読み直さない（apiMark から） */
function teacherDay(date, ctx, raw){
  ctx = ctx || {};
  if(!raw && !ctx.days) preloadAll([todayKey()]);
  var d0 = today();
  var days = ctx.days || readDays(raw), slots = ctx.slots || readSlots(raw);
  var f = itemsFor(date, days, slots);
  var items = f.draft && date !== d0 ? [] : f.items;
  var roster = rosterOn(ctx.roster || readRoster(raw), date), absences = ctx.absences || readAbsences(raw);
  var cells = Domain.dayDetail({date:date, items:items, roster:roster,
                                events:ctx.events || readEvents(date, date),
                                absences:absences, exemptions:ctx.exemptions || readExemptions(raw)});
  var out = {v:API_VER, date:date, wd:Domain.weekday(date), today:d0, hasDay: !f.draft, skip: !!readSkips(raw)[date],
          items:items, slots:slots, roster:roster, cells:cells,
          absent: absences.filter(function(a){ return a.date === date; }).map(function(a){ return a.no; }),
          ranges: PAST ? {} : dayRanges(date, days, raw)};
  out.rev = stateRev(out);
  return out;
}
function apiTeacherDay(date, raw, lastRev){
  teacher();
  var d = teacherDay(Domain.asDate(date) || today(), null, raw);
  if(lastRev && d.rev === lastRev) return {v:API_VER, unchanged:true, rev:d.rev};
  return d;
}
/* 立体の座席の並び。座席の形を選んだ時だけ読む（ほかの画面の読み込みを重くしない）。
   持つのは番号と机の位置だけ */
function apiSeats(){ teacher(); return {v:API_VER, seats:readSeats(), log:readSeatLog()}; }
/* 係の画面で座席表を出した時だけ読む。閉室中は返さない（apiToday と同じ関門）。返すのは番号と机の位置だけで、氏名は apiToday の決まりに従う */
function apiSeatsHelper(){ return helperShut(guard()) || {v:API_VER, seats:readSeats()}; }
function readSeats(){
  return yearRows("座席").map(function(r){ return [Domain.toInt(r[0]), Number(r[1]), Number(r[2])]; })
    .filter(function(s){ return s[0] && isFinite(s[1]) && isFinite(s[2]); });
}
/* 席替えの回を、古い順に。番号は年度で別の子になるので、その年度の分だけ */
function seatAt(s){ var m = /^(\d{4})\D(\d{1,2})\D(\d{1,2})(?:\D+(\d{1,2}):(\d{2}))?/.exec(String(s)); return m ? m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2) + " " + ("0" + (m[4] || 0)).slice(-2) + ":" + (m[5] || "00") : ""; }
function readSeatLog(){
  var by = {}, lo = Domain.yearStart(today());
  P.rows("座席の記録").forEach(function(r){
    var at = seatAt(r[0]), s = [Domain.toInt(r[1]), Number(r[2]), Number(r[3])];
    if(at && Domain.yearStart(at.slice(0, 10)) === lo && s[0] && isFinite(s[1]) && isFinite(s[2])) (by[at] = by[at] || []).push(s);
  });
  return Object.keys(by).sort().map(function(at){ return {at:at, seats:by[at]}; });
}
/* log＝貼った「席」シートの全部の回 [[決めた日時, 番号, 横, 縦]]。あれば記録をそれに合わせ、無ければ、いま入れた席を1回分として足す */
function apiSaveSeats(seats, log){
  teacher();
  var seen = {}, rows = (seats || []).map(function(s){
    var no = Domain.toInt(s && s[0]), x = Math.round(Number(s && s[1])), y = Math.round(Number(s && s[2]));
    if(!no || no < 1 || !isFinite(x) || !isFinite(y)) throw new Error("席が読めません。");
    if(seen[no] || seen[x + "," + y]) throw new Error("同じ番号か、同じ場所の席が2つあります。");
    seen[no] = seen[x + "," + y] = true;
    return [no, x, y];
  });
  if(!rows.length) throw new Error("席に児童がいません。");
  var add = (Array.isArray(log) ? log : []).slice(0, 6000).map(function(r){ return [seatAt(r && r[0]), Domain.toInt(r && r[1]), Math.round(Number(r && r[2])), Math.round(Number(r && r[3])), "席替え"]; })
    .filter(function(r){ return r[0] && r[1] && isFinite(r[2]) && isFinite(r[3]); });
  P.lock(function(){
    var old = P.rows("座席の記録").slice(), years = {}, now = Domain.jstStamp(P.now()).slice(0, 16);
    add.forEach(function(r){ years[Domain.yearStart(r[0].slice(0, 10))] = true; });
    if(add.length) old = old.filter(function(r){ return r[4] === "手" || !years[Domain.yearStart(seatAt(r[0]).slice(0, 10))]; });
    else{
      add = rows.map(function(r){ return [now].concat(r, "手"); });
      old = old.filter(function(r){ return !(r[4] === "手" && seatAt(r[0]) === now); });
    }
    var all = old.concat(add.map(function(r){ return [r[0].replace(/-/g, "/")].concat(r.slice(1)); }));   /* 日時の書き方は「席」シートと同じ */
    all.sort(function(a, b){ return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    P.replace("座席", rows); P.replace("座席の記録", all);
  });
  return apiSeats();
}
/* date か、その後で最初の登校日。土日・祝日・長い休みをとばす（宿題の範囲を割り当てる日と同じ決まり） */
function openDay(date, rule){
  for(var i = 0, d = date; i < 60; i++, d = Domain.addDays(d, 1)) if(!Domain.dayShut(d, rule)) return d;
  return Domain.schoolDay(date);
}
/* 「今日と明日」を1回で返す。表は1回だけ読み、記録も2日分を1回で読む */
function apiTeacherHome(opened, raw){
  var who = teacher();
  if(opened) try{ log("先生の画面を開いた", "", who.email); }catch(err){}
  if(raw){ P.forget([todayKey()]); raw = 0; }
  preloadAll([todayKey(), "years"]);
  var rule = readSettings(raw).open, d1 = openDay(today(), rule), d2 = openDay(Domain.addDays(d1, 1), rule);
  var ctx = {days:readDays(raw), slots:readSlots(raw), roster:readRoster(raw),
             absences:readAbsences(raw), exemptions:readExemptions(raw)};
  var evs = readEvents(d1, d2);
  function on(d){
    var c = {};
    Object.keys(ctx).forEach(function(k){ c[k] = ctx[k]; });
    c.events = evs.filter(function(e){ return e.date === d; });
    return teacherDay(d, c, raw);
  }
  return {v:API_VER, h1:on(d1), h2:on(d2), years:P.years(raw)};
}
/* 1日分の品目を「日の品目」の行にする。空なら「提出物なし」の行 */
function dayRows(date, items){
  var seen = {}, rows = [];
  (items || []).forEach(function(it){
    var s = Domain.toInt(it && it.slot), name = String(it && it.name || "").trim().slice(0, 20);
    if(s == null || s < 1 || s > Domain.SLOTS || !name || seen[s]) return;
    seen[s] = true; rows.push([date, s, name]);
  });
  if(!rows.length) rows.push([date, 0, "提出物なし"]);
  return rows;
}
function apiSaveDay(date, items){
  teacher();
  date = Domain.asDate(date);
  if(!date) throw new Error("日付が読めません。");
  var by = {}; by[date] = dayRows(date, items);
  P.lock(function(){ putDays(by); });
  return apiTeacherDay(date);
}
/* 何日分かの品目を書く。by＝{日付: dayRows の行}。P.lock の中で呼ぶ。
   きょうから後の日は、範囲も合わせる：外した冊子の範囲は次の日へ送り、戻した冊子の範囲は早める（範囲を失わない） */
function putDays(by){
  var days = readDaysRows(), rule = readSettings().open, all = readRangeRows(), d0 = today(), moved = {};
  Object.keys(by).sort().forEach(function(d){
    var had = days[d];
    days[d] = by[d].filter(function(r){ return r[1] > 0; }).map(function(r){ return {slot:r[1], name:r[2]}; });
    if(d >= d0) Domain.RANGED.forEach(function(name){
      var mine = moved[name] || all.filter(function(r){ return r.name === name; }), on = hasBook(days[d], name), to = mine;
      if(!mine.length) return;
      if(!on) to = Domain.rangePush(mine, rangeDays(name, d, days, rule), d);
      else if(had && !hasBook(had, name)) to = Domain.rangePull(mine, d);
      if(to !== mine) moved[name] = to;
    });
  });
  var keep = P.rows("日の品目").filter(function(r){ return !by[Domain.asDate(r[0])]; }), rows = [];
  Object.keys(by).sort().forEach(function(d){ rows = rows.concat(by[d]); });
  P.replace("日の品目", keep.concat(rows));
  Object.keys(moved).forEach(function(name){ putRanges(name, moved[name]); });
}
/* ── カレンダー ─────────────────────────────
   1か月分。決めた日はそのとおり、まだの日は「いつも出す」の見込み（set=false）。今年度の終わりまで決められる */
function apiCal(ym, raw){
  teacher();
  var d0 = today(), lo = Domain.yearStart(d0), hi = (Number(lo.slice(0, 4)) + 1) + "-03-31", m = /^(\d{4})-(\d{2})$/.exec(String(ym || "")) ? ym : d0.slice(0, 7);
  if(m < lo.slice(0, 7)) m = lo.slice(0, 7);
  if(m > hi.slice(0, 7)) m = hi.slice(0, 7);
  if(!raw) preloadAll();
  var days = readDays(raw), slots = readSlots(raw), skip = readSkips(raw), rule = readSettings(raw).open, rows = readRanges(raw), by = {}, out = [];
  Domain.RANGED.forEach(function(name){
    Domain.rangeSpans(rows.filter(function(r){ return r.name === name; })).forEach(function(s){
      s.dates.forEach(function(d, i){ if(d.slice(0, 7) === m) (by[d] = by[d] || {})[name] = {text:Domain.rangeText(s.r), nth:i + 1, of:Domain.rangeRep(name) ? s.dates.length : 0}; });
    });
  });
  for(var d = m + "-01"; d.slice(0, 7) === m; d = Domain.addDays(d, 1)){
    var shut = Domain.dayShut(d, rule), set = !!days[d], wd = Domain.weekday(d);
    if((wd === "土" || wd === "日") && !(days[d] || []).length) continue;
    out.push({date:d, wd:wd, set:set, shut:shut ? shut.name || {holiday:"祝日", wknd:"休み"}[shut.k] || "休みの日" : "", skip:!!skip[d], ranges:by[d] || {},
              items:set ? days[d] : shut || d < d0 ? [] : dailyItems(slots).map(function(it){ return {slot:it.slot, name:it.name}; })});
  }
  return {v:API_VER, ym:m, today:d0, lo:lo.slice(0, 7), hi:hi.slice(0, 7), slots:slots, days:out};
}
/* カレンダーから決める。list は [{date, items}]。過ぎた日も直せる（範囲が動くのは、きょうから後だけ） */
function apiCalSave(list, ym){
  teacher();
  var lo = Domain.yearStart(today()), hi = (Number(lo.slice(0, 4)) + 1) + "-03-31", by = {};
  (Array.isArray(list) ? list : []).slice(0, 40).forEach(function(x){
    var d = Domain.asDate(x && x.date);
    if(!d || d < lo || d > hi) throw new Error("今年度の日だけ決められます。");
    by[d] = dayRows(d, x.items);
  });
  if(Object.keys(by).length) P.lock(function(){ putDays(by); });
  return apiCal(ym);
}
/* その日を「チェックできなかった日」にする・戻す。宿題と範囲、入っている記録は変えない。cal を渡すとカレンダーで返す */
function apiSkipDay(date, on, cal){
  teacher();
  date = Domain.asDate(date);
  if(!date || date > today() || date < Domain.yearStart(today())) throw new Error("今年度の、きょうまでの日だけ選べます。");
  P.lock(function(){
    var keep = P.rows("未チェック").filter(function(r){ return r[0] !== "" && Domain.asDate(r[0]) !== date; });
    P.replace("未チェック", on ? keep.concat([[date]]) : keep);
  });
  return cal ? apiCal(cal) : apiTeacherDay(date);
}
/* ── 宿題の範囲（漢字ドリル・計算ドリル） ─────────────
   係は「出したかどうか」だけを見るので、係の画面には出さない（先生の画面と、校務盤の連絡帳が使う） */
function readRanges(raw){
  return P.cachedRows("範囲", readRangeRows, raw);
}
function readRangeRows(){
  return P.rows("範囲").map(function(r){
    return {date:Domain.asDate(r[0]), name:String(r[1] || "").trim(), a:Domain.toInt(r[2]), b:Domain.toInt(r[3]), unit:String(r[4] || "").trim(), page:Domain.toInt(r[5]) || 0, seq:Domain.toInt(r[6]) || 0};
  }).filter(function(r){ return r.date && r.name && r.a && r.b; });
}
function readPlans(raw){
  return P.cachedRows("範囲の計画", readPlanRows, raw);
}
function readPlanRows(){
  var by = {};
  P.rows("範囲の計画").forEach(function(r){
    by[String(r[0]).trim()] = {unit:String(r[1] || "").trim(), per:Domain.toInt(r[2]) || 0, goal:Domain.asDate(r[3]) || "", rep:Domain.toInt(r[4]) || 0, to:Domain.toInt(r[5]) || 0};
  });
  return by;
}
function hasBook(list, name){ return (list || []).some(function(it){ return it.name === name; }); }
/* その冊子を集める日（date から年度末まで）。品目を決めた日はそのとおり、まだの日は登校日 */
function rangeDays(name, date, days, rule){
  var out = [], end = (Number(Domain.yearStart(date).slice(0, 4)) + 1) + "-03-31";
  for(var d = date; d <= end; d = Domain.addDays(d, 1))
    if(days[d] ? hasBook(days[d], name) : !Domain.dayShut(d, rule)) out.push(d);
  return out;
}
/* その日の範囲と、その日から後の残り。left＝日数・量、end＝最後の日、late＝テストに間に合わない日数 */
function dayRanges(date, days, raw){
  var rows = readRanges(raw), plans = readPlans(raw), out = {};
  Domain.RANGED.forEach(function(name){
    var mine = rows.filter(function(r){ return r.name === name && r.date >= date; }).sort(function(x, y){ return x.date < y.date ? -1 : 1; });
    if(!mine.length) return;
    var now = mine[0].date === date ? mine[0] : null, goal = (plans[name] || {}).goal;
    var span = Domain.rangeRep(name) && now && Domain.rangeSpans(rows.filter(function(r){ return r.name === name; })).filter(function(s){ return s.dates.indexOf(date) >= 0; })[0];
    out[name] = {text:Domain.rangeText(now), nth:span ? span.dates.indexOf(date) + 1 : 0, of:span ? span.dates.length : 0, left:mine.length,
                 sum:Domain.rangeRep(name) ? 0 : mine.reduce(function(n, r){ return n + r.b - r.a + 1; }, 0),
                 unit:mine[0].unit, end:mine[mine.length - 1].date, goal: goal && goal >= date ? goal : "",
                 late: goal && goal >= date ? mine.filter(function(r){ return r.date > goal; }).length : 0};
  });
  return out;
}
/* その冊子の行だけを入れ替える。P.lock の中で呼ぶ */
function putRanges(name, rows){
  var keep = P.rows("範囲").filter(function(r){ return r[0] !== "" && String(r[1]).trim() !== name; });
  P.replace("範囲", keep.concat(rows.map(function(r){ return [r.date, name, r.a, r.b, r.unit, r.page || "", r.seq || ""]; })));
}
/* 範囲の画面。冊子ごとに、きょうからの行と、割り当てられる日 */
function apiRanges(raw){
  teacher();
  if(!raw) preloadAll();
  var d0 = today(), days = readDays(raw), slots = readSlots(raw), rows = readRanges(raw), plans = readPlans(raw), rule = readSettings(raw).open;
  return {v:API_VER, today:d0, first:openDay(Domain.addDays(openDay(d0, rule), 1), rule), units:Domain.RANGE_UNITS,
    books:Domain.RANGED.map(function(name){
      var p = plans[name] || {}, mine = rows.filter(function(r){ return r.name === name; }), slot = slots.filter(function(s){ return s.name === name; })[0];
      var rep = Domain.rangeRep(name);
      return {name:name, color:(slot || {}).color || "", rep:rep ? p.rep || 3 : 0, unit:rep ? "番" : p.unit || Domain.RANGE_UNITS[0], per:p.per || (rep ? 10 : 0), to:rep ? p.to || 20 : 0, goal:p.goal || "",
              spans:rep ? Domain.rangeSpans(mine).filter(function(s){ return s.dates[s.dates.length - 1] >= d0; }) : [],
              done:mine.filter(function(r){ return r.date < d0; }).reduce(function(m, r){ return Math.max(m, r.b); }, 0),
              rows:mine.filter(function(r){ return r.date >= d0; }).sort(function(x, y){ return x.date < y.date ? -1 : 1; }),
              days:rangeDays(name, d0, days, rule)};
    })};
}
function rangeBook(name){ if(Domain.RANGED.indexOf(name) < 0) throw new Error("範囲を決められるのは、" + Domain.RANGED.join("・") + "です。"); return name; }
/* 範囲を決める。start から後の、その冊子の範囲を置き換える（それより前は残す）。from が空なら、start から後を消すだけ */
function apiRangeSave(x){
  teacher();
  x = x || {};
  var name = rangeBook(x.name), start = Domain.asDate(x.start), a = Domain.toInt(x.from), b = Domain.toInt(x.to), per = Domain.toInt(x.per),
      goal = Domain.asDate(x.goal) || "", unit = Domain.RANGE_UNITS.indexOf(x.unit) >= 0 ? x.unit : Domain.RANGE_UNITS[0], clear = x.from === "" || x.from == null,
      many = Domain.rangeRep(name), rep = many ? Domain.toInt(x.rep) : 1, sheets = many ? Domain.toInt(x.sheets) : 1;
  if(many) unit = "番";
  if(!start || start < today()) throw new Error("最初の日は、きょうか、きょうより後にしてください。");
  if(!clear && (!a || !b || !per || a < 1 || b < a || per < 1 || b > 999)) throw new Error("始め・終わり・1日の量を、数で入れてください。");
  if(!clear && (!sheets || sheets < 1 || sheets > 60 || !rep || rep < 1 || rep > 20)) throw new Error("何ページ分かと、くり返す日数を、数で入れてください。");
  P.lock(function(){
    var rows = readRangeRows().filter(function(r){ return r.name === name && r.date < start; });
    if(!clear){
      var f = Domain.rangeFill(rangeDays(name, start, readDaysRows(), readSettings().open), {a:a, b:b, per:per, unit:unit, rep:rep, sheets:sheets, seq:many ? rows.reduce(function(m, r){ return Math.max(m, r.seq); }, 0) + 1 : 0});
      if(f.rest) throw new Error("今年度のうちに終わりません。" + f.rest + "日分が残ります。");
      rows = rows.concat(f.rows);
    }
    putRanges(name, rows);
    var was = readPlans(true)[name] || {};
    P.replace("範囲の計画", P.rows("範囲の計画").filter(function(r){ return r[0] !== "" && String(r[0]).trim() !== name; })
      .concat([[name, clear ? was.unit || unit : unit, clear ? was.per || "" : per, clear ? "" : goal, clear ? was.rep || "" : many ? rep : "", clear ? was.to || "" : many ? b : ""]]));
  });
  return apiRanges();
}
/* その日の範囲を1日ずらす（by＝1）・範囲の無い日へ早める（by＝-1） */
function apiRangeShift(name, date, by){
  teacher();
  rangeBook(name); date = Domain.asDate(date);
  if(!date || date < today()) throw new Error("きょうより前の範囲は動かせません。");
  P.lock(function(){
    var all = readRangeRows().filter(function(r){ return r.name === name; });
    putRanges(name, by > 0 ? Domain.rangePush(all, rangeDays(name, date, readDaysRows(), readSettings().open), date) : Domain.rangePull(all, date));
  });
  return apiRanges();
}
/* 漢字ドリル：同じ所をくり返す日数を、1日ふやす（by＝1）・へらす（by＝-1） */
function apiRangeStretch(name, date, by){
  teacher();
  rangeBook(name); date = Domain.asDate(date);
  if(!date || date < today()) throw new Error("きょうより前の範囲は動かせません。");
  P.lock(function(){
    var all = readRangeRows().filter(function(r){ return r.name === name; });
    putRanges(name, Domain.rangeStretch(all, rangeDays(name, today(), readDaysRows(), readSettings().open), date, by > 0 ? 1 : -1));
  });
  return apiRanges();
}
/* 漢字ドリル：練習の seq 枚目の、ページ番号を入れる（後からでよい。空なら消す）。日程は変わらない */
function apiRangePage(name, seq, page){
  teacher();
  rangeBook(name); seq = Domain.toInt(seq); var n = String(page == null ? "" : page).trim() === "" ? 0 : Domain.toInt(String(page).normalize("NFKC"));
  if(!seq || n == null || n < 0 || n > 999) throw new Error("ページを、数で入れてください。");
  P.lock(function(){
    putRanges(name, readRangeRows().filter(function(r){ return r.name === name; }).map(function(r){ if(r.seq === seq) r.page = n; return r; }));
  });
  return apiRanges();
}
/* 学期の一覧。既定は今の学期（「集計の開始日」がそれより後ならその日）から、きのうまで。
   きょうは入力の途中で空白が残っているので入れない */
function apiTerm(from, to){
  teacher();
  preloadAll();
  var st = readSettings(), d0 = today(), last = Domain.addDays(d0, -1), ts = Domain.termStart(d0);
  from = sinceYear(Domain.asDate(from) || (st.from > ts && !PAST ? st.from : ts));
  to = Domain.asDate(to) || last;
  if(to > last) to = last;
  var roster = readRoster().filter(function(s){ return !(s.out && s.out < d0); });   /* 図は、いまの学級の児童だけ */
  return {v:API_VER, from:from, to:to, today:d0, ratePct:st.ratePct, slots:readSlots(),
          roster:roster.map(function(r){ return {no:r.no, name:r.name}; }),
          days:Domain.termView({from:from, to:to, days:countDays(), roster:roster, events:readEvents(from, to),
                                absences:readAbsences(), exemptions:readExemptions()})};
}
/* 何日分かの品目をまとめて直す。list は [{date, items:[{slot,name}]}]。
   書くのは「日の品目」だけで、「記録」のセルは消さない（品目を戻せば元どおり数える） */
function apiSaveDays(list, from, to){
  teacher();
  var d0 = today(), lo = Domain.yearStart(d0), by = {}, rows = [];
  (Array.isArray(list) ? list : []).forEach(function(x){
    var d = Domain.asDate(x && x.date);
    if(!d || d < lo || d >= d0) throw new Error("今年度の、きのうまでの日だけ直せます。");
    by[d] = dayRows(d, x.items);
  });
  Object.keys(by).sort().forEach(function(d){ rows = rows.concat(by[d]); });
  if(rows.length) P.lock(function(){
    var keep = P.rows("日の品目").filter(function(r){ return !by[Domain.asDate(r[0])]; });
    P.replace("日の品目", keep.concat(rows));
  });
  return apiTerm(from, to);
}
/* nos＝画面で欠席になっている番号、was＝その画面を開いた時に欠席だった番号。
   変えた人だけを書く（開いたままの古い画面から保存しても、校務盤や別の端末で入れた欠席を消さない）。
   was が無いのは、前の版の画面。その時だけ、画面の一覧にそろえる */
function apiSetAbsent(date, nos, was){
  teacher();
  date = Domain.asDate(date);
  if(!date) throw new Error("日付が読めません。");
  function set(list){ var o = {}; (list || []).forEach(function(n){ n = Domain.toInt(n); if(n) o[n] = true; }); return o; }
  var on = set(nos), old = Array.isArray(was) ? set(was) : null;
  P.lock(function(){
    var keep = [], now = {};
    P.rows("欠席").forEach(function(r){ if(Domain.asDate(r[0]) !== date){ if(r[0] !== "") keep.push(r); } else if(Domain.toInt(r[1])) now[Domain.toInt(r[1])] = true; });
    if(old) Object.keys(old).forEach(function(n){ if(!on[n]) delete now[n]; });
    else now = {};
    Object.keys(on).forEach(function(n){ if(!old || !old[n]) now[n] = true; });
    P.replace("欠席", keep.concat(Object.keys(now).map(function(n){ return [date, Number(n)]; })));
  });
  return apiTeacherDay(date);
}
/* 係の画面を開ける児童。いつまでは学期末（3/31・8/31・12/31）が上限。
   空のまま保存すると学期末の日付が入る（Gate.who と同じ決まり）。
   Gate.who も同じ "t:係" キャッシュを生配列形式で読むので、キャッシュには生配列を入れ、
   active 判定は毎回 today() で計算する。 */
function readHelpers(raw){
  var t = today();
  var rows = P.cachedRows("係", function(){ return P.rows("係"); }, raw);
  return rows.map(function(r){
    var e = Gate.norm(r[0]);
    if(!e || e.indexOf("@") < 0) return null;
    var until = Domain.asDate(r[1]);
    return {email:e, until:until, memo:String(r[2] || ""), active: !!(until && t <= until)};
  }).filter(function(x){ return !!x; });
}
function apiSetup(raw){
  teacher();
  if(raw){ P.forget(); raw = 0; }
  preloadAll(["係"]);
  return {v:API_VER, roster:readRoster(raw), slots:readSlots(raw), exemptions:readExemptions(raw),
          helpers:readHelpers(raw),
          settings:readSettings(raw), netSeen:readNetSeen(),
          icons:Domain.ITEM_ICONS, sheetUrl:P.sheetUrl(), today:today()};
}

function apiSaveSlots(slots){
  teacher();
  var by = {};
  (slots || []).forEach(function(s){
    var n = Domain.toInt(s && s.slot);
    if(n != null && n >= 1 && n <= Domain.SLOTS) by[n] = s;
  });
  var rows = [];
  for(var n = 1; n <= Domain.SLOTS; n++){
    var s = by[n] || {};
    var icon = Domain.ITEM_ICONS.indexOf(String(s.icon)) >= 0 ? String(s.icon) : Domain.ITEM_ICONS[n - 1];
    var name = String(s.name || "").trim().slice(0, 20);
    rows.push([n, name, icon, s.daily && name ? "○" : "",
               Domain.ITEM_COLORS.indexOf(String(s.color)) >= 0 ? String(s.color) : ""]);
  }
  P.lock(function(){ P.replace("品目", rows); });
  return apiSetup();
}
function apiSaveExemptions(list){
  teacher();
  var rows = [];
  (list || []).slice(0, 500).forEach(function(x){
    var no = Domain.toInt(x && x.no);
    if(!no) return;
    var slot = Domain.toInt(x.slot) || 0;
    var from = Domain.asDate(x.from), to = Domain.asDate(x.to);
    if(from && to && to < from){ var t = from; from = to; to = t; }
    rows.push([from, to, no, slot || "", String(x.memo || "").slice(0, 100)]);
  });
  P.lock(function(){ P.replace("免除", rows); });
  return apiSetup();
}
/* 係の指定は児童の番号で受ける。メアドは名簿から引く（先生はアドレスを打たない）。
   新しく選んだ子の期限は until（空なら学期末）。すでに係の子は今の期限とメモを残す */
function apiSaveHelpers(nos, until){
  teacher();
  var byNo = {};
  var d0 = today();
  readRoster(1).forEach(function(s){ if(s.email && !(s.out && s.out < d0)) byNo[s.no] = s; });
  var prev = {};
  P.rows("係").forEach(function(r){
    var e = Gate.norm(r[0]);
    if(e) prev[e] = {until:Domain.asDate(r[1]), memo:String(r[2] || "")};
  });
  var cap = Domain.termEnd(today()), nu = Domain.asDate(until);
  var rows = [], seen = {};
  (nos || []).slice(0, 100).forEach(function(x){
    var no = Domain.toInt(x), s = no && byNo[no];
    if(!s || seen[s.email]) return;
    seen[s.email] = true;
    /* まだ切れていない期限はそのまま残す。切れた期限・新規は until（空なら学期末） */
    var pu = prev[s.email] && prev[s.email].until;
    var u = (pu && today() <= pu) ? pu : (nu || cap);
    if(s.out && u > s.out) u = s.out;   /* 転出する児童は、最後に登校する日まで */
    rows.push([s.email, (u && u < cap) ? u : cap, (prev[s.email] ? prev[s.email].memo : "").slice(0, 60)]);
  });
  rows.sort(function(a, b){ return a[0] < b[0] ? -1 : 1; });
  P.lock(function(){ P.replace("係", rows); });
  return apiSetup();
}
/* ── 転入・転出 ─────────────────────────────
   名簿の行は消さない・書き換えない（足すだけ）。日付は「転入転出」シートに持ち、
   空にすれば取り消せる。 */
function moveDate(date){
  var d = Domain.asDate(date), lo = Domain.yearStart(today());
  if(!d) throw new Error("日付を入れてください。");
  if(d < lo || Domain.yearStart(d) !== lo) throw new Error("今年度の日付を入れてください。");
  return d;
}
/* 1人分の日付を書く。P.lock の中で呼ぶ。前の年度の行は、同じ番号なら今年度の値で上書きする */
function putMove(no, kind, date){
  var m = readMoves(1)[no] || {in:"", out:""};
  m[kind] = date;
  if(m.in && m.out && m.out < m.in) throw new Error("最後に登校する日が、最初に登校した日より前になっています。");
  var keep = P.rows("転入転出").filter(function(r){ return Domain.toInt(r[0]) !== no; });
  P.replace("転入転出", m.in || m.out ? keep.concat([[no, m.in, m.out]]) : keep);
}
/* kind は in（最初に登校した日）/ out（最後に登校する日）。date が空なら取り消す */
function apiSaveMove(no, kind, date){
  teacher();
  no = Domain.toInt(no);
  if(kind !== "in" && kind !== "out") throw new Error("操作が読めません。");
  date = date ? moveDate(date) : "";
  P.lock(function(){
    var s = readRoster(1).filter(function(x){ return x.no === no; })[0];
    if(!s) throw new Error("名簿にいない児童です。");
    putMove(no, kind, date);
    if(kind !== "out" || !s.email) return;
    /* 係の期限を最後に登校する日までに縮める。転出を取り消したら、縮めた分を学期末に戻す */
    var hit = false, cap = Domain.termEnd(today());
    var rows = P.rows("係").map(function(r){
      if(Gate.norm(r[0]) !== s.email) return r;
      var u = Domain.asDate(r[1]);
      if(s.out && u === s.out) u = cap;
      if(date && u > date) u = date;
      if(u === Domain.asDate(r[1])) return r;
      hit = true;
      return [r[0], u, r[2]];
    });
    if(hit) P.replace("係", rows);
  });
  return apiSetup(1);
}
/* ── 年度替わり（このアプリだけで行う時） ──────────────
   校務盤（homeroom-tools の apps/homeroom-hub/src/server/roster.gs の homework・fold）が名簿を配る時と、同じ結果にする。
   片方の決まり（写すシート・空けるシート）を変えたら、両方を直す。
   前の年度の控えを全部作る → 確かめる → 空ける → 名簿、の順。名簿が最後なので、途中で止まっても、もう一度押せば続きから進む */
var TURN_KEEP = ["名簿", "転入転出", "免除", "座席", "品目"], TURN_EMPTY = ["転入転出", "免除", "座席"];
/* 貼った文から 番号・氏名・アドレス（あれば学年と組）を読む。氏名より前にある最後の数字が番号 */
function turnRead(text){
  var out = [], seen = {}, cls = {}, grade = 0, room = 0;
  String(text || "").slice(0, 60000).split(/\r?\n/).forEach(function(line){
    if(!line.trim()) return;
    var c = line.split("\t").map(function(x){ return x.normalize("NFKC").trim(); });
    if(c.length === 1){ var m = /^(\d{1,2})[\s.,:番]+([^@]+?)(?:\s+(\S+@\S+))?$/.exec(c[0]); if(m) c = [m[1], m[2], m[3] || ""]; }
    var at = -1;
    c.some(function(x, i){ if(x && x.indexOf("@") < 0 && !/^\d+[年組番]?$/.test(x)){ at = i; return true; } return false; });
    var nums = c.slice(0, Math.max(0, at)).filter(function(x){ return /^\d{1,2}[年組番]?$/.test(x); }).map(function(x){ return parseInt(x, 10); });
    if(!nums.length){ if(at >= 0 && !/番号|氏名|名前|アドレス|メール|学年|^\d+年\s*\d+組/.test(line.normalize("NFKC"))) throw new Error("番号の読めない行があります：" + c[at].slice(0, 20)); return; }
    var no = nums[nums.length - 1], name = c[at].replace(/\s+/g, " ").replace(/^[=+\-@']+/, "").slice(0, 40), mail = Gate.norm(c.filter(function(x){ return x.indexOf("@") > 0; })[0] || "");
    if(mail && !/^[0-9]{8}@kyoiku\.edu\.nishi\.or\.jp$/.test(mail)) mail = "";
    if(nums.length >= 3){ grade = nums[nums.length - 3]; room = nums[nums.length - 2]; cls[grade + "-" + room] = 1; }
    if(Object.keys(cls).length > 1) throw new Error("2つ以上の組が入っています。自分の組の分だけを貼ってください。");
    if(no < 1 || !name) throw new Error("番号か氏名の読めない行があります。");
    if(seen[no]) throw new Error(no + "番が2回あります。");
    seen[no] = true; out.push({no:no, name:name, email:mail});
  });
  if(!out.length) throw new Error("児童が1人も読めませんでした。番号と氏名の列を貼ってください。");
  if(out.length > 60) throw new Error("自分の組の分だけを貼ってください（60人まで）。");
  return {rows: out.sort(function(a, b){ return a.no - b.no; }), grade:grade, cls:room};
}
function turnYear(d){ d = Domain.asDate(d); return d ? Number(Domain.yearStart(d).slice(0, 4)) : 0; }
/* x = {text, grade, cls}。sig が無ければ、することを返すだけ（1件も書かない）。見せた時の sig を付けて呼ぶと、同じ内容の時だけ書く */
function apiYearTurn(x, sig){
  teacher();
  x = x || {};
  var got = turnRead(x.text), grade = got.grade || Domain.toInt(x.grade), cls = got.cls || Domain.toInt(x.cls);
  if(!(grade >= 1 && grade <= 6) || !(cls >= 1 && cls <= 20)) throw new Error("学年と組を入れてください。");
  function plan(){
    var year = turnYear(today()), days = P.cols("記録", 1).concat(P.cols("日の品目", 1)).map(function(r){ return turnYear(r[0]); });
    var past = days.reduce(function(m, y){ return y < year && y > m ? y : m; }, 0), used = P.cols("記録", 1).some(function(r){ return turnYear(r[0]) === year; });
    var have = readRosterRows(), by = {}, bare = function(s){ return s.normalize("NFKC").replace(/\s/g, ""); };
    have.forEach(function(s){ by[s.no] = s; });
    var same = got.rows.filter(function(r){ return by[r.no] && bare(by[r.no].name) === bare(r.name); }), up = same.length * 2 > Math.max(got.rows.length, have.length);
    var rows = got.rows.map(function(r){ var h = up && by[r.no]; return [r.email || (h && bare(h.name) === bare(r.name) ? h.email : ""), grade, cls, r.no, r.name]; });
    var flat = function(list){ return JSON.stringify(list.map(function(r){ return r.map(function(v){ return String(v == null ? "" : v); }); })); };
    var kept = past && P.has("名簿_" + past), p = {year:year, past:past, rows:rows, copy:[], clear:[], say:[], stop:""};
    if(!have.length) past = p.past = 0;
    if(used && !up){ p.stop = "今年度の記録がもうあるので、別の学級の名簿には替えられません。児童の出入りは「転入・転出」で入れてください。"; return p; }
    if(used && (!past || kept)){ p.stop = "今年度の名簿に替わっています。児童の出入りは「転入・転出」で入れてください。"; return p; }
    if(past && (!kept || flat(P.rows("名簿")) === flat(P.rows("名簿_" + past)))){
      TURN_KEEP.forEach(function(n){
        var to = n + "_" + past, src = P.rows(n);
        if(!P.has(to) || (src.length && !P.rows(to).length)) p.copy.push(n);
        else if(TURN_EMPTY.indexOf(n) >= 0 && src.length && flat(src) !== flat(P.rows(to))) p.stop = "「" + to + "」シートがもうあり、いまの「" + n + "」と中身が違います。1件も書かずに止めました。";
      });
      if(p.stop) return p;
      p.say.push(p.copy.length ? past + "年度の控えを作る（" + p.copy.map(function(n){ return n + "_" + past; }).join("・") + "）" : past + "年度の控えは、もうできている");
      if(!used) p.clear = TURN_EMPTY.slice();
    }
    if(used){   /* 持ち上がりで、もう今年度の記録がある：控えだけを作り、学年と組を直す。今年度に入れた免除や座席は残す */
      p.rows = P.rows("名簿").map(function(r){ return Domain.toInt(r[0]) != null || !Domain.toInt(r[3]) ? r : [r[0], grade, cls, r[3], r[4]]; });
      p.say.push("名簿の学年と組を" + grade + "年" + cls + "組にする（今年度の記録がもうあるので、児童・免除・座席はそのまま）");
    }else p.say.push("名簿を" + grade + "年" + cls + "組の" + rows.length + "人（" + rows[0][4] + " 〜 " + rows[rows.length - 1][4] + "）に入れ替える" + (p.clear.length ? "。転入・転出、免除、座席は空にする（記録は残る）" : ""));
    var none = p.rows.filter(function(r){ return !r[0]; }).length;
    if(none && !used) p.say.push("アドレスの無い児童が" + none + "人いる（係に選べない。後から「名簿」シートに入れられる）");
    p.sig = JSON.stringify([year, past, used, p.copy, p.rows]);
    return p;
  }
  if(!sig){ var see = plan(); return {v:API_VER, say:see.say, stop:see.stop, sig:see.stop ? "" : see.sig}; }
  P.lock(function(){
    var p = plan();
    if(p.stop) throw new Error(p.stop);
    if(p.sig !== sig) throw new Error("見せた後に、名簿か記録が変わりました。もう一度「内容を確かめる」を押してください。");
    p.copy.forEach(function(n){ P.replace(n + "_" + p.past, P.rows(n)); });
    p.copy.forEach(function(n){ if(P.tail(n + "_" + p.past, 100000).length !== P.rows(n).length) throw new Error("「" + n + "」の控えを確かめられなかったので、入れ替えていません。もう一度押してください。"); });
    p.clear.forEach(function(n){ P.replace(n, []); });
    P.replace("名簿", p.rows);
    P.cacheDel("years");
    log("年度替わり", p.year + "年度 " + grade + "年" + cls + "組 " + p.rows.length + "人");
  });
  return apiSetup(1);
}
/* 転入生を名簿の終わりに足す。先に名簿シートへ書いてあった児童（番号と氏名が同じ）なら、日付だけを付ける。
   アドレスは8桁の数字だけでもよい。まだ無ければ空でよい（係には選べない） */
function apiAddStudent(x){
  teacher();
  x = x || {};
  var no = Domain.toInt(x.no), name = String(x.name || "").replace(/\s+/g, " ").trim().replace(/^[=+\-@]+/, "").slice(0, 40);
  if(no == null || no < 1 || no > 99) throw new Error("番号は1〜99の数字で入れてください。");
  if(!name) throw new Error("氏名を入れてください。");
  var date = moveDate(x.date), email = Gate.norm(x.email);
  if(/^[0-9]{8}$/.test(email)) email += "@kyoiku.edu.nishi.or.jp";
  if(email && !/^[0-9]{8}@kyoiku\.edu\.nishi\.or\.jp$/.test(email))
    throw new Error("児童のアドレスの形ではありません。8桁の数字だけでも入れられます。");
  function bare(s){ return s.replace(/\s/g, ""); }
  P.lock(function(){
    var list = readRoster(1), was = list.filter(function(s){ return s.no === no; })[0];
    if(was && bare(was.name) !== bare(name))
      throw new Error(no + "番は" + was.name + "さんの記録に使っています。空いている番号を入れてください。");
    if(!was){
      if(email && list.some(function(s){ return s.email === email; })) throw new Error("このアドレスは、名簿のほかの児童に使われています。");
      /* 列の並びは、いまの名簿（アドレスが先頭か、番号が先頭の旧式か）に合わせる */
      var rows = P.rows("名簿"), old = rows.length > 0 && Domain.toInt(rows[0][0]) != null, f = rows[0] || [];
      P.append("名簿", [old ? [no, name, email] : [email, f[1], f[2], no, name]]);
    }
    putMove(no, "in", date);
  });
  return apiSetup(1);
}
/* 開ける時刻と閉じる時刻を確かめて「設定」の行にする。読めない値は保存しない（黙って開いたままにしない） */
function openRows(o){
  var from = Number(o.from), to = Number(o.to);
  if(!(from >= 0 && to <= 1440 && from < to)) throw new Error("閉じる時刻は、開ける時刻より後にしてください。");
  return [["係の画面を開ける時刻", Domain.hhmm(from)], ["係の画面を閉じる時刻", Domain.hhmm(to)]];
}
/* 休みの日の行は、校務盤が書く。ここでは値を変えず、そのまま書き戻す */
var HUB_ROWS = /^(係の画面を閉じる：.+|係の画面を閉じる日|臨時の登校日|臨時の休み)$/;
function apiSaveSettings(s){
  teacher();
  s = s || {};
  var rate = Number(s.ratePct), streak = Number(s.streakMin);
  var rows = [
    ["提出率の目安（%）", isFinite(rate) && rate > 0 && rate <= 100 ? Math.round(rate) : 80],
    ["続けて出ていない日の目安", isFinite(streak) && streak >= 1 ? Math.round(streak) : 3],
    ["係の画面に氏名を出す", s.showNames === false ? "出さない" : "出す"],
    ["集計の開始日", Domain.asDate(s.from || "")],
    ["校内のIP", String(s.netIps || "").slice(0, 200)],
    ["係の画面の見た目", (s.helperLook === undefined ? readSettings(1).helperLook : s.helperLook) === "neumo" ? "ニューモ" : "いつもの"]
  ].concat(openRows(s.open || readSettings(1).open));
  P.lock(function(){ P.replace("設定", rows.concat(P.rows("設定").filter(function(r){ return HUB_ROWS.test(String(r[0]).trim()); }).map(function(r){ return [r[0], r[1]]; }))); });
  return apiSetup();
}

/* 係の画面の見た目だけを変える。ほかの設定は今の値のまま書き戻す */
function apiSaveHelperLook(look){
  teacher();
  var s = readSettings(1);
  s.helperLook = look === "neumo" ? "neumo" : "flat";
  apiSaveSettings(s);
  return {v:API_VER, helperLook:s.helperLook};
}

/* 分析。既定は「集計の開始日」から、きのうまで（きょうはまだ途中なので入れない）。
   bundle=true のときは期間内の全品目＋個別品目の集計をまとめて返し、
   画面側の品目切替と「児童」タブ遷移を再通信ゼロにする。 */
function apiStats(from, to, item, bundle){
  teacher();
  preloadAll();
  var st = readSettings(), d0 = today();
  from = sinceYear(Domain.asDate(from) || (PAST ? "" : st.from));
  to = untilYear(Domain.asDate(to) || (PAST ? d0 : Domain.addDays(d0, -1)));
  var days = countDays(), availableItems = [], colors = {}, slots = readSlots();   /* colors は 品目名→列の色 */
  Object.keys(days).sort().forEach(function(d){
    if(d < from || d > to) return;
    days[d].forEach(function(it){
      if(availableItems.indexOf(it.name) < 0) availableItems.push(it.name);
      colors[it.name] = (slots[it.slot - 1] || {}).color || "";
    });
  });
  /* 期間のあいだに1日もいなかった児童は出さない */
  var roster = readRoster().filter(function(s){ return !(s.out && s.out < from) && !(s.in && s.in > to); }),
      events = readEvents(from, to),
      absences = readAbsences(), exemptions = readExemptions();
  function calc(nm){
    var r = Domain.stats({days:days, roster:roster, events:events, item:nm,
                          absences:absences, exemptions:exemptions,
                          from:from, to:to, today:d0, rateMin: st.ratePct / 100, streakMin: st.streakMin});
    r.from = from; r.to = to;
    r.item = nm; r.availableItems = availableItems; r.colors = colors; r.v = API_VER;
    return r;
  }
  /* 画面の初回は null で最初の品目を選ぶ。旧呼び出しと空文字は全品目。 */
  item = item === null ? (availableItems[0] || "") : String(item || "");
  var main = calc(item);
  if(bundle){
    var byItem = {};
    if(item !== "") byItem[""] = calc("");
    availableItems.forEach(function(nm){
      if(nm !== item && !byItem[nm]) byItem[nm] = calc(nm);
    });
    main.bundle = byItem;
  }
  return main;
}
function apiLogs(){
  teacher();
  return {v:API_VER, list:P.tail("操作記録", 60).reverse().map(function(r){
    return {at:Domain.asStamp(r[0]), kind:String(r[1]), detail:String(r[2]), who:String(r[3])};
  })};
}

/* ── 一回の提出物（懇談の希望票など。先生だけ） ─────────────
   毎日の宿題とは別の「一回の提出物」シートに、1件1行で持つ。
   児童ごとの印は番号の並び（提出済み・対象外）で持つので、1件の更新は1行の書きかえで済む。
   名簿の全員が 提出済み か 対象外 になったら、完了日を入れて裏方に回す（formDone）。
   係の画面には一切渡さない（helperState は読まない）。番号は年度で別の子になるので、今年度に作ったものだけ返す。 */
function formNos(v){
  var seen = {};
  return String(v == null ? "" : v).split(/[^0-9]+/).map(Number).filter(function(n){
    if(!n || seen[n]) return false; seen[n] = true; return true;
  }).sort(function(a, b){ return a - b; });
}
function formText(v, max){ return String(v == null ? "" : v).replace(/\s+/g, " ").trim().replace(/^[=+\-@]+/, "").slice(0, max); }
function formTags(v){
  var got = String(Array.isArray(v) ? v.join(" ") : v == null ? "" : v).split(/\s+/);
  return Domain.FORM_TAGS.filter(function(t){ return got.indexOf(t) >= 0; });
}
function formOf(r){
  return {id:String(r[0]), name:String(r[1]), due:Domain.asDate(r[2]) || "", tags:formTags(r[3]), made:Domain.asDate(r[4]) || "",
          done:Domain.asDate(r[5]) || "", seen:String(r[6]) !== "", ok:formNos(r[7]), na:formNos(r[8])};
}
function formRow(f){
  return [f.id, f.name, f.due, f.tags.join(" "), f.made, f.done, f.seen ? "済" : "", f.ok.join(","), f.na.join(",")];
}
function formDone(f, roster){
  var has = {}; f.ok.concat(f.na).forEach(function(n){ has[n] = true; });
  return roster.length > 0 && f.ok.length > 0 && roster.every(function(r){ return has[r.no]; });
}
/* 1件を直す。lock の中で読み直してから書くので、2台で同時に付けた印も消し合わない */
function formEdit(id, fn){
  var rows = P.rows("一回の提出物"), i = -1;
  rows.forEach(function(r, k){ if(String(r[0]) === String(id)) i = k; });
  if(i < 0) throw new Error("この提出物は、ほかの画面で削除されています。");
  var f = formOf(rows[i]);
  fn(f);
  P.putRows("一回の提出物", i, [formRow(f)]);
}
function apiForms(){
  teacher();
  if(!PAST) P.preload(["名簿", "転入転出"], readers());
  var d0 = today(), lo = Domain.yearStart(d0);
  return {v:API_VER, today:d0, roster:rosterOn(readRoster(), d0).map(function(r){ return {no:r.no, name:r.name}; }),
          list:P.rows("一回の提出物").filter(function(r){ return r[0]; }).map(formOf).filter(function(f){ return f.made >= lo && f.made <= d0; })};
}
/* id が空なら新しく作る。only＝わたす児童の番号（省くと全員）。選ばなかった児童は対象外にして作る。
   だれにも渡らない指定は断る：全員に渡してしまう側へは倒さない */
function apiFormSave(x){
  teacher();
  x = x || {};
  var name = formText(x.name, 30), due = Domain.asDate(x.due) || "", tags = formTags(x.tags);
  if(!name) throw new Error("提出物の名前を入れてください。");
  var na = [];
  if(!x.id && x.only != null){
    var pick = formNos(Array.isArray(x.only) ? x.only.join(",") : x.only), all = rosterOn(readRoster(), today()).map(function(r){ return r.no; });
    na = all.filter(function(n){ return pick.indexOf(n) < 0; });
    if(na.length === all.length) throw new Error("わたす児童をえらんでください。");
  }
  P.lock(function(){
    if(x.id) formEdit(x.id, function(f){ f.name = name; f.due = due; f.tags = tags; });
    else P.append("一回の提出物", [formRow({id:"f" + P.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36), name:name, due:due,
                                         tags:tags, made:today(), done:"", seen:false, ok:[], na:na})]);
  });
  return apiForms();
}
/* list は [{id, no, state}]。state は ok=提出済み / na=対象外 / 空=まだ。変えたあとの状態を送る */
function apiFormMark(list){
  teacher();
  var by = {}, roster = rosterOn(readRoster(), today()), known = {}, lost = 0;
  roster.forEach(function(r){ known[r.no] = true; });
  (Array.isArray(list) ? list : []).forEach(function(m){
    var no = Domain.toInt(m && m.no);
    if(!known[no] || ["ok", "na", ""].indexOf(m.state) < 0) return;
    (by[m.id] = by[m.id] || []).push({no:no, state:m.state});
  });
  P.lock(function(){
    Object.keys(by).forEach(function(id){
      if(!P.rows("一回の提出物").some(function(r){ return String(r[0]) === id; })){ lost++; return; }   /* 消された提出物への印は捨てる */
      formEdit(id, function(f){
        var was = formDone(f, roster);
        by[id].forEach(function(m){
          function out(n){ return n !== m.no; }
          f.ok = f.ok.filter(out); f.na = f.na.filter(out);
          if(m.state) f[m.state].push(m.no);
        });
        f.ok.sort(function(a, b){ return a - b; }); f.na.sort(function(a, b){ return a - b; });
        /* そろった瞬間だけ裏方へ。表に戻したものを、開いただけでまた裏へ送らない */
        if(!was && !f.done && formDone(f, roster)){ f.done = today(); f.seen = false; }
      });
    });
  });
  var r = apiForms();
  r.lost = lost;
  return r;
}
/* back=裏方へ / front=表へ戻す / seen=通知を確かめた / delete=消す */
function apiFormMove(id, to){
  teacher();
  P.lock(function(){
    if(to === "delete"){
      P.replace("一回の提出物", P.rows("一回の提出物").filter(function(r){ return String(r[0]) !== String(id); }));
      return;
    }
    formEdit(id, function(f){
      if(to === "back"){ f.done = today(); f.seen = true; }
      else if(to === "front"){ f.done = ""; f.seen = false; }
      else if(to === "seen") f.seen = true;
      else throw new Error("操作が読めません。");
    });
  });
  return apiForms();
}
