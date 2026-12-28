/* ==================================================================
   Domain.gs — 宿題チェックの決まりごと。副作用なし。

   シートも Apps Script の API も触らない。だから同じファイルを
     ・Apps Script（Api.gs から呼ぶ）
     ・デモ版（dist/demo.html に差し込む）
     ・手元の検査（node tests/server.test.js）
   の3か所で使う。決まりを変えるときはここだけを直す。

   ■ 日付と時刻
       日付は "2026-09-23"、時刻は "2026-09-23 08:12:05"（日本時間）の文字列で持つ。
       日本は夏時間が無いので、UTC に 9 時間足すだけで日本時間になる。

   ■ 1マスの状態（係がタップするたびに次へ進む）
       空白 → ○提出(on) → 休(rest) → 忘(forgot) → △やっている(doing) → 空白
       「記録」シートに1日×児童ごとの1行があり、マスのセルは
       **最後の操作**で書きかわる（消えてから足すのではなく上書き）。
       集計では ○ と 休 を「提出」、忘・△・空白を「未提出」として数える。
================================================================== */

var Domain = (function(){

  var JST = 9 * 3600 * 1000;
  var SLOTS = 9;   /* 枠は 1〜9。0 は「休み（提出物なし）」の印 */
  var STATES = ["", "on", "rest", "forgot", "doing"];
  var NEXT = {"":"on", on:"rest", rest:"forgot", forgot:"doing", doing:""};
  var COUNTS = {on:true, rest:true};   /* 提出として数える状態 */
  function isState(s){ return STATES.indexOf(s) >= 0; }
  function nextState(s){ return NEXT[s || ""] == null ? "on" : NEXT[s || ""]; }
  function counts(s){ return !!COUNTS[s]; }

  /* ── 語彙の正本 ─────────────────────────────
     記録のセルの字・マスの状態の呼び名・品目のアイコンと色・表の列構成は、
     サーバと両画面が共有する決まりなのでここにだけ置く。画面側の表記は
     ここから派生させる（片方だけ直してずれる、を防ぐ） */
  var MARKS = {   /* マスの状態：「記録」の字 / 操作の名まえ / 画面の呼び名 */
    on:     {glyph:"○", op:"提出",       label:"出した"},
    rest:   {glyph:"休", op:"休み",       label:"休み"},
    forgot: {glyph:"忘", op:"忘れた",     label:"わすれた"},
    doing:  {glyph:"△", op:"やっている", label:"やっている"},
    /* 「消」は空白に戻した印（欠席の「休」より強い）。集計では空白にたたまれる
       ので画面に出ることはない —— サーバ側だけが使う */
    off:    {glyph:"消", op:"空白",       label:"空白"}
  };
  /* MARKS から派生する表（直すのは MARKS だけでよい） */
  var GLYPH = {}, GLYPH_R = {}, OP = {};
  Object.keys(MARKS).forEach(function(k){
    GLYPH[k] = MARKS[k].glyph;
    GLYPH_R[MARKS[k].glyph] = k;
    OP[k] = MARKS[k].op;
  });

  var ITEM_ICONS = ["book", "calc", "note", "pencil", "paper", "star", "music", "bag", "abc"];
  var ICON_LABEL = {book:"本", calc:"計算", note:"連絡帳", pencil:"鉛筆", paper:"プリント",
                    star:"星", music:"音楽", bag:"かばん", abc:"英語"};
  var ITEM_COLORS = ["blue", "red", "green"];   /* 品目の色。係の画面の細い帯の t-… に対応 */
  var COLOR_LABEL = {blue:"薄い青", red:"薄い赤", green:"薄い緑"};

  /* 表の列構成。名簿は算数タイムアタックと同じ並び（先生がシートに直接貼る） */
  var FORM_TAGS = ["学習", "書類", "休み明け"];   /* 一回の提出物のタグ。増減はここだけ直す */
  var SCHEMA = {
    "名簿":     ["メールアドレス", "学年", "組", "番号", "氏名"],
    /* 名簿の行は消さず、日付だけをここに持つ（記録は番号でつながるので、行を消すと過去の表から名前が消える） */
    "転入転出": ["番号", "最初に登校した日", "最後に登校する日"],
    "品目":     ["枠", "名前", "アイコン", "いつも出す", "色"],
    "日の品目": ["日付", "枠", "名前"],
    /* 宿題の範囲。1日・1冊で1行（日付は、集める日＝「日の品目」と同じ）。計画を決めた時に、先の日の分までまとめて作る */
    "範囲":     ["日付", "名前", "始め", "終わり", "単位", "ページ", "枚目"],
    "未チェック": ["日付"],   /* 忙しくてチェックできなかった日。宿題は出したままで、未提出・集計には数えない */
    "範囲の計画": ["名前", "単位", "1日の量", "テストの日", "くり返す日数", "問題の数"],
    "記録":     (function(){ var h = ["日付", "番号"]; for(var i = 1; i <= SLOTS; i++) h.push("枠" + i); return h; })(),
    "欠席":     ["日付", "番号"],
    "免除":     ["開始日", "終了日", "番号", "枠", "メモ"],
    "座席":     ["番号", "横", "縦"],   /* 立体の座席の並び。横と縦は机の中心で、縦が大きいほど後ろ */
    /* 席替えの全部の回。もと＝「席替え」は校務盤が書く（取り消した回は消える）／「手」はこのアプリで入れた席。日時を持つので、年度替わりでも空けない */
    "座席の記録": ["決めた日時", "番号", "横", "縦", "もと"],
    "操作記録": ["時刻", "種類", "内容", "利用者"],
    "設定":     ["項目", "値"],
    "係":       ["メールアドレス", "いつまで", "メモ"],
    "一回の提出物": ["ID", "名前", "締切", "タグ", "作成日", "完了日", "通知の確認", "提出済みの番号", "対象外の番号"]
  };
  /* 年度替わりの写し（名簿_2026 など）は、元の表と同じ列。写すのは年度で中身が入れ替わる表だけ */
  var YEARLY = ["名簿", "転入転出", "免除", "座席", "品目"];
  function schemaOf(name){
    var m = /^(.+)_(\d{4})$/.exec(name);
    return SCHEMA[name] || (m && YEARLY.indexOf(m[1]) >= 0 ? SCHEMA[m[1]] : null);
  }
  var DEFAULT_ROWS = {
    "品目": [
      ["1", "漢字ドリル", "book",   "○", "red"],
      ["2", "計算ドリル", "calc",   "○", "blue"],
      ["3", "連絡帳",     "note",   "○", "green"],
      ["4", "", "pencil", "", ""], ["5", "", "paper", "", ""], ["6", "", "star",  "", ""],
      ["7", "", "music",  "", ""], ["8", "", "bag",   "", ""], ["9", "", "abc",   "", ""]
    ],
    "設定": [
      ["提出率の目安（%）", "80"],
      ["続けて出ていない日の目安", "3"],
      ["係の画面に氏名を出す", "出す"],
      ["集計の開始日", ""],
      ["校内のIP", ""]
    ]
  };

  /* 貼られた文字から席を読む。受けるのは2通り。
       ソシオメトリ分析の「席」シート … 回・テンプレート・児童番号・班・x・y の行。一番新しい回だけ使う
       席の表 … 前から行・左から列。マスは出席番号か氏名で、空のマスは通路・空席
     roster＝[{no, name}]。返すのは {seats:[[番号, 横, 縦]], unknown:[読めなかったマス], log:[[決めた日時, 番号, 横, 縦]]（席シートの時だけ。全部の回）}。班やほかの列は捨てる */
  function parseSeats(text, roster){
    var rows = String(text || "").replace(/\r/g, "").split("\n").map(function(l){ return l.split("\t").map(function(c){ return c.trim(); }); });
    function key(s){ return String(s).normalize("NFKC").replace(/\s+/g, ""); }
    var seats = [], unknown = [], seen = {}, known = {}, byName = {};
    roster.forEach(function(r){ var k = key(r.name); known[r.no] = true; byName[k] = byName[k] ? -1 : r.no; });
    function put(no, x, y, raw){
      if(!known[no]){ unknown.push(raw); return; }
      if(seen[no]) throw new Error(no + "番の席が2つあります。");
      seen[no] = true; seats.push([no, x, y]);
    }
    var log = rows.filter(function(r){ return r.length >= 6 && /^\d{4}\/\d{1,2}\/\d{1,2}/.test(r[0]) && toInt(r[2]) && r[4] !== "" && r[5] !== "" && isFinite(r[4]) && isFinite(r[5]); });
    if(log.length){
      var last = log.reduce(function(m, r){ return r[0] > m ? r[0] : m; }, "");
      log.forEach(function(r){ if(r[0] === last) put(toInt(r[2]), Math.round(Number(r[4])), Math.round(Number(r[5])), r[2] + "番"); });
    }else rows.forEach(function(r, y){ r.forEach(function(c, x){
      if(!c) return;
      var k = key(c);
      put(/^\d+番?$/.test(k) ? parseInt(k, 10) : byName[k], x * 100, y * 100, c);
    }); });
    return {seats:seats, unknown:unknown, log:log.map(function(r){ return [r[0], toInt(r[2]), Math.round(Number(r[4])), Math.round(Number(r[5]))]; })};
  }
  /* その日の席。seats＝いまの席、log＝[{at:"2026-05-11 15:20", seats}]（古い順。その年度の分だけ）。
     席を決めた日から、次に決めた日の前の日まで。一番新しい回の間は、手で直した分も入っている「いまの席」を使う。
     返すのは {seats, from, to（この席の最後の日。いまの席は ""）, early（記録より前の日なので、一番古い席で代わりに出した）} */
  function seatsOn(date, seats, log){
    var i = -1;
    if(!log.length) return {seats:seats, from:"", to:"", early:false};
    log.forEach(function(r, n){ if(r.at.slice(0, 10) <= date) i = n; });
    var early = i < 0, n = early ? 0 : i, last = n === log.length - 1;
    return {seats:last && seats.length ? seats : log[n].seats, from:log[n].at.slice(0, 10), to:last ? "" : addDays(log[n + 1].at.slice(0, 10), -1), early:early};
  }

  function pad(n){ return (n < 10 ? "0" : "") + n; }

  function jstParts(ms){
    var d = new Date(ms + JST);
    return {y:d.getUTCFullYear(), mo:d.getUTCMonth() + 1, d:d.getUTCDate(),
            h:d.getUTCHours(), mi:d.getUTCMinutes(), s:d.getUTCSeconds(), wd:d.getUTCDay()};
  }
  function jstDate(ms){
    var p = jstParts(ms);
    return p.y + "-" + pad(p.mo) + "-" + pad(p.d);
  }
  function jstStamp(ms){
    var p = jstParts(ms);
    return jstDate(ms) + " " + pad(p.h) + ":" + pad(p.mi) + ":" + pad(p.s);
  }
  /* "2026-09-23 08:12:05" → その日の 0 時からの分（8*60+12）。読めなければ null */
  function stampMinutes(stamp){
    var m = /(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(stamp || ""));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function hhmm(min){
    if(min == null || !isFinite(min)) return "";
    min = Math.round(min);
    return Math.floor(min / 60) + ":" + pad(min % 60);
  }
  function isDate(s){ return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")); }
  /* シートから読むと Date になっていることがある。日本時間の文字列に寄せる */
  function asDate(v){
    if(v instanceof Date) return jstDate(v.getTime());
    var s = String(v == null ? "" : v).trim();
    var m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(s);
    return m ? m[1] + "-" + pad(Number(m[2])) + "-" + pad(Number(m[3])) : "";
  }
  function asStamp(v){
    if(v instanceof Date) return jstStamp(v.getTime());
    return String(v == null ? "" : v).trim();
  }
  function addDays(date, n){
    var p = date.split("-").map(Number);
    var t = Date.UTC(p[0], p[1] - 1, p[2]) + n * 86400000;
    var d = new Date(t);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  function weekday(date){
    var p = date.split("-").map(Number);
    return "日月火水木金土".charAt(new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay());
  }
  /* 土日は宿題の対象外。date の翌日以降で最初の平日を返す（金→月、土→月、日→月） */
  function nextSchoolDay(date){
    var d = addDays(date, 1);
    while(weekday(d) === "土" || weekday(d) === "日") d = addDays(d, 1);
    return d;
  }
  /* date が平日ならそのまま、土日なら次の平日（月曜）に読み替える */
  function schoolDay(date){
    return (weekday(date) === "土" || weekday(date) === "日") ? nextSchoolDay(date) : date;
  }

  /* 係の画面を使える時間（日本時間）。登校日の OPEN.from から OPEN.to まで。
     土日・祝日・長期休業・先生が決めた日は終日「閉室中」。係の児童はこの間だけ見られる・書ける。
     先生（教職員）はいつでも。
     rule は先生の設定 {from, to（0時からの分）, breaks:[[名前,"12/26","1/7"],…], days:"11/4, 3/25〜4/7"}。
     長期休業は毎年くり返す月日。はじまりは 12/26・7/28、おわりは仮の値。
     on・off は、その日だけの例外 ["2026-10-17",…]（on＝休みだが登校する日、off＝平日だが休みの日）。ほかの決まりより先に見る。
     休みの日を決めるのは校務盤の「時間割」（「設定」シートへ書く）。ここは読むだけ */
  var OPEN = {from:8 * 60, to:14 * 60,
              breaks:[["冬休み", "12/26", "1/7"], ["夏休み", "7/28", "8/31"], ["春休み", "", ""]], days:""};
  /* "7/28" → "07-28"。読めない・無い月日は "" */
  function asMD(v){
    var m = /^\s*(\d{1,2})\s*[\/月]\s*(\d{1,2})日?\s*$/.exec(String(v == null ? "" : v));
    if(!m) return "";
    var d = new Date(Date.UTC(2028, m[1] - 1, m[2]));   /* うるう年で確かめる（2/29 を通す） */
    return d.getUTCMonth() + 1 === Number(m[1]) && d.getUTCDate() === Number(m[2]) ? pad(Number(m[1])) + "-" + pad(Number(m[2])) : "";
  }
  /* 年をまたぐ期間（12/26〜1/7）も含むか見る */
  function inMD(md, from, to){ return from <= to ? md >= from && md <= to : md >= from || md <= to; }
  /* "11/4, 3/25〜4/7" → [["11-04","11-04"],["03-25","04-07"]]。1つでも読めなければ null */
  function parseDays(text){
    var out = [], bad = false;
    String(text || "").split(/[,、\n]+/).forEach(function(t){
      if(!t.trim()) return;
      var p = t.split(/[〜～~\-]/), a = asMD(p[0]), b = p.length > 1 ? asMD(p[1]) : a;
      if(p.length > 2 || !a || !b) bad = true; else out.push([a, b]);
    });
    return bad ? null : out;
  }
  /* 国民の祝日か（2022年からの法律の形。春分・秋分は 2099 年までの計算式） */
  function baseHoliday(date){
    var y = Number(date.slice(0, 4)), md = date.slice(5), m = Number(date.slice(5, 7)), d = Number(date.slice(8));
    if(["01-01", "02-11", "02-23", "04-29", "05-03", "05-04", "05-05", "08-11", "11-03", "11-23"].indexOf(md) >= 0) return true;
    var leap = Math.floor((y - 1980) / 4);
    if(m === 3 && d === Math.floor(20.8431 + 0.242194 * (y - 1980) - leap)) return true;
    if(m === 9 && d === Math.floor(23.2488 + 0.242194 * (y - 1980) - leap)) return true;
    var nth = Math.ceil(d / 7);
    return weekday(date) === "月" && ((nth === 2 && (m === 1 || m === 10)) || (nth === 3 && (m === 7 || m === 9)));
  }
  function isHoliday(date){
    if(baseHoliday(date)) return true;
    if(weekday(date) === "日") return false;
    /* 振替休日：直前まで祝日が続き、その中に日曜がある */
    for(var p = addDays(date, -1); baseHoliday(p); p = addDays(p, -1)) if(weekday(p) === "日") return true;
    return baseHoliday(addDays(date, -1)) && baseHoliday(addDays(date, 1));   /* 祝日に挟まれた日 */
  }
  /* その日が終日閉室なら理由 {k, name}、登校日なら null */
  function dayShut(date, rule){
    rule = rule || OPEN;
    var w = weekday(date), md = date.slice(5), i, r;
    if((rule.on || []).indexOf(date) >= 0) return null;
    if((rule.off || []).indexOf(date) >= 0) return {k:"day"};
    if(w === "土" || w === "日") return {k:"wknd"};
    for(i = 0; i < (rule.breaks || []).length; i++){
      r = rule.breaks[i];
      if(asMD(r[1]) && asMD(r[2]) && inMD(md, asMD(r[1]), asMD(r[2]))) return {k:"break", name:r[0]};
    }
    r = parseDays(rule.days) || [];
    for(i = 0; i < r.length; i++) if(inMD(md, r[i][0], r[i][1])) return {k:"day"};
    return isHoliday(date) ? {k:"holiday"} : null;
  }
  /* ── 宿題の範囲 ── rows は [{date, a, b, unit, seq, page}]、days は、その冊子を集める日（古い順）。どれも新しい配列を返す。
     計算ドリルは毎日先へ進む。漢字ドリルは、練習のページの問題を分け（1〜10番・11〜20番）、同じ所を何日かくり返してから次へ行く。
     seq＝練習の何枚目か。page＝そのページ番号（後から入れる。まだなら 0） */
  var RANGED = ["漢字ドリル", "計算ドリル"], RANGE_UNITS = ["ページ", "番", "回"];
  function rangeRep(name){ return name === "漢字ドリル"; }
  function rangeText(r){ return r ? (r.page ? r.page + "ページ　" : "") + (r.a === r.b ? r.a : r.a + "〜" + r.b) + r.unit : ""; }
  function rangeSame(x, y){ return !!x && !!y && (x.seq || 0) === (y.seq || 0) && x.a === y.a && x.b === y.b && x.unit === y.unit; }
  function rangeOn(r, date){ return {date:date, a:r.a, b:r.b, unit:r.unit, seq:r.seq || 0, page:r.page || 0}; }
  /* x = {a, b, per, unit, rep＝同じ所をくり返す日数（無ければ1）, sheets＝練習のページが何ページ分か, seq＝その最初が何枚目か（漢字ドリルだけ）}。日が足りなければ rest に残りの日数 */
  function rangeFill(days, x){
    var all = [], rows;
    for(var n = 0; n < (x.sheets || 1); n++)
      for(var at = x.a; at <= x.b; at += x.per)
        for(var i = 0; i < (x.rep || 1); i++) all.push({seq:x.seq ? x.seq + n : 0, a:at, b:Math.min(x.b, at + x.per - 1), unit:x.unit});
    rows = all.slice(0, days.length).map(function(r, i){ return rangeOn(r, days[i]); });
    return {rows:rows, rest:all.length - rows.length, blocks:all.length / (x.rep || 1)};
  }
  /* 同じ所がつづく日ごとにまとめる：[{r＝最初の行, dates}] */
  function rangeSpans(rows){
    var out = [];
    rows.slice().sort(function(x, y){ return x.date < y.date ? -1 : 1; }).forEach(function(r){
      var s = out[out.length - 1];
      if(s && rangeSame(s.r, r)) s.dates.push(r.date); else out.push({r:r, dates:[r.date]});
    });
    return out;
  }
  /* その日の範囲を次の日へ送る。送られた先の分も、空いた日に当たるまで1日ずつ送る */
  function rangePush(rows, days, date){
    var by = {}, carry;
    rows.forEach(function(r){ by[r.date] = r; });
    carry = by[date];
    if(!carry) return rows;
    delete by[date];
    for(var i = 0; i < days.length && carry; i++){
      if(days[i] <= date) continue;
      var next = by[days[i]];
      by[days[i]] = rangeOn(carry, days[i]);
      carry = next;
    }
    if(carry) throw new Error("今年度の登校日が足りないので、ずらせません。");
    return Object.keys(by).sort().map(function(d){ return by[d]; });
  }
  /* 範囲の無い日へ、後の分を1つずつ早める（rangePush の逆） */
  function rangePull(rows, date){
    if(rows.some(function(r){ return r.date === date; })) return rows;
    var to = date;
    return rows.slice().sort(function(x, y){ return x.date < y.date ? -1 : 1; }).map(function(r){
      if(r.date < date) return r;
      var n = rangeOn(r, to);
      to = r.date;
      return n;
    });
  }
  /* 同じ所をくり返す日数を1日ふやす（by＝1）・へらす（by＝-1）。date はその所の最後の日。後の分は1日ずつ動く */
  function rangeStretch(rows, days, date, by){
    var span = rangeSpans(rows).filter(function(s){ return s.dates.indexOf(date) >= 0; })[0];
    if(!span) return rows;
    var last = span.dates[span.dates.length - 1];
    if(by < 0) return span.dates.length < 2 ? rows : rangePull(rows.filter(function(r){ return r.date !== last; }), last);
    var next = days.filter(function(d){ return d > last; })[0];
    if(!next) throw new Error("今年度の登校日が足りないので、のばせません。");
    return rangePush(rows, days, next).concat([rangeOn(span.r, next)]).sort(function(x, y){ return x.date < y.date ? -1 : 1; });
  }
  /* いま閉じている理由。開いていれば null。graceMin は「閉まってからも少しの間は受ける」幅（分） */
  function shutWhy(ms, rule, graceMin){
    rule = rule || OPEN;
    var p = jstParts(ms), m = p.h * 60 + p.mi, d = dayShut(jstDate(ms), rule);
    if(d) return d;
    return m < rule.from ? {k:"before"} : m >= rule.to + (graceMin || 0) ? {k:"after"} : null;
  }
  function openAt(ms, graceMin, rule){ return !shutWhy(ms, rule, graceMin); }
  /* 次に開閉が切りかわる時刻（ms）。係の画面が境目に予約を掛けるために使う。
     窓の境界はここだけの決まりなので、同じ計算を画面側に写させないように本体を置く */
  function nextOpenChange(now, rule){
    rule = rule || OPEN;
    var p = jstParts(now), date = jstDate(now);
    var today0 = now - (p.h * 3600 + p.mi * 60 + p.s) * 1000;
    var m = p.h * 60 + p.mi + p.s / 60;
    if(!dayShut(date, rule)){
      if(m < rule.from) return today0 + rule.from * 60000;
      if(m < rule.to)   return today0 + rule.to * 60000;
    }
    for(var i = 1; i < 400; i++)
      if(!dayShut(addDays(date, i), rule)) return today0 + i * 86400000 + rule.from * 60000;
    return today0 + 86400000;
  }

  /* IPv4 を数値に。読めなければ null（IPv6 はあつかわない） */
  function ip4num(s){
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s || "").trim());
    if(!m) return null;
    var n = 0;
    for(var i = 1; i <= 4; i++){ var o = Number(m[i]); if(o > 255) return null; n = n * 256 + o; }
    return n;
  }
  /* "203.0.113.5, 210.1.2.0/24" みたいな許可リスト（カンマ・空白区切り、
     単体IPとCIDR）に ip が合うか。空のリストは「制限なし」＝ true */
  function ipAllowed(ip, spec){
    spec = String(spec || "").trim();
    if(!spec) return true;
    var n = ip4num(ip);
    if(n == null) return false;
    var ok = false;
    spec.split(/[\s,;、]+/).forEach(function(t){
      if(!t || ok) return;
      var slash = t.indexOf("/");
      if(slash < 0){ if(ip4num(t) === n) ok = true; return; }
      var base = ip4num(t.slice(0, slash)), bits = Number(t.slice(slash + 1));
      if(base == null || !(bits >= 0 && bits <= 32)) return;
      if(bits === 0){ ok = true; return; }
      var mask = (0xFFFFFFFF << (32 - bits)) >>> 0;
      if(((n & mask) >>> 0) === ((base & mask) >>> 0)) ok = true;
    });
    return ok;
  }

  /* 係の期限の上限。学期の終わり（3月末・8月末・12月末）のうち、
     date 以上でいちばん近いものを返す。date は "YYYY-MM-DD" */
  function termEnd(date){
    var y = Number(date.slice(0, 4));
    var ends = [y + "-03-31", y + "-08-31", y + "-12-31", (y + 1) + "-03-31"];
    for(var i = 0; i < ends.length; i++) if(ends[i] >= date) return ends[i];
    return (y + 1) + "-03-31";
  }

  /* その日を含む学期の初日。2学期は8月下旬に始まるので 8/20 からとみなす
     （8/20〜始業の間に提出物の日は無いので、早めに取っても集計は変わらない） */
  function termStart(date){
    var y = date.slice(0, 4), md = date.slice(5);
    return y + (md >= "08-20" ? "-08-20" : md >= "04-01" ? "-04-01" : "-01-01");
  }

  /* その日に学級にいるか。st.in＝最初に登校した日、st.out＝最後に登校する日（どちらも、その日はいる）。
     日付が無ければずっといる */
  function enrolled(st, date){
    return !(st.in && date < st.in) && !(st.out && date > st.out);
  }

  /* その日を含む年度（4/1起点）の初日 */
  function yearStart(date){
    var y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
    return (m >= 4 ? y : y - 1) + "-04-01";
  }

  function toInt(v){
    var s = String(v == null ? "" : v);
    if(s.normalize) s = s.normalize("NFKC");
    s = s.trim();
    return /^\d+$/.test(s) ? Number(s) : null;
  }

  /* ── 免除・欠席 ─────────────────────────── */
  function isExempt(exemptions, date, no, slot){
    for(var i = 0; i < exemptions.length; i++){
      var x = exemptions[i];
      if(x.no !== no) continue;
      if(x.slot && x.slot !== slot) continue;
      if(x.from && date < x.from) continue;
      if(x.to && date > x.to) continue;
      return true;
    }
    return false;
  }
  function absentSet(absences, date){
    var s = {};
    absences.forEach(function(a){ if(a.date === date) s[a.no] = true; });
    return s;
  }

  /* ── 1日の表 ───────────────────────────────
     events: [{id,date,no,slot,op:"on"|"rest"|"forgot"|"doing"|"off",at:"stamp",via,seq}]
     戻り値 marks["番号:枠"] = {state, at, via}（記録があるマスだけ。空白に戻したマスは state:""）
     at・via は、いまの状態にした記録のもの */
  function finalMarks(events, date){
    var list = events.filter(function(e){ return e.date === date; });
    list.sort(function(a, b){
      return a.at < b.at ? -1 : a.at > b.at ? 1 : (a.seq || 0) - (b.seq || 0);
    });
    var marks = {};
    list.forEach(function(e){
      var k = e.no + ":" + e.slot;
      var s = e.op === "off" ? "" : e.op;
      if(s && !isState(s)) return;
      marks[k] = {state:s, at:e.at, via:e.via};
    });
    return marks;
  }
  /* 記録が無いマスは、先生が欠席にした子なら「休」。空白なら null */
  function cellState(marks, abs, no, slot){
    var k = no + ":" + slot;
    if(marks[k]) return marks[k].state ? marks[k] : null;
    return abs[no] ? {state:"rest", at:"", via:"absent"} : null;
  }

  /* 係の画面に渡す形。
     cells["番号:枠"] = "on"|"rest"|"forgot"|"doing"（空白は入れない）
     excused は免除のマス。係の画面では ○ と同じ見た目にし、押しても変えない。
     免除の理由（メモ）は渡さない。 */
  function dayView(opts){
    var date = opts.date, items = opts.items, roster = opts.roster;
    var marks = finalMarks(opts.events, date);
    var abs = absentSet(opts.absences, date);
    var cells = {}, excused = {};
    roster.forEach(function(st){
      items.forEach(function(it){
        var k = st.no + ":" + it.slot;
        if(isExempt(opts.exemptions, date, st.no, it.slot)){ excused[k] = 1; return; }
        var m = cellState(marks, abs, st.no, it.slot);
        if(m) cells[k] = m.state;
      });
    });
    return {cells:cells, excused:excused};
  }

  /* 先生の画面に渡す形。理由（欠席・免除）と入力の方法まで持つ */
  function dayDetail(opts){
    var date = opts.date;
    var marks = finalMarks(opts.events, date);
    var abs = absentSet(opts.absences, date);
    var cells = {};
    opts.roster.forEach(function(st){
      opts.items.forEach(function(it){
        var m = cellState(marks, abs, st.no, it.slot);
        cells[st.no + ":" + it.slot] = {
          state: m ? m.state : "", at: m && m.at ? hhmm(stampMinutes(m.at)) : "", via: m ? m.via : "",
          absent: !!abs[st.no],
          exempt: isExempt(opts.exemptions, date, st.no, it.slot)
        };
      });
    });
    return cells;
  }

  /* ── 集計 ─────────────────────────────────
     days: {"2026-09-23":[{slot,name}], …}  提出物が1つ以上ある日だけが数える日
     返すのは児童ごとの
       required  出すべき数（免除と、先生が欠席にした日を除く。
                 係が「休」を付けたマスは数え、提出として扱う）
       submitted 提出として数えた数（○と休）
       rest / forgot / doing  休・忘・△ の数
       rate      submitted / required（required が 0 なら null）
       avgMin / medMin  出した時刻の平均・中央値（先生が後から付けた印は除く）
       streak    いちばん新しい日から数えて、続けて出し忘れた日の数
       flag      rate が目安より低い、または streak が目安以上
       rank / rankForgot / rankTime  クラス内の順位（高い率・少ない忘・早い時刻が先頭。
                 同率は同じ番号。出すべき数が 0 の子・時刻の無い子は対象外）
       perItem[品目名]  その品目だけの絶対値（req/sub/rest/forgot/doing）と
                 平均（rate/avgMin/medMin）と順位（rank）
     転入の前・転出の後の日は、欠席と同じく出すべき数に入れない。
     today より前に転出した子は left:true を付けて本人の数だけ返し、順位・印・クラスの値には入れない
     あわせてクラス全体の代表値（classAgg）と品目ごとのクラス平均（itemClass）を返す */
  function mean(a){ return a.length ? a.reduce(function(x, y){ return x + y; }, 0) / a.length : null; }
  function median(a){
    if(!a.length) return null;
    var s = a.slice().sort(function(x, y){ return x - y; }), i = Math.floor(s.length / 2);
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  }
  function assignRank(list, getVal, desc, setRank){
    var valid = [];
    for(var i = 0; i < list.length; i++){
      var v = getVal(list[i]);
      if(v != null) valid.push({item:list[i], val:v});
    }
    valid.sort(function(a, b){ return desc ? b.val - a.val : a.val - b.val; });
    for(var j = 0; j < valid.length; j++){
      var rk = (j > 0 && valid[j].val === valid[j - 1].val) ? valid[j - 1].rk : j + 1;
      valid[j].rk = rk;
      setRank(valid[j].item, rk);
    }
  }
  function stats(opts){
    var from = opts.from || "", to = opts.to || "9999-99-99";
    function selected(it){ return !opts.item || it.name === opts.item; }
    var rateMin = opts.rateMin == null ? 0.8 : opts.rateMin;
    var streakMin = opts.streakMin == null ? 3 : opts.streakMin;
    var dates = Object.keys(opts.days).filter(function(d){
      return d >= from && d <= to && opts.days[d].some(selected);
    }).sort();

    var byDate = {};
    opts.events.forEach(function(e){
      if(!byDate[e.date]) byDate[e.date] = [];
      byDate[e.date].push(e);
    });
    var absByDate = {};
    opts.absences.forEach(function(a){
      if(a.date < from || a.date > to) return;
      if(!absByDate[a.date]) absByDate[a.date] = {};
      absByDate[a.date][a.no] = true;
    });
    var exByNo = {};
    opts.exemptions.forEach(function(x){
      if(!exByNo[x.no]) exByNo[x.no] = [];
      exByNo[x.no].push(x);
    });
    var marksByDate = {};
    dates.forEach(function(d){
      marksByDate[d] = finalMarks(byDate[d] || [], d);
      if(!absByDate[d]) absByDate[d] = {};
    });

    var itemNames = [], itemNameSet = {};
    var students = opts.roster.map(function(st){
      var req = 0, sub = 0, mins = [], perItem = {}, dayMiss = [];
      var n = {rest:0, forgot:0, doing:0};
      var stEx = exByNo[st.no] || null;
      dates.forEach(function(d){
        if(!enrolled(st, d)) return;
        var dayReq = 0, daySub = 0;
        var dMarks = marksByDate[d], dAbs = absByDate[d];
        opts.days[d].forEach(function(it){
          if(!selected(it)) return;
          if(stEx && isExempt(stEx, d, st.no, it.slot)) return;
          var m = cellState(dMarks, dAbs, st.no, it.slot);
          if(m && m.via === "absent") return;   /* 欠席の日は出すべき数に入れない */
          var s = m ? m.state : "";
          dayReq++; req++;
          if(!perItem[it.name]){ perItem[it.name] = {req:0, sub:0, rest:0, forgot:0, doing:0, mins:[]};
            if(!itemNameSet[it.name]){ itemNameSet[it.name] = true; itemNames.push(it.name); } }
          perItem[it.name].req++;
          if(s in n){ n[s]++; perItem[it.name][s]++; }
          if(counts(s)){
            daySub++; sub++; perItem[it.name].sub++;
            if(s === "on" && m.via !== "teacher"){
              var mm = stampMinutes(m.at);
              if(mm != null){ mins.push(mm); perItem[it.name].mins.push(mm); }
            }
          }
        });
        if(dayReq > 0) dayMiss.push({date:d, missed: daySub < dayReq});
      });
      var streak = 0;
      for(var i = dayMiss.length - 1; i >= 0 && dayMiss[i].missed; i--) streak++;
      var rate = req ? sub / req : null;
      var avg = mean(mins), med = median(mins);
      Object.keys(perItem).forEach(function(nm){
        var pi = perItem[nm];
        pi.rate = pi.req ? pi.sub / pi.req : null;
        pi.avgMin = mean(pi.mins); pi.medMin = median(pi.mins);
        pi.avg = hhmm(pi.avgMin); pi.med = hhmm(pi.medMin);
        delete pi.mins;
      });
      var left = !!(opts.today && st.out && st.out < opts.today);
      var lowRate = !left && rate != null && rate < rateMin;
      var longStreak = !left && streak >= streakMin;
      return {no:st.no, name:st.name, left:left, required:req, submitted:sub, rate:rate,
              rest:n.rest, forgot:n.forgot, doing:n.doing,
              avgMin:avg, medMin:med, avg:hhmm(avg), med:hhmm(med),
              streak:streak, perItem:perItem,
              lowRate:lowRate, longStreak:longStreak, flag: lowRate || longStreak};
    });
    /* クラスとの比較・クラス内の順位。出すべき数 0 の子は順位を付けない */
    var here = students.filter(function(s){ return !s.left; });
    var ranked = here.filter(function(s){ return s.rate != null; });
    var timed = here.filter(function(s){ return s.avgMin != null; });
    assignRank(ranked, function(s){ return s.rate; }, true, function(s, r){ s.rank = r; });
    assignRank(ranked, function(s){ return s.forgot; }, false, function(s, r){ s.rankForgot = r; });
    assignRank(timed, function(s){ return s.avgMin; }, false, function(s, r){ if(s.rate != null) s.rankTime = r; });
    itemNames.forEach(function(nm){
      assignRank(here, function(s){ return s.perItem[nm] ? s.perItem[nm].rate : null; }, true,
        function(s, r){ if(s.perItem[nm]) s.perItem[nm].rank = r; });
    });
    var itemClass = {};
    itemNames.forEach(function(nm){
      var rs = [], avs = [];
      here.forEach(function(s){
        var pi = s.perItem[nm];
        if(!pi) return;
        if(pi.rate != null) rs.push(pi.rate);
        if(pi.avgMin != null) avs.push(pi.avgMin);
      });
      itemClass[nm] = {n:rs.length, rateMean:mean(rs), avgMinMean:mean(avs)};
    });
    var classAgg = {
      n:here.length, rankN:ranked.length, timeN:timed.length,
      rateMean:mean(ranked.map(function(s){ return s.rate; })),
      rateMed:median(ranked.map(function(s){ return s.rate; })),
      timeMean:mean(timed.map(function(s){ return s.avgMin; })),
      timeMed:median(here.map(function(s){ return s.medMin; }).filter(function(v){ return v != null; })),
      forgotMean:mean(here.map(function(s){ return s.forgot; }))
    };
    return {dates:dates, itemNames:itemNames, students:students,
            rateMin:rateMin, streakMin:streakMin, classAgg:classAgg, itemClass:itemClass};
  }

  /* ── 学期の一覧（「記録の整理」と分析の図） ─────────────
     1日×枠ごとに、名簿の順に1人1文字を並べた文字列で返す（学期分を軽く渡すため）。
       o ○ / r 休 / f 忘 / d △ / - 空白 / a 先生が欠席にした / x 免除・転入前・転出後
     出すべき数は a と x を除いた数、提出は o と r。stats と同じ決まり。
     その日の品目から外した枠も、記録が残っていれば返す（戻すときに中身が見える） */
  var TERM_CH = {on:"o", rest:"r", forgot:"f", doing:"d", "":"-"};
  function termView(opts){
    var byDate = {};
    opts.events.forEach(function(e){ (byDate[e.date] = byDate[e.date] || []).push(e); });
    var dates = {};
    Object.keys(opts.days).concat(Object.keys(byDate)).forEach(function(d){
      if(d >= opts.from && d <= opts.to) dates[d] = true;
    });
    return Object.keys(dates).sort().map(function(d){
      var marks = finalMarks(byDate[d] || [], d), abs = absentSet(opts.absences, d), slots = {};
      (opts.days[d] || []).forEach(function(it){ slots[it.slot] = true; });
      Object.keys(marks).forEach(function(k){ slots[k.split(":")[1]] = true; });
      var m = {};
      Object.keys(slots).forEach(function(s){
        m[s] = opts.roster.map(function(st){
          if(!enrolled(st, d) || isExempt(opts.exemptions, d, st.no, Number(s))) return "x";
          var c = cellState(marks, abs, st.no, s);
          return c && c.via === "absent" ? "a" : TERM_CH[c ? c.state : ""];
        }).join("");
      });
      return {date:d, items:opts.days[d] || null, marks:m};
    });
  }

  /* （名簿の貼り付け読み込みは、名簿の正本がスプレッドシートの「名簿」シートに
     確定したので消えた。先生がシートに直接貼るので、サイト内の貼り付けUIは無い） */

  return {
    SLOTS:SLOTS, STATES:STATES, isState:isState, nextState:nextState, counts:counts,
    pad:pad, jstDate:jstDate, jstStamp:jstStamp, jstParts:jstParts,
    stampMinutes:stampMinutes, hhmm:hhmm, isDate:isDate, asDate:asDate, asStamp:asStamp,
    addDays:addDays, weekday:weekday, toInt:toInt, termEnd:termEnd, termStart:termStart, yearStart:yearStart, enrolled:enrolled,
    RANGED:RANGED, RANGE_UNITS:RANGE_UNITS, rangeText:rangeText, rangeFill:rangeFill, rangeRep:rangeRep, rangeSpans:rangeSpans, rangeStretch:rangeStretch, rangePush:rangePush, rangePull:rangePull, dayShut:dayShut,
    nextSchoolDay:nextSchoolDay, schoolDay:schoolDay,
    asMD:asMD, parseDays:parseDays, isHoliday:isHoliday, shutWhy:shutWhy,
    OPEN:OPEN, openAt:openAt, nextOpenChange:nextOpenChange,
    ip4num:ip4num, ipAllowed:ipAllowed, mean:mean, median:median,
    isExempt:isExempt, finalMarks:finalMarks, dayView:dayView, dayDetail:dayDetail,
    stats:stats, termView:termView,
    MARKS:MARKS, GLYPH:GLYPH, GLYPH_R:GLYPH_R, OP:OP,
    ITEM_ICONS:ITEM_ICONS, ICON_LABEL:ICON_LABEL,
    ITEM_COLORS:ITEM_COLORS, COLOR_LABEL:COLOR_LABEL,
    parseSeats:parseSeats, seatsOn:seatsOn, FORM_TAGS:FORM_TAGS, SCHEMA:SCHEMA, YEARLY:YEARLY, schemaOf:schemaOf, DEFAULT_ROWS:DEFAULT_ROWS
  };
})();
