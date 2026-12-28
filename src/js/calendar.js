/* ================= カレンダー（先生の画面） =================
   1か月を1画面に出し、日を押して宿題を決める。押すとすぐ保存する（保存のボタンは無い）。
   曜日の見出しを押すと、その月のこれからの同じ曜日をまとめて選べる。
   範囲のある冊子は「1日後ろへ」で、その冊子だけを送れる（その日の品目から外す＝サーバが後の分を順に送る） */
var Cal = (function(){
  var el = null, C = null, call = null, hooks = {}, sel = [], busy = false, q = 0;
  function md(d){ var p = d.split("-"); return Number(p[1]) + "/" + Number(p[2]); }
  function dayOf(d){ return C.days.filter(function(x){ return x.date === d; })[0]; }
  function picked(){ return sel.map(dayOf).filter(Boolean); }
  function has(x, name){ return x.items.some(function(i){ return i.name === name; }); }
  function plusYm(ym, n){ var p = ym.split("-"), m = Number(p[0]) * 12 + Number(p[1]) - 1 + n; return Math.floor(m / 12) + "-" + ("0" + (m % 12 + 1)).slice(-2); }
  function colorOf(slot){ var s = C.slots[slot - 1]; return s && s.color || ""; }

  function itemHtml(x, it){
    var r = x.ranges[it.name];
    return '<span class="ci' + (colorOf(it.slot) ? " t-" + colorOf(it.slot) : "") + '">' + esc(r ? it.name.replace("ドリル", "") : it.name) + (r ? '<b>' + esc(r.text) + (r.of > 1 ? '<small>' + r.nth + '/' + r.of + '日</small>' : '') + '</b>' : '') + '</span>';
  }
  function cellHtml(x){
    var on = sel.indexOf(x.date) >= 0, cls = "cc" + (x.set ? "" : " guess") + (x.date < C.today ? " past" : "") + (x.date === C.today ? " now" : "") + (x.shut && !x.items.length ? " shut" : "");
    return '<button type="button" class="' + cls + '" data-day="' + x.date + '" aria-pressed="' + on + '"><span class="cd">' + Number(x.date.slice(8)) + (x.date === C.today ? '<small>今日</small>' : '') + (x.skip ? '<small class="sk">チェックなし</small>' : x.shut ? '<small>' + esc(x.shut) + '</small>' : '') + '</span>'
      + (x.items.length ? x.items.map(function(i){ return itemHtml(x, i); }).join("") : x.set && !x.shut ? '<span class="cn">宿題なし</span>' : '') + '</button>';
  }
  function gridHtml(){
    var wds = ["月", "火", "水", "木", "金"], h = '<div class="cw">' + wds.map(function(w){ return '<button type="button" data-wd="' + w + '" aria-label="これからの' + w + '曜日をまとめて選ぶ">' + w + '</button>'; }).join("") + '</div><div class="cg">';
    C.days.forEach(function(x, i){
      var c = wds.indexOf(x.wd);
      if(c < 0) return;   /* 土日に宿題がある日は、下に別に出す */
      if(!i || h.slice(-16) === '<div class="cg">') for(var n = 0; n < c; n++) h += '<span></span>';
      h += cellHtml(x);
    });
    var end = C.days.filter(function(x){ return wds.indexOf(x.wd) < 0; });
    return h + '</div>' + (end.length ? '<div class="ce">土日：' + end.map(cellHtml).join("") + '</div>' : '');
  }
  function sideHtml(){
    var a = picked();
    if(!a.length) return '<h2>宿題を決める</h2><p>日を押すと、その日の宿題を決められます。曜日（月〜金）を押すと、この月のこれからの同じ曜日をまとめて選べます。</p><p>押すとすぐ保存します。</p>';
    var one = a.length === 1 ? a[0] : null, h = '<h2>' + (one ? esc(md(one.date) + "（" + one.wd + "）") : a[0].wd + "曜日の" + a.length + "日") + '</h2><p class="cs" role="status">' + (busy ? '保存中<span class="ldots" aria-hidden="true"></span>' : one && !one.set && !one.shut && one.date >= C.today ? 'まだ決めていない日（いつも出す物の見込み）' : '') + '</p><div class="cl">';
    C.slots.forEach(function(s){
      var name = "", n = 0;
      a.forEach(function(x){ x.items.forEach(function(i){ if(i.slot === s.slot){ n++; name = i.name; } }); });
      name = name || s.name; if(!name) return;
      var r = one && one.ranges[name], can = Domain.RANGED.indexOf(name) >= 0;
      h += '<div class="cr"><button type="button" role="checkbox" class="ck' + (s.color ? " t-" + s.color : "") + '" aria-checked="' + (n === a.length ? "true" : n ? "mixed" : "false") + '" data-item="' + s.slot + '" data-name="' + esc(name) + '"' + (busy ? ' disabled' : '') + '><i aria-hidden="true">' + (n === a.length ? '✓' : n ? '−' : '') + '</i>' + esc(name) + '</button>'
        + (one && can && n ? '<div class="cb"><button type="button" data-rg="' + esc(name) + '">' + esc(r ? r.text : "範囲を決める") + '</button>' + (r && one.date >= C.today ? '<button type="button" data-late="' + s.slot + '"' + (busy ? ' disabled' : '') + '>1日後ろへ</button>' : '') + '</div>' : '') + '</div>';
    });
    return h + '</div><button type="button" data-none' + (busy || a.every(function(x){ return x.set && !x.items.length; }) ? ' disabled' : '') + '>宿題なしにする</button>'
      + (one && one.date <= C.today ? '<button type="button" data-see="' + one.date + '">この日の表を見る</button>' : '')
      + (one && one.date <= C.today ? '<button type="button" role="switch" data-skip aria-checked="' + one.skip + '"' + (busy ? ' disabled' : '') + '>チェックできなかった日<b>' + (one.skip ? '入' : '切') + '</b></button><p>入にすると、未提出や分析に数えません。宿題と記録は残ります。</p>' : '');
  }
  function draw(){
    if(!el || !C) return;
    var p = C.ym.split("-"), a = document.activeElement, key = a && el.contains(a) ? ["day", "item", "wd", "late", "go"].map(function(k){ return a.dataset[k] ? "[data-" + k + '="' + a.dataset[k] + '"]' : ""; }).join("") || ("skip" in a.dataset ? "[data-skip]" : "") : "";
    el.innerHTML = '<div class="cal"><div><div class="ch"><button type="button" data-tier="small" data-go="-1" aria-label="前の月"' + (C.ym <= C.lo ? ' disabled' : '') + '>◀</button><h2 role="status">' + p[0] + '年' + Number(p[1]) + '月</h2><button type="button" data-tier="small" data-go="1" aria-label="次の月"' + (C.ym >= C.hi ? ' disabled' : '') + '>▶</button><button type="button" data-tier="std" data-go="0"' + (C.ym === C.today.slice(0, 7) ? ' disabled' : '') + '>今月</button></div>' + gridHtml() + '</div><aside aria-label="選んだ日">' + sideHtml() + '</aside></div>';
    if(key){ var b = $(key, el); if(b && !b.disabled) b.focus(); }
  }
  function take(r){ busy = false; C = r; sel = sel.filter(dayOf); draw(); }
  function load(ym){
    var my = ++q;
    if(!C) el.innerHTML = '<p class="mute">読み込み中<span class="ldots" aria-hidden="true"></span></p>';
    return call("apiCal", ym || "").then(function(r){ if(my === q) take(r); }, function(){ if(my === q){ busy = false; if(C) draw(); } });
  }
  /* 選んだ日を、変えた後の品目で保存する。画面は先に変える */
  function save(change){
    if(busy) return;
    var my = ++q, list = picked().map(function(x){ return {date:x.date, items:change(x)}; });
    list.forEach(function(n){ var x = dayOf(n.date); x.items = n.items; x.set = true; });
    busy = true; draw(); hooks.changed();
    call("apiCalSave", list, C.ym).then(function(r){ if(my === q) take(r); else busy = false; }, function(){ load(C.ym); });
  }
  function without(x, slot){ return x.items.filter(function(i){ return i.slot !== slot; }); }
  function click(e){
    var b = e.target.closest("button"); if(!b || !C) return;
    var d = b.dataset;
    if(d.go){ sel = []; b.disabled = true; return load(d.go === "0" ? "" : plusYm(C.ym, Number(d.go))); }
    if(d.day){
      /* Shift を押しながらだと、続けて何日か選べる */
      if(e.shiftKey && sel.length){ var lo = sel[0] < d.day ? sel[0] : d.day, hi = sel[0] < d.day ? d.day : sel[0]; sel = C.days.filter(function(x){ return x.date >= lo && x.date <= hi && !x.shut; }).map(function(x){ return x.date; }); }
      else sel = sel.length === 1 && sel[0] === d.day ? [] : [d.day];
      return draw();
    }
    if(d.wd){ sel = C.days.filter(function(x){ return x.wd === d.wd && x.date >= C.today && !x.shut; }).map(function(x){ return x.date; }); return draw(); }
    if(busy) return;
    if(d.see) return hooks.open(d.see);
    if(d.item){
      var slot = Number(d.item), off = b.getAttribute("aria-checked") === "true";
      return save(function(x){ var a = without(x, slot); return off ? a : a.concat([{slot:slot, name:d.name}]).sort(function(p, r){ return p.slot - r.slot; }); });
    }
    if(d.late) return save(function(x){ return without(x, Number(d.late)); });
    if("none" in d) return save(function(){ return []; });
    if(d.rg) return Ranges.open(d.rg, call, function(){ hooks.changed(); load(C.ym); });
    if("skip" in d){ var x = picked()[0], my = ++q; x.skip = !x.skip; busy = true; draw(); hooks.changed(); return call("apiSkipDay", x.date, x.skip, C.ym).then(function(r){ if(my === q) take(r); else busy = false; }, function(){ load(C.ym); }); }
  }
  function mount(node, tcall, h){
    el = node; call = tcall; hooks = h; busy = false;
    el.addEventListener("click", click);
    if(C) draw();
    load(C ? C.ym : "");
  }
  return {mount:mount, drop:function(){ C = null; sel = []; }};
})();
