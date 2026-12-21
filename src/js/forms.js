/* ==================================================================
   一回の提出物（懇談の希望票・調査票など、出したら終わりのもの）。
   行＝児童、列＝提出物。タグで列を絞る。全員分そろうとサーバが裏方へ回し、
   この画面の上に知らせが残る（「確認した」を押すまで消えない）。

   印は押した所だけを先に描き、最後の操作から1.5秒でまとめて送る。
   そろったかどうかはサーバが決めるので、最後の1人を押し間違えても、送る前なら戻せる。
================================================================== */
var Forms = (function(){
  var F = null, el = null, fail = function(){}, where = "front", tag = "", brush = "ok", only = false, sel = "", armed = false;
  var pend = {}, sending = false, timer = null, bad = false, busy = false, req = 0;
  var WAIT = 1500, RETRY = 6000;

  function md(d){ return d ? Number(d.slice(5, 7)) + "/" + Number(d.slice(8)) : ""; }
  function nPend(){ return Object.keys(pend).length; }
  function byId(id){ return F.list.filter(function(f){ return f.id === id; })[0]; }
  function stateOf(f, no){ return f.ok.indexOf(no) >= 0 ? "ok" : f.na.indexOf(no) >= 0 ? "na" : ""; }
  function left(f){ return F.roster.filter(function(r){ return !stateOf(f, r.no); }); }
  function put(f, no, st){
    f.ok = f.ok.filter(function(n){ return n !== no; }); f.na = f.na.filter(function(n){ return n !== no; });
    if(st) f[st].push(no);
  }
  function inPlace(f){ return where === "back" ? !!f.done : !f.done; }
  function tags(){
    var out = [];
    F.list.filter(inPlace).forEach(function(f){ f.tags.forEach(function(t){ if(out.indexOf(t) < 0) out.push(t); }); });
    return out.sort();
  }
  function cols(){
    return F.list.filter(function(f){ return inPlace(f) && (!tag || f.tags.indexOf(tag) >= 0); }).sort(function(a, b){
      if(where === "back") return a.done < b.done ? 1 : a.done > b.done ? -1 : 0;   /* 裏方は新しく済んだ順 */
      return (a.due || "9999") < (b.due || "9999") ? -1 : (a.due || "9999") > (b.due || "9999") ? 1 : 0;
    });
  }

  function seg(attr, list, now, cls, label){
    return '<div class="tv-seg ' + cls + '" role="group" aria-label="' + label + '">' + list.map(function(x){
      return '<button data-f' + attr + '="' + x[0] + '" aria-pressed="' + (x[0] === now) + '">' + x[1] + '</button>'; }).join("") + '</div>';
  }
  function cellHtml(f, r){
    var s = stateOf(f, r.no);
    return '<button class="fv-c ' + (s || (f.due && f.due < F.today && !f.done ? "over" : "")) + '" data-fc="' + f.id + ':' + r.no + '" aria-label="' + r.no + '番 ' + esc(f.name) + ' ' + (s === "ok" ? "提出済み" : s === "na" ? "対象外" : "まだ") + '"'
      + (where === "back" ? ' disabled' : '') + '>' + (s === "ok" ? "○" : s === "na" ? "対象外" : "") + '</button>';
  }
  function headHtml(f){
    var n = left(f).length, late = !f.done && f.due && f.due < F.today;
    return '<button data-fsel="' + f.id + '" aria-pressed="' + (sel === f.id) + '"><b>' + esc(f.name) + '</b><span>'
      + (f.done ? md(f.done) + ' 済' : '残り ' + n + '人' + (f.due ? '<br>' + (late ? '締切超過 ' : '締切 ') + md(f.due) : '')) + '</span></button>';
  }
  function tableHtml(list){
    var rs = F.roster.filter(function(r){ return !only || where === "back" || list.some(function(f){ return !stateOf(f, r.no); }); });
    return '<div class="fv-box"><table class="fv-tbl"><thead><tr><th class="nm">' + (where === "front" ? '<b>未提出</b>' : '') + '児童</th>' + list.map(function(f){
        return '<th class="fv-col' + (!f.done && f.due && f.due < F.today ? ' late' : '') + '" data-fh="' + f.id + '">' + headHtml(f) + '</th>'; }).join("") + '</tr></thead><tbody>'
      + rs.map(function(r){
        return '<tr><th class="nm" scope="row"><b data-fn="' + r.no + '">' + rowLeft(list, r.no) + '</b>' + r.no + ' ' + esc(r.name) + '</th>'
          + list.map(function(f){ return '<td>' + cellHtml(f, r) + '</td>'; }).join("") + '</tr>'; }).join("") + '</tbody></table></div>';
  }
  function rowLeft(list, no){
    if(where === "back") return "";
    return list.filter(function(f){ return !stateOf(f, no); }).length || "";
  }
  function formHtml(f){
    var known = [];
    F.list.forEach(function(x){ x.tags.forEach(function(t){ if(known.indexOf(t) < 0) known.push(t); }); });
    var now = f ? f.tags : tag ? [tag] : [];
    return '<form class="fv-form" data-fform="' + (f ? f.id : "") + '"><h3>' + (f ? '提出物の内容' : '提出物を足す') + '</h3>'
      + '<label>名前<input id="fv-name" maxlength="30" autocomplete="off" value="' + esc(f ? f.name : "") + '"></label>'
      + '<label>締切（空欄可）<input id="fv-due" type="date" value="' + esc(f ? f.due : "") + '"></label>'
      + '<label>タグ（空白で区切る）<input id="fv-tags" maxlength="80" autocomplete="off" value="' + esc(now.join(" ")) + '"></label>'
      + (known.length ? '<div class="fv-tags">' + known.sort().map(function(t){ return '<button type="button" class="fv-tag" data-faddtag="' + esc(t) + '" title="' + esc(t) + '" aria-pressed="' + (now.indexOf(t) >= 0) + '">' + esc(t) + '</button>'; }).join("") + '</div>' : '')
      + '<button class="tv-btn main" type="submit"' + (busy ? ' disabled' : '') + '>' + (busy ? '保存中<span class="ldots" aria-hidden="true"></span>' : f ? '内容を保存' : '表に足す') + '</button></form>';
  }
  function leftHtml(f){
    var l = left(f);
    return '<h3>未提出 ' + l.length + '人</h3><p class="fv-left">' + l.map(function(r){ return '<span>' + r.no + ' ' + esc(r.name) + '</span>'; }).join("") + '</p>';
  }
  function sideHtml(){
    var f = sel && byId(sel);
    if(!f) return where === "front" ? formHtml(null) : '<p class="tv-note">列の見出しを押すと、表に戻す・削除ができます。</p>';
    var del = '<button class="tv-btn" data-fmove="delete">' + (armed ? 'もう一度押すと削除' : '削除') + '</button>';
    if(f.done) return '<div><h3>' + esc(f.name) + '</h3><p class="tv-note">' + md(f.done) + ' に裏方へ　提出 ' + f.ok.length + '人・対象外 ' + f.na.length + '人' + (left(f).length ? '・未提出 ' + left(f).length + '人' : '')
      + (f.tags.length ? '<br>タグ：' + f.tags.map(esc).join("・") : '') + '</p></div><button class="tv-btn main" data-fmove="front">表に戻す</button>' + del;
    return '<div id="fv-left">' + leftHtml(f) + '</div>' + formHtml(f) + '<div class="tv-two"><button class="tv-btn" data-fmove="back">裏方へ回す</button>' + del + '</div><button class="tv-btn" data-fclose="1">閉じて新しく足す</button>';
  }
  function stText(){
    var n = nPend();
    return bad && n ? '保存できていません ' + n + '件（自動で送り直します）' : sending ? '保存中<span class="ldots" aria-hidden="true"></span>' : n ? '未保存 ' + n + '件' : '保存済み';
  }
  function headNote(list){
    if(where === "back") return '裏方 ' + list.length + '件';
    var n = 0; list.forEach(function(f){ if(f.due && f.due <= F.today) n++; });
    return list.length ? '集めている ' + list.length + '件' + (n ? '、うち締切が来たもの ' + n + '件' : '') : '集めている提出物はありません';
  }

  function draw(){
    if(!el || !el.isConnected) return;
    if(!F){ el.innerHTML = '<div class="empty-msg">' + icon("sync") + ' 読み込み中<span class="ldots" aria-hidden="true"></span></div>'; return; }
    if(sel && (!byId(sel) || !inPlace(byId(sel)))) sel = "";
    var ts = tags(); if(tag && ts.indexOf(tag) < 0) tag = "";
    var list = cols(), old = $(".fv-box", el), x = old ? old.scrollLeft : 0, y = old ? old.scrollTop : 0;
    if(sel && list.indexOf(byId(sel)) < 0) sel = "";
    var a = document.activeElement, typing = a && a.id && /^fv-/.test(a.id) && el.contains(a) ? a.id : "";
    /* 書きかけの入力は、裏で届いた描き直しで消さない */
    var form = $("[data-fform]", el), draft = form ? {id:form.getAttribute("data-fform"), v:["fv-name", "fv-due", "fv-tags"].map(function(i){ return $("#" + i, el).value; }), dirty:form.dirty} : null;
    var news = F.list.filter(function(f){ return f.done && !f.seen; });
    var n = {front:F.list.filter(function(f){ return !f.done; }).length, back:F.list.filter(function(f){ return f.done; }).length};
    el.innerHTML = '<div class="tv">'
      + news.map(function(f){ return '<div class="fv-note" role="status"><span>「' + esc(f.name) + '」が全員分そろったので、裏方へ回しました</span><button class="tv-btn" data-fmove="front" data-id="' + f.id + '">表に戻す</button><button class="tv-btn" data-fmove="seen" data-id="' + f.id + '">確認した</button></div>'; }).join("")
      + '<div class="tv-top"><h2>' + headNote(list) + '</h2>' + (where === "front" ? '<p class="tv-note" id="fv-st" aria-live="polite">' + stText() + '</p>' : '') + '</div>'
      + '<div class="tv-ctl">' + seg("where", [["front", "集めている " + n.front], ["back", "裏方 " + n.back]], where, "fv-seg", "置き場")
      + (where === "front" ? seg("brush", [["ok", "○ 提出済み"], ["na", "対象外"]], brush, "fv-seg", "押したときに付ける印") + '<button class="fv-tag" data-fonly="1" aria-pressed="' + only + '">未提出のある児童だけ</button>' : '') + '</div>'
      + (ts.length ? '<div class="fv-tags" role="group" aria-label="タグ">' + [""].concat(ts).map(function(t){ return '<button class="fv-tag" data-ftag="' + esc(t) + '" title="' + esc(t) + '" aria-pressed="' + (t === tag) + '">' + (t ? esc(t) : 'すべて') + '</button>'; }).join("") + '</div>' : '')
      + '<div>' + (!F.roster.length ? '<p>名簿がまだありません。「名簿と品目」で登録してください。</p>' : list.length ? tableHtml(list)
          : '<p class="tv-note">' + (where === "front" ? '名前を入れて「表に足す」を押すと、ここに列ができます。' : '全員分そろった提出物が、自動でここに入ります。') + '</p>') + '</div>'
      + '<div class="tv-side">' + sideHtml() + '</div></div>';
    var box = $(".fv-box", el); if(box){ box.scrollLeft = x; box.scrollTop = y; }
    form = $("[data-fform]", el);
    if(form && draft && draft.dirty && draft.id === form.getAttribute("data-fform")){
      ["fv-name", "fv-due", "fv-tags"].forEach(function(i, k){ $("#" + i, el).value = draft.v[k]; }); form.dirty = true; syncTags();
    }
    if(typing && $("#" + typing, el)) $("#" + typing, el).focus({preventScroll:true});
  }
  function stUpdate(){ var s = el && $("#fv-st", el); if(s) s.innerHTML = stText(); }

  function take(r){
    F = r;
    Object.keys(pend).forEach(function(k){ var f = byId(pend[k].id); if(f) put(f, pend[k].no, pend[k].state); else delete pend[k]; });
  }
  function load(){
    var my = ++req;
    draw();
    call("apiForms").then(function(r){ if(my === req){ take(r); draw(); } }).catch(function(err){
      if(my !== req) return;
      fail(err);
      if(!F && el && el.isConnected) el.innerHTML = '<div class="empty-msg">読み込めませんでした <button class="btn" data-freload="1">もう一度読む</button></div>';
    });
  }
  /* 溜めた印を送る。1本ずつ。失敗した印は未保存に戻して送り直す */
  function flush(){
    clearTimeout(timer); timer = null;
    if(sending || !nPend()) return Promise.resolve();
    var sent = pend, my = ++req; pend = {}; sending = true; stUpdate();
    return call("apiFormMark", Object.keys(sent).map(function(k){ return sent[k]; })).then(function(r){
      sending = false; bad = false;
      if(my === req){
        var moved = r.list.some(function(f){ var o = byId(f.id); return o && !o.done && f.done; });
        take(r);
        if(moved) Sound.ok();
        draw();
      }else stUpdate();
      if(r.lost) fail(new Error("削除された提出物への印は保存されていません。"));
      if(nPend() && !timer) timer = setTimeout(flush, WAIT);
    }, function(err){
      sending = false;
      Object.keys(sent).forEach(function(k){ if(!pend[k]) pend[k] = sent[k]; });
      if(!bad) fail(err);
      bad = true; stUpdate();
      clearTimeout(timer); timer = setTimeout(flush, RETRY);
    });
  }
  function tap(key){
    var p = key.split(":"), f = byId(p[0]), no = Number(p[1]);
    if(!f || f.done) return;
    var st = stateOf(f, no) === brush ? "" : brush;
    put(f, no, st);
    pend[key] = {id:f.id, no:no, state:st};
    var r = F.roster.filter(function(x){ return x.no === no; })[0], b = $('[data-fc="' + key + '"]', el);
    b.outerHTML = cellHtml(f, r);
    b = $('[data-fc="' + key + '"]', el); b.focus({preventScroll:true});
    $('[data-fh="' + f.id + '"]', el).innerHTML = headHtml(f);
    $('[data-fn="' + no + '"]', el).textContent = rowLeft(cols(), no);
    if(sel === f.id && $("#fv-left", el)) $("#fv-left", el).innerHTML = leftHtml(f);
    stUpdate();
    clearTimeout(timer); timer = setTimeout(flush, bad ? RETRY : WAIT);
  }
  /* 作る・直す・移すは、先に溜めた印を送ってから。応答の順が入れかわらないように1本ずつ */
  function send(){
    if(busy) return;
    var args = arguments;
    busy = true;
    $$(".tv-side button, .fv-note button", el).forEach(function(b){ b.disabled = true; });
    function go(){
      if(sending) return new Promise(function(ok){ setTimeout(ok, 100); }).then(go);
      if(nPend() && !bad) return flush().then(go);
      ++req;
      return call.apply(null, args);
    }
    return go().then(function(r){ busy = false; armed = false; take(r); return r; }, function(err){ busy = false; fail(err); draw(); throw err; });
  }
  function words(s){ return s.split(/[\s,、，]+/).filter(Boolean); }
  function syncTags(){
    var now = words($("#fv-tags", el).value);
    $$("[data-faddtag]", el).forEach(function(b){ b.setAttribute("aria-pressed", now.indexOf(b.getAttribute("data-faddtag")) >= 0); });
  }

  function onClick(e){
    var b = e.target.closest("button");
    if(!b || b.disabled) return;
    function g(n){ return b.getAttribute("data-f" + n); }
    var v;
    if((v = g("c"))){ tap(v); return; }
    if(g("reload")){ load(); return; }
    if((v = g("addtag"))){
      var inp = $("#fv-tags", el), now = words(inp.value), i = now.indexOf(v);
      if(i >= 0) now.splice(i, 1); else now.push(v);
      inp.value = now.join(" "); b.closest("form").dirty = true; syncTags(); return;
    }
    if((v = g("move"))){
      if(v === "delete" && !armed){ armed = true; b.textContent = "もう一度押すと削除"; return; }
      var id = b.getAttribute("data-id") || sel, p = send("apiFormMove", id, v);
      if(p) p.then(function(){ if(v === "front") where = "front"; draw(); }, function(){});
      return;
    }
    if(b.type === "submit" && b.closest("form")) return;
    armed = false;
    if((v = g("where")) != null){ where = v; tag = ""; sel = ""; flush(); }
    else if((v = g("brush")) != null) brush = v;
    else if((v = g("tag")) != null) tag = v;
    else if((v = g("sel")) != null) sel = sel === v ? "" : v;
    else if(g("only")) only = !only;
    else if(g("close")) sel = "";
    else return;
    draw();
    if(g("sel") && sel && window.innerWidth <= 900) $(".tv-side", el).scrollIntoView({block:"start"});
  }
  function onSubmit(e){
    e.preventDefault();
    var form = e.target, id = form.getAttribute("data-fform"), name = $("#fv-name", el).value.trim();
    if(!name){ fail(new Error("提出物の名前を入れてください。")); $("#fv-name", el).focus(); return; }
    var p = send("apiFormSave", {id:id, name:name, due:$("#fv-due", el).value, tags:words($("#fv-tags", el).value)});
    if(p) p.then(function(){ form.dirty = false; if(!id && tag && !F.list.some(function(f){ return !f.done && f.name === name && f.tags.indexOf(tag) >= 0; })) tag = ""; draw(); toast(id ? "内容を保存しました" : "「" + name + "」を表に足しました"); }, function(){});
  }
  function onInput(e){
    var f = e.target.closest("[data-fform]");
    if(f){ f.dirty = true; if(e.target.id === "fv-tags") syncTags(); }
  }

  return {
    mount:function(box, onFail){
      el = box; fail = onFail; armed = false;
      el.addEventListener("click", onClick); el.addEventListener("submit", onSubmit); el.addEventListener("input", onInput);
      load();   /* もう1台で付けた印も出るよう、開くたびに読む（控えがあれば先に描く） */
    },
    flush:flush
  };
})();
