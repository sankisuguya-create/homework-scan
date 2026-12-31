/* このファイルは src/server/ から build.py が作る。直すのは src/server/ のほう */

var Domain = (function(){

  var JST = 9 * 3600 * 1000;
  var SLOTS = 9;
  var STATES = ["", "on", "rest", "forgot", "doing"];
  var NEXT = {"":"on", on:"rest", rest:"forgot", forgot:"doing", doing:""};
  var COUNTS = {on:true, rest:true};
  function isState(s){ return STATES.indexOf(s) >= 0; }
  function nextState(s){ return NEXT[s || ""] == null ? "on" : NEXT[s || ""]; }
  function counts(s){ return !!COUNTS[s]; }

  var MARKS = {
    on:     {glyph:"○", op:"提出",       label:"出した"},
    rest:   {glyph:"休", op:"休み",       label:"休み"},
    forgot: {glyph:"忘", op:"忘れた",     label:"わすれた"},
    doing:  {glyph:"△", op:"やっている", label:"やっている"},
    off:    {glyph:"消", op:"空白",       label:"空白"}
  };
  var GLYPH = {}, GLYPH_R = {}, OP = {};
  Object.keys(MARKS).forEach(function(k){
    GLYPH[k] = MARKS[k].glyph;
    GLYPH_R[MARKS[k].glyph] = k;
    OP[k] = MARKS[k].op;
  });

  var ITEM_ICONS = ["book", "calc", "note", "pencil", "paper", "star", "music", "bag", "abc"];
  var ICON_LABEL = {book:"本", calc:"計算", note:"連絡帳", pencil:"鉛筆", paper:"プリント",
                    star:"星", music:"音楽", bag:"かばん", abc:"英語"};
  var ITEM_COLORS = ["blue", "red", "green"];
  var COLOR_LABEL = {blue:"薄い青", red:"薄い赤", green:"薄い緑"};

  var FORM_TAGS = ["学習", "書類", "休み明け"];
  var SCHEMA = {
    "名簿":     ["メールアドレス", "学年", "組", "番号", "氏名"],
    "転入転出": ["番号", "最初に登校した日", "最後に登校する日"],
    "品目":     ["枠", "名前", "アイコン", "いつも出す", "色"],
    "日の品目": ["日付", "枠", "名前"],
    "範囲":     ["日付", "名前", "始め", "終わり", "単位", "ページ", "枚目"],
    "未チェック": ["日付"],
    "範囲の計画": ["名前", "単位", "1日の量", "テストの日", "くり返す日数", "問題の数"],
    "記録":     (function(){ var h = ["日付", "番号"]; for(var i = 1; i <= SLOTS; i++) h.push("枠" + i); return h; })(),
    "欠席":     ["日付", "番号"],
    "免除":     ["開始日", "終了日", "番号", "枠", "メモ"],
    "座席":     ["番号", "横", "縦"],
    "座席の記録": ["決めた日時", "番号", "横", "縦", "もと"],
    "操作記録": ["時刻", "種類", "内容", "利用者"],
    "設定":     ["項目", "値"],
    "係":       ["メールアドレス", "いつまで", "メモ"],
    "一回の提出物": ["ID", "名前", "締切", "タグ", "作成日", "完了日", "通知の確認", "提出済みの番号", "対象外の番号"]
  };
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
  function nextSchoolDay(date){
    var d = addDays(date, 1);
    while(weekday(d) === "土" || weekday(d) === "日") d = addDays(d, 1);
    return d;
  }
  function schoolDay(date){
    return (weekday(date) === "土" || weekday(date) === "日") ? nextSchoolDay(date) : date;
  }

  var OPEN = {from:8 * 60, to:14 * 60,
              breaks:[["冬休み", "12/26", "1/7"], ["夏休み", "7/28", "8/31"], ["春休み", "", ""]], days:""};
  function asMD(v){
    var m = /^\s*(\d{1,2})\s*[\/月]\s*(\d{1,2})日?\s*$/.exec(String(v == null ? "" : v));
    if(!m) return "";
    var d = new Date(Date.UTC(2028, m[1] - 1, m[2]));
    return d.getUTCMonth() + 1 === Number(m[1]) && d.getUTCDate() === Number(m[2]) ? pad(Number(m[1])) + "-" + pad(Number(m[2])) : "";
  }
  function inMD(md, from, to){ return from <= to ? md >= from && md <= to : md >= from || md <= to; }
  function parseDays(text){
    var out = [], bad = false;
    String(text || "").split(/[,、\n]+/).forEach(function(t){
      if(!t.trim()) return;
      var p = t.split(/[〜～~\-]/), a = asMD(p[0]), b = p.length > 1 ? asMD(p[1]) : a;
      if(p.length > 2 || !a || !b) bad = true; else out.push([a, b]);
    });
    return bad ? null : out;
  }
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
    for(var p = addDays(date, -1); baseHoliday(p); p = addDays(p, -1)) if(weekday(p) === "日") return true;
    return baseHoliday(addDays(date, -1)) && baseHoliday(addDays(date, 1));
  }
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
  var RANGED = ["漢字ドリル", "計算ドリル"], RANGE_UNITS = ["ページ", "番", "回"];
  function rangeRep(name){ return name === "漢字ドリル"; }
  function rangeText(r){ return r ? (r.page ? r.page + "ページ　" : "") + (r.a === r.b ? r.a : r.a + "〜" + r.b) + r.unit : ""; }
  function rangeSame(x, y){ return !!x && !!y && (x.seq || 0) === (y.seq || 0) && x.a === y.a && x.b === y.b && x.unit === y.unit; }
  function rangeOn(r, date){ return {date:date, a:r.a, b:r.b, unit:r.unit, seq:r.seq || 0, page:r.page || 0}; }
  function rangeFill(days, x){
    var all = [], rows;
    for(var n = 0; n < (x.sheets || 1); n++)
      for(var at = x.a; at <= x.b; at += x.per)
        for(var i = 0; i < (x.rep || 1); i++) all.push({seq:x.seq ? x.seq + n : 0, a:at, b:Math.min(x.b, at + x.per - 1), unit:x.unit});
    rows = all.slice(0, days.length).map(function(r, i){ return rangeOn(r, days[i]); });
    return {rows:rows, rest:all.length - rows.length, blocks:all.length / (x.rep || 1)};
  }
  function rangeSpans(rows){
    var out = [];
    rows.slice().sort(function(x, y){ return x.date < y.date ? -1 : 1; }).forEach(function(r){
      var s = out[out.length - 1];
      if(s && rangeSame(s.r, r)) s.dates.push(r.date); else out.push({r:r, dates:[r.date]});
    });
    return out;
  }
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
  function rangeStretch(rows, days, date, by){
    var span = rangeSpans(rows).filter(function(s){ return s.dates.indexOf(date) >= 0; })[0];
    if(!span) return rows;
    var last = span.dates[span.dates.length - 1];
    if(by < 0) return span.dates.length < 2 ? rows : rangePull(rows.filter(function(r){ return r.date !== last; }), last);
    var next = days.filter(function(d){ return d > last; })[0];
    if(!next) throw new Error("今年度の登校日が足りないので、のばせません。");
    return rangePush(rows, days, next).concat([rangeOn(span.r, next)]).sort(function(x, y){ return x.date < y.date ? -1 : 1; });
  }
  function shutWhy(ms, rule, graceMin){
    rule = rule || OPEN;
    var p = jstParts(ms), m = p.h * 60 + p.mi, d = dayShut(jstDate(ms), rule);
    if(d) return d;
    return m < rule.from ? {k:"before"} : m >= rule.to + (graceMin || 0) ? {k:"after"} : null;
  }
  function openAt(ms, graceMin, rule){ return !shutWhy(ms, rule, graceMin); }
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

  function ip4num(s){
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s || "").trim());
    if(!m) return null;
    var n = 0;
    for(var i = 1; i <= 4; i++){ var o = Number(m[i]); if(o > 255) return null; n = n * 256 + o; }
    return n;
  }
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

  function termEnd(date){
    var y = Number(date.slice(0, 4));
    var ends = [y + "-03-31", y + "-08-31", y + "-12-31", (y + 1) + "-03-31"];
    for(var i = 0; i < ends.length; i++) if(ends[i] >= date) return ends[i];
    return (y + 1) + "-03-31";
  }

  function termStart(date){
    var y = date.slice(0, 4), md = date.slice(5);
    return y + (md >= "08-20" ? "-08-20" : md >= "04-01" ? "-04-01" : "-01-01");
  }

  function enrolled(st, date){
    return !(st.in && date < st.in) && !(st.out && date > st.out);
  }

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
  function cellState(marks, abs, no, slot){
    var k = no + ":" + slot;
    if(marks[k]) return marks[k].state ? marks[k] : null;
    return abs[no] ? {state:"rest", at:"", via:"absent"} : null;
  }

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
          if(m && m.via === "absent") return;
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


var Gate = (function(){

  var STAFF_DOMAIN  = "edu.nishi.or.jp";
  var STUDENT_LOCAL = /^[0-9]{8}$/;

  function norm(raw){
    var e;
    try{ e = String(raw == null ? "" : raw); }catch(err){ return ""; }
    if(e.normalize) e = e.normalize("NFKC");
    return e.trim().toLowerCase();
  }

  function judge(raw){
    var e = norm(raw);
    if(!e)           return no("メールが取れなかった", "no-email");
    if(/\s/.test(e)) return no("メールに空白が入っている", "bad-form");
    var at = e.lastIndexOf("@");
    if(at <= 0 || at === e.length - 1) return no("メールの形になっていない", "bad-form");
    var local = e.slice(0, at), domain = e.slice(at + 1);
    if(domain !== STAFF_DOMAIN)  return no("教職員のアドレスではない", "not-staff");
    if(STUDENT_LOCAL.test(local)) return no("児童のアドレスの形をしている", "student-form");
    return {ok:true, email:e};
  }
  function no(why, code){ return {ok:false, why:why, code:code, email:""}; }

  function activeEmail(){
    try{ return Session.getActiveUser().getEmail() || ""; }
    catch(err){ return ""; }
  }

  function who(){
    var j = judge(activeEmail());
    if(j.ok) return {role:"staff", email:j.email, code:""};
    var e = norm(activeEmail());
    if(!e) return {role:"none", email:"", code:"no-email"};
    var hit = false;
    try{
      var t = Domain.jstDate(P.now());
      P.cachedRows("係", function(){ return P.rows("係"); }).forEach(function(r){
        var u = Domain.asDate(r[1]);
        if(norm(r[0]) === e && u && t <= u) hit = true;
      });
    }catch(err){}
    return hit ? {role:"helper", email:e, code:""} : {role:"none", email:e, code:"not-allowed"};
  }

  function checkAny(){
    var w = who();
    if(w.role === "none") throw new Error("このアカウントでは開けません。（" + w.code + "）");
    return w;
  }

  function denyPage(j){
    var msg = j.code === "no-email"
      ? "だれが開いているかを確かめられませんでした。"
      : "このアカウントでは開けません。";
    return HtmlService.createHtmlOutput(
        '<div style="font:24px/1.8 system-ui,sans-serif;padding:14vh 8vw;color:#000;background:#fff">'
      + '<p style="font-weight:700;margin:0 0 8px">' + msg + '</p>'
      + '<p style="margin:0;font-size:20px">係に指定された児童のアドレスか、@' + STAFF_DOMAIN
      + ' のアカウントでログインしてください。</p></div>')
      .setTitle("宿題チェック");
  }

  return {judge:judge, who:who, checkAny:checkAny, norm:norm,
          activeEmail:activeEmail, denyPage:denyPage, STAFF_DOMAIN:STAFF_DOMAIN};
})();


var P = (function(){

  function book(){ return SpreadsheetApp.getActive(); }

  var memo = {sheet:{}, data:{}, cache:{}, headOk:null};
  var HEAD_KEY = "schema:v3";
  function mkey(name, w){ return name + "|" + w; }
  function normRow(row, w){
    var out = [];
    for(var i = 0; i < w; i++) out.push(row[i] == null ? "" : String(row[i]));
    return out;
  }
  function memoSync(name, fn){
    Object.keys(memo.data).forEach(function(k){
      if(k.indexOf(name + "|") === 0) fn(memo.data[k], Number(k.slice(name.length + 1)));
    });
  }

  var hold = null;
  function headKnown(name){
    if(!memo.headOk){
      memo.headOk = {};
      try{ (cacheGet(HEAD_KEY) || "").split(",").forEach(function(k){ if(k) memo.headOk[k] = true; }); }catch(err){}
    }
    return !!memo.headOk[name + ":" + width(name)];
  }
  function headMark(name){
    headKnown(name);
    memo.headOk[name + ":" + width(name)] = true;
    var v = Object.keys(memo.headOk).join(",");
    if(hold){ hold.head = v; return; }
    try{ cachePut(HEAD_KEY, v, 21600); }catch(err){}
  }

  function sheet(name){
    var head = Domain.schemaOf(name);
    if(!head) throw new Error("知らない表: " + name);
    if(memo.sheet[name]) return memo.sheet[name];
    var ss = book(), sh = ss.getSheetByName(name);
    if(!sh){
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold");
      sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat("@");
      sh.setFrozenRows(1);
      var defs = Domain.DEFAULT_ROWS[name];
      if(defs) sh.getRange(2, 1, defs.length, head.length).setValues(defs);
    }else if(Domain.SCHEMA[name] && !headKnown(name)){
      var hasHead = sh.getRange(1, 1, 1, head.length).getValues()[0];
      if(String(hasHead[head.length - 1]) === ""){
        if(sh.getMaxColumns() < head.length) sh.insertColumnsAfter(sh.getMaxColumns(), head.length - sh.getMaxColumns());
        sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold");
      }
      headMark(name);
    }
    memo.sheet[name] = sh;
    return sh;
  }

  function width(name){ return Domain.schemaOf(name).length; }

  function has(name){ return !!book().getSheetByName(name); }
  function years(raw){
    var hit = null;
    try{ hit = raw ? null : cacheGet("years"); }catch(err){}
    if(hit != null) return hit ? hit.split(",").map(Number) : [];
    var out = book().getSheets().map(function(s){ var m = /^名簿_(\d{4})$/.exec(s.getName()); return m ? Number(m[1]) : 0; })
      .filter(Boolean).sort(function(a, b){ return b - a; });
    try{ cachePut("years", out.join(","), 600); }catch(err){}
    return out;
  }

  function rows(name){
    var k = mkey(name, width(name));
    if(memo.data[k]) return memo.data[k];
    var sh = sheet(name), n = sh.getLastRow() - 1;
    var r = n < 1 ? [] : sh.getRange(2, 1, n, width(name)).getValues();
    memo.data[k] = r;
    return r;
  }
  function tail(name, count){
    var sh = sheet(name), last = sh.getLastRow(), n = Math.min(count, last - 1);
    if(n < 1) return [];
    return sh.getRange(last - n + 1, 1, n, width(name)).getValues();
  }
  function cols(name, n){
    var w = width(name);
    if(n >= w) return rows(name);
    var k = mkey(name, n);
    if(memo.data[k]) return memo.data[k];
    var sh = sheet(name), last = sh.getLastRow() - 1;
    var r = last < 1 ? [] : sh.getRange(2, 1, last, n).getValues();
    memo.data[k] = r;
    return r;
  }
  function rowsAt(name, idx){
    var out = {}, w = width(name), t = memo.data[mkey(name, w)];
    if(t){
      idx.forEach(function(i){ out[i] = t[i] ? t[i].slice() : null; });
      return out;
    }
    var ord = idx.slice().sort(function(a, b){ return a - b; }), p = 0;
    while(p < ord.length){
      var q = p;
      while(q + 1 < ord.length && ord[q + 1] - ord[q] <= 100) q++;
      var vals = sheet(name).getRange(ord[p] + 2, 1, ord[q] - ord[p] + 1, w).getValues();
      for(var j = p; j <= q; j++) out[ord[j]] = vals[ord[j] - ord[p]];
      p = q + 1;
    }
    return out;
  }
  function since(name, from){
    var t = memo.data[mkey(name, width(name))];
    if(t) return {n:t.length, rows:t.slice(from).map(function(r){ return r.slice(); })};
    var sh = sheet(name), n = Math.max(0, sh.getLastRow() - 1);
    return {n:n, rows: n > from ? sh.getRange(from + 2, 1, n - from, width(name)).getValues() : []};
  }
  function append(name, list){
    if(!list.length) return;
    list = list.slice();
    var sh = sheet(name), w = width(name);
    var r = sh.getLastRow() + 1;
    var rng = sh.getRange(r, 1, list.length, w);
    if(r + list.length - 1 > sh.getMaxRows()) rng.setNumberFormat("@");
    rng.setValues(list.map(function(row){ return normRow(row, w); }));
    dropCache(name);
    memoSync(name, function(arr, w){
      for(var i = 0; i < list.length; i++) arr.push(normRow(list[i], w));
    });
  }
  function putRows(name, startIdx, list){
    if(!list.length) return;
    var sh = sheet(name), w = width(name);
    var rng = sh.getRange(startIdx + 2, 1, list.length, w);
    rng.setValues(list.map(function(row){ return normRow(row, w); }));
    dropCache(name);
    memoSync(name, function(arr, w){
      for(var i = 0; i < list.length; i++) arr[startIdx + i] = normRow(list[i], w);
    });
  }
  function replace(name, list){
    var cp = list.slice();
    var sh = sheet(name), w = width(name), last = sh.getLastRow(), oldN = Math.max(0, last - 1);
    if(cp.length){
      var rng = sh.getRange(2, 1, cp.length, w);
      if(cp.length + 1 > sh.getMaxRows()) rng.setNumberFormat("@");
      rng.setValues(cp.map(function(row){ return normRow(row, w); }));
    }
    if(oldN > cp.length){
      sh.getRange(2 + cp.length, 1, oldN - cp.length, w).clearContent();
    }
    dropCache(name);
    memoSync(name, function(arr, mw){
      arr.length = 0;
      for(var i = 0; i < cp.length; i++) arr.push(normRow(cp[i], mw));
    });
  }

  function cache(){ return CacheService.getScriptCache(); }
  function cacheGet(key){
    if(key in memo.cache) return memo.cache[key];
    var v = cache().get(key);
    memo.cache[key] = v;
    return v;
  }
  function cachePut(key, val, sec){
    var s = String(val);
    memo.cache[key] = s;
    cache().put(key, s, sec);
  }
  function cacheDel(key){
    delete memo.cache[key];
    cache().remove(key);
  }

  function preload(names, readers){
    var keys = [HEAD_KEY].concat((names || []).map(function(n){ return CACHED[n] ? "t:" + n : n; }))
      .filter(function(k){ return !(k in memo.cache); });
    if(keys.length) try{
      var got = cache().getAll(keys) || {};
      keys.forEach(function(k){ memo.cache[k] = (k in got) ? got[k] : null; });
    }catch(err){}
    if(!readers) return;
    hold = {head:""};
    var by = {};
    try{
      names.forEach(function(n){
        if(!CACHED[n] || !readers[n] || memo.cache["t:" + n] != null) return;
        var s = JSON.stringify(readers[n]()), sec = ttl(n);
        memo.cache["t:" + n] = s;
        (by[sec] = by[sec] || {})["t:" + n] = s;
      });
      if(hold.head) (by[21600] = by[21600] || {})[HEAD_KEY] = hold.head;
    }finally{ hold = null; }
    Object.keys(by).forEach(function(sec){
      try{ cache().putAll(by[sec], Number(sec)); }
      catch(err){
        Object.keys(by[sec]).forEach(function(k){ try{ cache().put(k, by[sec][k], Number(sec)); }catch(e){} });
      }
    });
  }
  var OWN = {"品目":1, "日の品目":1, "未チェック":1, "範囲":1, "範囲の計画":1};
  function ttl(name){ return name === "欠席" ? 45 : OWN[name] ? 600 : 180; }

  var CACHED = {"名簿":1, "転入転出":1, "品目":1, "設定":1, "免除":1, "係":1, "日の品目":1, "欠席":1, "未チェック":1, "範囲":1, "範囲の計画":1};
  function dropCache(name){
    var ks = [];
    if(CACHED[name]) ks.push("t:" + name);
    if(CACHED[name] || name === "記録") ks.push("hstate");
    if(!ks.length) return;
    ks.forEach(function(k){ memo.cache[k] = null; });
    if(locked){ ks.forEach(function(k){ locked[k] = true; }); return; }
    try{ cache().removeAll(ks); }catch(err){}
  }
  function forget(more){
    var ks = Object.keys(CACHED).map(function(n){ return "t:" + n; }).concat("hstate", "years", more || []);
    ks.forEach(function(k){ memo.cache[k] = null; });
    try{ cache().removeAll(ks); }catch(err){}
  }
  function cachedRows(name, reader, raw){
    if(raw) return reader();
    var key = "t:" + name, hit = null;
    try{ hit = cacheGet(key); }catch(err){}
    if(hit != null){ try{ return JSON.parse(hit); }catch(err){} }
    var r = reader();
    try{ cachePut(key, JSON.stringify(r), ttl(name)); }catch(err){}
    return r;
  }

  var locked = null;
  function lock(fn){
    var l = LockService.getScriptLock();
    l.waitLock(20000);
    locked = {};
    try{ return fn(); }
    finally{
      var ks = Object.keys(locked); locked = null;
      try{
        SpreadsheetApp.flush();
        if(ks.length) try{ cache().removeAll(ks); }catch(err){}
      }finally{ l.releaseLock(); }
    }
  }

  function now(){ return Date.now(); }
  function sheetUrl(){ try{ return book().getUrl() || ""; }catch(err){ return ""; } }

  return {rows:rows, tail:tail, cols:cols, rowsAt:rowsAt, since:since,
          append:append, replace:replace, putRows:putRows, cachedRows:cachedRows, preload:preload, forget:forget,
          cacheGet:cacheGet, cachePut:cachePut, cacheDel:cacheDel,
          has:has, years:years,
          lock:lock, now:now, sheetUrl:sheetUrl,
          who:function(){ return Gate.checkAny(); }};
})();

function hwTables_(){
  try{ P.cacheDel("schema:v3"); }catch(err){}
  Object.keys(Domain.SCHEMA).forEach(function(name){ P.rows(name); });
  var first = SpreadsheetApp.getActive().getSheetByName("シート1");
  if(first && first.getLastRow() === 0 && SpreadsheetApp.getActive().getSheets().length > 1)
    SpreadsheetApp.getActive().deleteSheet(first);
}

var HW_NEED = 1;
function hwOpen_(e){
  var w = Gate.who();
  if(w.role === "none") return Gate.denyPage(w);
  var q = (e && e.parameter) || {}, url = "";
  var view = (w.role === "staff" && q.view === "teacher") ? "teacher" : "helper";
  try{ url = ScriptApp.getService().getUrl() || ""; }catch(err){}
  var boot = {view:view, role:w.role, v:API_VER, rel:HW_NOW.ver, url:url, old:HW_LOADER < HW_NEED};
  var out = HtmlService.createHtmlOutput(HW_NOW.text["Index.html"].replace("<?!= boot ?>", function(){ return JSON.stringify(boot).replace(/</g, "\\u003c"); }))
    .setTitle("宿題チェック")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  try{ out.setFaviconUrl("https://cdn.jsdelivr.net/gh/" + HW_REPO + "@" + HW_NOW.ver + "/icon.png"); }catch(err){ /* アイコンが無くても開く */ }
  return out;
}


var MARK_GRACE = 10;

var API_VER = 8;

function guard(){ return P.who(); }
function teacher(){
  var who = guard();
  if(who.role !== "staff") throw new Error("先生のアカウントで開いてください。");
  return who;
}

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
      var ds = d ? null : readDays();
      args = [d || Object.keys(ds).filter(function(x){ return x >= lo && x <= today() && ds[x].length; }).sort().pop() || today()];
    }
    r = fn.apply(null, args);
  }finally{ PAST = 0; }
  r.past = y;
  return r;
}
function yearRows(name){
  if(!PAST) return P.rows(name);
  var n = name + "_" + PAST;
  return P.has(n) ? P.rows(n) : name === "品目" ? P.rows(name) : [];
}
function sinceYear(d){ var lo = Domain.yearStart(today()); return d && d > lo ? d : lo; }
function untilYear(d){ return PAST && d > today() ? today() : d; }

function readRoster(raw){
  var mv = readMoves(raw);
  return P.cachedRows("名簿", readRosterRows, raw || PAST).map(function(s){
    var m = mv[s.no];
    if(m && m.in) s.in = m.in;
    if(m && m.out) s.out = m.out;
    return s;
  });
}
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
function rosterOn(roster, date){
  return roster.filter(function(s){ return Domain.enrolled(s, date); });
}
function readRosterRows(){
  var out = [], seen = {};
  yearRows("名簿").forEach(function(r){
    var no, name, email = "";
    if(String(r[0] || "").indexOf("@") >= 0){
      email = Gate.norm(r[0]); no = Domain.toInt(r[3]); name = String(r[4] || "").trim();
    }else if(String(r[0] == null ? "" : r[0]).trim() === ""){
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
function readSkips(raw){
  return P.cachedRows("未チェック", readSkipRows, raw);
}
function readSkipRows(){ var by = {}; P.rows("未チェック").forEach(function(r){ var d = Domain.asDate(r[0]); if(d) by[d] = true; }); return by; }
function countDays(){
  var days = readDays(), skip = readSkips(), out = {};
  Object.keys(days).forEach(function(d){ if(!skip[d]) out[d] = days[d]; });
  return out;
}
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
function recEntries(idx){
  var rows = P.rowsAt("記録", idx), out = [];
  idx.forEach(function(i){ out.push({i:i, row:rows[i]}); });
  return out;
}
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
function ensureDay(date, days, slots){
  if(days[date]) return days[date];
  var list = dailyItems(slots);
  P.append("日の品目", list.length ? list.map(function(it){ return [date, it.slot, it.name]; })
                                   : [[date, 0, "提出物なし"]]);
  days[date] = list;
  return list;
}

function stateRev(obj){
  var s = JSON.stringify(obj), h = 5381;
  for(var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return "r" + (h >>> 0).toString(36);
}
var MASTER_TABLES = ["名簿", "転入転出", "品目", "設定", "免除", "日の品目", "欠席", "未チェック", "範囲", "範囲の計画"];
var HELPER_TABLES = ["係", "名簿", "転入転出", "品目", "設定", "免除", "日の品目", "欠席"];
function readers(){
  return {"係":function(){ return P.rows("係"); }, "名簿":readRosterRows, "転入転出":readMoveRows, "品目":readSlotsRows, "設定":readSettingRows,
          "免除":readExemptionRows, "日の品目":readDaysRows, "欠席":readAbsenceRows, "未チェック":readSkipRows, "範囲":readRangeRows, "範囲の計画":readPlanRows};
}
function preloadAll(extra){ P.preload(MASTER_TABLES.concat(extra || []), PAST ? null : readers()); }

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
function apiToday(opened, lastRev, ip){
  P.preload(HELPER_TABLES.concat("hstate", todayKey()));
  var who = guard();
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
function forHelper(st, who, ip){
  if(who.role === "staff") return st;
  var se = readSettings(), out = {};
  Object.keys(st).forEach(function(k){ out[k] = st[k]; });
  out.names = !se.showNames ? "off" : !se.netIps ? "unset" : Domain.ipAllowed(ip, se.netIps) ? "on" : "net";
  if(out.names !== "on") out.roster = st.roster.map(function(s){ return {no:s.no, name:""}; });
  out.rev = st.rev + "-" + out.names;
  return out;
}
var NET_SEEN = "係の端末のIPが未登録";
function apiNetSeen(ip){
  var who = guard();
  ip = String(ip || "").trim();
  if(Domain.ip4num(ip) == null) ip = "";
  var key = "netseen|" + who.email + "|" + ip;
  try{ if(P.cacheGet(key)) return {v:API_VER, ok:true}; P.cachePut(key, "1", 600); }catch(err){}
  try{ log(NET_SEEN, ip || "IPを調べられなかった", who.email); }catch(err){}
  return {v:API_VER, ok:true};
}
function apiNetSeenList(){
  teacher();
  return {v:API_VER, list:readNetSeen()};
}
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
      if(!markDate) markDate = date;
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
        if(!isFresh[idx]) dirty[idx] = true;
      }
    });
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
    var evEnt = [];
    Object.keys(recs).forEach(function(k){
      var r = recs[k];
      if(r && Domain.asDate(r[0]) === date0) evEnt.push({i:Number(k), row:r});
    });
    events = eventsOf(evEnt);
    if(markDate){
      dayEvents = markDate === date0 ? events : eventsOf(
        Object.keys(recs).map(Number).filter(function(i){
          return recs[i] && Domain.asDate(recs[i][0]) === markDate;
        }).map(function(i){ return {i:i, row:recs[i]}; }));
    }
  });
  if(!absList) absList = readAbsences();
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
function apiSeats(){ teacher(); return {v:API_VER, seats:readSeats(), log:readSeatLog()}; }
function apiSeatsHelper(){ return helperShut(guard()) || {v:API_VER, seats:readSeats()}; }
function readSeats(){
  return yearRows("座席").map(function(r){ return [Domain.toInt(r[0]), Number(r[1]), Number(r[2])]; })
    .filter(function(s){ return s[0] && isFinite(s[1]) && isFinite(s[2]); });
}
function seatAt(s){ var m = /^(\d{4})\D(\d{1,2})\D(\d{1,2})(?:\D+(\d{1,2}):(\d{2}))?/.exec(String(s)); return m ? m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2) + " " + ("0" + (m[4] || 0)).slice(-2) + ":" + (m[5] || "00") : ""; }
function readSeatLog(){
  var by = {}, lo = Domain.yearStart(today());
  P.rows("座席の記録").forEach(function(r){
    var at = seatAt(r[0]), s = [Domain.toInt(r[1]), Number(r[2]), Number(r[3])];
    if(at && Domain.yearStart(at.slice(0, 10)) === lo && s[0] && isFinite(s[1]) && isFinite(s[2])) (by[at] = by[at] || []).push(s);
  });
  return Object.keys(by).sort().map(function(at){ return {at:at, seats:by[at]}; });
}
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
    var all = old.concat(add.map(function(r){ return [r[0].replace(/-/g, "/")].concat(r.slice(1)); }));
    all.sort(function(a, b){ return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    P.replace("座席", rows); P.replace("座席の記録", all);
  });
  return apiSeats();
}
function openDay(date, rule){
  for(var i = 0, d = date; i < 60; i++, d = Domain.addDays(d, 1)) if(!Domain.dayShut(d, rule)) return d;
  return Domain.schoolDay(date);
}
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
function rangeDays(name, date, days, rule){
  var out = [], end = (Number(Domain.yearStart(date).slice(0, 4)) + 1) + "-03-31";
  for(var d = date; d <= end; d = Domain.addDays(d, 1))
    if(days[d] ? hasBook(days[d], name) : !Domain.dayShut(d, rule)) out.push(d);
  return out;
}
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
function putRanges(name, rows){
  var keep = P.rows("範囲").filter(function(r){ return r[0] !== "" && String(r[1]).trim() !== name; });
  P.replace("範囲", keep.concat(rows.map(function(r){ return [r.date, name, r.a, r.b, r.unit, r.page || "", r.seq || ""]; })));
}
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
function apiRangePage(name, seq, page){
  teacher();
  rangeBook(name); seq = Domain.toInt(seq); var n = String(page == null ? "" : page).trim() === "" ? 0 : Domain.toInt(String(page).normalize("NFKC"));
  if(!seq || n == null || n < 0 || n > 999) throw new Error("ページを、数で入れてください。");
  P.lock(function(){
    putRanges(name, readRangeRows().filter(function(r){ return r.name === name; }).map(function(r){ if(r.seq === seq) r.page = n; return r; }));
  });
  return apiRanges();
}
function apiTerm(from, to){
  teacher();
  preloadAll();
  var st = readSettings(), d0 = today(), last = Domain.addDays(d0, -1), ts = Domain.termStart(d0);
  from = sinceYear(Domain.asDate(from) || (st.from > ts && !PAST ? st.from : ts));
  to = Domain.asDate(to) || last;
  if(to > last) to = last;
  var roster = readRoster().filter(function(s){ return !(s.out && s.out < d0); });
  return {v:API_VER, from:from, to:to, today:d0, ratePct:st.ratePct, slots:readSlots(),
          roster:roster.map(function(r){ return {no:r.no, name:r.name}; }),
          days:Domain.termView({from:from, to:to, days:countDays(), roster:roster, events:readEvents(from, to),
                                absences:readAbsences(), exemptions:readExemptions()})};
}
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
    var pu = prev[s.email] && prev[s.email].until;
    var u = (pu && today() <= pu) ? pu : (nu || cap);
    if(s.out && u > s.out) u = s.out;
    rows.push([s.email, (u && u < cap) ? u : cap, (prev[s.email] ? prev[s.email].memo : "").slice(0, 60)]);
  });
  rows.sort(function(a, b){ return a[0] < b[0] ? -1 : 1; });
  P.lock(function(){ P.replace("係", rows); });
  return apiSetup();
}
function moveDate(date){
  var d = Domain.asDate(date), lo = Domain.yearStart(today());
  if(!d) throw new Error("日付を入れてください。");
  if(d < lo || Domain.yearStart(d) !== lo) throw new Error("今年度の日付を入れてください。");
  return d;
}
function putMove(no, kind, date){
  var m = readMoves(1)[no] || {in:"", out:""};
  m[kind] = date;
  if(m.in && m.out && m.out < m.in) throw new Error("最後に登校する日が、最初に登校した日より前になっています。");
  var keep = P.rows("転入転出").filter(function(r){ return Domain.toInt(r[0]) !== no; });
  P.replace("転入転出", m.in || m.out ? keep.concat([[no, m.in, m.out]]) : keep);
}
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
var TURN_KEEP = ["名簿", "転入転出", "免除", "座席", "品目"], TURN_EMPTY = ["転入転出", "免除", "座席"];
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
    if(used){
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
      var rows = P.rows("名簿"), old = rows.length > 0 && Domain.toInt(rows[0][0]) != null, f = rows[0] || [];
      P.append("名簿", [old ? [no, name, email] : [email, f[1], f[2], no, name]]);
    }
    putMove(no, "in", date);
  });
  return apiSetup(1);
}
function openRows(o){
  var from = Number(o.from), to = Number(o.to);
  if(!(from >= 0 && to <= 1440 && from < to)) throw new Error("閉じる時刻は、開ける時刻より後にしてください。");
  return [["係の画面を開ける時刻", Domain.hhmm(from)], ["係の画面を閉じる時刻", Domain.hhmm(to)]];
}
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

function apiSaveHelperLook(look){
  teacher();
  var s = readSettings(1);
  s.helperLook = look === "neumo" ? "neumo" : "flat";
  apiSaveSettings(s);
  return {v:API_VER, helperLook:s.helperLook};
}

function apiStats(from, to, item, bundle){
  teacher();
  preloadAll();
  var st = readSettings(), d0 = today();
  from = sinceYear(Domain.asDate(from) || (PAST ? "" : st.from));
  to = untilYear(Domain.asDate(to) || (PAST ? d0 : Domain.addDays(d0, -1)));
  var days = countDays(), availableItems = [], colors = {}, slots = readSlots();
  Object.keys(days).sort().forEach(function(d){
    if(d < from || d > to) return;
    days[d].forEach(function(it){
      if(availableItems.indexOf(it.name) < 0) availableItems.push(it.name);
      colors[it.name] = (slots[it.slot - 1] || {}).color || "";
    });
  });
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
      if(!P.rows("一回の提出物").some(function(r){ return String(r[0]) === id; })){ lost++; return; }
      formEdit(id, function(f){
        var was = formDone(f, roster);
        by[id].forEach(function(m){
          function out(n){ return n !== m.no; }
          f.ok = f.ok.filter(out); f.na = f.na.filter(out);
          if(m.state) f[m.state].push(m.no);
        });
        f.ok.sort(function(a, b){ return a - b; }); f.na.sort(function(a, b){ return a - b; });
        if(!was && !f.done && formDone(f, roster)){ f.done = today(); f.seen = false; }
      });
    });
  });
  var r = apiForms();
  r.lost = lost;
  return r;
}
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
