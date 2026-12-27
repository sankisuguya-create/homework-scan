/* ==================================================================
   学期の一覧を使う先生の画面。
     tidy 記録の整理 … 宿題が無かったのに全員未提出になっている日を見つけて外す・品目を直す
     band 学期の帯   … 児童×日。誰が、いつから出ていないか
     turn 前半と後半 … 児童ごとの提出率の変化
     task 曜日と品目 … 宿題の出し方を変えるか、個別の手立てか

   apiTerm の返り（TV）に、まだ保存していない直し（edits）を重ねて描く。
   だから整理の途中でも、保存する前に図で効き目を見られる。
   集計の決まりは Domain.stats と同じ（a=欠席・x=免除を除き、o=○ と r=休 が提出）。
================================================================== */
var Term = (function(){
  var TV = null, edits = {}, el = null, kind = "tidy", hooks = {}, busy = false, req = 0;
  var range = {from:"", to:""}, focus = "", mode = "cal", sel = "", kid = 0, order = "late", rows = [];
  var BLANK = 0.8;        /* 空白がこの割合以上なら「宿題が無かった疑い」 */
  var TURN = 0.1;         /* 前半と後半でこれ以上動いたら目立たせる */
  var KEY = "hs-term-kept", kept = {};   /* 「全員未提出で正しい」と確かめたマス。この端末だけで覚える */
  try{ kept = JSON.parse(localStorage.getItem(KEY)) || {}; }catch(ignored){}
  var COLOR = {red:"#A3262E", blue:"#1F6FC4", green:"#5FA052", "":"#16213D"};
  var NAVY = "#16213D", MID = "#8FA3C8", PALE = "#E3E8F1", SUS = "#FFC20E";

  /* ── 日と品目 ── */
  function slotOf(s){ return TV.slots[s - 1] || {name:"", color:""}; }
  function colorOf(s){ return COLOR[slotOf(s).color || ""] || NAVY; }
  function dayOf(date){
    return TV.byDate[date] || {date:date, items:null, marks:{}};
  }
  /* その日のその枠の今の扱い（未保存の直しを重ねたもの） */
  function cell(d, s){
    var e = edits[d.date] && edits[d.date][s];
    if(e) return e;
    var it = (d.items || []).filter(function(x){ return x.slot === s; })[0];
    return it ? {on:true, name:it.name} : {on:false, name:slotOf(s).name};
  }
  function serverCell(d, s){
    var it = (d.items || []).filter(function(x){ return x.slot === s; })[0];
    return it ? {on:true, name:it.name} : {on:false, name:slotOf(s).name};
  }
  function setCell(date, s, on, name){
    var o = serverCell(dayOf(date), s);
    if(!edits[date]) edits[date] = {};
    if(on === o.on && (name === o.name || !on)) delete edits[date][s];
    else edits[date][s] = {on:on, name:name};
    if(!Object.keys(edits[date]).length) delete edits[date];
  }
  function changes(){
    return Object.keys(edits).reduce(function(n, d){ return n + Object.keys(edits[d]).length; }, 0);
  }
  /* 数える日と品目の一覧。only に品目名を渡すとその品目だけ */
  function used(only){
    var out = [];
    TV.days.forEach(function(d){
      var items = [];
      for(var s = 1; s <= Domain.SLOTS; s++){
        var c = cell(d, s);
        if(c.on && (!only || c.name === only)) items.push({slot:s, name:c.name});
      }
      if(items.length) out.push({d:d, items:items});
    });
    return out;
  }
  function tally(str){
    var t = {req:0, sub:0, blank:0};
    if(str == null){ t.req = t.blank = TV.roster.length; return t; }
    for(var i = 0; i < str.length; i++){
      var ch = str.charAt(i);
      if(ch === "a" || ch === "x") continue;
      t.req++;
      if(ch === "o" || ch === "r") t.sub++;
      else if(ch === "-") t.blank++;
    }
    return t;
  }
  function suspect(d, s){
    if(!cell(d, s).on || kept[d.date + "|" + s]) return false;
    var t = tally(d.marks[s]);
    return t.req > 0 && t.blank / t.req >= BLANK;
  }
  function suspects(){
    var out = [];
    used("").forEach(function(u){ u.items.forEach(function(it){
      if(suspect(u.d, it.slot)){
        var t = tally(u.d.marks[it.slot]);
        out.push({d:u.d, slot:it.slot, all:t.blank === t.req});
      }
    }); });
    return out;
  }
  /* i 番目の児童の、出すべき数と提出した数。skip(d, slot) が真のマスは数えない */
  function score(i, us, skip){
    var r = {req:0, sub:0};
    us.forEach(function(u){ u.items.forEach(function(it){
      if(skip && skip(u.d, it.slot)) return;
      var m = u.d.marks[it.slot], ch = m ? m.charAt(i) : "-";
      if(ch === "a" || ch === "x") return;
      r.req++; if(ch === "o" || ch === "r") r.sub++;
    }); });
    r.miss = r.req - r.sub; r.rate = r.req ? r.sub / r.req : null;
    return r;
  }
  function klass(us, skip){
    var req = 0, sub = 0, low = 0;
    TV.roster.forEach(function(_, i){
      var r = score(i, us, skip); req += r.req; sub += r.sub;
      if(r.rate != null && r.rate < TV.ratePct / 100) low++;
    });
    return {rate:req ? sub / req : null, low:low};
  }
  function halves(i, us){
    var h = Math.floor(us.length / 2);
    return {a:score(i, us.slice(0, h)), b:score(i, us.slice(h))};
  }
  /* 品目名の一覧（枠の順。名前が同じなら同じ品目） */
  function names(){
    var m = {};
    used("").forEach(function(u){ u.items.forEach(function(it){ if(!(it.name in m) || it.slot < m[it.name]) m[it.name] = it.slot; }); });
    return Object.keys(m).map(function(n){ return {name:n, slot:m[n]}; }).sort(function(a, b){ return a.slot - b.slot; });
  }

  function pc(x){ return x == null ? "―" : Math.round(x * 100) + "%"; }
  function wd(date){ return "日月火水木金土".indexOf(Domain.weekday(date)); }
  function md(date){ return Number(date.slice(5, 7)) + "/" + Number(date.slice(8)) + "（" + Domain.weekday(date) + "）"; }
  function seg(attr, list, now, cls, label){
    return '<div class="tv-seg ' + (cls || "") + '" role="group" aria-label="' + label + '">' + list.map(function(x){
      return '<button data-v' + attr + '="' + esc(x[0]) + '" aria-pressed="' + (x[0] === now) + '">'
        + (x[2] ? '<i style="background:' + x[2] + '"></i>' : '') + esc(x[1]) + '</button>';
    }).join("") + '</div>';
  }
  function txt(x, y, s, o){
    return '<text x="' + x + '" y="' + y + '" font-size="' + (o && o.size || 13) + '"' + (o && o.end ? ' text-anchor="end"' : o && o.mid ? ' text-anchor="middle"' : '')
      + (o && o.bold ? ' font-weight="700"' : '') + '>' + esc(s) + '</text>';
  }
  function rect(x, y, w, h, fill){
    return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(0, w).toFixed(1) + '" height="' + Math.max(0, h).toFixed(1) + '" fill="' + fill + '"/>';
  }
  function hline(x1, x2, y, c, dash){
    return '<line x1="' + x1 + '" x2="' + x2 + '" y1="' + y + '" y2="' + y + '" stroke="' + c + '"' + (dash ? ' stroke-dasharray="4 4"' : '') + '/>';
  }

  /* ── 記録の整理 ── */
  function weekdays(){   /* 期間の平日。提出物の行が無い日も、直せるように出す */
    var out = [], first = TV.days.length ? TV.days[0].date : TV.from;
    for(var d = first; d <= TV.to && out.length < 300; d = Domain.addDays(d, 1)) if(wd(d) > 0 && wd(d) < 6 || TV.byDate[d]) out.push(d);
    return out;
  }
  function calHtml(cols){
    var by = {}, keys = [];
    weekdays().forEach(function(d){
      if(wd(d) === 0 || wd(d) === 6) return;   /* 土日の記録は「横一列」に出る */
      var m = d.slice(0, 7); if(!by[m]){ by[m] = []; keys.push(m); } by[m].push(d);
    });
    return '<div class="tv-cal">' + keys.map(function(m){
      return '<div class="tv-mon"><h3>' + Number(m.slice(5)) + '月</h3>' + "月火水木金".split("").map(function(w){ return '<span>' + w + '</span>'; }).join("")
        + new Array(wd(by[m][0])).join('<span></span>') + by[m].map(function(date){
          var d = dayOf(date), any = false, sus = false;
          var bars = cols.map(function(s){
            var c = cell(d, s);
            if(focus && c.on && c.name !== focus) return '';
            if(!c.on) return '<u class="x"></u>';
            any = true;
            if(suspect(d, s)){ sus = true; return '<u class="q">?</u>'; }
            var t = tally(d.marks[s]);
            return '<u><s style="background:' + colorOf(s) + ';height:' + (t.req ? Math.round(t.sub / t.req * 100) : 0) + '%"></s></u>';
          }).join("");
          return '<button class="tv-day' + (sus ? ' sus' : any ? '' : ' free') + '" data-vday="' + date + '" aria-pressed="' + (sel === date) + '" aria-label="'
            + md(date) + (sus ? ' 要確認' : any ? '' : ' 提出物なし') + '"><b>' + Number(date.slice(8)) + '</b>'
            + (any || (d.items && d.items.length) ? '<span class="tv-bars">' + bars + '</span>' : '') + '</button>';
        }).join("") + '</div>';
    }).join("") + '</div>';
  }
  /* 横一列：1日1本の棒をすき間なく並べる。棒の上端が折れ線のように読める */
  function rowSvg(W){
    var list = names().filter(function(n){ return !focus || n.name === focus; });
    var days = TV.days.filter(function(d){ return d.items || edits[d.date]; });
    var L = 4, R = 44, H = focus ? 360 : Math.max(72, Math.floor(420 / Math.max(1, list.length)) - 32), bw = (W - L - R) / Math.max(1, days.length), y = 24, s = "";
    if(sel) days.forEach(function(d, i){ if(d.date === sel) s += '<rect x="' + (L + i * bw).toFixed(1) + '" y="18" width="' + bw.toFixed(1) + '" height="' + (list.length * (H + 32) + 2) + '" fill="none" stroke="#1D4ED8" stroke-width="4"/>'; });
    var mark = s; s = "";
    var pm = "", lastX = -99;
    days.forEach(function(d, i){ var m = d.date.slice(5, 7); if(m !== pm){ var x = L + i * bw; if(x - lastX > 32){ s += txt(x, 13, Number(m) + "月"); lastX = x; } pm = m; } });
    list.forEach(function(n){
      s += txt(L, y + 14, n.name, {bold:true, size:14});
      var top = y + 24, tot = {req:0, sub:0};
      days.forEach(function(d, i){
        var x = L + i * bw;
        for(var k = 1; k <= Domain.SLOTS; k++){
          var c = cell(d, k);
          if(!c.on || c.name !== n.name) continue;
          if(suspect(d, k)){ s += rect(x, top, bw, H, SUS); if(bw >= 9) s += txt((x + bw / 2).toFixed(1), top + H / 2 + 5, "?", {mid:true, bold:true}); continue; }
          var t = tally(d.marks[k]), h = t.req ? H * t.sub / t.req : 0;
          tot.req += t.req; tot.sub += t.sub;
          s += rect(x, top + H - h, bw + 0.3, h, colorOf(k));
        }
      });
      s += hline(L, W - R, top + H, "#777") + hline(L, W - R, top, "#bbb") + hline(L, W - R, top + H * (1 - TV.ratePct / 100), "#000", true);
      s += txt(W - 2, top + 5, "100%", {end:true}) + txt(W - 2, top + H * (1 - TV.ratePct / 100) + 5, TV.ratePct + "%", {end:true});
      y += H + 32;
    });
    return '<svg class="pickable" data-vrow="1" height="' + (y + 4) + '" role="img" aria-label="品目ごとの日々の提出率">' + s + mark + '</svg>';
  }
  function rowDays(){ return TV.days.filter(function(d){ return d.items || edits[d.date]; }); }

  function tidyHtml(W){
    var list = suspects(), all = list.filter(function(x){ return x.all; }), us = used(""), now = klass(us), aft = klass(us, suspect), n = changes();
    var cols = [];
    for(var s = 1; s <= Domain.SLOTS; s++){
      if(us.some(function(u){ return u.items.some(function(it){ return it.slot === s && (!focus || it.name === focus); }); })) cols.push(s);
    }
    var side = "";
    if(sel){
      var d = dayOf(sel), slots = [];
      for(var k = 1; k <= Domain.SLOTS; k++) if(slotOf(k).name || cell(d, k).on) slots.push(k);
      side = '<div><h3>' + md(sel) + 'の宿題</h3>' + slots.map(function(k){
        var c = cell(d, k), t = tally(d.marks[k]), rec = d.marks[k] != null;
        return '<div class="tv-item" style="--c:' + colorOf(k) + '"><input data-vname="' + k + '" value="' + esc(c.name) + '" maxlength="20" aria-label="枠' + k + 'の品目名"' + (c.on ? '' : ' disabled') + '>'
          + '<div class="tv-seg" role="group" aria-label="' + esc(c.name) + '"><button data-von="' + k + '" aria-pressed="' + c.on + '">あり</button><button data-voff="' + k + '" aria-pressed="' + !c.on + '">なし</button></div>'
          + (c.on || rec ? '<p class="tv-note">提出 ' + t.sub + '・忘/△ ' + (t.req - t.sub - t.blank) + '・空白 ' + t.blank + '（' + t.req + '人中）</p>' : '')
          + (suspect(d, k) ? '<button class="tv-btn" data-vkeep="' + k + '">このまま未提出として数える</button>' : '') + '</div>';
      }).join("") + '</div>';
    }else{
      side = '<div><h3>日を押すと、その日の宿題を直せます</h3><p class="tv-note">'
        + (all.length ? '全員空白は「宿題が無かった」か「係の押し忘れ」です。どちらでも提出の有無は分からないので、宿題なしにしても失う記録はありません。' : '')
        + (list.length > all.length ? '一部だけ印がある ' + (list.length - all.length) + '件は、日を押して確かめてください。' : '') + '</p></div>'
        + (all.length ? '<button class="tv-btn" data-vall="1">全員空白の ' + all.length + '件を宿題なしに</button>' : '');
    }
    return {
      head: list.length ? '宿題が無かった疑い ' + list.length + '件' : '疑いのある日はありません',
      note: list.length ? '外すと、学級の提出率 ' + pc(now.rate) + ' → ' + pc(aft.rate) + (now.low === aft.low ? '' : '、' + TV.ratePct + '%を下回る児童 ' + now.low + '人 → ' + aft.low + '人')
                        : '学級の提出率 ' + pc(now.rate) + '、' + TV.ratePct + '%を下回る児童 ' + now.low + '人',
      ctl: seg("mode", [["cal", "カレンダー"], ["row", "横一列"]], mode, "tv-mode", "並べ方"),
      main: (mode === "cal" ? calHtml(cols) : rowSvg(W)) + '<p class="tv-note" style="margin-top:8px">棒の高さ＝提出した割合　黄色と「?」＝8割以上が空白　'
        + (mode === "cal" ? '点線＝宿題なし（集計に入れない）' : 'すき間＝宿題なし　破線＝目安の' + TV.ratePct + '%') + '</p>',
      side: side + '<div class="tv-save"><b>' + (n ? '保存していない変更 ' + n + '件' : '変更はありません') + '</b><div class="tv-two">'
        + '<button class="tv-btn" data-vundo="1"' + (n && !busy ? '' : ' disabled') + '>元に戻す</button><button class="tv-btn main" data-vsave="1"' + (n && !busy ? '' : ' disabled') + '>'
        + (busy ? '保存中<span class="ldots" aria-hidden="true"></span>' : '保存') + '</button></div></div>'
    };
  }

  /* ── 分析の図 ── */
  function warn(){
    var n = suspects().length;
    if(Past.year) return n ? 'ほぼ全員が空白の品目が ' + n + '件あります。宿題が無かった日なら、提出率は実際より低く出ています。' : '';
    return n ? '「記録の整理」で未確認の疑いが ' + n + '件あり、提出率は低めに出ています。' : '';
  }
  function kidHtml(us){
    var st = TV.roster[kid], r = score(kid, us), h = halves(kid, us);
    return '<div><h3>' + st.no + ' ' + esc(st.name) + '</h3><dl class="tv-facts"><dt>提出率</dt><dd>' + pc(r.rate) + '</dd><dt>前半 → 後半</dt><dd>' + pc(h.a.rate) + ' → ' + pc(h.b.rate) + '</dd>'
      + names().filter(function(n){ return !focus || n.name === focus; }).map(function(n){ var v = score(kid, used(n.name)); return '<dt>' + esc(n.name) + 'の未提出</dt><dd>' + v.miss + '/' + v.req + '回</dd>'; }).join("")
      + '<dt>曜日別の未提出（月〜金）</dt><dd>' + [1, 2, 3, 4, 5].map(function(w){ return score(kid, us.filter(function(u){ return wd(u.d.date) === w; })).miss; }).join("・") + '</dd></dl></div>'
      + '<div class="tv-two"><button class="tv-btn" data-vstep="-1">上の児童</button><button class="tv-btn" data-vstep="1">下の児童</button></div>'
      + '<button class="tv-btn" data-t="open-student" data-no="' + st.no + '">この児童の詳細を開く</button>';
  }
  function people(us){
    return TV.roster.map(function(st, i){
      var h = halves(i, us), r = score(i, us);
      return {i:i, st:st, miss:r.miss, a:h.a.rate, b:h.b.rate, d:h.a.rate == null || h.b.rate == null ? 0 : h.b.rate - h.a.rate};
    });
  }
  var RH = 16, TOP = 24;
  function bandHtml(W){
    var us = used(focus), a = people(us), tot = a.reduce(function(t, v){ return t + v.miss; }, 0);
    var top5 = a.slice().sort(function(p, q){ return q.miss - p.miss; }).slice(0, 5).reduce(function(t, v){ return t + v.miss; }, 0);
    if(order === "miss") a.sort(function(p, q){ return q.miss - p.miss || p.i - q.i; });
    if(order === "late") a.sort(function(p, q){ return p.d - q.d || p.i - q.i; });
    rows = a.map(function(v){ return v.i; });
    var L = 104, R = 32, cw = (W - L - R) / us.length, H = TOP + a.length * RH, s = "", pm = "", lastX = -99, dark = NAVY;
    if(focus) dark = colorOf(names().filter(function(n){ return n.name === focus; })[0].slot);
    a.forEach(function(v, r){
      var y = TOP + r * RH;
      if(v.i === kid) s += rect(0, y - 1, W, RH, SUS);
      s += txt(4, y + 11, short(v.st.name), {bold:v.i === kid}) + txt(W - 2, y + 11, v.miss, {end:true});
      us.forEach(function(u, i){
        var x = L + i * cw + 0.5, n = 0, req = 0;
        u.items.forEach(function(it){ var m = u.d.marks[it.slot], ch = m ? m.charAt(v.i) : "-"; if(ch === "a" || ch === "x") return; req++; if(ch !== "o" && ch !== "r") n++; });
        if(!req) s += rect(x, y + 6, cw - 1, 2, "#777");
        else s += rect(x, y + 1, cw - 1, RH - 3, !n ? PALE : focus || n > 1 ? dark : MID);
      });
    });
    us.forEach(function(u, i){ var m = u.d.date.slice(5, 7), x = L + i * cw; if(m !== pm){ if(x - lastX > 32){ s += txt(x + 2, 14, Number(m) + "月"); lastX = x; } s += '<line x1="' + x + '" x2="' + x + '" y1="0" y2="' + H + '" stroke="#000"/>'; pm = m; } });
    return {head: tot ? '未提出の ' + pc(top5 / tot) + ' は5人に集中' : '未提出はありません', note: warn() || '個別の手立てが先か、宿題の出し方が先かを決める図',
      ctl:"", main:'<svg class="pickable" data-vkids="1" height="' + H + '" role="img" aria-label="児童ごと・日ごとの未提出">' + s + '</svg><p class="tv-note" style="margin-top:8px">横1行＝児童、1マス＝1日　'
        + (focus ? '濃い＝未提出' : '薄い＝全部提出　中＝1つ未提出　濃い＝2つ以上') + '　横線＝欠席・免除　右の数＝未提出の合計</p>',
      side:'<div><h3 style="margin-bottom:8px">並べ方</h3>' + seg("order", [["late", "後半に減"], ["miss", "未提出順"], ["no", "番号"]], order, "", "児童の並べ方") + '</div>' + kidHtml(us)};
  }
  function short(n){ n = String(n); return n.length > 7 ? n.slice(0, 7) : n; }
  function turnHtml(W){
    var us = used(focus), a = people(us).sort(function(p, q){ return p.d - q.d || p.i - q.i; });
    var dn = a.filter(function(v){ return v.d <= -TURN; }), up = a.filter(function(v){ return v.d >= TURN; }).reverse();
    function who(l){ return l.length ? '（' + l.slice(0, 3).map(function(v){ return v.st.name; }).join("・") + (l.length > 3 ? ' ほか' : '') + '）' : ''; }
    rows = a.map(function(v){ return v.i; });
    var lo = 0.4;
    a.forEach(function(v){ if(v.a != null) lo = Math.min(lo, v.a); if(v.b != null) lo = Math.min(lo, v.b); });
    lo = Math.floor(lo * 5) / 5;
    var L = 112, R = 56, H = TOP + a.length * RH, s = "";
    function X(r){ return L + (W - L - R) * (r - lo) / (1 - lo); }
    for(var g = lo; g < 1.001; g += 0.2) s += '<line x1="' + X(g) + '" x2="' + X(g) + '" y1="20" y2="' + H + '" stroke="#ccc"/>' + txt(X(g), 14, pc(g), {mid:true});
    a.forEach(function(v, r){
      var y = TOP + r * RH + 8, big = Math.abs(v.d) >= TURN, c = big ? (v.d < 0 ? "#000" : "#1D4ED8") : "#999";
      if(v.i === kid) s = s + rect(0, y - 8, W, RH, SUS);
      s += txt(4, y + 5, short(v.st.name), {bold:big});
      if(v.a == null || v.b == null) return;
      s += '<line x1="' + X(v.a) + '" x2="' + X(v.b) + '" y1="' + y + '" y2="' + y + '" stroke="' + c + '" stroke-width="' + (big ? 4 : 2) + '"/><circle cx="' + X(v.a) + '" cy="' + y + '" r="4" fill="#fff" stroke="' + c + '" stroke-width="2"/><circle cx="' + X(v.b) + '" cy="' + y + '" r="5" fill="' + c + '"/>';
      if(big) s += txt(W - 2, y + 5, (v.d < 0 ? "▼" : "▲") + Math.round(Math.abs(v.d) * 100), {end:true, bold:true});
    });
    return {head:'後半に下がった ' + dn.length + '人' + who(dn) + '、上がった ' + up.length + '人' + who(up), note:warn() || '学期の平均では見えない変化を拾う図',
      ctl:"", main:'<svg class="pickable" data-vkids="1" height="' + H + '" role="img" aria-label="児童ごとの前半と後半の提出率">' + s + '</svg><p class="tv-note" style="margin-top:8px">白丸＝前半　塗り丸＝後半　太線＝'
        + Math.round(TURN * 100) + 'ポイント以上の変化　右の数＝変化したポイント</p>', side:kidHtml(us)};
  }
  function taskHtml(W){
    var ns = names().filter(function(n){ return !focus || n.name === focus; }), best = null;
    var grid = ns.map(function(n){ var us = used(n.name); return [1, 2, 3, 4, 5].map(function(w){
      var part = us.filter(function(u){ return wd(u.d.date) === w; }), k = klass(part), v = k.rate == null ? null : 1 - k.rate;
      if(v != null && part.length >= 3 && (!best || v > best.v)) best = {v:v, n:n, w:w, us:part};   /* 3回未満の組は偶然が大きいので見出しにしない */
      return v; }); });
    var top = Math.max(0.2, best ? best.v : 0);
    var heat = '<div class="tv-heat"><span></span>' + "月火水木金".split("").map(function(w){ return '<span>' + w + '</span>'; }).join("") + grid.map(function(l, i){
      return '<span class="r">' + esc(ns[i].name) + '</span>' + l.map(function(v){ var q = v == null ? 0 : v / top;
        return '<span class="c" style="background:' + (q > .66 ? NAVY : q > .4 ? MID : PALE) + (q > .66 ? ';color:#fff' : '') + '">' + pc(v) + '</span>'; }).join(""); }).join("") + '</div>';
    var w1 = W - (window.innerWidth > 900 ? 112 : 72), all = used(""), t0 = all.length ? Date.parse(all[0].d.date) : 0, t1 = all.length ? Date.parse(all[all.length - 1].d.date) : 1;
    var lines = ns.map(function(n){
      var wk = {}, us = used(n.name);
      us.forEach(function(u){ var m = Domain.addDays(u.d.date, 1 - (wd(u.d.date) || 7)); (wk[m] = wk[m] || []).push(u); });
      var p = Object.keys(wk).sort().map(function(m){ var r = klass(wk[m]).rate; return r == null ? null : [8 + (w1 - 64) * Math.max(0, (Date.parse(m) - t0) / Math.max(1, t1 - t0)), 56 - 48 * r, r]; }).filter(Boolean);
      if(!p.length) return "";
      var e = p[p.length - 1], c = colorOf(n.slot);
      return '<div class="tv-wk">' + esc(n.name) + '<svg height="64" role="img" aria-label="' + esc(n.name) + 'の週ごとの提出率">' + hline(8, w1 - 56, 8, "#ccc") + hline(8, w1 - 56, 56, "#ccc")
        + '<polyline points="' + p.map(function(v){ return v[0].toFixed(1) + "," + v[1].toFixed(1); }).join(" ") + '" fill="none" stroke="' + c + '" stroke-width="3"/><circle cx="' + e[0] + '" cy="' + e[1] + '" r="5" fill="' + c + '"/>'
        + txt(w1 - 2, e[1] + 5, pc(e[2]), {end:true, bold:true, size:14}) + '</svg></div>';
    }).join("");
    var side = "";
    if(best){
      var a = TV.roster.map(function(st, i){ var r = score(i, best.us); return {st:st, m:r.miss, r:r.req}; }).sort(function(p, q){ return q.m - p.m; });
      var sum = a.reduce(function(t, v){ return t + v.m; }, 0), t3 = a.slice(0, 3).reduce(function(t, v){ return t + v.m; }, 0);
      side = '<div><h3>' + "日月火水木金".charAt(best.w) + '曜の' + esc(best.n.name) + 'の内訳</h3><dl class="tv-facts"><dt>1回でも未提出</dt><dd>' + a.filter(function(v){ return v.m; }).length + '人</dd><dt>上位3人が占める割合</dt><dd>' + pc(sum ? t3 / sum : 0) + '</dd>'
        + a.slice(0, 5).map(function(v){ return '<dt>' + v.st.no + ' ' + esc(v.st.name) + '</dt><dd>' + v.m + '/' + v.r + '回</dd>'; }).join("") + '</dl></div><p class="tv-note">少人数に偏るなら個別の手立て、広く散らばるなら宿題の出し方を見直す目安です。</p>';
    }
    return {head:best && best.v > 0 ? "日月火水木金".charAt(best.w) + '曜の' + best.n.name + 'が最も出ていない（未提出 ' + pc(best.v) + '）' : '未提出の多い曜日はありません',
      note:warn() || '全体の未提出は ' + pc(1 - klass(used(focus)).rate), ctl:"",
      main:heat + '<p class="tv-note" style="margin:8px 0 24px">数字＝未提出の割合　濃いほど出ていない</p><h3>週ごとの提出率（上の線100%、下の線0%）</h3>' + lines, side:side};
  }

  /* ── 描く・読む ── */
  function draw(){
    if(!el || !el.isConnected) return;
    if(!TV){ el.innerHTML = '<div class="empty-msg">' + icon("sync") + ' 読み込み中<span class="ldots" aria-hidden="true"></span></div>'; return; }
    var ns = names(), a = document.activeElement, keep = "";
    if(focus && !ns.some(function(n){ return n.name === focus; })) focus = "";
    if(kid >= TV.roster.length) kid = 0;
    if(a && el.contains(a)) Array.prototype.some.call(a.attributes, function(t){ if(/^data-v/.test(t.name)){ keep = "[" + t.name + '="' + t.value.replace(/["\\]/g, "\\$&") + '"]'; return true; } return false; });
    var ctl = function(x){
      return '<div class="tv-ctl">' + x + seg("focus", [["", "全部"]].concat(ns.map(function(n){ return [n.name, n.name, colorOf(n.slot)]; })), focus, "tv-focus", "品目")
        + '<div class="tv-range"><input type="date" data-vfrom="1" aria-label="開始日" value="' + esc(TV.from) + '">〜<input type="date" data-vto="1" aria-label="終了日" value="' + esc(TV.to) + '"></div></div>';
    };
    if(!TV.roster.length || !ns.length && kind !== "tidy"){
      el.innerHTML = '<div class="tv"><div class="tv-top"><h2>' + (TV.roster.length ? 'この期間に提出物の日がありません' : '名簿がまだありません') + '</h2></div>' + ctl("") + '</div>';
      return;
    }
    if(!$("#tv-main", el)) el.innerHTML = '<div class="tv"><div class="tv-top"></div><div class="tv-ctlbox" style="grid-column:1/-1"></div><div id="tv-main"></div><div class="tv-side"></div></div>';
    var box = $("#tv-main", el), v = {tidy:tidyHtml, band:bandHtml, turn:turnHtml, task:taskHtml}[kind](box.clientWidth);
    $(".tv-top", el).innerHTML = '<h2 aria-live="polite">' + esc(v.head) + '</h2><p class="tv-note">' + esc(v.note) + '</p>';
    $(".tv-ctlbox", el).innerHTML = ctl(v.ctl);
    box.innerHTML = v.main;
    $(".tv-side", el).innerHTML = v.side;
    if(keep){ var f = $(keep, el); if(f) f.focus({preventScroll:true}); }
  }
  function take(r){
    r.byDate = {};
    r.days.forEach(function(d){ r.byDate[d.date] = d; });
    TV = r; range = {from:r.from, to:r.to};
    if(sel && (sel < r.from || sel > r.to)) sel = "";
  }
  function load(){
    var my = ++req;
    draw();
    call("apiTerm", range.from, range.to).then(function(r){ if(my === req){ take(r); draw(); } })
      .catch(function(err){ if(my !== req) return; hooks.fail(err);
        if(el && el.isConnected) el.innerHTML = troubleHtml(err, '<button class="btn" data-vreload="1">もう一度読む</button>'); });
  }
  function save(){
    if(busy) return;
    var bad = false, list = Object.keys(edits).map(function(date){
      var items = [], d = dayOf(date);
      for(var s = 1; s <= Domain.SLOTS; s++){ var c = cell(d, s); if(c.on){ if(!c.name) bad = true; items.push({slot:s, name:c.name}); } }
      return {date:date, items:items};
    });
    if(bad){ hooks.fail(new Error("名前の無い品目があります")); return; }
    var n = changes(), my = ++req;
    busy = true; draw();
    call("apiSaveDays", list, range.from, range.to).then(function(r){
      busy = false; edits = {};
      hooks.saved(n);           /* 分析の控えを捨てる（Term.drop も呼ばれる）。そのあと新しい控えを入れる */
      if(my === req - 1 || my === req) take(r);
      draw();
    }).catch(function(err){ busy = false; hooks.fail(err); draw(); });
  }
  function near(){   /* 縦に並ぶ幅では、直す欄が図の下に隠れるので見える所まで送る */
    if(window.innerWidth <= 900) $(".tv-side", el).scrollIntoView({block:"start"});
  }
  function pickKid(i){ kid = i; draw(); }

  function onClick(e){
    var svg = e.target.closest("svg[data-vkids], svg[data-vrow]");
    if(svg){
      var bx = svg.getBoundingClientRect();
      if(svg.hasAttribute("data-vkids")){
        var r = rows[Math.floor((e.clientY - bx.top - TOP) / RH)];
        if(r != null){ pickKid(r); near(); }
      }else{
        var ds = rowDays(), i = Math.floor((e.clientX - bx.left - 4) / ((bx.width - 48) / ds.length));
        if(ds[i]){ sel = sel === ds[i].date ? "" : ds[i].date; draw(); if(sel) near(); }
      }
      return;
    }
    var b = e.target.closest("button");
    if(!b || b.disabled || busy) return;
    function g(n){ return b.getAttribute("data-v" + n); }
    var v;
    if(g("reload")){ load(); return; }
    if(g("save")){ save(); return; }
    if((v = g("day")) != null){ sel = sel === v ? "" : v; draw(); if(sel) near(); return; }
    if((v = g("mode")) != null) mode = v;
    else if((v = g("focus")) != null) focus = v;
    else if((v = g("order")) != null) order = v;
    else if((v = g("step")) != null){ var at = rows[rows.indexOf(kid) + Number(v)]; if(at != null) kid = at; }
    else if((v = g("on")) != null) setCell(sel, Number(v), true, cell(dayOf(sel), Number(v)).name);
    else if((v = g("off")) != null) setCell(sel, Number(v), false, cell(dayOf(sel), Number(v)).name);
    else if((v = g("keep")) != null){ kept[sel + "|" + v] = 1; try{ localStorage.setItem(KEY, JSON.stringify(kept)); }catch(ignored){} }
    else if(g("all")) suspects().forEach(function(x){ if(x.all) setCell(x.d.date, x.slot, false, cell(x.d, x.slot).name); });
    else if(g("undo")) edits = {};
    else return;
    draw();
  }
  function onChange(e){
    var t = e.target, v;
    if((v = t.getAttribute("data-vname")) != null){ setCell(sel, Number(v), true, t.value.trim()); draw(); return; }
    if(t.hasAttribute("data-vfrom") || t.hasAttribute("data-vto")){
      if(!t.value) return;
      range[t.hasAttribute("data-vfrom") ? "from" : "to"] = t.value;
      TV = null; load();
    }
  }
  var lastW = window.innerWidth;
  window.addEventListener("resize", function(){ if(window.innerWidth !== lastW){ lastW = window.innerWidth; if(TV) draw(); } });
  window.addEventListener("beforeunload", function(e){ if(changes()){ e.preventDefault(); e.returnValue = ""; } });

  return {
    mount:function(box, k, h){
      el = box; kind = k; hooks = h;
      el.addEventListener("click", onClick); el.addEventListener("change", onChange);
      if(TV) draw(); else load();
    },
    /* 年度を切り替えた時：期間と選んだ児童・日も、はじめに戻す */
    reset:function(){ TV = null; req++; busy = false; edits = {}; range = {from:"", to:""}; sel = ""; kid = 0; focus = ""; },
    changes:function(){ return TV ? changes() : 0; },
    /* ほかの画面で記録・品目・免除を直したら読み直す。未保存の直しは残す */
    drop:function(){ TV = null; req++; }
  };
})();
