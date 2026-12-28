/* ==================================================================
   係の画面。当日の「だれが・何を出したか」の表だけを出す。

   ■ 番号順に3列。1列の人数は児童数に応じて自動で増える（36人まで崩れない）
   ■ 名前の枠は「番号 苗字」の1段表示。同じ苗字がいる子は苗字＋名前の一文字目
   ■ マスをタップするたびに  空白 → ○ → 休 → 忘 → △ → 空白
   ■ 免除のマスは ○ と同じ見た目（理由は係に見せない）。タップしても変わらない
   ■ タップした記録は、まずこの端末に貯めてからサーバへ送る。
     つながらなくても印は消えず、つながったときにまとめて送る。
   ■ 係の画面が使えるのは登校日の決まった時間（初期値 8:00〜14:00）。その外は「閉室中」。
     端末の時計で決めるので、オフラインでも時刻になれば閉じる。閉じたら名簿を手放す。
   ■ 氏名は、校内と分かった端末にだけサーバが送る。それまでは番号だけで使える
     （端末が自分の外向きの IP を調べてサーバに伝える。判定はサーバの forHelper）
================================================================== */
/* マスの状態の字と呼び名は Domain.MARKS が正本。
   「まだ」（空白）は画面だけの表示なのでここで足す */
var MARK = (function(){
  var m = {"":{ch:"", label:"まだ"}};
  ["on", "rest", "forgot", "doing"].forEach(function(k){
    m[k] = {ch:Domain.MARKS[k].glyph, label:Domain.MARKS[k].label};
  });
  return m;
})();
/* ○ と △ は字だと線が細いので、太い線の図形で描く */
var MARK_SVG = {
  on:    '<svg class="gm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="3.4"/></svg>',
  doing: '<svg class="gm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6L21 19.6H3z" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round"/></svg>'
};
function markGlyph(s){ return MARK_SVG[s] || esc(MARK[s || ""].ch); }

var Helper = (function(){
  var QKEY = "homework-scan/queue-v1", DKEY = "homework-scan/device", SKEY = "homework-scan/state-v1",
      OKEY = "homework-scan/open-v1";
  var S = null;          /* サーバから来た当日の状態 */
  var failed = null;     /* 表を1度も出せないまま失敗した時の、そのわけ */
  var queue = loadQueue();
  var online = true, busy = false, reqNo = 0, applied = 0, timer = null, backoff = 0, kickT = null;
  var root = null, active = false, n = 0, opts = {};
  var gateT = null, closedServer = false;
  var netT = null;
  var cellEls = {}, whoEls = {};
  /* 座席表。seat＝いま座席表を出しているか（開いた時は、いつもチェックの表から始める）。seatList＝席の並び（番号と机の位置だけ） */
  var seat = false, seatList = null, seatErr = false, seatReq = 0, roomView = null;
  /* 外向きの IP を調べる窓口。どちらも IPv4 だけを返す
     （icanhazip.com は IPv6 を返すことがあり、IPv4 の許可リストと合わずに閉じていた） */
  var NET_PROBE = ["https://api.ipify.org?format=json", "https://ipv4.icanhazip.com/"];
  /* netIp: 調べた IP（null は まだ、"" は調べられない）。sentIp: 直前の通信で伝えた IP。netSent: 先生へ知らせた結果 */
  var netIp = null, sentIp = "", netSent = {}, netAt = 0, netMiss = 0;
  var TAP_DEBOUNCE = 450;

  /* 名簿（児童の氏名）は端末のどこにも保存しない。前の版が残した分も消す。
     保存するのは、まだ送っていない印（番号だけ）と、開閉の決まり（時刻と日付だけ） */
  try{ localStorage.removeItem(SKEY); }catch(e){}
  var rule = null, why = null;   /* rule: 開閉の決まり。why: サーバが閉じた理由 */
  try{ rule = JSON.parse(localStorage.getItem(OKEY) || "null"); }catch(e){}
  function takeRule(o){
    if(!o || JSON.stringify(o) === JSON.stringify(rule)) return;
    rule = o;
    try{ localStorage.setItem(OKEY, JSON.stringify(o)); }catch(e){}
    gate();
  }
  /* 開いているか＝係の役でなければ常に開放。係なら端末の時計（日本時間）で判断 */
  function openNow(){ return !!opts.staff || Domain.openAt(Date.now(), 0, rule); }
  function closedNow(){ return !openNow() || closedServer; }
  /* 境目で閉じる・開ける。14:00 では、たまっている分を先に送ってから閉室中にする。
     境目の計算は Domain.nextOpenChange が正本（8:00/14:00/休日の決まりと同じ式） */
  function gate(){
    clearTimeout(gateT);
    if(!active || opts.staff) return;
    var wait = Math.max(500, Domain.nextOpenChange(Date.now(), rule) - Date.now());
    gateT = setTimeout(function(){
      closedServer = false;
      if(openNow()){ kick(); netCheck(); }
      else { sync().then(render, render); }   /* 14:00 → 残りを送ってから閉じる */
      render();
      gate();
    }, Math.min(wait, 86400000));
  }

  function device(){
    try{
      var d = localStorage.getItem(DKEY);
      if(!d){ d = Math.random().toString(36).slice(2, 8); localStorage.setItem(DKEY, d); }
      return d;
    }catch(e){ return "nolocal"; }
  }
  function loadQueue(){ try{ return JSON.parse(localStorage.getItem(QKEY) || "[]"); }catch(e){ return []; } }
  function saveQueue(){ try{ localStorage.setItem(QKEY, JSON.stringify(queue)); }catch(e){} }

  /* サーバの状態に、まだ送っていない分を重ねたもの */
  function view(){
    var cells = {};
    Object.keys(S.cells).forEach(function(k){ cells[k] = S.cells[k]; });
    queue.forEach(function(e){
      if(e.date !== S.date) return;
      var k = e.no + ":" + e.slot;
      if(e.op === "off") delete cells[k]; else cells[k] = e.op;
    });
    return cells;
  }
  /* 休みの子。サーバの absent に、まだ送っていない切替を重ねる（あとの入力が優先） */
  function absView(){
    var m = {};
    (S.absent || []).forEach(function(no){ m[no] = true; });
    queue.forEach(function(e){
      if(e.date !== S.date || typeof e.abs !== "boolean") return;
      if(e.abs) m[e.no] = true; else delete m[e.no];
    });
    return m;
  }

  /* 返ってきた順ではなく、頼んだ順で新しいものだけを使う */
  function request(name, args){
    var my = ++reqNo;
    return call.apply(null, [name].concat(args || [])).then(function(r){
      var wasOnline = online;
      online = true; backoff = 0;
      closedServer = !!(r && r.closed);
      why = closedServer ? r.why : null;
      if(r && r.open) takeRule(r.open);
      if(r && r.unchanged){
        if(!wasOnline) render();
        return r;
      }
      var st = r && r.state ? r.state : r;
      if(r && r.processed){
        var p = {}; r.processed.forEach(function(id){ p[id] = true; });
        queue = queue.filter(function(e){ return !p[e.id]; });
        saveQueue();
      }
      if(my > applied && st && st.date){ applied = my; S = st; takeRule(st.open); takeLook(st.look); }
      if(S && (S.names === "net" || S.names === "unset") && netIp !== null && sentIp === netIp) netReport(netIp);
      render();
      return r;
    }, function(err){
      online = false;
      backoff = Math.min(30000, backoff ? backoff * 2 : 4000);
      render();
      throw err;
    });
  }

  /* 先生が選んだ係の画面の見た目。変わったら、次に届いた状態から切り替わる */
  function takeLook(v){
    if(!active) return;
    var neu = v === "neumo";
    Look.remember(neu); Look.set(neu);
  }

  var openedSent = false;
  function sendOpenLog(){
    if(openedSent) return;
    openedSent = true;
    setTimeout(function(){
      if(active) call("apiLogOpen", "helper").catch(function(){});
    }, 1500);
  }
  function sync(){
    if(busy) return Promise.resolve();
    busy = true;
    var p;
    sentIp = netIp || "";
    if(queue.length) p = request("apiMark", [queue.slice(0, 200), Date.now(), {ip:sentIp}]);
    else { p = request("apiToday", [false, S ? S.rev : "", sentIp]); }
    return p.then(function(){
      busy = false; failed = null;
      if(closedServer) return;
      /* 送っている間に IP が分かった（変わった）ら、続けて取り直す */
      if(queue.length || (!opts.staff && (netIp || "") !== sentIp)) return sync();
    }, function(err){
      busy = false;
      if(last || !active || closedNow()) return;   /* 表が出ている時は、上の「つながっていません」で知らせる */
      failed = err; root.innerHTML = failedHtml();
    });
  }
  function schedule(){
    clearTimeout(timer);
    /* 閉室中・校外・画面が見えていない間はサーバを呼ばない。
       見えている画面に戻ったとき visibilitychange → kick で再開する（貯めた分もそこで送る） */
    if(!active || document.hidden) return;
    /* 欠席扱いで閉じたときだけ、1分ごとに確かめる（まちがいを直したら自分で開く） */
    if(openNow() && why && why.k === "absent"){ timer = setTimeout(kick, 60000); return; }
    if(closedNow()) return;
    timer = setTimeout(function(){ sync().then(schedule, schedule); }, backoff || (queue.length ? 1500 : 15000));
  }
  function kick(){ clearTimeout(kickT); kickT = null; sync().then(schedule, schedule); }
  function debounceKick(){
    clearTimeout(kickT);
    if(queue.length >= 20){ kick(); return; }
    kickT = setTimeout(kick, TAP_DEBOUNCE);
  }

  /* ── 端末の外向きの IP（係のみ。サーバが校内かどうかを決める材料） ── */
  function probeIp(i){
    return fetch(NET_PROBE[i], {cache:"no-store"}).then(function(r){ return r.text(); }).then(function(t){
      var m = /\d{1,3}(?:\.\d{1,3}){3}/.exec(t);
      if(!m) throw new Error("no ip");
      return m[0];
    });
  }
  function netCheck(){
    clearTimeout(netT);
    if(!active || opts.staff || closedNow()) return Promise.resolve();
    netAt = Date.now();
    return probeIp(0).catch(function(){ return probeIp(1); }).then(function(ip){
      netMiss = 0; setIp(ip); netNext(600000);
    }, function(){
      /* 1回の失敗では氏名を消さない。2回続いたら校内と確かめられないものとして扱う */
      if(++netMiss >= 2 || netIp === null) setIp("");
      netNext(45000);
    });
  }
  function setIp(ip){
    var was = netIp;
    netIp = ip;
    if(S && was !== ip) kick();
  }
  function netNext(ms){ clearTimeout(netT); if(active) netT = setTimeout(netCheck, ms); }

  /* 番号だけになったときの IP を先生の設定に出すため、サーバの操作記録に残す（同じ結果は1ページで1回） */
  function netReport(ip){
    if(netSent[ip]) return;
    netSent[ip] = true;
    call("apiNetSeen", ip).catch(function(){ delete netSent[ip]; });
  }

  function mark(no, slot, state){
    var ev = {id: device() + "-" + Date.now().toString(36) + "-" + (++n), date:S.date, no:no, slot:slot,
              op: state || "off", at:Date.now(), via:"tap", dev:device()};
    /* 同じマスへの未送信操作は最新で上書き圧縮し、連打時の無駄な送信を省く */
    queue = queue.filter(function(x){ return !(x.date === ev.date && x.no === ev.no && x.slot === ev.slot && typeof x.abs !== "boolean"); });
    queue.push(ev);
    saveQueue();
    var full = allDone(slot);
    paintCell(no + ":" + slot, state);
    paintSummary();
    if(!full && allDone(slot)){
      Look.say(itemOf(slot).name + "　ぜんいん チェック");
      Look.spark(root.querySelectorAll(".sum .chip")[S.items.indexOf(itemOf(slot))], true);
    }else Look.say(whoName(no) + "　" + itemOf(slot).name + "　" + SAY[state || ""]);
    debounceKick();
  }

  /* 表示窓に出すことば（ニューモの見た目の時だけ見える） */
  var SAY = {"":"まだ", on:"だした", rest:"やすみ", forgot:"わすれた", doing:"やっている"};
  function whoName(no){ return dispMap()[no] || no + "ばん"; }
  function allDone(slot){
    var c = root.querySelectorAll(".sum .chip")[S.items.indexOf(itemOf(slot))];
    return !!c && c.classList.contains("all");
  }

  /* 名前（番号）のところをタップすると、その子の 休み⇄出席 を切り替える。
     休みにすると提出物は全部「休」判定。出席に戻すと、押されていた印が元どおり見える */
  function tapWho(e){
    var w = e.target.closest(".who[data-abs]");
    if(!w) return;
    var no = Number(w.getAttribute("data-abs"));
    var on = !absView()[no];
    var ev = {id: device() + "-" + Date.now().toString(36) + "-" + (++n), date:S.date, no:no,
              abs:on, at:Date.now(), via:"tap", dev:device()};
    queue = queue.filter(function(x){ return !(x.date === ev.date && x.no === ev.no && typeof x.abs === "boolean"); });
    queue.push(ev);
    saveQueue();
    if(on) Sound.tick(); else Sound.undo();
    render();
    Look.say(whoName(no) + "　" + (on ? "きょうは やすみ" : "しゅっせき"));
    debounceKick();
  }

  function onTap(e){
    var c = e.target.closest(".cell[data-k]");
    if(!c) return;
    var k = c.getAttribute("data-k"), p = k.split(":");
    if(S.excused[k]){ Sound.no(); flash(c); return; }
    if(absView()[Number(p[0])]){ flash(c); Look.say(whoName(Number(p[0])) + "　やすみの日です"); return; }   /* 休みの子のマスは押せない */
    var next = Domain.nextState(view()[k] || "");
    if(next === "on") Sound.ok(); else if(next === "") Sound.undo(); else Sound.tick();
    mark(Number(p[0]), Number(p[1]), next);
  }

  /* ── 座席表 ── 押し方と印の決まりは表と同じ。休みの切り替えだけは、番号のある表でする */
  function seatToggle(){
    seat = !seat; seatErr = false;
    Sound.tick();
    if(seat) seatLoad();
    render();
    var b = root.querySelector("[data-act=seat]"); if(b) b.focus({preventScroll:true});
    Look.say(seat ? "ざせきひょうに かえました" : "だした マスを おしてください");
  }
  /* 席替えに追いつくよう、座席表を出すたびに読む。前に読んだ物があれば先に出す */
  function seatLoad(){
    var my = ++seatReq;
    call("apiSeatsHelper").then(function(r){
      if(my !== seatReq || !active) return;
      if(r.closed){ kick(); return; }
      seatErr = false; seatList = r.seats; render();
    }, function(){ if(my === seatReq && active && !seatList){ seatErr = true; render(); } });
  }
  function seated(){ return !!seatList && S.roster.some(function(r){ return seatList.some(function(s){ return s[0] === r.no; }); }); }
  function roomState(no, slot, s, ab){
    var k = no + ":" + slot;
    if(ab) return {st:0, mark:"休", say:"休み", fixed:true};
    if(S.excused[k]) s = "on";
    return {st:!s ? 1 : s === "on" || s === "rest" ? 0 : -1, mark:{on:"o", rest:"休", forgot:"忘", doing:"t"}[s] || "", say:MARK[s || ""].label, fixed:!!S.excused[k]};
  }
  function roomHtml(){
    return seated() ? '<div class="hroom"></div>'
      : '<div class="none">' + (seatErr ? icon("alert") + 'ざせきひょうを よみこめませんでした<button class="btn" data-act="seat-re">もういちど よむ</button>'
        : seatList ? icon("seats") + 'せきが まだ きまっていません<p>先生に つたえてください</p>'
        : icon("sync") + 'よみこみ中<span class="ldots" aria-hidden="true"></span>') + '</div>';
  }
  function roomMount(){
    var box = root.querySelector(".hroom"), disp = dispMap(), cells = view(), abs = absView();
    roomView = null;
    if(!box) return;
    function press(k){
      var p = k.split(":"), no = Number(p[0]), slot = Number(p[1]), next = Domain.nextState(view()[k] || "");
      if(next === "on") Sound.ok(); else if(next === "") Sound.undo(); else Sound.tick();
      mark(no, slot, next);
      return roomState(no, slot, next, false);
    }
    box.innerHTML = '<div></div>';
    roomView = Iso.mount(box.firstChild, IsoDay.room({roster:S.roster.map(function(r){ return {no:r.no, name:disp[r.no] || ""}; }), items:S.items,
      state:function(no, slot){ return roomState(no, slot, cells[no + ":" + slot] || "", !!abs[no]); }}, seatList, !!IsoLook.now.flip), IsoLook.room({tap:press, hold:press}));
  }

  function cellInner(state){
    return '<span class="g" aria-hidden="true">' + markGlyph(state) + '</span>';
  }
  /* 品目の列の色。空白と △ のマスは列の色のまま、○・休・忘 は状態の色を優先する */
  function tintCls(it, s){ return it && it.color && (s === "" || s === "doing") ? " t-" + it.color : ""; }
  /* 列の色の名前。押しても外れない（ニューモの見た目は、○のマスにも列の色を敷く） */
  function colAttr(it){ return it.color ? ' data-tc="' + it.color + '"' : ""; }
  function cellHtml(no, it, state, excused){
    var s = excused ? "on" : (state || "");
    return '<button class="cell s-' + (s || "none") + tintCls(it, s) + '" data-k="' + no + ':' + it.slot + '"' + colAttr(it) + ' '
         + 'aria-label="' + no + 'ばん ' + esc(it.name) + ' ' + MARK[s].label + '">' + cellInner(s) + '</button>';
  }
  function paintCell(k, state){
    if(seat){ if(last) last.cells[k] = state || ""; return; }   /* 座席表のキーは、押した所が自分で変わる（iso.js） */
    var c = cellEls[k] || (root && root.querySelector('.cell[data-k="' + k + '"]'));
    if(!c) return render();
    var p = k.split(":"), it = itemOf(Number(p[1]));
    var s = state || "";
    c.className = "cell s-" + (s || "none") + tintCls(it, s);
    c.setAttribute("aria-label", p[0] + "ばん " + it.name + " " + MARK[s].label);
    c.innerHTML = cellInner(s);
    if(last && last.cells) last.cells[k] = s;
    if(Look.on() && s === "on") Look.spark(c); else flash(c);
  }
  function flash(c){
    if(c.animate){
      c.animate([{outline:"6px solid var(--ink)", outlineOffset:"-8px"},
                 {outline:"0 solid var(--ink)", outlineOffset:"-8px"}], {duration:450});
      return;
    }
    c.classList.remove("flash");
    requestAnimationFrame(function(){ c.classList.add("flash"); });
  }

  function itemOf(slot){ return S.items.filter(function(i){ return i.slot === slot; })[0]; }

  function summaryHtml(){
    var cells = view(), abs = absView();
    return S.items.map(function(it){
      var left = 0, forgot = 0, doing = 0;
      S.roster.forEach(function(r){
        if(abs[r.no]) return;   /* 休みの子は全部「休」判定なので残数に入れない */
        var k = r.no + ":" + it.slot;
        if(S.excused[k]) return;
        if(!cells[k]) left++;
        else if(cells[k] === "forgot") forgot++;
        else if(cells[k] === "doing") doing++;
      });
      var f = (forgot ? '<span class="fg">忘 ' + forgot + '</span>' : '')
            + (doing ? '<span class="dg">' + MARK_SVG.doing + doing + '</span>' : '');
      return left
        ? '<div class="chip' + (it.color ? " t-" + it.color : "") + '">' + icon(it.icon) + esc(it.name) + '<span class="left">まだ ' + left + '人</span>' + f + '</div>'
        : '<div class="chip all">' + icon(it.icon) + esc(it.name) + icon("check") + 'ぜんいん チェック' + f + '</div>';
    }).join("");
  }
  function paintSummary(){
    var sum = summaryHtml();
    if(last && sum === last.sum) return;
    if(last) last.sum = sum;
    var s = root && root.querySelector(".sum");
    if(s) s.innerHTML = sum;
  }

  /* 表示する名前＝苗字。同じ苗字がいる子は「苗字＋名前の一文字目」にする */
  function dispMap(){
    var seen = {}, disp = {};
    S.roster.forEach(function(r){
      var sn = String(r.name || "").trim().split(/[\s　]+/)[0] || "";
      if(sn) seen[sn] = (seen[sn] || 0) + 1;
    });
    S.roster.forEach(function(r){
      var p = String(r.name || "").trim().split(/[\s　]+/);
      var sn = p[0] || "", g = p[1] || "";
      disp[r.no] = sn && seen[sn] > 1 && g ? sn + Array.from(g)[0] : sn;
    });
    return disp;
  }

  /* 氏名が無いわけ。校内の Wi-Fi につなげば出るときだけ知らせる */
  function numOnlyHtml(){
    return S.names === "net" ? '<div class="net numonly">がっこうの Wi-Fi に つなぐと なまえが でます</div>' : '';
  }
  function netHtml(){
    return online
      ? '<div class="net" title="保存できています">' + icon("cloud") + '<span class="sr">保存できています</span></div>'
      : '<div class="net off" role="status">' + icon("cloudOff") + 'つながっていません（しるしは この PC に のこっています）</div>';
  }

  function paneHtml(list, rows, cols, cells, named, abs, disp){
    var many = S.items.length > 3;
    var h = '<div class="pane' + (many ? ' many' : '') + (named ? '' : ' numonly') + '" style="--cols:' + cols + ';--rows:' + (rows + 1) + ';grid-template-rows:48px repeat(' + rows + ',minmax(0,1fr))">';
    h += '<div class="row head"><div>番号</div><div>' + (named ? '名前' : '') + '</div>'
       + S.items.map(function(it){ return '<div class="' + (it.color ? "t-" + it.color : "") + '"' + colAttr(it) + '>' + icon(it.icon) + '<span>' + esc(it.name) + '</span></div>'; }).join("")
       + '</div>';
    for(var i = 0; i < rows; i++){
      var st = list[i];
      if(!st){
        h += '<div class="row empty"><div class="who"></div><div class="who"></div>'
           + S.items.map(function(it){ return '<div class="cell' + tintCls(it, "") + '"' + colAttr(it) + '></div>'; }).join("") + '</div>';
        continue;
      }
      var ab = !!abs[st.no], lab = st.no + 'ばん 休みの切り替え';
      /* 番号と名前は別のセル。背景は行と同じ・間に線は引かない。どちらを押しても休み切替 */
      h += '<div class="row' + (ab ? ' abs' : '') + '">'
         + '<button type="button" class="who wno" data-abs="' + st.no + '"'
         + ' aria-pressed="' + ab + '" aria-label="' + lab + '"><span class="no">' + st.no + '</span></button>'
         + '<button type="button" class="who wnm" data-abs="' + st.no + '"'
         + ' aria-pressed="' + ab + '" aria-label="' + lab + '">'
         + (disp[st.no] ? '<span class="nm">' + esc(disp[st.no]) + '</span>' : '')
         + (ab ? '<span class="ab">休</span>' : '') + '</button>'
         + S.items.map(function(it){
             var k = st.no + ":" + it.slot;
             return cellHtml(st.no, it, ab ? "rest" : cells[k], !ab && !!S.excused[k]);
           }).join("") + '</div>';
    }
    return h + '</div>';
  }

  /* 題の場所が、そのまま切り替えのボタン。絵と字は、いま出している形 */
  function seatBtn(){
    return '<button class="title seatbtn" data-act="seat" aria-label="' + (seat ? 'ざせきひょう。おすと しゅくだいチェックに かわる' : 'しゅくだいチェック。おすと ざせきひょうに かわる') + '">'
      + icon(seat ? "seats" : "check") + '<span>' + (seat ? 'ざせきひょう' : 'しゅくだい<br>チェック') + '</span></button>';
  }
  function legend(){
    return '<div class="legend" aria-hidden="true">タップで かわる：'
      + ["", "on", "rest", "forgot", "doing", ""].map(function(s){
          return '<span class="lg s-' + (s || "none") + '">' + (markGlyph(s) || "　") + '</span>';
        }).join('<span class="arr">→</span>') + '</div>';
  }

  function closedHtml(){
    var o = rule || Domain.OPEN, w = Domain.shutWhy(Date.now(), rule) || why || {k:"after"};
    var kana = {"冬休み":"ふゆやすみ", "夏休み":"なつやすみ", "春休み":"はるやすみ"};
    var msg = w.k === "wknd" || w.k === "holiday" || w.k === "day" ? 'きょうは おやすみです'
      : w.k === "break" ? 'いまは ' + (kana[w.name] || 'おやすみ') + 'です'
      : w.k === "absent" ? 'きょうは「休み」に なっています'
      : w.k === "before" ? 'あけるのは ' + Domain.hhmm(o.from) + ' からです'
      : 'きょうの うけつけは おわりました';
    return '<div class="helper"><div class="closed"><div class="mark">閉室中</div>'
      + '<p class="msg">' + msg + '</p>'
      + '<p class="sub">' + (w.k === "absent" ? 'がっこうに きている人は、先生に いってください'
          : 'つかえるのは 平日 ' + Domain.hhmm(o.from) + '〜' + Domain.hhmm(o.to)) + '</p></div></div>';
  }
  /* ── 差分描画 ─────────────────────────────────
     15秒ごとの状態確認では表の構造（日・品目・名簿・免除）がほぼ変わらない。
     構造の印（fp）が同じなら DOM を建て直さず、変わったマス・休み行・
     集計・接続表示だけを書き直す（字の大きさの自動調整 fitWho も走らせない）。 */
  var last = null;   /* {fp, cells, abs, sum, net}：いま画面に出ている状態 */
  function fingerprint(){
    return (Look.on() ? "n|" : "") + (seat ? "s" + seatErr + IsoLook.now.flip + JSON.stringify(seatList) : "") + S.date + "|" + (opts.staff ? "t" : "h") + (S.names || "")
      + "|" + S.items.map(function(i){ return i.slot + "," + i.name + "," + i.icon + "," + (i.color || ""); }).join(";")
      + "|" + S.roster.map(function(r){ return r.no + "," + (r.name || ""); }).join(";")
      + "|" + Object.keys(S.excused || {}).sort().join(";");
  }
  /* 描いた時点の状態を覚える */
  function rememberLast(fp, cells, abs){
    var m = {}, a = {};
    S.roster.forEach(function(st){
      a[st.no] = !!abs[st.no];
      S.items.forEach(function(it){
        var k = st.no + ":" + it.slot;
        m[k] = a[st.no] ? "rest" : (S.excused[k] ? "on" : (cells[k] || ""));
      });
    });
    last = {fp:fp, cells:m, abs:a, sum:summaryHtml(), net:online};
  }
  function indexDom(){
    cellEls = {}; whoEls = {};
    if(!root) return;
    var cs = root.querySelectorAll(".cell[data-k]");
    for(var i = 0; i < cs.length; i++) cellEls[cs[i].getAttribute("data-k")] = cs[i];
    var wnos = root.querySelectorAll(".who.wno[data-abs]");
    for(var j = 0; j < wnos.length; j++){
      var no = wnos[j].getAttribute("data-abs");
      whoEls[no] = {wno:wnos[j], wnm:wnos[j].nextElementSibling, row:wnos[j].parentElement};
    }
  }
  function diffApply(cells, abs){
    var disp = null, dirtyPanes = [];
    S.roster.forEach(function(st){
      var no = st.no, ab = !!abs[no];
      if(last.abs[no] !== ab){
        if(!disp) disp = dispMap();
        last.abs[no] = ab;
        if(roomView) S.items.forEach(function(it){ roomView.set(no + ":" + it.slot, roomState(no, it.slot, cells[no + ":" + it.slot] || "", ab)); });
        var we = whoEls[no];
        if(we && we.wno && we.wnm){
          we.row.classList.toggle("abs", ab);
          var lab = no + "ばん 休みの切り替え";
          we.wno.setAttribute("aria-pressed", String(ab));
          we.wnm.setAttribute("aria-pressed", String(ab));
          we.wno.setAttribute("aria-label", lab);
          we.wnm.setAttribute("aria-label", lab);
          we.wnm.innerHTML = (disp[no] ? '<span class="nm">' + esc(disp[no]) + '</span>' : '')
                           + (ab ? '<span class="ab">休</span>' : '');
          var pn = we.row.closest(".pane");
          if(pn && dirtyPanes.indexOf(pn) < 0) dirtyPanes.push(pn);
        }
      }
      S.items.forEach(function(it){
        var k = no + ":" + it.slot;
        var want = ab ? "rest" : (S.excused[k] ? "on" : (cells[k] || ""));
        if(last.cells[k] !== want){
          last.cells[k] = want;
          if(roomView) roomView.set(k, roomState(no, it.slot, cells[k] || "", ab));
          var c = cellEls[k];
          if(c){
            c.className = "cell s-" + (want || "none") + tintCls(it, want);
            c.setAttribute("aria-label", no + "ばん " + it.name + " " + MARK[want].label);
            c.innerHTML = cellInner(want);
          }
        }
      });
    });
    var sum = summaryHtml();
    if(sum !== last.sum){
      last.sum = sum;
      var el = root.querySelector(".sum"); if(el) el.innerHTML = sum;
    }
    if(online !== last.net){
      last.net = online;
      var nel = root.querySelector(".net:not(.numonly)"); if(nel) nel.outerHTML = netHtml();
    }
    for(var di = 0; di < dirtyPanes.length; di++) fitWho(dirtyPanes[di]);
  }

  /* 表を出せない時。「よみこみ中」のまま待たせない。読み直しは schedule が続ける */
  function failedHtml(){
    var raw = String(failed && failed.message || failed || "").replace(/^Error:\s*/, "").slice(0, 200);
    return '<div class="helper"><div class="none" role="alert">' + icon("alert") + 'よみこめませんでした'
      + '<p>' + (opts.staff ? 'すこし待つと、もう一度読みます。わけ：' + esc(raw) : 'すこし まっても かわらないときは、先生に つたえてください') + '</p>'
      + (opts.staff ? '<button class="btn" data-act="teacher">' + icon("gear") + '先生の画面</button>' : '') + '</div></div>';
  }

  function render(){
    if(!root || !active) return;
    if(closedNow()){ S = null; seat = false; seatList = roomView = null; root.innerHTML = closedHtml(); last = null; return; }   /* 閉じたら名簿を手放す */
    if(!S && failed){ root.innerHTML = failedHtml(); last = null; return; }
    if(!S){ root.innerHTML = '<div class="helper"><div class="none">' + icon("sync") + 'よみこみ中<span class="ldots" aria-hidden="true"></span></div></div>'; last = null; return; }
    var cells = view(), abs = absView();
    var fp = fingerprint();
    if(last && last.fp === fp){ diffApply(cells, abs); return; }

    var head = '<div class="hbar"><div class="date">' + esc(dateLabel(S.date, S.wd)) + '</div>' + (S.roster.length && S.items.length ? Look.windowHtml() : "")
      + (S.roster.length && S.items.length ? seatBtn() : '<div class="title">' + icon("check") + 'しゅくだい チェック</div>') + '<div class="grow"></div>'
      + (S.roster.length && S.items.length ? legend() : '') + numOnlyHtml() + netHtml()
      + (opts.staff ? '<button class="btn tbtn" data-act="teacher">' + icon("gear") + '先生の画面</button>' : '') + '</div>';

    var body;
    if(!S.roster.length){
      body = '<div class="none">' + icon("users") + '名簿が まだ ありません<p>先生の画面で 名簿を 入れてください</p></div>';
    }else if(!S.items.length){
      body = '<div class="none">' + icon("star") + 'きょうは 提出物が ありません</div>';
    }else{
      var roster = S.roster.slice().sort(function(a, b){ return a.no - b.no; });
      var panes = [];
      var named = S.roster.some(function(r){ return r.name; });
      var disp = dispMap();
      /* 名前列の決まり（確定済み。変えない）:
         ・児童を ⌈人数÷3⌉ 行の3列に均等に分ける（rows×3列 ≥ 児童数）
         ・行は「番号＋名前」の2セル（境目の線なし）。番号・名前どちらを押しても休み切替
         ・名前は苗字のみ（同姓は苗字＋名前の頭文字）。fitWho が列ごとに字の大きさを合わせる
         デモ版の #selfcheck が3列・行容量・集計チップを機械で確かめる（src/js/selfcheck.js）
         元の名前列（1.8fr）の幅を半分にし、空いた幅を提出物へ配分する */
      var nameFr = .9 * S.items.length / (S.items.length + .9);
      var nameCol = "minmax(" + (Look.on() ? 60 : 36) + "px," + nameFr + "fr)";   /* 番号だけの時は、名前の幅を番号に回して大きく見せる（品目の列は動かない） */
      var noCol = Look.on() ? "28px" : "22px";
      var cols = (named ? noCol + " " + nameCol : nameCol + " " + noCol) + " repeat(" + S.items.length + ",minmax(0,1fr))";
      var rows = Math.ceil(roster.length / 3);
      for(var i = 0; i < 3; i++){
        panes.push(paneHtml(roster.slice(i * rows, (i + 1) * rows), rows, cols, cells, named, abs, disp));
      }
      body = '<div class="sumbar"><div class="sum">' + summaryHtml() + '</div>' + (seat && seated() ? '<div class="hflip" role="group" aria-label="みる むき">' + IsoLook.picks("flip", ["こくばんが うえ", "こくばんが した"]) + '</div>' : '') + '</div>'
           + (seat ? roomHtml() : '<div class="panes">' + panes.join("") + '</div>');
    }
    root.innerHTML = '<div class="helper">' + head + body + '</div>';
    indexDom();
    roomView = null;
    if(seat && S.roster.length && S.items.length) roomMount(); else fitWho();
    rememberLast(fp, cells, abs);
  }

  /* 番号と名前のセルの字を、枠からはみ出さない一番大きな字にする。
     列の幅は固定なので、一番長い行に合わせて列ごとの大きさを決める。
     pane を渡すとその1列だけ再計算する（欠席切替時のリフローを 1/3 に抑える） */
  function fitWho(onlyPane){
    var scope = onlyPane || root;
    var ws = scope.querySelectorAll(".who[data-abs]");
    if(!ws.length) return;
    var i, w, j, mins = [], pIdx = [];
    for(i = 0; i < ws.length; i++) ws[i].style.fontSize = "10px";
    for(i = 0; i < ws.length; i++){
      w = ws[i];
      var need = 0, kids = w.children;
      for(j = 0; j < kids.length; j++){
        if(kids[j].classList.contains("ab")) continue;
        need += kids[j].scrollWidth;
      }
      var pad = w.classList.contains("wnm")
        ? (w.parentElement.classList.contains("abs") && !Look.on() ? 38 : 8)
        : 8;
      var have = w.clientWidth - pad;
      var rh = w.parentElement.clientHeight;
      var fs = Math.min(10 * have / Math.max(need, 1), rh * 0.58, 40);
      var pi = onlyPane ? 0 : Array.prototype.indexOf.call(w.closest(".pane").parentElement.children, w.closest(".pane"));
      if(mins[pi] === undefined || fs < mins[pi]) mins[pi] = fs;
      w._fs = fs;
      pIdx[i] = pi;
    }
    for(i = 0; i < ws.length; i++){
      w = ws[i];
      w.style.fontSize = Math.max(9, Math.min(w._fs, mins[pIdx[i]])) + "px";
      delete w._fs;
    }
  }

  function mount(el, o){
    root = el; opts = o || {}; active = true; closedServer = false; last = null; failed = null;
    Look.set(Look.remembered());
    IsoLook.load(); seat = false; seatList = roomView = null;
    Look.say("だした マスを おしてください");
    render();
    sendOpenLog();
    gate();
    /* IP が分かってから1回で氏名つきの表を取る。遅ければ待たずに番号だけで始める */
    if(opts.staff) kick();
    else Promise.race([netCheck(), new Promise(function(done){ setTimeout(done, 1200); })]).then(function(){ if(active) kick(); });
  }
  function unmount(){
    if(queue.length) kick();
    active = false; clearTimeout(timer); clearTimeout(kickT); clearTimeout(gateT); clearTimeout(netT);
  }

  document.addEventListener("click", function(e){
    if(!active || !root || !root.contains(e.target)) return;
    if(e.target.closest("[data-act=teacher]")){ if(opts.openTeacher) opts.openTeacher(); return; }
    if(e.target.closest("[data-act=seat]")){ if(S) seatToggle(); return; }
    if(e.target.closest("[data-act=seat-re]")){ seatErr = false; seatLoad(); render(); return; }
    var fb = e.target.closest("[data-iso=flip]");
    if(fb){ IsoLook.set("flip", fb.getAttribute("data-v")); render(); return; }
    tapWho(e);
    onTap(e);
  });
  document.addEventListener("visibilitychange", function(){
    if(!active) return;
    if(document.hidden){ if(queue.length) kick(); }
    else{ if(closedNow()) render(); if(Date.now() - netAt > 60000) netCheck(); kick(); }   /* 眠っている間に閉室になっていたら、通信を待たずに消す */
  });
  window.addEventListener("pagehide", function(){ if(queue.length) kick(); });
  window.addEventListener("online", function(){ if(active){ kick(); netCheck(); } });

  return {mount:mount, unmount:unmount, refresh:kick, pending:function(){ return queue.length; }};
})();
