/* ==================================================================
   一回の提出物（懇談の希望票・調査票など、出したら終わりのもの）。
   行＝児童、列＝提出物。タグで列を絞る。全員分そろうとサーバが裏方へ回し、
   右の欄の上に知らせが残る（「確認した」を押すまで消えない）。

   印は押した所だけを先に描き、最後の操作から1.5秒でまとめて送る。
   そろったかどうかはサーバが決めるので、最後の1人を押し間違えても、送る前なら戻せる。
================================================================== */
var Forms = (function(){
  var F = null, el = null, bar = null, view = false, fail = function(){}, where = "front", tag = "", brush = "ok", only = false, sel = "", adding = false, armed = false;
  var sortBy = "due", order = [];   /* 列の並べ方（due=締切が近い順 / left=残りが多い順）と、決めた並び */
  var pin = "", pinAt = 0, aim = null;   /* 📍を立てた列（id と、前にいた順番）。aim は送っている途中の行き先 */
  var pend = {}, sending = false, timer = null, bad = false, busy = false, req = 0;
  var WAIT = 1500, RETRY = 6000;

  var isoView = null, isoSig = "";
  function solid(){ return where === "front" && IsoLook.now.once !== "table"; }
  function room(){ return solid() && IsoLook.now.once === "room"; }
  var only1 = null;   /* 座席で見る提出物。"" なら出ている物を全部、null なら📍の物（無ければ先頭）。全部だとキーがどの提出物か読みにくいので、1つから始める */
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
  function dueKey(f){ return f.due || "9999"; }
  function byDue(a, b){ return dueKey(a) < dueKey(b) ? -1 : dueKey(a) > dueKey(b) ? 1 : 0; }
  /* 並び順は、並べ方を押した時・開いた時・提出物を足した時にだけ決め直す。
     印を付けるたびに残りの人数で並べ直すと、押している列が動いて押し間違えるため */
  function reorder(){
    order = F.list.filter(function(f){ return !f.done; }).sort(function(a, b){
      return (sortBy === "left" ? left(b).length - left(a).length : 0) || byDue(a, b);
    }).map(function(f){ return f.id; });
  }
  function cols(){
    function at(f){ var i = order.indexOf(f.id); return i < 0 ? 9999 : i; }
    return F.list.filter(function(f){ return inPlace(f) && (!tag || f.tags.indexOf(tag) >= 0); }).sort(function(a, b){
      if(where === "back") return a.done < b.done ? 1 : a.done > b.done ? -1 : 0;   /* 裏方は新しく済んだ順 */
      return at(a) - at(b) || byDue(a, b);
    });
  }

  function seg(attr, list, now, cls, label){
    return '<div class="tv-seg ' + cls + '" role="group" aria-label="' + label + '">' + list.map(function(x){
      return '<button data-f' + attr + '="' + x[0] + '" aria-pressed="' + (x[0] === now) + '">' + x[1] + '</button>'; }).join("") + '</div>';
  }
  function cellHtml(f, r){
    var s = stateOf(f, r.no);
    return '<button class="fv-c ' + (s || (f.due && f.due < F.today && !f.done ? "over" : near(f) === "yellow" ? "soon" : "")) + '" data-fc="' + f.id + ':' + r.no + '" aria-label="' + r.no + '番 ' + esc(f.name) + ' ' + (s === "ok" ? "提出済み" : s === "na" ? "対象外" : "まだ") + '"'
      + (where === "back" || Past.year ? ' disabled' : '') + '>' + (s === "ok" ? "○" : s === "na" ? "対象外" : "") + '</button>';
  }
  function headHtml(f){
    var n = left(f).length, late = !f.done && f.due && f.due < F.today;
    return '<button data-fsel="' + f.id + '" aria-pressed="' + (sel === f.id) + '"><b>' + esc(f.name) + '</b><span>'
      + (f.done ? md(f.done) + ' 済' : '残' + n + '人' + (f.due ? ' ' + (late ? '超過' : '締切') + md(f.due) : '')) + '</span></button>';
  }
  /* 📍 … 立てた列が、いつも名前のすぐ右に来る。◀📍▶ は動かない名前欄の上に置き、続けて押せるようにする。
     手で横に送っても📍は動かない。まん中を押すと📍の列へ戻る */
  var PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 13v9" stroke="#16213D" stroke-width="2.5" stroke-linecap="round"/><circle cx="12" cy="8" r="6" fill="#C62828"/><circle cx="10" cy="6" r="1.6" fill="#fff"/></svg>';
  function tri(d){ return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>'; }
  function pinIndex(list){ for(var i = 0; i < list.length; i++) if(list[i].id === pin) return i; return -1; }
  function pinBar(){
    return '<div class="fv-pins"><button data-fstep="-1" aria-label="📍を左の提出物へ">' + tri("M17 4v16L5 12z") + '</button><button data-fstep="0" aria-label="📍の提出物へ戻る">' + PIN
      + '</button><button data-fstep="1" aria-label="📍を右の提出物へ">' + tri("M7 4v16l12-8z") + '</button></div>';
  }
  function pinPaint(list){
    var i = pinIndex(list);
    $$("[data-fpin]", el).forEach(function(b){ var on = b.getAttribute("data-fpin") === pin; b.setAttribute("aria-pressed", on); b.innerHTML = on ? PIN : ""; });
    $$("[data-fstep]", el).forEach(function(b){ var d = Number(b.getAttribute("data-fstep")); b.disabled = d < 0 && i <= 0 || d > 0 && i >= list.length - 1; });
  }
  /* 最後の列も名前のすぐ右まで送れるよう、右に足りない分の余白を置く */
  function pinRoom(){
    var box = el && $(".fv-box", el), end = box && $(".fv-end", box), col = box && $(".fv-col", box);
    if(end && col) end.style.width = Math.max(0, box.clientWidth - $(".nm", box).offsetWidth - col.offsetWidth) + "px";
  }
  function pinTo(id, smooth){
    var list = cols(), box = $(".fv-box", el);
    pin = id; pinAt = Math.max(0, pinIndex(list));
    pinPaint(list);
    var x = pinAt * $(".fv-col", box).offsetWidth;
    aim = {x:x, until:Date.now() + 600};
    box.scrollTo({left:x, behavior:smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto"});
  }
  function rowsOf(list){ return F.roster.filter(function(r){ return !only || where === "back" || list.some(function(f){ return !stateOf(f, r.no); }); }); }
  /* ── 立体 ── 提出物1つ＝縦の板1枚。全員分そろった提出物から沈む */
  function near(f){ return !f.due ? "blue" : f.due < F.today ? "red" : f.due <= Domain.addDays(F.today, 3) ? "yellow" : "blue"; }
  function isoState(f, no){
    var s = stateOf(f, no);
    return s ? {st:0, mark:s === "ok" ? "o" : "外", say:s === "ok" ? "提出済み" : "対象外", fixed:!!Past.year} : {st:1, mark:"", say:"まだ", fixed:!!Past.year};
  }
  function noteOf(f){ return "残" + left(f).length + "人"; }
  function isoHtml(list){ return notesHtml() + (room() ? '<div class="isobar"><div class="isoform" role="group" aria-label="見る向き">' + IsoLook.picks("flip") + '</div><div class="fv-which" role="group" aria-label="座席で見る提出物">' + whichHtml(list) + '</div></div>' : '') + '<div id="fv-iso"></div>'; }
  /* 座席の上の、見る提出物を選ぶ並び。残りの人数も出す */
  function whichHtml(list){
    return [["", "すべて", ""]].concat(list.map(function(f){ return [f.id, f.name, "残" + left(f).length]; })).map(function(x){
      return '<button class="fv-w" data-froom="' + x[0] + '" aria-pressed="' + (x[0] === only1) + '"><b>' + esc(x[1]) + '</b>' + (x[2] ? '<span>' + x[2] + '</span>' : '') + '</button>'; }).join("");
  }
  function whichPaint(){ var w = $(".fv-which", el); if(w){ var x = w.scrollLeft; w.innerHTML = whichHtml(cols()); w.scrollLeft = x; } }
  /* 座席の形。席の並びは番号と机の位置だけなので、氏名は名簿から付ける */
  function roomMount(box, list, rs){
    if(!Seats.list){
      box.innerHTML = '<div class="empty-msg">' + icon("sync") + ' 読み込み中<span class="ldots" aria-hidden="true"></span></div>';
      Seats.load().then(function(){ if(el && el.isConnected && F && room()) draw(); }, function(err){ fail(err); if(box.isConnected) box.innerHTML = troubleHtml(err, '<button class="btn" data-freload="1">もう一度読む</button>'); });
      return;
    }
    if(!Seats.any(F.roster)){ box.innerHTML = '<div class="empty-msg">' + (Past.year ? 'この年度の席は残っていません。' : '席がまだ入っていません。「毎日」→「今日の表」で座席を出すと、席を入れられます。') + '</div>'; return; }
    var show = list.filter(function(f){ return !only1 || f.id === only1; });
    isoSig = sigOf(list);
    function flip(key){ var p = key.split(":"); return p[1] + ":" + p[0]; }
    isoView = Iso.mount(box, IsoDay.room({roster:rs, items:show.map(function(f){ return {slot:f.id, name:f.name, color:near(f)}; }),
      state:function(no, id){ return isoState(byId(id), no); }}, Seats.list, !!IsoLook.now.flip), IsoLook.room({
        tap:function(k){ return isoPress(flip(k), brush); }, hold:function(k){ return isoPress(flip(k), "na"); }}));
  }
  function sigOf(list){ return list.map(function(f){ return f.id + f.name + near(f); }).join("|") + "/" + rowsOf(list).map(function(r){ return r.no; }).join() + "/" + list.length; }
  function isoMount(list){
    isoView = null; isoSig = "";
    var box = $("#fv-iso", el), rs = rowsOf(list);
    if(!box) return;
    if(!rs.length){ box.innerHTML = '<div class="empty-msg">未提出の児童はいません。</div>'; return; }
    if(room()) return roomMount(box, list, rs);
    isoSig = sigOf(list);
    isoView = Iso.mount(box, IsoDay.once({roster:rs, items:list.map(function(f){ return {id:f.id, name:f.name, color:near(f), note:noteOf(f)}; }),
      state:function(id, no){ return isoState(byId(id), no); }}), IsoLook.opt({
        tap:function(key){ return isoPress(key, brush); }, hold:function(key){ return isoPress(key, "na"); }, head:pick}));
  }
  function isoPress(key, st){ mark(key, st); var p = key.split(":"); return isoState(byId(p[0]), Number(p[1])); }
  /* 保存の返事で、変わった所だけを直す。列や行が変わった時は false（描き直す） */
  function isoSync(){
    var list = cols();
    if(!isoView || !$("#fv-iso", el) || sigOf(list) !== isoSig) return false;
    list.forEach(function(f){ rowsOf(list).forEach(function(r){ isoView.set(room() ? r.no + ":" + f.id : f.id + ":" + r.no, isoState(f, r.no)); }); });
    if(room()) whichPaint(); else list.forEach(function(f){ isoView.head(f.id, noteOf(f)); });
    var s = sel && byId(sel); if(s && $("#fv-left", el)) $("#fv-left", el).innerHTML = leftHtml(s);
    stUpdate();
    return true;
  }
  function tableHtml(list){
    var rs = rowsOf(list);
    return notesHtml() + '<div class="fv-box' + (where === "front" && IsoLook.now.fade ? ' settle' : '') + '"' + (where === "front" ? ' data-settle' : '') + '><table class="fv-tbl"><thead><tr><th class="nm">' + pinBar() + (where === "front" ? '<b>未提出</b>' : '') + '児童</th>' + list.map(function(f){
        return '<th data-col="' + f.id + '" class="fv-col' + (left(f).length ? '' : ' sunk') + (!f.done && f.due && f.due < F.today ? ' late' : '') + '"><button class="fv-pin" data-fpin="' + f.id + '" aria-label="' + esc(f.name) + ' に📍を立てる"></button><div data-fh="' + f.id + '">' + headHtml(f) + '</div></th>'; }).join("") + '<th class="fv-end"></th></tr></thead><tbody>'
      + rs.map(function(r){
        return '<tr><th class="nm" scope="row"><b data-fn="' + r.no + '">' + rowLeft(list, r.no) + '</b>' + r.no + ' ' + esc(r.name) + '</th>'
          + list.map(function(f){ return '<td data-col="' + f.id + '"' + (left(f).length ? '' : ' class="sunk"') + '>' + cellHtml(f, r) + '</td>'; }).join("") + '<td class="fv-end"></td></tr>'; }).join("") + '</tbody></table></div>';
  }
  function rowLeft(list, no){
    if(where === "back") return "";
    return list.filter(function(f){ return !stateOf(f, no); }).length || "";
  }
  function formHtml(f){
    var now = f ? f.tags : tag ? [tag] : [];
    return '<form class="fv-form" data-fform="' + (f ? f.id : "") + '"><h3>' + (f ? '提出物の内容' : '提出物を足す') + '</h3>'
      + '<label>名前<input id="fv-name" maxlength="30" autocomplete="off" value="' + esc(f ? f.name : "") + '"></label>'
      + '<label>締切（空欄可）<input id="fv-due" type="date" value="' + esc(f ? f.due : "") + '"></label>'
      + '<input id="fv-tags" type="hidden" value="' + now.join(" ") + '"><div class="fv-tags" role="group" aria-label="タグ">' + Domain.FORM_TAGS.map(function(t){
          return '<button type="button" class="fv-tag" data-faddtag="' + t + '" aria-pressed="' + (now.indexOf(t) >= 0) + '">' + t + '</button>'; }).join("") + '</div>'
      + (f ? '' : whoHtml())
      + '<button class="tv-btn main" type="submit"' + (busy ? ' disabled' : '') + '>' + (busy ? '保存中<span class="ldots" aria-hidden="true"></span>' : f ? '内容を保存' : '表に足す') + '</button></form>';
  }
  /* わたす児童（足す時だけ）。初めは全員。「えらぶ」で選ばなかった児童は、サーバが対象外にする。
     #fv-who の中身：空＝全員、「0」で始まる＝えらぶ（続きが番号） */
  function whoHtml(){
    return '<input id="fv-who" type="hidden" value=""><div class="fv-g"><span class="tv-note" id="fv-whon"></span><div class="tv-seg" role="group" aria-label="わたす児童">'
      + [["all", "全員"], ["some", "えらぶ"]].map(function(x){ return '<button type="button" data-fwho="' + x[0] + '" aria-pressed="' + (x[0] === "all") + '">' + x[1] + '</button>'; }).join("") + '</div>'
      + '<div class="fv-kids" role="group" aria-label="わたす児童をえらぶ" hidden>' + F.roster.map(function(r){
          return '<button type="button" class="fv-kid" data-fkid="' + r.no + '" aria-pressed="false"><b>' + r.no + '</b> ' + esc(r.name) + '</button>'; }).join("") + '</div></div>';
  }
  function whoNow(){ var i = $("#fv-who", el), v = i ? words(i.value) : []; return v.length ? v.slice(1).map(Number) : null; }
  function syncWho(){
    if(!$("#fv-who", el)) return;
    var now = whoNow();
    $("#fv-whon", el).textContent = "わたす児童：" + (now ? now.length + "人" : "全員");
    $(".fv-kids", el).hidden = !now;
    $$("[data-fwho]", el).forEach(function(b){ b.setAttribute("aria-pressed", (b.getAttribute("data-fwho") === "some") === !!now); });
    $$("[data-fkid]", el).forEach(function(b){ b.setAttribute("aria-pressed", !!now && now.indexOf(Number(b.getAttribute("data-fkid"))) >= 0); });
  }
  function leftHtml(f){
    var l = left(f);
    return '<h3>未提出 ' + l.length + '人</h3><p class="fv-left">' + l.map(function(r){ return '<span>' + r.no + ' ' + esc(r.name) + '</span>'; }).join("") + '</p>';
  }
  var CLOSE = '<button class="tv-btn" data-fclose="1">閉じる</button>';
  /* 右の欄は、押した時だけ出す：選んだ提出物の中身・足すための欄・「表示」のどれか1つ。空なら欄ごと出さない */
  function panelHtml(nFront){
    var f = sel && byId(sel);
    if(view) return viewHtml(nFront);
    if(Past.year) return f ? '<h3>' + esc(f.name) + '</h3><p class="tv-note">提出 ' + f.ok.length + '人・対象外 ' + f.na.length + '人' + (f.due ? '<br>締切 ' + md(f.due) : '') + (f.done ? '<br>' + md(f.done) + ' に全員分そろう' : '') + '</p><div id="fv-left">' + leftHtml(f) + '</div>' + CLOSE : '';
    if(!f) return where === "back" ? ''
      : adding || !nFront ? formHtml(null) + (nFront ? CLOSE : '') : '';
    var del = '<button class="tv-btn" data-fmove="delete">' + (armed ? 'もう一度押すと削除' : '削除') + '</button>', close = CLOSE;
    if(f.done) return '<div><h3>' + esc(f.name) + '</h3><p class="tv-note">' + md(f.done) + ' に裏方へ　提出 ' + f.ok.length + '人・対象外 ' + f.na.length + '人' + (left(f).length ? '・未提出 ' + left(f).length + '人' : '')
      + (f.tags.length ? '<br>タグ：' + f.tags.map(esc).join("・") : '') + '</p></div><button class="tv-btn main" data-fmove="front">表に戻す</button><div class="tv-two">' + del + close + '</div>';
    return '<div id="fv-left">' + leftHtml(f) + '</div>' + formHtml(f) + '<div class="tv-two"><button class="tv-btn" data-fmove="back">裏方へ回す</button>' + del + '</div>' + close;
  }
  function group(label, html){ return '<div class="fv-g"><span class="tv-note">' + label + '</span>' + html + '</div>'; }
  function notesHtml(){
    if(Past.year) return "";
    return F.list.filter(function(f){ return f.done && !f.seen; }).map(function(f){
        return '<div class="fv-note" role="status"><span>「' + esc(f.name) + '」がそろい、裏方へ回しました</span><div class="tv-two"><button class="tv-btn" data-fmove="front" data-id="' + f.id + '">表に戻す</button><button class="tv-btn" data-fmove="seen" data-id="' + f.id + '">確認した</button></div></div>'; }).join("");
  }
  /* 最上部の帯の中。いつも要る物だけ：締切と保存の状態・押した時の印・「表示」・足す。
     絞り込みや並べ方を変えている間は、「表示」の横にそれを出す（隠れた絞り込みで見落とさないため） */
  function barHtml(list, shown){
    var front = where === "front", now = [tag, front && sortBy === "left" ? "残りが多い順" : "", front && only ? "未提出のある児童" : ""].filter(Boolean);
    if(Past.year) return '<p class="tst"><b>' + (front ? '残っていたもの ' : 'そろったもの ') + list.length + '件</b></p>'
      + seg("where", [["front", "残り"], ["back", "裏方"]], where, "", "置き場")
      + (front && list.length ? IsoLook.seatBtn("once") : '')
      + '<button class="tbtn" data-fview="1" data-fkey="view" aria-expanded="' + (shown && view) + '">表示' + (now.length ? '：' + now.join("・") : '') + '</button>';
    return '<p class="tst"><b>' + headNote(list) + '</b>' + (front ? '<span id="fv-st" aria-live="polite">' + stText() + '</span>' : '') + '</p>'
      + (front ? '<div class="tv-seg" role="group" aria-label="押したときに付ける印">' + [["ok", "○ 提出済み"], ["na", "対象外"]].map(function(x){
            return '<button data-fbrush="' + x[0] + '" data-fkey="' + x[0] + '" aria-pressed="' + (brush === x[0]) + '">' + x[1] + '</button>'; }).join("") + '</div>' : '')
      + (front && list.length ? IsoLook.seatBtn("once") : '')
      + '<button class="tbtn" data-fview="1" data-fkey="view" aria-expanded="' + (shown && view) + '">表示' + (now.length ? '：' + now.join("・") : '') + '</button>'
      + (front ? '<button class="tbtn main" data-fadd="1" data-fkey="add" aria-expanded="' + (shown && adding) + '">提出物を足す</button>'
               : '<button class="tbtn main" data-fwhere="front" data-fkey="add">集めている表へ</button>');
  }
  function viewHtml(nf){
    var front = where === "front";
    return (front ? '<div class="fv-g fv-shape"><span class="tv-note">表の形</span>' + IsoLook.picks("once") + '</div>' : '')
      + group("置き場", seg("where", [["front", "集めている " + nf], ["back", "裏方 " + (F.list.length - nf)]], where, "", "置き場"))
      + (front ? group("提出物の並べ方", seg("sort", [["due", "締切が近い順"], ["left", "残りが多い順"]], sortBy, "", "提出物の並べ方")) : '')
      + group("タグで絞る", seg("tag", [["", "すべて"]].concat(Domain.FORM_TAGS.map(function(t){ return [t, t]; })), tag, "", "タグで絞る"))
      + (front ? '<button class="fv-tag" data-fonly="1" aria-pressed="' + only + '">未提出のある児童だけ</button>' : '')
      + (solid() ? '<p class="tv-note">赤＝締切を過ぎた　黄＝3日以内　青＝まだ先<br>マスを長く押すと「対象外」。' + (room() ? '' : '橋の題名を押すと中身を開く') + '</p>' + IsoLook.html(room()) : '<p class="tv-note">題名を押すと、その提出物の中身を開きます。</p>')
      + CLOSE;
  }
  function stText(){
    var n = nPend();
    return bad && n ? '保存できていません ' + n + '件（自動で送り直します）' : sending ? '保存中<span class="ldots" aria-hidden="true"></span>' : n ? '未保存 ' + n + '件' : '保存済み';
  }
  function headNote(list){
    if(where === "back") return '裏方 ' + list.length + '件';
    var n = list.filter(function(f){ return f.due && f.due <= F.today; }).length;
    return n ? '締切が来たもの ' + n + '件' : '締切が来たものはありません';
  }

  function draw(){
    if(!el || !el.isConnected) return;
    if(!F){ el.innerHTML = '<div class="empty-msg">' + icon("sync") + ' 読み込み中<span class="ldots" aria-hidden="true"></span></div>'; return; }
    if(sel && (!byId(sel) || !inPlace(byId(sel)))) sel = "";
    var list = cols(), old = $(".fv-box", el), x = old ? old.scrollLeft : 0, y = old ? old.scrollTop : 0;
    if(sel && list.indexOf(byId(sel)) < 0) sel = "";
    if(only1 !== "" && list.indexOf(byId(only1)) < 0) only1 = pinIndex(list) >= 0 ? pin : list.length ? list[0].id : null;
    var a = document.activeElement, typing = a && a.id && /^fv-/.test(a.id) && el.contains(a) ? a.id : "";
    /* 書きかけの入力は、裏で届いた描き直しで消さない */
    var form = $("[data-fform]", el), draft = form ? {id:form.getAttribute("data-fform"), v:["fv-name", "fv-due", "fv-tags", "fv-who"].map(function(i){ var n = $("#" + i, el); return n ? n.value : ""; }), dirty:form.dirty} : null;
    var ib = $("#fv-iso", el), iy = ib ? ib.scrollTop : 0, ix = ib ? ib.scrollLeft : 0, iw = ib ? ib.clientWidth : 0;
    var side = $(".tv-side", el), sy = side ? side.scrollTop : 0;
    var nf = F.list.filter(function(f){ return !f.done; }).length, shown = panelHtml(nf);
    var at = a && bar.contains(a) && a.getAttribute("data-fkey");
    bar.innerHTML = barHtml(list, !!shown);
    if(at && $('[data-fkey="' + at + '"]', bar)) $('[data-fkey="' + at + '"]', bar).focus({preventScroll:true});
    el.innerHTML = '<div class="tv fv' + (shown ? ' fv-open' : '') + '"><div class="fv-main">' + (!F.roster.length ? '<p>名簿がまだありません。「設定」の「名簿と品目」で登録してください。</p>' : list.length ? solid() ? isoHtml(list) : tableHtml(list)
        : '<p class="tv-note">' + (tag ? 'このタグの提出物はありません。' : Past.year ? 'この年度の提出物はありません。' : where === "front" ? '名前を入れて「表に足す」を押すと、ここに列ができます。' : '全員分そろった提出物が、自動でここに入ります。') + '</p>') + '</div>'
      + (shown ? '<div class="tv-side" id="fv-panel">' + shown + '</div>' : '') + '</div>';
    if(shown) $(".tv-side", el).scrollTop = sy;
    if(solid() && list.length){ isoMount(list); ib = $("#fv-iso", el); if(ib){ ib.scrollTop = iy; if(ib.clientWidth === iw) ib.scrollLeft = ix; } }else isoView = null;
    var box = $(".fv-box", el);
    if(box && $(".fv-col", box)){
      pinRoom();
      box.scrollTop = y;
      if(pinIndex(list) < 0) pinTo(list[Math.min(pinAt, list.length - 1)].id);   /* 📍の列が裏方へ移った・絞られたら、その場所に来た列へ */
      else{ pinAt = pinIndex(list); pinPaint(list); box.scrollLeft = aim && aim.until > Date.now() ? aim.x : x; }
    }
    form = $("[data-fform]", el);
    if(form && draft && draft.dirty && draft.id === form.getAttribute("data-fform")){
      ["fv-name", "fv-due", "fv-tags", "fv-who"].forEach(function(i, k){ var n = $("#" + i, el); if(n) n.value = draft.v[k]; }); form.dirty = true; syncTags();
    }
    syncWho();
    if(typing && $("#" + typing, el)) $("#" + typing, el).focus({preventScroll:true});
  }
  function stUpdate(){ var s = bar && $("#fv-st", bar); if(s) s.innerHTML = stText(); }

  function take(r){
    F = r;
    Object.keys(pend).forEach(function(k){ var f = byId(pend[k].id); if(f) put(f, pend[k].no, pend[k].state); else delete pend[k]; });
  }
  function load(){
    var my = ++req;
    draw();
    call("apiForms").then(function(r){ if(my === req){ take(r); reorder(); draw(); } }).catch(function(err){
      if(my !== req) return;
      fail(err);
      if(!F && el && el.isConnected){ el.innerHTML = troubleHtml(err, '<button class="btn" data-freload="1">もう一度読む</button>'); }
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
        if(!(solid() && isoSync())) draw();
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
    if(!f || f.done || Past.year) return;
    mark(key, brush);
    var r = F.roster.filter(function(x){ return x.no === no; })[0], b = $('[data-fc="' + key + '"]', el);
    b.outerHTML = cellHtml(f, r);
    b = $('[data-fc="' + key + '"]', el); b.focus({preventScroll:true});
    $('[data-fn="' + no + '"]', el).textContent = rowLeft(cols(), no);
  }
  /* 印を1つ変えて、見出しと未提出の一覧を直し、送る用意をする。もう一度同じ印なら消す */
  function mark(key, want){
    var p = key.split(":"), f = byId(p[0]), no = Number(p[1]);
    if(!f || f.done) return;
    var st = stateOf(f, no) === want || want === "ok" && stateOf(f, no) === "na" && solid() ? "" : want;
    put(f, no, st);
    pend[key] = {id:f.id, no:no, state:st};
    if(room()) whichPaint(); else if(solid()){ if(isoView) isoView.head(f.id, noteOf(f)); }else $('[data-fh="' + f.id + '"]', el).innerHTML = headHtml(f);
    var sunk = !left(f).length;
    $$('[data-col="' + f.id + '"]', el).forEach(function(x){ x.classList.toggle("sunk", sunk); });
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
    return go().then(function(r){ busy = false; armed = false; take(r); reorder(); return r; }, function(err){ busy = false; fail(err); draw(); throw err; });
  }
  function words(s){ return s.split(" ").filter(Boolean); }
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
    if((v = g("pin"))){ pinTo(v, true); return; }
    if((v = g("step")) != null){ var pl = cols(), to = pl[pinIndex(pl) + Number(v)]; if(to) pinTo(to.id, true); return; }
    if(g("reload")){ load(); return; }
    if((v = g("addtag"))){
      var inp = $("#fv-tags", el), now = words(inp.value), i = now.indexOf(v);
      if(i >= 0) now.splice(i, 1); else now.push(v);
      inp.value = now.join(" "); b.closest("form").dirty = true; syncTags(); return;
    }
    if((v = g("who")) || g("kid")){
      var w = $("#fv-who", el), ks = whoNow() || [], n = Number(g("kid")), at = ks.indexOf(n);
      if(!v){ if(at >= 0) ks.splice(at, 1); else ks.push(n); }
      w.value = v === "all" ? "" : [0].concat(ks).join(" "); b.closest("form").dirty = true; syncWho(); return;
    }
    if((v = g("move"))){
      if(v === "delete" && !armed){ armed = true; b.textContent = "もう一度押すと削除"; return; }
      var id = b.getAttribute("data-id") || sel, p = send("apiFormMove", id, v);
      if(p) p.then(function(){ if(v === "front") where = "front"; draw(); }, function(){});
      return;
    }
    if(b.type === "submit" && b.closest("form")) return;
    armed = false;
    if((v = g("where")) != null){ where = v; tag = ""; sel = ""; adding = false; view = false; pin = ""; pinAt = 0; flush(); }
    else if((v = g("sort")) != null){ sortBy = v; reorder(); pin = ""; pinAt = 0; }   /* 並べ替えたら先頭から見せる */
    else if((v = g("brush")) != null) brush = v;
    else if((v = g("tag")) != null){ tag = v; if(pinIndex(cols()) < 0) pinAt = 0; }
    else if((v = g("sel")) != null){ pick(v); return; }
    else if(g("add")){ adding = !adding; sel = ""; view = false; }
    else if(g("view")){ view = !view; sel = ""; adding = false; }
    else if((v = g("room")) != null) only1 = v;
    else if(g("only")) only = !only;
    else if(g("close")){ sel = ""; adding = false; view = false; }
    else return;
    draw();
    if(g("add") || g("view")) toPanel();
    if(g("add") && $("#fv-name", el)) $("#fv-name", el).focus({preventScroll:true});
  }
  /* 狭い画面では欄が表の下に来るので、そこまで送る */
  function toPanel(){ var p = $("#fv-panel", el); if(p && window.innerWidth <= 900) p.scrollIntoView({block:"start"}); }
  function pick(id){ sel = sel === id ? "" : id; adding = false; view = false; armed = false; draw(); toPanel(); }
  function onSubmit(e){
    e.preventDefault();
    var form = e.target, id = form.getAttribute("data-fform"), name = $("#fv-name", el).value.trim();
    if(!name){ fail(new Error("提出物の名前を入れてください。")); $("#fv-name", el).focus(); return; }
    var who = id ? null : whoNow();
    if(who && !who.length){ fail(new Error("わたす児童をえらんでください。")); return; }
    var p = send("apiFormSave", {id:id, name:name, due:$("#fv-due", el).value, tags:words($("#fv-tags", el).value), only:who});
    if(p) p.then(function(){ form.dirty = false; adding = false; if(!id && tag && !F.list.some(function(f){ return !f.done && f.name === name && f.tags.indexOf(tag) >= 0; })) tag = ""; draw(); toast(id ? "内容を保存しました" : "「" + name + "」を表に足しました"); }, function(){});
  }
  function onInput(e){
    var f = e.target.closest("[data-fform]");
    if(f) f.dirty = true;
  }

  window.addEventListener("resize", pinRoom);

  return {
    /* box＝表を置く所、top＝最上部の帯の中の、この画面の操作を置く所 */
    mount:function(box, top, onFail){
      el = box; bar = top; fail = onFail; armed = false; view = false;
      bar.addEventListener("click", onClick);
      el.addEventListener("click", onClick); el.addEventListener("submit", onSubmit); el.addEventListener("input", onInput);
      load();   /* もう1台で付けた印も出るよう、開くたびに読む（控えがあれば先に描く） */
    },
    flush:flush,
    unsaved:function(){ return nPend() > 0 || sending || busy; },
    /* 年度を切り替えた時：前の年度の表を残さない */
    reset:function(){ F = null; ++req; order = []; sel = ""; adding = false; view = false; tag = ""; only = false; only1 = null; where = "front"; pin = ""; pinAt = 0; bad = false; },
    redraw:draw,
    relook:function(){ if(solid() && F){ var ib = $("#fv-iso", el), y = ib ? ib.scrollTop : 0; isoMount(cols()); if(ib) ib.scrollTop = y; } }
  };
})();
