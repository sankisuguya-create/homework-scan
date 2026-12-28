/* ================= 宿題の範囲（漢字ドリル・計算ドリル） =================
   先生の画面だけで使う。計算ドリルは「1日の量」ずつ先へ進み、漢字ドリルは同じ所を何日かくり返してから次へ行く。
   割り振りの計算は Domain（サーバと同じ物）で、日の決まり（休み・品目を外した日）はサーバが days で渡す */
var Ranges = (function(){
  var box = null, R = null, at = "", run = null, done = null, form = null, sure = false, busy = "";

  function md(d){ var p = d.split("-"); return Number(p[1]) + "/" + Number(p[2]); }
  function mdw(d){ return md(d) + "（" + Domain.weekday(d) + "）"; }
  function book(){ return R.books.filter(function(b){ return b.name === at; })[0]; }
  function lastOf(b){ return b.rows.length ? b.rows[b.rows.length - 1] : null; }

  /* 「今日と明日」の品目の枠に出す1行 */
  function chip(Dx, name){
    if(Domain.RANGED.indexOf(name) < 0) return "";
    var r = (Dx.ranges || {})[name];
    return '<button type="button" class="rgchip' + (r && r.text ? '' : ' none') + '" data-range="' + esc(name) + '" aria-label="' + esc(name + "の範囲　" + (r && r.text || "まだ決めていない")) + '">'
      + esc(r && r.text || "範囲を決める") + (r && r.of > 1 ? '<small>' + r.of + '日のうち' + r.nth + '日目</small>' : '') + '</button>';
  }
  /* 残りの見通し。間に合わない時だけ、印と語で強く出す */
  function leftHtml(Dx){
    var h = Domain.RANGED.map(function(name){
      var r = (Dx.ranges || {})[name];
      if(!r) return "";
      return '<span' + (r.late ? ' class="late"' : '') + '>' + (r.late ? icon("alert") : '') + esc(name + "　あと" + r.left + "日" + (r.sum ? "・" + r.sum + r.unit : "") + "（" + md(r.end) + "まで）"
        + (r.goal ? "　テスト" + md(r.goal) + (r.late ? "に" + r.late + "日足りない" : "に間に合う") : "")) + '</span>';
    }).join("");
    return h ? '<div class="rgleft">' + h + '</div>' : '';
  }

  function blank(b){
    var last = lastOf(b), from = (last ? last.b : b.done) + 1, start = R.first;
    if(last) start = b.days.filter(function(d){ return d > last.date; })[0] || R.first;
    if(b.rep) return {sheets:"1", from:"1", to:String(b.to), per:String(b.per), rep:String(b.rep), unit:b.unit, start:start, goal:b.goal};
    return {from:from > 1 ? String(from) : "", to:"", per:b.per ? String(b.per) : "", unit:b.unit, start:start, goal:b.goal};
  }
  function plan(b){
    var a = Domain.toInt(form.from), z = Domain.toInt(form.to), p = Domain.toInt(form.per), rep = b.rep ? Domain.toInt(form.rep) : 1, sheets = b.rep ? Domain.toInt(form.sheets) : 1;
    if(!a || !z || !p || !rep || rep > 20 || !sheets || sheets > 60 || z < a || !form.start) return null;
    var days = b.days.filter(function(d){ return d >= form.start; }), f = Domain.rangeFill(days, {a:a, b:z, per:p, unit:form.unit, rep:rep, sheets:sheets, seq:b.rep ? 1 : 0});
    return {rows:f.rows, rest:f.rest, blocks:f.blocks, total:z - a + 1, fit:form.goal ? days.filter(function(d){ return d <= form.goal; }).length : 0,
            late:form.goal ? f.rows.filter(function(r){ return r.date > form.goal; }).length : 0, over:b.rows.filter(function(r){ return r.date >= form.start; }).length};
  }
  function sayHtml(b){
    var p = plan(b);
    if(!p) return '<p class="mute">' + (b.rep ? '問題・くり返す日数' : '始め・終わり・1日の量') + 'を入れると、ここに日程が出ます</p>';
    if(p.rest) return '<p class="late">' + icon("alert") + '今年度のうちに終わりません（' + p.rest + '日分が残る）</p>';
    var n = p.rows.length, need = p.fit ? b.rep ? Math.floor(p.fit / p.blocks) : Math.ceil(p.total / p.fit) : 0;
    return '<p class="big">' + esc(mdw(p.rows[0].date) + "〜" + mdw(p.rows[n - 1].date)) + '　' + n + '日</p>'
      + (b.rep ? '<p>' + esc(Domain.rangeSpans(p.rows).slice(0, 4).map(function(s){ return Domain.rangeText(s.r) + ' ' + md(s.dates[0]) + '〜' + md(s.dates[s.dates.length - 1]); }).join('、')) + (p.blocks > 4 ? '　ほか' + (p.blocks - 4) + 'か所' : '') + '</p>' : '')
      + (form.goal ? p.late ? '<p class="late">' + icon("alert") + 'テストに' + p.late + '日足りない' + (need ? '。' + (b.rep ? '同じ所を' + need + '日ずつ' : '1日' + need + esc(form.unit)) + 'なら間に合う' : '') + '</p>' : '<p>' + icon("check") + 'テストに間に合う</p>' : '')
      + (p.over ? '<p>いま決めてある ' + esc(mdw(form.start)) + ' から後の' + p.over + '日分は、この範囲に置き換わる</p>' : '');
  }
  function listHtml(b){
    var last = lastOf(b);
    if(!last) return '<p class="mute">まだ決めていません</p>';
    if(b.rep) return '<ul class="spans">' + b.spans.map(function(s, i){
      var n = s.dates.length, end = s.dates[n - 1], on = s.dates[0] <= R.today, wait = busy === end;
      return (!i || b.spans[i - 1].r.seq !== s.r.seq ? '<li class="pg"><label>練習<input data-page="' + s.r.seq + '" type="text" inputmode="numeric" maxlength="3" placeholder="未定" value="' + (s.r.page || '') + '"' + (busy ? ' disabled' : '') + '>ページ</label></li>' : '')
        + '<li' + (on ? ' class="now"' : '') + '><span class="d">' + esc(s.r.a + "〜" + s.r.b + s.r.unit) + '<small>' + esc(mdw(s.dates[0]) + (n > 1 ? "〜" + mdw(end) : "")) + (on ? '　今ここ' : '') + '</small></span>'
        + '<button type="button" data-stretch="-1" data-d="' + end + '" aria-label="' + esc(Domain.rangeText(s.r)) + 'を1日へらす"' + (busy || n < 2 ? ' disabled' : '') + '>−</button><b role="status">' + (wait ? '<span class="ldots" aria-label="保存中"></span>' : n + '日') + '</b>'
        + '<button type="button" data-stretch="1" data-d="' + end + '" aria-label="' + esc(Domain.rangeText(s.r)) + 'を1日ふやす"' + (busy ? ' disabled' : '') + '>＋</button></li>';
    }).join("") + '</ul>';
    var by = {};
    b.rows.forEach(function(r){ by[r.date] = r; });
    return '<ul>' + b.days.filter(function(d){ return d <= last.date && (by[d] || d !== R.today); }).concat(b.rows.map(function(r){ return r.date; }).filter(function(d){ return b.days.indexOf(d) < 0; })).sort().map(function(d){
      var r = by[d];
      return '<li' + (d === R.today ? ' class="now"' : '') + '><span class="d">' + esc(mdw(d)) + (d === R.today ? '<small>今日</small>' : '') + '</span><b>' + (r ? esc(Domain.rangeText(r)) : '<span class="mute">なし</span>') + '</b>'
        + '<button type="button" data-shift="' + (r ? 1 : -1) + '" data-d="' + d + '"' + (busy ? ' disabled' : '') + '>' + (busy === d ? '保存中<span class="ldots" aria-hidden="true"></span>' : r ? '1日ずらす' : '1日早める') + '</button></li>';
    }).join("") + '</ul>';
  }
  function field(label, k, attr, tail){ return '<label class="f"><span>' + label + '</span><input data-k="' + k + '" value="' + esc(form[k]) + '" ' + attr + '>' + (tail || "") + '</label>'; }
  function draw(){
    var b = book(), num = 'type="text" inputmode="numeric" maxlength="3"';
    box.innerHTML = '<div class="rghead"><h2>宿題の範囲</h2><div class="rgseg" role="group" aria-label="冊子">' + R.books.map(function(x){
        return '<button type="button" data-book="' + esc(x.name) + '" aria-pressed="' + (x.name === at) + '">' + esc(x.name) + '</button>'; }).join("") + '</div><button type="button" data-x>閉じる</button></div>'
      + '<div class="rgbody"><section aria-label="これからの範囲"><h3>これからの範囲</h3><div class="rglist">' + listHtml(b) + '</div>'
      + (b.rows.length ? '<button type="button" data-clear class="quiet">' + (sure ? b.rows.length + '日分を消す' : 'これからの範囲を消す') + '</button>' : '') + '</section>'
      + '<section aria-label="範囲を決める"><h3>' + (b.rows.length ? '続きを決める・決め直す' : '範囲を決める') + '</h3>'
      + '<div class="row">'
      + field(b.rep ? "問題（番）" : "始め", "from", num) + '<i>〜</i>' + field("終わり", "to", num)
      + (b.rep ? field("1回の問題数", "per", num) + field("くり返す日数", "rep", num) + field("何ページ分", "sheets", num) + '</div>' : '<div class="rgseg" role="group" aria-label="単位">' + R.units.map(function(u){ return '<button type="button" data-unit="' + u + '" aria-pressed="' + (u === form.unit) + '">' + u + '</button>'; }).join("") + '</div></div>')
      + '<div class="row">' + (b.rep ? '' : field("1日の量", "per", num)) + field("最初に集める日", "start", 'type="date" min="' + R.today + '"') + field("テストの日（なくてもよい）", "goal", 'type="date" min="' + R.today + '"') + '</div>'
      + '<div class="rgsay" role="status">' + sayHtml(b) + '</div><button type="button" data-save class="go"' + (plan(b) && !plan(b).rest && !busy ? '' : ' disabled') + '>' + (busy === "save" ? '保存中<span class="ldots" aria-hidden="true"></span>' : 'この範囲に決める') + '</button></section></div>';
    var now = $(".rglist .now", box);
    if(now) now.scrollIntoView({block:"nearest"});
  }
  function send(mark, name){
    var args = Array.prototype.slice.call(arguments, 1), b = at, same = form.start === blank(book()).start, top = ($(".rglist", box) || {}).scrollTop;
    busy = mark; draw(); $(".rglist", box).scrollTop = top;
    return run.apply(null, args).then(function(r){ busy = ""; R = r; dirty = true; at = b; if(mark === "save") form = blank(book()); else if(same) form.start = blank(book()).start; /* 日程が動いたら、触っていない下書きの日も動かす */ draw(); $(".rglist", box).scrollTop = top; },
      function(){ busy = ""; draw(); });
  }
  var dirty = false;
  function click(e){
    var b = e.target.closest("button");
    if(!b){ if(e.target === box) box.close(); return; }
    var d = b.dataset;
    if(!("clear" in d)) sure = false;
    if("x" in d) return box.close();
    if(d.book){ at = d.book; form = blank(book()); return draw(); }
    if(d.unit){ form.unit = d.unit; $$("[data-unit]", box).forEach(function(x){ x.setAttribute("aria-pressed", x === b); }); return say(); }
    if(d.shift) return send(d.d, "apiRangeShift", at, d.d, Number(d.shift));
    if(d.stretch) return send(d.d, "apiRangeStretch", at, d.d, Number(d.stretch));
    if("clear" in d){ if(!sure){ sure = true; b.textContent = book().rows.length + "日分を消す"; return; } sure = false; return send("clear", "apiRangeSave", {name:at, start:R.today, from:""}); }
    if("save" in d) return send("save", "apiRangeSave", {name:at, start:form.start, from:Domain.toInt(form.from), to:Domain.toInt(form.to), per:Domain.toInt(form.per), rep:Domain.toInt(form.rep), sheets:Domain.toInt(form.sheets), unit:form.unit, goal:form.goal});
  }
  function say(){ var p = plan(book()); $(".rgsay", box).innerHTML = sayHtml(book()); $("[data-save]", box).disabled = !p || !!p.rest || !!busy; }
  /* tcall＝サーバを呼ぶ関数、after＝変えた後に閉じた時に呼ぶ */
  function open(name, tcall, after){
    run = tcall; done = after; at = name; dirty = false; busy = ""; sure = false;
    if(!box){
      box = document.createElement("dialog");
      box.className = "rg"; box.setAttribute("aria-label", "宿題の範囲");
      box.addEventListener("click", click);
      box.addEventListener("input", function(e){ var k = e.target.getAttribute("data-k"); if(k){ form[k] = e.target.value; say(); } });
      box.addEventListener("change", function(e){ var q = e.target.getAttribute("data-page"); if(q) send("page", "apiRangePage", at, Number(q), e.target.value); });
      box.addEventListener("keydown", function(e){ if(e.key === "Enter" && e.target.tagName === "INPUT" && !e.isComposing){ e.preventDefault(); if(e.target.hasAttribute("data-page")) return e.target.blur(); var s = $("[data-save]", box); if(!s.disabled) s.click(); } });
      box.addEventListener("close", function(){ if(dirty && done) done(); });
      document.body.appendChild(box);
    }
    box.innerHTML = '<div class="rghead"><h2>宿題の範囲</h2></div><p class="mute">読み込み中<span class="ldots" aria-hidden="true"></span></p>';
    box.showModal();
    tcall("apiRanges").then(function(r){ R = r; form = blank(book()); draw(); var i = $('[data-k="' + (book().rep ? "sheets" : form.from ? "to" : "from") + '"]', box); if(i) i.focus(); }, function(){ box.close(); });
  }
  return {chip:chip, left:leftHtml, open:open};
})();
