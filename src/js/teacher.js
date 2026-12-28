/* ==================================================================
   先生の画面。教職員のアカウントで開いたときだけ出す（サーバも teacher() で確かめる）。
   先生しか見ないので、文言は児童向け（ひらがな多め）ではなく通常表記にする。
   最上部は 毎日・一回切り・分析・設定 の4系統（GROUPS）。中の画面は次のとおり。
     今日と明日 … 最初に開く画面。今日／明日（次の登校日）の宿題を決定＋今日の未提出者
     今日の表   … その日の提出物を決める・欠席・マスを直す（今年度の日ならいつでも）
     記録の整理 … 学期の日を並べて、宿題が無かった日を見つけて直す（term.js）
     一回の提出物 … 懇談の希望票など。表で総覧し、そろったら裏方へ回す（forms.js）
     分析       … 表と3つの図（図は term.js）。提出率・平均提出時刻・連続未提出の日数
     児童       … 1人ずつの提出状況。クラス平均との比較・クラス内順位・印刷
     免除       … 特別な事情のある児童を、期間・品目ごとに外す
     名簿と品目 … 名簿の貼り付け、品目の枠（名前・アイコン・いつも出す）
     設定       … 画面のデザイン、分析の目安、係の画面の氏名、操作記録
================================================================== */
var Teacher = (function(){
  var root = null, opts = {}, tab = "home", active = false;
  var D = null, SU = null, ST = null, SD = null, sdNo = null, date = "", sortBy = "no", logs = null;
  var H1 = null, H2 = null;   /* きょうとあした：H1=きょう（休日なら次の登校日）、H2=その次の登校日 */
  var statsCache = null;      /* {from, to, byItem:{itemName: statsObj}} 分析・児童タブ共有キャッシュ */
  var bgTheme = "grad";       /* 先生の画面の見た目（この端末だけに効く）。neumo は look.js と neumo.css */
  var statsView = "table";     /* 分析の見せ方：table=表、band / turn / task=図（term.js） */
  var statsP = null;          /* 先に頼んである分析（既定の期間）。記録や設定が変わったら捨てる（dropStats） */
  function dropStats(){ statsP = null; ST = null;  SD = null; statsCache = null; Term.drop(); }
  /* 最上部は4系統だけ。中の画面は2段目に出す（中が1つの系統は2段目を出さない）。
     [系統, アイコン, 名前, [[画面, 名前, 分析の見せ方]…]]。系統を押すと、その系統で最後に見ていた画面へ戻る */
  var GROUPS = [
    ["daily", "calendar", "毎日", [["home", "今日と明日"], ["day", "今日の表"], ["cal", "カレンダー"], ["tidy", "記録の整理"]]],
    ["once", "note", "一回切り", [["forms", "一回の提出物"]]],
    ["look", "chart", "分析", [["stats", "学級の表", "table"], ["stats", "学期の帯", "band"], ["stats", "前半と後半", "turn"], ["stats", "曜日と品目", "task"], ["student", "児童ごと"]]],
    ["conf", "gear", "設定", [["roster", "名簿と品目"], ["exempt", "免除"], ["settings", "全般"]]]];
  /* 過年度は見るだけ：決める・直す・設定の画面は出さない */
  var PAST_GROUPS = [["daily", "calendar", "毎日", [["day", "日ごとの表"]]], GROUPS[1], GROUPS[2]];
  function groups(){ return Past.year ? PAST_GROUPS : GROUPS; }
  var lastTab = {}, years = [];   /* years＝前の年度の名簿の控えがある年度（新しい順） */
  /* 年度を選ぶ欄。控えが1つも無いうちは出さない。今年度の「一回切り」では、帯に入りきらないので出さない（ほかの画面で替える） */
  function yearHtml(){
    if(!years.length) return "";
    var now = Number(Domain.yearStart(Domain.jstDate(Date.now())).slice(0, 4));
    return (Past.year ? '<b class="pastnote">過年度（見るだけ）</b>' : '') + '<label class="yr"><span class="sr">年度</span><select id="yr">' + [now].concat(years).map(function(y){
        return '<option value="' + (y === now ? 0 : y) + '"' + ((y === now ? 0 : y) === Past.year ? ' selected' : '') + '>' + y + '年度' + (y === now ? '（今年度）' : '') + '</option>'; }).join("") + '</select></label>'
      + (Past.year ? '<button class="btn" data-t="year-now">今年度に戻る</button>' : '');
  }
  function goYear(y){
    Past.year = y; D = H1 = H2 = SU = null; Seats.reset(); date = ""; sdNo = null; dayPanel = "";
    dropStats(); Term.reset(); Forms.reset(); isoView = null;
    if(!groups().some(function(g){ return g[3].some(function(x){ return x[0] === tab; }); })){ tab = "stats"; statsView = "table"; }
    lastTab = {}; show();
    var yr = $("#yr", root); if(yr) yr.focus({preventScroll:true});   /* 今年度の「一回切り」には年度の欄が無い */
  }
  /* 送っていない印・保存していない直しを残したまま、年度を替えない */
  function setYear(y){
    if(y === Past.year) return;
    flushTaps(); Forms.flush();
    var sel = $("#yr", root), n = 0;
    if(sel) sel.disabled = true;
    (function wait(){
      if(!active) return;
      if(!tapPending.length && !tapBusy && !Forms.unsaved() && !Term.changes()) return goYear(y);
      if(!Term.changes() && ++n < 40) return setTimeout(wait, 200);
      if(sel && sel.isConnected){ sel.disabled = false; sel.value = String(Past.year); }
      toast(Term.changes() ? "「記録の整理」に、保存していない直しがあります。保存するか元に戻してから、年度を替えてください" : "保存できていない印があるので、年度を替えていません。つながってから、もう一度選んでください", true);
    })();
  }
  function groupOf(t){ return groups().filter(function(g){ return g[3].some(function(x){ return x[0] === t; }); })[0]; }

  /* 品目の色。「品目の枠」で決めた列の色を、先生の画面のどこでも同じ品目に付ける。
     色は場所と品目名の上に重ねるだけで、色が無くても読める */
  function tint(c){ return c ? " t-" + c : ""; }
  function colAttr(slot){ var c = D.slots[slot - 1].color; return c ? ' data-tc="' + c + '"' : ""; }
  function itemTag(name, c, more){ return '<span class="itag' + tint(c) + '">' + esc(name) + (more || "") + '</span>'; }

  /* サーバを呼び、失敗したら知らせる。押したボタンがあれば処理中の見た目にする */
  var busyBtn = null, busyHtml = "";
  function tcall(name){
    var b = busyBtn, keep = b ? b.innerHTML : "";
    if(b){ b.disabled = true; b.classList.add("busy"); b.innerHTML = icon("sync") + "処理中<span class=\"ldots\" aria-hidden=\"true\"></span>"; }
    return call.apply(null, arguments).catch(function(err){
      if(b && b.isConnected){ b.disabled = false; b.classList.remove("busy"); b.innerHTML = keep; }
      if(!trouble(err)) toast(errText(err), true);
      throw err;
    });
  }

  function back(){ if(opts.back) opts.back(); }

  /* 先生の画面の決まり（確定済み。変えない）:
     ・768p級の画面では「今日と明日」がスクロール不要の一画面（文書高 ≤ innerHeight。
       デモ版の #selfcheck が src/js/selfcheck.js で機械計測する。
       表が長いタブは sticky の操作バー越しにスクロールする設計）
     ・児童の詳細カードは印刷が常用（1人/全員分。帯と表は app.css の print 用） */
  /* 最上部の帯は、どの画面も同じ：系統・中の画面・年度・係の画面へ の1段。中の画面は、系統の右の空きに入れる。
     表の画面（今日の表・一回切り）は .wide：残りを全部、表に使う。bar＝帯に入れる、その画面だけの操作。
     中の画面が無い系統（一回切り）では1段目の空きに、ある系統では2段目（.low）に置き、上の並びを動かさない。
     ほかの設定・編集は、押した時だけ右の欄に出す */
  function frame(body, bar){
    var g = groupOf(tab), wide = tab === "day" || tab === "forms", slot = wide ? '<div class="tslot' + (g[3].length > 1 ? ' low' : '') + '">' + (bar || "") + '</div>' : '';
    lastTab[g[0]] = tab;
    var sub = g[3].length < 2 ? "" : '<div class="tabs" role="group" aria-label="' + g[2] + 'の画面">' + g[3].map(function(x){
      return '<button class="tab" data-tab="' + x[0] + '"' + (x[2] ? ' data-sview="' + x[2] + '"' : '') + ' aria-pressed="' + (tab === x[0] && (!x[2] || x[2] === statsView)) + '">' + x[1] + '</button>';
    }).join("") + '</div>';
    root.innerHTML = '<div class="teacher' + (wide ? ' wide' : '') + (Past.year ? ' past' : '') + '" data-bg="' + esc(bgTheme) + '">'
      + '<div class="tbar"><h1 class="sr">先生の画面</h1><nav class="tgroups" aria-label="系統">' + groups().map(function(x){
          return '<button data-group="' + x[0] + '"' + (x === g ? ' aria-current="page"' : '') + '>' + icon(x[1]) + x[2] + '</button>'; }).join("") + '</nav>'
      + sub + (tab === "forms" ? slot : '') + (tab === "forms" && !Past.year ? '' : yearHtml()) + (Past.year ? '' : '<button class="btn" data-t="back">' + icon("back") + esc(opts.backLabel || "戻る") + '</button>') + (tab === "forms" ? '' : slot) + '</div>'
      + '<div class="tbody">' + body + '</div></div>';
  }
  /* 「読み込み中」のまま失敗したら、わけと「もう一度読む」に替える */
  function trouble(err){
    var box = active && root && $(".empty-msg.loading", root);
    if(!box) return false;
    box.outerHTML = troubleHtml(err, '<button class="btn" data-t="retry">' + icon("sync") + 'もう一度読む</button>');
    return true;
  }
  window.addEventListener("unhandledrejection", function(e){ trouble(e.reason); });   /* 届いた後、描く時の失敗 */
  function loading(){ frame('<div class="empty-msg loading">' + icon("sync") + ' 読み込み中<span class="ldots" aria-hidden="true"></span></div>'); }

  function show(){
    if(!active) return;
    paneStale = false;   /* 全面描き直しで品目欄の陳腐化も解消される */
    if(tab === "home"){ if(!(H1 && H2)) return loadHome(); frame(homeHtml()); return homeArm(); }
    if(tab === "day"){ if(!D) return loadDay(date); frame(dayHtml(), dayBarHtml()); return isoShow(); }
    if(tab === "tidy") return showTerm("tidy");
    if(tab === "cal"){ frame('<div id="calv"></div>'); return Cal.mount($("#calv", root), tcall, {changed:function(){ D = null; H1 = H2 = null; dropStats(); }, open:function(d){ tab = "day"; loadDay(d); }}); }
    if(tab === "forms"){
      frame('<div id="fv"></div>');
      return Forms.mount($("#fv", root), $(".tslot", root), function(err){ toast(errText(err), true); });
    }
    if(tab === "stats" && statsView !== "table") return showTerm(statsView);
    if(tab === "stats") return ST ? frame(statsHtml()) : loadStats();
    if(tab === "student") return SD ? frame(studentHtml()) : loadStudents();
    if(!SU) return loadSetup();
    if(tab === "exempt") return frame(exemptHtml());
    if(tab === "roster") return frame(rosterHtml());
    if(tab === "settings") return frame(settingsHtml());
  }

  /* 学期の一覧を使う画面（記録の整理・分析の図）。中身は term.js が持つ */
  function showTerm(kind){
    frame('<div id="tv"></div>');
    Term.mount($("#tv", root), kind, {fail:function(err){ toast(errText(err), true); },
      saved:function(n){ D = null; dropStats(); toast(n + "件の変更を保存しました"); }});
  }

  /* ホームの「今日の未提出」は25秒ごとに静かに取り直す。
     home タブを開いていて、今日の欄があるときだけ動く（他タブの編集を邪魔しない） */
  var homeT = null, paneStale = false;
  function homeArm(){
    clearTimeout(homeT);
    if(active && tab === "home" && H1 && H2 && H1.date === H1.today && !document.hidden)
      homeT = setTimeout(homeTick, 25000);
  }
  function homeTick(){
    if(!active || tab !== "home" || !H1 || !H2 || H1.date !== H1.today || document.hidden) return;
    call("apiTeacherDay", "", false, H1.rev || "").then(function(r){
      if(!active || tab !== "home" || !r || r.unchanged) return;
      var itemsChanged = JSON.stringify(H1.items) !== JSON.stringify(r.items);
      H1 = r;
      var el = $("#missing", root);
      if(el) el.innerHTML = missingHtml();
      /* 別端末が今日の品目を変えていたら品目欄も静かに描き直す。
         古い品目のまま「決定」を押すと向こうの変更を消してしまう。
         名前欄にフォーカスがある（=書いている途中）は今回は見送り、
         paneStale に覚えてフォーカスが外れた後の tick で改めて試す */
      if(itemsChanged || paneStale){
        var pane = $('[data-pane="today"]', root), ae = document.activeElement;
        var editing = ae && ae.tagName === "INPUT" && pane && pane.contains(ae);
        if(pane && !editing){
          pane.outerHTML = dayPane(H1, "today", pane.getAttribute("data-label") || "今日");
          paneStale = false;
        }else if(pane) paneStale = true;
      }
    }).catch(function(){}).then(function(){ homeArm(); });
  }
  function loadDay(d, fresh){
    flushTaps();
    /* 「今日と明日」で届いている日の表なら、待たずに出し、裏で確かめて違う所だけ直す */
    if(!fresh && !Past.year && H1 && H1.today === Domain.jstDate(Date.now()) && H1.date === (d || H1.today)){
      D = H1; date = D.date; keepPending(); show(); recheckDay();
      return Promise.resolve();
    }
    loading();
    return tcall("apiTeacherDay", d || "").then(function(r){ D = r; date = r.date; keepPending(); show(); });
  }
  /* 出してある表を、サーバの今の表に合わせる。確かめている間に印を押していたら使わない（保存の返事が新しい表を持ってくる） */
  function recheckDay(){
    var d = D.date, at = seq;
    call("apiTeacherDay", d, false, D.rev || "").then(function(r){
      if(!active || Past.year || !D || D.date !== d || !r || r.unchanged || seq !== at || tapBusy || tapPending.length) return;
      var was = D, same = ["items", "slots", "roster", "absent", "ranges", "skip"].every(function(k){ return JSON.stringify(was[k]) === JSON.stringify(r[k]); });
      D = r;
      if(H1 && H1.date === d) H1 = r;
      if(tab === "day"){ if(same) diffMatCells(was.cells); else show(); }
    }).catch(function(){});   /* 届かなくても、出してある表は使える */
  }
  /* 今日と明日：土日はとばして、登校日どうしが続く（金曜→月曜）。
     週末に開いたときは「今日」欄に次の登校日が出る。 */
  var homeOpened = false;
  function sendOpenLog(){
    if(homeOpened) return;
    homeOpened = true;
    setTimeout(function(){ if(active) call("apiLogOpen", "teacher").catch(function(){}); }, 1200);
  }
  function loadHome(raw){
    loading();
    return tcall("apiTeacherHome", false, !!raw).then(function(r){
      H1 = r.h1; H2 = r.h2; years = r.years || [];
      show();
      sendOpenLog();
      setTimeout(function(){ if(active && !Past.year && !statsCache && !document.hidden) askStats().catch(function(){}); }, 3000);
    });
  }
  function loadSetup(raw){
    loading();
    return tcall("apiSetup", !!raw).then(function(r){ SU = r; show(); });
  }
  function storeStatsBundle(r, isDefault){
    var by = {};
    if(r.bundle){
      Object.keys(r.bundle).forEach(function(k){ by[k] = r.bundle[k]; });
      delete r.bundle;
    }
    by[r.item] = r;
    statsCache = {from:r.from, to:r.to, isDefault:!!isDefault, byItem:by};
    if(by[""]) SD = by[""];
  }
  function statsCacheHit(from, to, item){
    if(!statsCache) return null;
    var f = from || "", t = to || "";
    var matchRange = (!f && !t) ? statsCache.isDefault : (f === statsCache.from && t === statsCache.to);
    if(!matchRange) return null;
    var base = statsCache.byItem[""] || statsCache.byItem[Object.keys(statsCache.byItem)[0]];
    var key = (item === undefined || item === null) ? ((base && base.availableItems[0]) || "") : String(item);
    return statsCache.byItem[key] || null;
  }
  /* 既定の期間の分析を頼む。頼んである途中なら、それを待つ */
  function askStats(){
    if(statsP) return statsP;
    var p = statsP = call("apiStats", "", "", null, true).then(function(r){
      if(statsP === p){ storeStatsBundle(r, true); statsP = null; }
      return r;
    }, function(err){ if(statsP === p) statsP = null; throw err; });
    return p;
  }
  /* 先に頼んだ分があれば、届いてから出す。使えなければ（失敗した・途中で記録が変わった）改めて読む */
  function waitStats(again){
    loading();
    var mine = tab;
    function go(){ if(active && tab === mine && !(mine === "stats" && statsView !== "table")) return again(); }
    return statsP.then(go, go);
  }
  function loadStats(from, to, item){
    var hit = statsCacheHit(from, to, item);
    if(hit){ ST = hit; show(); return Promise.resolve(hit); }
    if(statsP && !from && !to) return waitStats(function(){ return loadStats(from, to, item); });
    loading();
    var isDef = !(from || "") && !(to || "");
    return tcall("apiStats", from || "", to || "", item === undefined ? null : item, true).then(function(r){
      storeStatsBundle(r, isDef);
      ST = r;
      show();
    });
  }
  /* 児童の画面は常に「全品目（合算）」で集計する（品目ごとの内訳は perItem が持つ） */
  function loadStudents(from, to){
    var hit = statsCacheHit(from, to, "");
    if(hit){ SD = hit; show(); return Promise.resolve(hit); }
    if(statsP && !from && !to) return waitStats(function(){ return loadStudents(from, to); });
    loading();
    var isDef = !(from || "") && !(to || "");
    return tcall("apiStats", from || "", to || "", "", true).then(function(r){
      storeStatsBundle(r, isDef);
      SD = r;
      show();
    });
  }

  /* ────────── 今日と明日（最初に開く画面） ──────────
     今日・明日の宿題を決める欄と、今日の未提出者の一覧。
     未提出者が7人以上のときは、トグルで畳んでおく。 */
  function homeHtml(){
    var l1 = H1.date === H1.today ? "今日" : "次の登校日";
    var l2 = H2.date === Domain.addDays(H1.today, 1) ? "明日" : "次の登校日";
    return '<div class="twins">' + dayPane(H1, "today", l1) + dayPane(H2, "tomorrow", l2) + '</div>'
      + '<div class="sec"><h2>' + icon("users") + '今日の未提出</h2>'
      + (H1.date === H1.today ? '<div id="missing">' + missingHtml() + '</div>'
         : '<div class="empty-msg">今日は休みです（' + esc(dateLabel(H1.today, Domain.weekday(H1.today))) + '）。</div>')
      + '</div>'
      + '<div class="line"><button class="btn" data-t="home-re">' + icon("sync") + '現在の状態に更新</button>'
      + (H1.date === H1.today && !H1.skip && H1.items.length ? '<button class="btn" data-t="skip-day">今日はチェックできなかった</button>' : '') + '</div>';
  }
  function skipDay(btn){
    btn.disabled = true;
    tcall("apiSkipDay", H1.date, !H1.skip).then(function(r){ H1 = r; D = null; Cal.drop(); dropStats(); if(tab === "home") show(); }, function(){ btn.disabled = false; });
  }
  /* 係の画面の見た目。サーバの設定なので、係の端末すべてに効く。押したらすぐ保存する */
  function helperLookHtml(v){
    return '<div class="chips">' + [["flat", "いつもの"], ["neumo", "ニューモ"]].map(function(b){
      return '<button class="pick" data-hlook="' + b[0] + '" aria-pressed="' + (v === b[0]) + '">' + b[1] + '</button>'; }).join("") + '</div>';
  }
  /* 見た目の切り替え。この端末（ブラウザ）だけに効く。設定タブに置く */
  function bgPickHtml(){
    return '<div class="chips">'
      + [["neumo", "ニューモ"], ["grad", "やわらか"], ["geo", "幾何学"], ["white", "白"]].map(function(b){
          return '<button class="pick" data-bgv="' + b[0] + '" aria-pressed="' + (bgTheme === b[0]) + '">' + b[1] + '</button>';
        }).join("") + '</div>';
  }
  /* 品目の枠：既定は5枠まで表示。6〜9で名前もチェックも無い枠は畳む
     （チェックの属性名・名前欄の属性名は呼び出し側ごとに違うので引数で渡す） */
  function slotGrid(slots, onDay, precheck, checkAttr, nameAttr, more){
    var vis = [], hid = [];
    slots.forEach(function(s){
      var on = (s.slot in onDay) || (precheck && s.daily && !!s.name);
      var cell = '<label class="slot' + (on ? " on" : "") + tint(s.color) + '"><input type="checkbox" ' + checkAttr + '="' + s.slot + '"'
        + (on ? " checked" : "") + '>' + icon(s.icon)
        + '<input type="text" maxlength="20" ' + nameAttr + '="' + s.slot + '" value="' + esc(onDay[s.slot] || s.name)
        + '" placeholder="（名前）">' + (more ? more(onDay[s.slot] || s.name) : "") + '</label>';
      (s.slot > 5 && !s.name && !on ? hid : vis).push(cell);
    });
    /* 6枠目の位置に「＋」だけのボタン。押すと 6〜9 枠が開く（もう一度押すと閉じる） */
    if(hid.length){
      vis.push('<button type="button" class="slot slotmore" data-t="slots-more" aria-label="さらに枠を増やす">' + icon("plus") + '</button>');
      hid.forEach(function(c){ vis.push(c.replace('class="slot', 'class="slot xmore"')); });
    }
    return '<div class="slots">' + vis.join("") + '</div>';
  }
  /* 1日分の宿題を決める欄。翌日以降が未決定なら「いつも出す」を最初のチェックにする */
  function dayPane(Dx, pane, label){
    var onDay = {};
    Dx.items.forEach(function(it){ onDay[it.slot] = it.name; });
    return '<div class="sec" data-pane="' + pane + '" data-label="' + esc(label) + '"><h2>' + icon("calendar") + label + 'の宿題（'
      + esc(dateLabel(Dx.date, Dx.wd)) + '）</h2>'
      + slotGrid(Dx.slots, onDay, !Dx.hasDay && Dx.date !== Dx.today, "data-pslot", "data-pslotname", function(name){ return Ranges.chip(Dx, name); })
      + '<div class="line"><button class="btn primary" data-t="save-pane" data-saveof="' + pane + '">' + icon("save") + label + 'の宿題を決定</button>' + (pane === "tomorrow" ? Ranges.left(Dx) : "") + '</div></div>';
  }
  /* 今日の未提出者。○でも休でもないマス（免除は除く）が残っている児童 */
  function missingHtml(){
    if(H1.skip) return '<div class="skipbar"><span>今日は「チェックできなかった日」です。未提出や分析に数えません。宿題と、入っている記録は残ります。</span><button class="btn" data-t="skip-day">取り消す</button></div>';
    if(!H1.items.length) return '<div class="empty-msg">今日は提出物がありません。</div>';
    var left = [];
    H1.roster.forEach(function(st){
      var names = H1.items.filter(function(it){
        var c = H1.cells[st.no + ":" + it.slot] || {};
        return !c.exempt && c.state !== "on" && c.state !== "rest";
      });
      if(names.length) left.push({st:st, names:names});
    });
    if(!left.length) return '<div class="empty-msg">' + icon("check") + ' 全員提出済みです</div>';
    var chips = '<div class="chips">' + left.map(function(m){
      return '<span class="pick" style="cursor:default">' + m.st.no + ' ' + esc(m.st.name)
           + ' ' + m.names.map(function(it){ return itemTag(it.name, it.color); }).join("") + '</span>';
    }).join("") + '</div>';
    /* 7人以上は畳んでおく。押すとひらく */
    return left.length >= 7
      ? '<details class="fold"><summary>' + icon("users") + '未提出の児童 ' + left.length + '人（クリックで開く）</summary>' + chips + '</details>'
      : chips;
  }
  function savePane(pane, btn){
    var Dx = pane === "today" ? H1 : H2, box = btn.closest("[data-pane]");
    var items = $$("[data-pslot]", box).filter(function(x){ return x.checked; }).map(function(x){
      var s = Number(x.getAttribute("data-pslot"));
      return {slot:s, name: $('[data-pslotname="' + s + '"]', box).value.trim()};
    });
    if(items.some(function(i){ return !i.name; })){ toast("名前の無い品目があります", true); return; }
    var moved = Domain.RANGED.filter(function(n){ return ((Dx.ranges || {})[n] || {}).text && !items.some(function(i){ return i.name === n; }); });
    tcall("apiSaveDay", Dx.date, items).then(function(r){
      if(pane === "today") H1 = r; else H2 = r;
      D = null; dropStats();
      show(); toast((box.getAttribute("data-label") || "この日") + "の宿題を決定しました" + (moved.length ? "。" + moved.join("・") + "の範囲は、次の日へ送りました" : ""));
    });
  }

  /* ────────── 今日の表 ────────── */
  function dayHtml(){
    var onDay = {};
    D.items.forEach(function(it){ onDay[it.slot] = it.name; });
    var some = D.items.length && D.roster.length, h;
    if(!D.roster.length) h = '<div class="empty-msg">名簿がまだありません。「名簿と品目」で登録してください。</div>';
    else if(!D.items.length) h = '<div class="empty-msg">この日は提出物がありません。</div>';
    else if(dayForm() !== "table") h = '<div id="isowrap"></div>';
    else h = '<div data-settle class="matbox' + (IsoLook.now.fade ? ' settle' : '') + '">' + matParts().map(matHtml).join("") + '</div>';
    var p = dayPanelNow();
    return '<div class="dayv' + (p ? ' open' : '') + '"><div id="daytbl">' + h + '</div>' + (p ? '<div class="dayside">' + (p === "edit" ? dayEditHtml(onDay) : dayViewHtml(some)) + '</div>' : '') + '</div>';
  }
  /* 横に余りがあれば、名簿を2〜3つの表に割って並べる（全員が一度に見えるように） */
  function matParts(){
    var room = window.innerWidth - 16 - (dayPanelNow() && window.innerWidth > 900 ? 352 : 0), n = D.roster.length;
    var k = Math.max(1, Math.min(3, Math.floor((room + 12) / (176 + D.items.length * 80 + 12)))), per = Math.ceil(n / k), out = [];
    for(var i = 0; i < n; i += per) out.push(D.roster.slice(i, i + per));
    return out;
  }
  function matHtml(part){
    return '<table class="tbl mat" style="min-width:' + (176 + D.items.length * 80) + 'px"><thead><tr><th class="num">番</th><th class="mname">氏名</th>'
      + D.items.map(function(it){ return '<th class="th-item' + tint(D.slots[it.slot - 1].color) + '"' + colAttr(it.slot) + '>' + esc(it.name) + '</th>'; }).join("")
      + '</tr></thead><tbody>' + part.map(function(r){
          return '<tr><td class="num">' + r.no + '</td><td class="mname">' + esc(r.name) + '</td>' + D.items.map(function(it){
            return '<td class="cellw"' + colAttr(it.slot) + '>' + matCell(r.no, it.slot, D.cells[r.no + ":" + it.slot] || {}) + '</td>';
          }).join("") + '</tr>';
        }).join("") + '</tbody></table>';
  }
  /* 右の欄：edit＝提出物と欠席、view＝表の形と見た目、""＝出さない。提出物が無い日は、決める欄を初めから出す */
  var dayPanel = "";
  function dayPanelNow(){ return dayPanel || (!Past.year && D.roster.length && !D.items.length ? "edit" : ""); }
  function dayBarHtml(){
    var minDate = Domain.yearStart(D.today), p = dayPanelNow();
    return '<div class="tday"><button class="tbtn" data-t="prev" aria-label="前の日"' + (D.date <= minDate ? " disabled" : "") + '>' + icon("left") + '</button>'
      + '<label class="tbtn tdate">' + Number(D.date.slice(5, 7)) + "/" + Number(D.date.slice(8)) + '（' + esc(D.wd || Domain.weekday(D.date)) + '）'
      + '<input type="date" id="day-pick" aria-label="日付を選ぶ" value="' + esc(D.date) + '" min="' + esc(minDate) + '" max="' + esc(D.today) + '"></label>'
      + '<button class="tbtn" data-t="next" aria-label="次の日"' + (D.date >= D.today ? " disabled" : "") + '>' + icon("right") + '</button>'
      + (D.date !== D.today && !Past.year ? '<button class="tbtn" data-t="today">今日</button>' : '') + '</div>'
      + (D.items.length && D.roster.length ? '<p class="tst"><b id="iso-left" role="status"></b><span id="save-st">' + (Past.year ? '' : saveStText()) + '</span></p>'
        + (Past.year ? '' : '<button class="tbtn" data-t="save-marks"' + (tapPending.length ? '' : ' disabled') + '>保存</button>') : '')
      + (D.items.length && D.roster.length ? IsoLook.seatBtn("form") : '')
      + (Past.year ? [["view", "表示"]] : [["edit", "提出物・欠席"], ["view", "表示"]]).map(function(x){ return '<button class="tbtn" data-t="day-' + x[0] + '" aria-expanded="' + (p === x[0]) + '">' + x[1] + '</button>'; }).join("");
  }
  function dayEditHtml(onDay){
    var abs = {}; D.absent.forEach(function(n){ abs[n] = true; });
    return '<h2>この日の提出物</h2>' + slotGrid(D.slots, onDay, false, "data-slot", "data-slotname")
      + '<button class="btn primary" data-t="save-day">' + icon("save") + 'この日の提出物を決定</button>'
      + (D.roster.length ? '<h2>欠席</h2><p class="note">係の画面ですべてのマスが「休」になります（提出として数えます）。</p><div class="chips">' + D.roster.map(function(r){
          return '<button class="pick" data-abs="' + r.no + '" aria-pressed="' + !!abs[r.no] + '">' + (abs[r.no] ? icon("bed") : '') + r.no + ' ' + esc(r.name) + '</button>';
        }).join("") + '</div><button class="btn primary" data-t="save-abs">' + icon("save") + '欠席を保存</button>' : '')
      + (D.items.length ? DAY_CLOSE : '');
  }
  var DAY_CLOSE = '<button class="btn" data-t="day-close">閉じる</button>';
  function dayViewHtml(some){
    var form = dayForm(), room = form === "room";
    return '<div class="field" role="group" aria-label="表の形">表の形' + IsoLook.picks("form") + '</div>'
      + (form === "table" ? '<div class="field" role="group" aria-label="済んだ所">済んだ所' + IsoLook.picks("fade") + '</div>' : IsoLook.html(room))
      + (Past.year ? '' : '<p class="note">' + (form === "table" ? 'マスを押すと 空白→○→休→忘→△→空白 と変わります（先生が修正した印として残ります）。' : '押すと○、もう一度で戻す。長く押すと △→忘→休。') + '押し終えて2秒たつと自動で保存します。</p>')
      + (room && some && !Past.year && Seats.list && Seats.list.length ? '<details class="fold"><summary>' + icon("users") + '席を入れ替える</summary>' + seatPasteHtml() + '</details>' : '')
      + DAY_CLOSE;
  }
  /* ────────── 表の形：表・立体の名簿・立体の座席 ──────────
     この端末だけの設定（hs-iso）。描くのは iso.js、並べ方は isoday.js */
  var isoView = null, seatErr = "";
  function dayForm(){ return IsoLook.now.form; }
  /* 指した・選んだ児童の行だけ元の濃さに戻す。押してそろえた直後（just）は、行を離れるまで戻さない */
  var just = null;
  function hotRow(tr, tapped){
    if(tapped) just = tr; else if(tr !== just) just = null;
    $$("#daytbl .mat tr.hot", root).forEach(function(x){ if(x !== tr || tapped) x.classList.remove("hot"); });
    if(tr && tr !== just) tr.classList.add("hot");
  }
  function overRow(e){ if(tab === "day" && e.pointerType !== "touch") hotRow(e.target.closest("#daytbl .mat tbody tr")); }
  function isoPick(b){
    var key = b.getAttribute("data-iso");
    IsoLook.set(key, b.getAttribute("data-v"));
    if(key === "form" || key === "once"){
      var y = window.scrollY;
      if(key === "once") Forms.redraw(); else show();
      window.scrollTo(0, y); $('[data-iso="' + key + '"][aria-pressed="true"]', root).focus({preventScroll:true}); return;
    }
    $$('[data-iso="' + key + '"]', root).forEach(function(x){ x.setAttribute("aria-pressed", x === b); });
    if(key === "fade") $$("[data-settle]", root).forEach(function(x){ x.classList.toggle("settle", !!IsoLook.now.fade); });
    else if(tab === "forms") Forms.relook();
    else if(key === "flip") isoMount(); else isoShow();
  }
  /* 印 → 立体の高さ。休と免除は、出した時と同じ「済んだ」に入る（ホームの未提出の数え方と同じ） */
  function isoState(c){
    c = c || {};
    if(c.exempt) return {st:0, mark:"免", say:"免除", fixed:true};
    var s = c.state || "";
    return {st:s === "" ? 1 : s === "on" || s === "rest" ? 0 : -1, mark:{on:"o", rest:"休", forgot:"忘", doing:"t"}[s] || "", say:MARK[s].label, fixed:!!Past.year};
  }
  function isoLeft(){
    var el = $("#iso-left", root); if(!el) return;
    var n = D.roster.filter(function(r){ return D.items.some(function(it){ return isoState(D.cells[r.no + ":" + it.slot]).st !== 0; }); }).length;
    el.textContent = n ? "あと" + n + "人" : "全員そろいました";
  }
  function seatPasteHtml(){
    return '<p class="note">席替えで決めた席は、校務盤を開くと自動で入ります。手で入れる時は、ソシオメトリ分析のスプレッドシートで「席」シートを開き、全部を選んで（Ctrl＋A）コピーし、下に貼ってください。一番新しい席を使います。保存するのは番号と机の位置だけです。</p>'
      + '<p class="note">Excel の席の表（前から行・左から列。マスは番号か氏名）も貼れます。</p>'
      + '<textarea id="seat-in" aria-label="席を貼る欄"></textarea>'
      + (seatErr ? '<p class="note" role="alert"><b>' + esc(seatErr) + '</b></p>' : '')
      + '<div class="line"><button class="btn primary" data-t="save-seats">' + icon("save") + 'この席にする</button></div>';
  }
  function saveSeats(){
    var r;
    seatErr = "";
    try{ r = Domain.parseSeats($("#seat-in", root).value, D.roster); }catch(e){ seatErr = errText(e); }
    if(r && !r.seats.length) seatErr = "席を読み取れませんでした。「席」シート全体か、席の表を貼ってください。";
    if(seatErr){ toast(seatErr, true); return; }
    tcall("apiSaveSeats", r.seats, r.log).then(function(s){
      Seats.list = s.seats; Seats.log = s.log || []; if(dayPanelNow() === "view") show(); else isoShow();
      toast(r.seats.length + "人の席を決めました" + (r.unknown.length ? "。名簿に無いので入れなかったマス：" + r.unknown.slice(0, 5).join("・") : ""));
    });
  }
  function isoShow(){
    var w = $("#isowrap", root), form = dayForm();
    isoView = null;
    if(!w){ isoLeft(); return; }
    if(form === "room" && !Seats.list){
      w.innerHTML = '<div class="empty-msg loading">' + icon("sync") + ' 読み込み中<span class="ldots" aria-hidden="true"></span></div>';
      Seats.load().then(function(){ if(tab === "day" && D){ if(dayPanelNow() === "view") show(); else isoShow(); } }, function(err){ if(!trouble(err)) toast(errText(err), true); });
      return;
    }
    var on = form === "room" ? Seats.on(D.date) : null;
    if(on && !Seats.any(D.roster, on.seats)){ w.innerHTML = Past.year ? '<div class="empty-msg">この年度の席は残っていません。「表示」で、ほかの形を選んでください。</div>' : seatPasteHtml(); return; }
    var room = form === "room";
    w.innerHTML = (room ? '<div class="isobar"><div class="isoform" role="group" aria-label="見る向き">' + IsoLook.picks("flip") + '</div>' + seatWhen(on) + '<span>左上から ' + D.items.map(function(it){ return esc(it.name); }).join("・") + '</span></div>' : '') + '<div id="iso"></div>';
    isoMount();
  }
  /* いつの席で並べているか。席替えの記録がある時だけ出す */
  function seatWhen(on){
    function md(d){ return Number(d.slice(5, 7)) + "/" + Number(d.slice(8)); }
    if(!on.from) return D.date < D.today || Past.year ? '<b class="seatwhen">' + (Past.year ? '年度の終わりの席' : '今の席（席替えの記録がありません）') + '</b>' : '';
    return on.early ? '<b class="seatwhen warn">この日の席の記録がないので、' + md(on.from) + 'からの席</b>'
      : '<b class="seatwhen">' + md(on.from) + '〜' + (on.to ? md(on.to) : '') + 'の席</b>';
  }
  /* 立体だけを描く。見る向きの切り替えでは、上の帯と画面の位置を動かさないよう、ここだけを描き直す */
  function isoMount(){
    var model = {roster:D.roster, items:D.items.map(function(it){ return {slot:it.slot, name:it.name, color:D.slots[it.slot - 1].color}; }),
      state:function(no, slot){ return isoState(D.cells[no + ":" + slot]); }};
    isoView = Iso.mount($("#iso", root), dayForm() === "room" ? IsoDay.room(model, Seats.on(D.date).seats, !!IsoLook.now.flip) : IsoDay.list(model), IsoLook[dayForm() === "room" ? "room" : "opt"]({
      tap:function(id){ var s = (D.cells[id] || {}).state || ""; setCell(id, s === "on" || s === "rest" ? "" : "on"); return isoState(D.cells[id]); },
      hold:function(id){ var s = (D.cells[id] || {}).state || ""; setCell(id, {doing:"forgot", forgot:"rest"}[s] || "doing"); return isoState(D.cells[id]); }
    }));
    isoLeft();
  }
  function matCell(no, slot, c){
    if(c.exempt) return '<div class="c ex">免除</div>';
    var s = c.state || "";
    var sub = c.via === "absent" ? "欠席" : c.via === "teacher" ? "先生" : c.at;
    return '<button class="c s-' + (s || "none") + '" data-cell="' + no + ':' + slot + '" aria-label="' + no + '番 ' + MARK[s].label + '"' + (Past.year ? ' disabled' : '') + '>'
         + '<span>' + markGlyph(s) + '</span>' + (s && sub ? '<small>' + esc(sub) + '</small>' : '') + '</button>';
  }
  function saveDay(){
    var items = $$("[data-slot]", root).filter(function(x){ return x.checked; }).map(function(x){
      var s = Number(x.getAttribute("data-slot"));
      return {slot:s, name: $('[data-slotname="' + s + '"]', root).value.trim()};
    });
    var noName = items.filter(function(i){ return !i.name; });
    if(noName.length){ toast("名前の無い品目があります", true); return; }
    tcall("apiSaveDay", D.date, items).then(function(r){ D = r; dropStats(); show(); toast("この日の提出物を決定しました"); });
  }
  function saveAbs(){
    var nos = $$("[data-abs]", root).filter(function(b){ return b.getAttribute("aria-pressed") === "true"; })
      .map(function(b){ return Number(b.getAttribute("data-abs")); });
    tcall("apiSetAbsent", D.date, nos, D.absent).then(function(r){ D = r; dropStats(); show(); toast("欠席を保存しました"); });
  }
  /* 先生のマス直しはすぐには送らない。最後のタップから2秒たつか「保存」で
     まとめて送る（1タップごとに通信・描き直しが走るのを避ける）。
     日・タブを移る前と画面を隠す前にも送る。
     送れなかった印は捨てずに未保存へ戻し、画面にも残して、間をあけて送り直す
     （3・6・12・24・30秒の5回。それでもだめなら「保存」を押すまで待つ。
     アカウントの拒否は送り直しても通らないので、送り直さずに表を読み直す） */
  var seq = 0, tapBusy = false, tapPending = [], tapT = null, SAVE_WAIT = 2000;
  var tapFail = 0, RETRY_WAIT = [3000, 6000, 12000, 24000, 30000];
  function saveStText(){
    if(tapFail && tapPending.length && !tapBusy)
      return "保存できていません " + tapPending.length + " マス（"
        + (tapFail <= RETRY_WAIT.length ? Math.round(RETRY_WAIT[tapFail - 1] / 1000) + "秒後にもう一度送ります" : "「保存」を押すと送ります") + "）";
    return tapPending.length ? "未保存 " + tapPending.length + " マス" : tapBusy ? "保存中<span class=\"ldots\" aria-hidden=\"true\"></span>" : "保存済み"; /* HTML を返す（保存中の点） */
  }
  function saveStUpdate(){
    var el = $("#save-st", root), b = $('[data-t="save-marks"]', root);
    if(el) el.innerHTML = saveStText();
    if(b) b.disabled = !tapPending.length;
  }
  function flushTaps(){
    clearTimeout(tapT); tapT = null;
    if(tapFail > RETRY_WAIT.length) tapFail = RETRY_WAIT.length;   /* 押して送るときは、また自動で送り直せるように */
    if(!tapPending.length || tapBusy) return;
    tapBusy = true; sendTaps(); saveStUpdate();
  }
  /* 押された1マスだけを DOM 差分更新する（画面全体の再構築を避ける） */
  function paintMatCell(k, c){
    if(dayForm() !== "table"){ if(!isoView || !isoView.set(k, isoState(c))) return false; isoLeft(); return true; }
    var btn = root && root.querySelector('.mat [data-cell="' + k + '"]');
    if(!btn) return false;
    var p = k.split(":");
    var s = (c && c.state) || "";
    var sub = c && (c.via === "absent" ? "欠席" : c.via === "teacher" ? "先生" : c.at);
    btn.className = "c s-" + (s || "none");
    btn.setAttribute("aria-label", p[0] + "番 " + MARK[s].label);
    btn.innerHTML = '<span>' + markGlyph(s) + '</span>' + (s && sub ? '<small>' + esc(sub) + '</small>' : '');
    isoLeft();
    return true;
  }
  function diffMatCells(prevCells){
    if(!D || !root) return;
    D.roster.forEach(function(r){
      D.items.forEach(function(it){
        var k = r.no + ":" + it.slot;
        var a = (prevCells && prevCells[k]) || {}, b = D.cells[k] || {};
        if(a.state !== b.state || a.via !== b.via || a.at !== b.at || a.exempt !== b.exempt){
          paintMatCell(k, b);
        }
      });
    });
  }
  function tapCell(k){ setCell(k, Domain.nextState((D.cells[k] || {}).state || "")); }
  function setCell(k, next){
    var p = k.split(":");
    var ev = {id:"t-" + Date.now().toString(36) + "-" + (++seq), date:D.date, no:Number(p[0]), slot:Number(p[1]),
              op: next || "off", at:Date.now(), via:"teacher"};
    D.cells[k] = {state:next, via:"teacher", at:"", exempt:false};
    if(!paintMatCell(k, D.cells[k])) show();
    /* apiMark が直した日の表（day）を返すので、ここでは再取得しない（1往復で済む）。
       通信は1本ずつ直列に流す: 連続タップを並行して投げると、サーバの処理順や
       応答の到着順が逆転して、古い表が新しい表を上書きすることがある。
       タップは溜めてまとめて送る（係側の queue/sync と同じ形） */
    tapPending = tapPending.filter(function(x){ return !sameCell(x, ev); });
    tapPending.push(ev);
    saveStUpdate();
    clearTimeout(tapT); tapT = setTimeout(flushTaps, tapFail ? RETRY_WAIT[Math.min(tapFail, RETRY_WAIT.length) - 1] : SAVE_WAIT);
  }
  function sameCell(a, b){ return a.date === b.date && a.no === b.no && a.slot === b.slot; }
  function sendTaps(){
    var list = tapPending; tapPending = [];
    /* tcall でなく call：送り直しのたびに知らせを出さない（知らせは1回目の失敗と復旧のときだけ） */
    call("apiMark", list, Date.now(), {onlyDay:true}).then(function(r){
      if(tapFail) toast("保存できました");
      tapFail = 0;
      dropStats();
      if(r && r.day){
        if(H1 && r.day.date === H1.date) H1 = r.day;   /* ホームの未提出も新しい表に */
        /* 返ってきた表が見ている日のもののときだけ反映（移動済みなら上書きしない） */
        if(D && D.date === r.day.date){
          var prevCells = D.cells, sameStruct = JSON.stringify(D.items) === JSON.stringify(r.day.items) && D.roster.length === r.day.roster.length;
          D = r.day; keepPending();
          if(tab === "day"){ if(sameStruct) diffMatCells(prevCells); else show(); }
        }
      }else{
        return tcall("apiTeacherDay", D.date).then(function(r2){
          var prevCells = D.cells;
          D = r2; keepPending();
          if(tab === "day") diffMatCells(prevCells);
        });
      }
    }, function(err){
      if(/アカウント/.test(String(err && err.message || err))){   /* 拒否：送り直しても通らない */
        tapFail = 0; tapPending = []; toast(errText(err), true); loadDay(D.date, true); return;
      }
      /* 送れなかった印を未保存に戻す（送っている間に同じマスを押し直していたら、そちらが新しい） */
      tapPending = list.filter(function(x){ return !tapPending.some(function(y){ return sameCell(x, y); }); }).concat(tapPending);
      if(!tapFail) toast("保存できませんでした。印は画面に残して、自動で送り直します", true);
      tapFail++;
      clearTimeout(tapT);
      if(tapFail <= RETRY_WAIT.length) tapT = setTimeout(flushTaps, RETRY_WAIT[tapFail - 1]);
    }).then(sendDone, sendDone);
  }
  /* 送っている間に押した未保存の印を、届いた表の上に載せ直す */
  function keepPending(){
    tapPending.forEach(function(ev){
      if(ev.date === D.date) D.cells[ev.no + ":" + ev.slot] = {state:ev.op === "off" ? "" : ev.op, via:"teacher", at:"", exempt:false};
    });
  }
  function sendDone(){
    tapBusy = false;
    /* 日を移るなどで送りそびれた分。送り直しを使い切ったあとは「保存」を待つ（すぐ送ると止まらなくなる） */
    if(tapPending.length && !tapT && tapFail <= RETRY_WAIT.length) flushTaps();
    saveStUpdate();
  }

  /* ────────── 分析 ────────── */
  function pct(x){ return x == null ? "―" : Math.round(x * 100) + "%"; }
  /* 平均・中央値は Domain.mean / Domain.median（集計の算出と同じ実装） */
  /* 分析の表は、いま学級にいる児童だけ。転出した児童は「児童ごと」の画面で見る */
  function here(S){ return S.students.filter(function(s){ return !s.left; }); }
  function statsRowsHtml(){
    var list = here(ST);
    if(sortBy === "rate") list.sort(function(a, b){ return (a.rate == null ? 2 : a.rate) - (b.rate == null ? 2 : b.rate) || a.no - b.no; });
    if(sortBy === "late") list.sort(function(a, b){ return (b.avgMin || 0) - (a.avgMin || 0) || a.no - b.no; });
    if(sortBy === "forgot") list.sort(function(a, b){ return b.forgot - a.forgot || a.no - b.no; });
    return list.map(function(s){
      var bar = s.rate == null ? "―" : '<span class="bar' + tint(ST.colors[ST.item]) + '"><i style="width:' + Math.round(s.rate * 100) + '%"></i>'
        + '<b style="left:' + Math.round(ST.rateMin * 100) + '%"></b></span>' + pct(s.rate);
      var per = ST.itemNames.filter(function(n){ return s.perItem[n]; }).map(function(n){
        return itemTag(n, ST.colors[n], ' ' + s.perItem[n].sub + '/' + s.perItem[n].req);
      }).join("");
      return '<tr' + (s.flag ? ' class="flag"' : '') + '><td class="num">' + s.no + '</td><td>'
        + (s.flag ? '<span class="mk flag">' + icon("flag") + '</span> ' : '')
        + '<button class="linklike" data-t="open-student" data-no="' + s.no + '" title="この児童の詳細を開く">' + esc(s.name) + '</button></td>'
        + '<td>' + bar + '</td><td class="num">' + s.submitted + '/' + s.required + '</td>'
        + '<td class="num">' + s.rest + '</td><td class="num">' + s.forgot + (s.forgot ? '/' + s.required : '') + '</td><td class="num">' + s.doing + '</td>'
        + '<td class="num">' + (s.avg || "―") + '</td><td class="num">' + (s.med || "―") + '</td>'
        + '<td class="num">' + (s.streak ? s.streak + "日" : "0") + '</td><td>' + per + '</td></tr>';
    }).join("");
  }
  function statsHtml(){
    var kids = here(ST), flagged = kids.filter(function(s){ return s.flag; });
    var choices = ST.availableItems.slice();
    if(ST.item && choices.indexOf(ST.item) < 0) choices.push(ST.item);
    var h = '<div class="sec"><h2>' + icon("calendar") + '品目と期間</h2><div class="line">'
      + '<label class="field">分析する品目<select id="st-item">'
      + choices.map(function(name){ return '<option value="' + esc(name) + '"' + (name === ST.item ? ' selected' : '') + '>' + esc(name) + '</option>'; }).join("")
      + '<option value=""' + (!ST.item ? ' selected' : '') + '>全品目（合算）</option></select></label>'
      + '<label class="field">開始<input type="date" id="st-from" value="' + esc(ST.from) + '"></label>'
      + '<label class="field">終了<input type="date" id="st-to" value="' + esc(ST.to) + '"></label>'
      + '<button class="btn primary" data-t="stats-run">' + icon("chart") + '集計する</button></div>'
      + '<p class="note">集計対象：' + esc(ST.item || '全品目（合算）') + ' ／ 集計日数：' + ST.dates.length + '日。○と休を「提出」、忘・△・空白を「未提出」として数えます。免除・欠席・転入前・転出後は分母から除きます。選んだ品目がない日は連続未提出の日数に含めません。'
      + '平均・中央値は、係がタップした○の時刻のみから算出します。</p></div>';

    /* みんなのまとめ：絶対値（数えた回数）と代表値（平均・中央値）を並べる */
    var rates = kids.filter(function(s){ return s.rate != null; }).map(function(s){ return s.rate; });
    var avgs = kids.map(function(s){ return s.avgMin; }).filter(function(v){ return v != null; });
    var meds = kids.map(function(s){ return s.medMin; }).filter(function(v){ return v != null; });
    var tot = {req:0, sub:0, rest:0, forgot:0, doing:0};
    kids.forEach(function(s){ tot.req += s.required; tot.sub += s.submitted;
      tot.rest += s.rest; tot.forgot += s.forgot; tot.doing += s.doing; });
    var topForgot = kids.reduce(function(m, s){ return s.forgot > (m ? m.forgot : -1) ? s : m; }, null);
    h += '<div class="sec"><h2>' + icon("chart") + (ST.item ? itemTag(ST.item, ST.colors[ST.item]) : '全品目（合算）') + 'のまとめ</h2><div class="line" style="flex-wrap:wrap">'
      + '<span class="pick" style="cursor:default"><b>提出率</b>　平均 ' + pct(Domain.mean(rates)) + '　中央値 ' + pct(Domain.median(rates)) + '</span>'
      + '<span class="pick" style="cursor:default"><b>提出時刻</b>　平均 ' + (Domain.mean(avgs) == null ? "―" : Domain.hhmm(Domain.mean(avgs)))
      + '　中央値 ' + (Domain.median(meds) == null ? "―" : Domain.hhmm(Domain.median(meds))) + '</span>'
      + '<span class="pick" style="cursor:default"><b>忘れた回数</b>　合計 ' + tot.forgot + '　1人平均 '
      + (kids.length ? (tot.forgot / kids.length).toFixed(1) : "0")
      + (topForgot && topForgot.forgot ? '　最大 ' + topForgot.forgot + '（' + topForgot.no + '番）' : '') + '</span>'
      + '<span class="pick" style="cursor:default"><b>内訳</b>　提出 ' + tot.sub + ' / ' + tot.req + '　休 ' + tot.rest
      + '　忘 ' + tot.forgot + '　△ ' + tot.doing + '</span></div></div>';

    h += '<div class="sec"><h2>' + icon("flag") + '気になる児童（提出率 ' + Math.round(ST.rateMin * 100) + '% 未満、または ' + ST.streakMin + '日以上連続して未提出）</h2>'
      + (flagged.length ? '<div class="chips">' + flagged.map(function(s){
          var why = [];
          if(s.lowRate) why.push("提出率 " + pct(s.rate));
          if(s.longStreak) why.push(s.streak + "日連続");
          return '<span class="pick" style="background:var(--warn)">' + icon("flag") + s.no + ' ' + esc(s.name) + '（' + why.join("・") + '）</span>';
        }).join("") + '</div>' : '<div class="empty-msg">' + icon("check") + ' 該当者なし</div>')
      + '</div>';

    if(!ST.dates.length){
      return h + '<div class="empty-msg">この期間に集計対象の日がありません。</div>';
    }
    h += '<div class="sec"><h2>' + icon("users") + '児童ごと</h2>'
      + '<div class="line"><label class="field">並べ替え<select id="st-sort">'
      + [["no", "番号順"], ["rate", "提出率が低い順"], ["late", "平均時刻が遅い順"], ["forgot", "忘れた回数が多い順"]].map(function(o){
          return '<option value="' + o[0] + '"' + (sortBy === o[0] ? " selected" : "") + '>' + o[1] + '</option>';
        }).join("") + '</select></label></div>'
      + '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th class="num">番号</th><th>氏名</th><th>提出率</th>'
      + '<th class="num">提出/出す数</th><th class="num">休</th><th class="num">忘</th><th class="num">△</th>'
      + '<th class="num">平均時刻</th><th class="num">中央値</th><th class="num">連続未提出</th><th>品目ごと</th></tr></thead><tbody id="st-tbody">'
      + statsRowsHtml() + '</tbody>'
      /* 合計行：絶対値の合計と、全体の提出率 */
      + '<tfoot><tr style="font-weight:700;border-top:2px solid var(--ink)"><td class="num">計</td><td>全員</td>'
      + '<td>' + (tot.req ? pct(tot.sub / tot.req) : "―") + '</td><td class="num">' + tot.sub + '/' + tot.req + '</td>'
      + '<td class="num">' + tot.rest + '</td><td class="num">' + tot.forgot + '</td><td class="num">' + tot.doing + '</td>'
      + '<td class="num">―</td><td class="num">―</td><td class="num">―</td><td>'
      + ST.itemNames.map(function(n){
          var sub = 0, req = 0;
          kids.forEach(function(s){ if(s.perItem[n]){ sub += s.perItem[n].sub; req += s.perItem[n].req; } });
          return itemTag(n, ST.colors[n], ' ' + sub + '/' + req);
        }).join("") + '</td></tr></tfoot></table></div></div>';
    return h;
  }

  /* ────────── 児童（1人ずつの詳細・クラスとの比較・印刷） ──────────
     一画面に収める：上の行で児童と期間を選び、下のカードに全部を出す。
     印刷は #hs-print に「1人1ページ」の紙を組んでから window.print()。
     全員分は児童ごとに同じカードが並ぶ */
  function f1(x){ return x == null ? "―" : Number(x).toFixed(1); }
  function rankTxt(rank, n){ return rank == null ? "―" : rank + " / " + n; }
  function sdRangeLabel(){
    if(!SD.from && !SD.to) return "（期間の指定なし）";
    return SD.from + " 〜 " + SD.to;
  }
  /* 1人分のカード。画面にも印刷用ページにも同じものを出す */
  /* 比較を1行で：本人の値（大きく）＋クラス平均＋順位 */
  function sdChip(label, me, cl, rank){
    return '<span class="sd-cmpItem"><span class="sd-l">' + esc(label) + '</span>'
      + '<b class="sd-v">' + me + '</b>'
      + '<span class="sd-s">' + cl + '</span>'
      + '<span class="sd-r">' + icon("flag") + rank + '</span></span>';
  }
  function sdCardHtml(s){
    var C = SD.classAgg || {};
    var cmp = '<div class="sd-cmp">'
      + sdChip("提出率", pct(s.rate), pct(C.rateMean), rankTxt(s.rank, C.rankN))
      + sdChip("忘れた回数", s.forgot + "回", f1(C.forgotMean) + "回", rankTxt(s.rankForgot, C.rankN))
      + sdChip("平均の時刻", s.avg || "―", C.timeMean == null ? "―" : Domain.hhmm(C.timeMean), rankTxt(s.rankTime, C.timeN))
      + '</div>';
    var rows = SD.itemNames.map(function(nm){
      var pi = s.perItem[nm], ic = (SD.itemClass || {})[nm] || {};
      if(!pi) return '<tr><td>' + itemTag(nm, SD.colors[nm]) + '</td><td colspan="8" class="sd-none">対象なし</td></tr>';
      return '<tr><td>' + itemTag(nm, SD.colors[nm]) + '</td><td class="num">' + pi.sub + ' / ' + pi.req + '</td>'
        + '<td class="num">' + pi.rest + '</td><td class="num">' + pi.forgot + '</td><td class="num">' + pi.doing + '</td>'
        + '<td class="num">' + pct(pi.rate) + '</td><td class="num">' + (pi.avg || "―") + '</td>'
        + '<td class="num">' + pct(ic.rateMean) + '</td><td class="num">' + rankTxt(pi.rank, ic.n) + '</td></tr>';
    }).join("");
    var total = '<tr class="sd-total"><td>合計</td><td class="num">' + s.submitted + ' / ' + s.required + '</td>'
      + '<td class="num">' + s.rest + '</td><td class="num">' + s.forgot + '</td><td class="num">' + s.doing + '</td>'
      + '<td class="num">' + pct(s.rate) + '</td><td class="num">' + (s.avg || "―") + '</td>'
      + '<td class="num">' + pct(C.rateMean) + '</td><td class="num">' + rankTxt(s.rank, C.rankN) + '</td></tr>';
    return '<div class="sd-card">'
      + '<div class="sd-head"><b class="sd-name">' + s.no + '番 ' + esc(s.name) + (s.left ? '（転出）' : '') + '</b>'
      + (s.flag ? '<span class="mk flag">' + icon("flag") + '印</span>' : '')
      + '<span class="sd-meta">' + esc(sdRangeLabel()) + '・集計 ' + SD.dates.length + '日</span>'
      + (s.streak ? '<span class="sd-meta">連続未提出 ' + s.streak + '日</span>' : '')
      + '</div>' + cmp
      + '<table class="tbl sdtbl"><thead><tr><th>品目</th><th class="num">提出/出す数</th><th class="num">休</th>'
      + '<th class="num">忘</th><th class="num">△</th><th class="num">提出率</th><th class="num">平均時刻</th>'
      + '<th class="num">クラス平均</th><th class="num">クラス内順位</th></tr></thead>'
      + '<tbody>' + rows + '</tbody><tfoot>' + total + '</tfoot></table></div>';
  }
  function studentHtml(){
    if(!SD.students.length)
      return '<div class="sec"><h2>' + icon("user") + '児童の詳細</h2>'
        + '<div class="empty-msg">名簿がまだありません。「名簿と品目」で登録してください。</div></div>';
    var s = SD.students.filter(function(x){ return x.no === sdNo; })[0] || SD.students[0];
    sdNo = s.no;
    var idx = SD.students.indexOf(s);
    var opts = SD.students.map(function(x){
      return '<option value="' + x.no + '"' + (x.no === s.no ? ' selected' : '') + '>' + x.no + ' ' + esc(x.name) + (x.left ? '（転出）' : '') + '</option>';
    }).join("");
    return '<div class="sec sd-sec"><div class="line sd-ctl"><h2 class="sd-h">' + icon("user") + '児童の詳細</h2>'
      + '<button class="btn" data-t="sd-prev"' + (idx <= 0 ? ' disabled' : '') + '>' + icon("left") + '前</button>'
      + '<label class="field">児童<select id="sd-no" class="sd-sel">' + opts + '</select></label>'
      + '<button class="btn" data-t="sd-next"' + (idx >= SD.students.length - 1 ? ' disabled' : '') + '>次' + icon("right") + '</button>'
      + '<label class="field">期間<input type="date" id="sd-from" value="' + esc(SD.from) + '"></label>'
      + '<label class="field">〜<input type="date" id="sd-to" value="' + esc(SD.to) + '"></label>'
      + '<button class="btn" data-t="sd-run">' + icon("sync") + '集計しなおす</button>'
      + '<div class="grow"></div>'
      + '<button class="btn" data-t="sd-print">' + icon("print") + 'この児童を印刷</button>'
      + '<button class="btn primary" data-t="sd-print-all">' + icon("print") + '全員分を印刷（' + here(SD).length + '枚）</button>'
      + (SD.dates.length
         ? '<span class="sd-note">提出は ○と休。免除・欠席・転入前・転出後の日は分母に入れません。順位は提出率の高い順（忘・時刻はそれぞれ少ない順・早い順）。</span>'
         : '')
      + '</div>'
      + (SD.dates.length ? '<div class="sec sd-sec" id="sd-card-wrap">' + sdCardHtml(s) + '</div>'
         : '<div class="sec"><div class="empty-msg">この期間に集計対象の日がありません。</div></div>');
  }
  function updateStudentCard(){
    var s = SD && SD.students.filter(function(x){ return x.no === sdNo; })[0];
    var wrap = $("#sd-card-wrap", root);
    if(!s || !wrap) return show();
    var idx = SD.students.indexOf(s);
    wrap.innerHTML = sdCardHtml(s);
    var sel = $("#sd-no", root); if(sel) sel.value = String(s.no);
    var pv = $('[data-t="sd-prev"]', root); if(pv) pv.disabled = idx <= 0;
    var nx = $('[data-t="sd-next"]', root); if(nx) nx.disabled = idx >= SD.students.length - 1;
  }
  /* 印刷。#hs-print に「1人1ページ」を組み、window.print() で出す */
  function printStudents(list){
    var old = document.getElementById("hs-print");
    if(old) old.remove();
    var d = document.createElement("div");
    d.id = "hs-print";
    d.innerHTML = list.map(function(x){
      return '<div class="pp"><div class="pp-title">宿題チェック — 児童の提出状況</div>'
        + sdCardHtml(x)
        + '<div class="pp-note">提出は ○と休、免除・欠席・転入前・転出後の日は分母に入れません。'
        + '順位は提出率の高い順（忘・時刻はそれぞれ少ない順・早い順）です。</div></div>';
    }).join("");
    document.body.appendChild(d);
    window.print();
  }
  function openStudent(no){
    tab = "student"; sdNo = Number(no) || null;
    if(!SD) return loadStudents(ST ? ST.from : "", ST ? ST.to : "");
    show();
  }

  /* ────────── 免除 ────────── */
  function namedSlots(){ return SU.slots.filter(function(s){ return s.name; }); }
  function exemptRow(x, i){
    var rs = SU.roster.map(function(r){
      return '<option value="' + r.no + '"' + (x.no === r.no ? " selected" : "") + '>' + r.no + ' ' + esc(r.name) + '</option>';
    }).join("");
    var ss = '<option value="0">すべての品目</option>' + namedSlots().map(function(s){
      return '<option value="' + s.slot + '"' + (x.slot === s.slot ? " selected" : "") + '>' + esc(s.name) + '</option>';
    }).join("");
    return '<tr data-ex="' + i + '"><td><select data-f="no">' + rs + '</select></td><td><select data-f="slot">' + ss + '</select></td>'
      + '<td><input type="date" data-f="from" value="' + esc(x.from) + '"></td><td><input type="date" data-f="to" value="' + esc(x.to) + '"></td>'
      + '<td><input type="text" data-f="memo" maxlength="100" value="' + esc(x.memo) + '" style="width:16em"></td>'
      + '<td><button class="btn small" data-t="ex-del" data-i="' + i + '">' + icon("trash") + '削除</button></td></tr>';
  }
  function exemptHtml(){
    if(!SU.roster.length) return '<div class="empty-msg">名簿がまだありません。「名簿と品目」で登録してください。</div>';
    return '<div class="sec"><h2>' + icon("shield") + '免除</h2>'
      + '<p class="note">免除のマスは集計に入りません。係の画面では○と同じ見た目になり、押しても変わりません。メモは先生の画面にだけ表示されます。'
      + '日付を空欄にすると「ずっと」になります。</p>'
      + '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>児童</th><th>品目</th><th>開始</th><th>終了</th><th>メモ（先生のみ）</th><th></th></tr></thead><tbody>'
      + (SU.exemptions.length ? SU.exemptions.map(exemptRow).join("") : '<tr><td colspan="6">まだありません</td></tr>')
      + '</tbody></table></div><div class="line">'
      + '<button class="btn" data-t="ex-add">' + icon("plus") + '1行追加</button>'
      + '<button class="btn primary" data-t="ex-save">' + icon("save") + '免除を保存</button></div></div>';
  }
  function readExempt(){
    return $$("[data-ex]", root).map(function(tr){
      function f(k){ return $('[data-f="' + k + '"]', tr).value; }
      return {no:Number(f("no")), slot:Number(f("slot")), from:f("from"), to:f("to"), memo:f("memo")};
    });
  }

  /* ────────── 名簿と品目 ────────── */
  /* 転入・転出。年に数回の操作なので畳んでおき、開いた状態は描き直しても保つ */
  var mvOpen = false;
  function gone(r){ return !!(r.out && r.out < SU.today); }   /* 転出ずみ（最後に登校する日を過ぎた） */
  function mvDate(d){ return Number(d.slice(5, 7)) + "/" + Number(d.slice(8)); }
  function mvCell(r){
    function one(k, text){
      return '<span class="mv">' + text + '<button class="btn small" data-t="mv-del" data-k="' + k + '" data-no="' + r.no + '" aria-label="' + esc(r.name) + 'の' + (k === "in" ? "転入" : "転出") + 'を取り消す">取り消す</button></span>';
    }
    return (r.in ? one("in", mvDate(r.in) + ' 転入') : '') + (r.out ? one("out", mvDate(r.out) + (gone(r) ? ' 転出' : ' まで登校（転出）')) : '');
  }
  function moveHtml(){
    var lo = Domain.yearStart(SU.today), hi = Domain.addDays((Number(lo.slice(0, 4)) + 1) + "-04-01", -1);
    var lim = ' min="' + lo + '" max="' + hi + '"';
    var next = SU.roster.reduce(function(m, r){ return Math.max(m, r.no); }, 0) + 1;
    return '<details class="mvbox"' + (mvOpen ? ' open' : '') + '><summary>転入・転出を登録する</summary>'
      + '<h3>転出</h3><div class="line"><label class="field">児童<select id="mv-no"><option value="">選ぶ</option>'
      + SU.roster.filter(function(r){ return !r.out; }).map(function(r){ return '<option value="' + r.no + '">' + r.no + ' ' + esc(r.name) + '</option>'; }).join("") + '</select></label>'
      + '<label class="field">最後に登校する日<input type="date" id="mv-out"' + lim + '></label>'
      + '<button class="btn primary" data-t="mv-out">' + icon("save") + '転出を登録</button></div>'
      + '<p class="note">翌日から、係の画面・今日の表・未提出・順位に出なくなります。それまでの記録は残り、「児童ごと」の画面で見られます。</p>'
      + '<h3>転入</h3><div class="line"><label class="field">番号<input type="number" id="mv-new" min="1" max="99" value="' + next + '" style="width:5em"></label>'
      + '<label class="field">氏名（姓と名の間を空ける）<input type="text" id="mv-name" maxlength="40" autocomplete="off" style="width:12em"></label>'
      + '<label class="field">アドレスの8桁（空欄可）<input type="text" id="mv-mail" inputmode="numeric" autocomplete="off" style="width:12em"></label>'
      + '<label class="field">最初に登校した日<input type="date" id="mv-in"' + lim + ' value="' + SU.today + '"></label>'
      + '<button class="btn primary" data-t="mv-add">' + icon("save") + '転入を登録</button></div>'
      + '<p class="note">「名簿」シートの最後に1行足します。この日より前は、出すべき数に入りません。転出した児童の番号は、記録が混ざるため今年度は使えません。</p></details>';
  }
  /* 年度替わり。校務盤を使わずに、このアプリだけで行う時の欄。貼る → 内容を確かめる → 替える */
  var ytOpen = false, YT = null;   /* YT = {text, grade, cls, say, stop, sig} */
  function turnHtml(){
    var y = YT || {}, near = !y.sig;
    return '<details class="mvbox" id="ytbox"' + (ytOpen ? ' open' : '') + '><summary>新しい年度の名簿に替える</summary>'
      + '<p class="note">前の年度の名簿・座席などの控えを作ってから、新しい学級の名簿に入れ替えます。前の年度は、上の年度の欄で見られます。校務盤で名簿を配る時は、校務盤が同じことをするので要りません。</p>'
      + '<label class="field">自分の組の名簿（番号・氏名・アドレスの列を、表からコピーして貼る。アドレスは無くてもよい）<textarea id="yt-text" rows="6" autocomplete="off" spellcheck="false">' + esc(y.text || "") + '</textarea></label>'
      + '<div class="line"><label class="field">学年<input type="number" id="yt-grade" min="1" max="6" value="' + esc(y.grade || "") + '" style="width:5em"></label>'
      + '<label class="field">組<input type="number" id="yt-cls" min="1" max="20" value="' + esc(y.cls || "") + '" style="width:5em"></label>'
      + '<button class="btn' + (near ? ' primary' : '') + '" data-t="yt-see">内容を確かめる</button></div>'
      + '<div id="yt-out" role="status">' + (y.stop ? '<p class="note">' + icon("alert") + ' ' + esc(y.stop) + '</p>' : '')
      + (y.sig ? '<h3>次のことをします</h3><ul>' + y.say.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join("") + '</ul><div class="line"><button class="btn primary" data-t="yt-go">' + icon("save") + 'この内容で替える</button></div>' : '')
      + '</div></details>';
  }
  function turnForm(){ return {text:$("#yt-text").value, grade:$("#yt-grade").value, cls:$("#yt-cls").value}; }
  function rosterHtml(){
    var list = SU.roster, now = list.filter(function(r){ return Domain.enrolled(r, SU.today); });
    var h = '<div class="sec"><h2>' + icon("users") + '名簿（' + now.length + '人）</h2>' + moveHtml() + turnHtml()
      + '<p class="note">転入・転出のほかは、スプレッドシートの「名簿」シートを直接編集します。転出した児童の行は消さないでください（過去の記録から氏名が消えます）。'
      + '列の並びは「メールアドレス・学年・組・番号・氏名」（算数タイムアタックと同じ）です。'
      + (SU.sheetUrl ? '<a href="' + esc(SU.sheetUrl) + '" target="_blank" rel="noopener">スプレッドシートを開く</a>' : '') + '</p>'
      + '<p class="note">係の画面では番号順に3列で並び、1列の人数は児童数に応じて自動で増えます（36人まで表示できます）。</p>'
      + '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th class="num">番号</th><th>氏名</th><th>メールアドレス</th><th>転入・転出</th></tr></thead><tbody>'
      + (list.length ? list.map(function(r){
          return '<tr><td class="num">' + r.no + '</td><td>' + esc(r.name) + '</td>'
            + '<td>' + (r.email ? esc(r.email) : '<span style="color:var(--warn)">（なし）</span>') + '</td><td>' + mvCell(r) + '</td></tr>';
        }).join("") : '<tr><td colspan="4">まだありません。「名簿」シートに貼り付けてください</td></tr>')
      + '</tbody></table></div></div>';

    /* 品目の枠は全部で9つ。既定は5枠まで表示し、名前の無い6〜9は畳む */
    var slHead = '<tr><th class="num">枠</th><th>名前</th><th>アイコン</th><th>列の色</th><th>いつも出す</th></tr>';
    var slRow = function(s){
      return '<tr data-sl="' + s.slot + '"><td class="num slno' + tint(s.color) + '">' + s.slot + '</td>'
        + '<td><input type="text" maxlength="20" data-f="name" value="' + esc(s.name) + '" placeholder="（未使用）"></td>'
        + '<td><div class="chips">' + SU.icons.map(function(ic){
            return '<button class="pick" data-icon="' + ic + '" aria-pressed="' + (s.icon === ic) + '" aria-label="' + esc(ICON_LABEL[ic] || ic) + '">' + icon(ic) + '</button>';
          }).join("") + '</div></td>'
        + '<td><div class="chips">' + ["", "blue", "red", "green"].map(function(c){
            return '<button class="pick' + (c ? " t-" + c : "") + '" data-color="' + c + '" aria-pressed="' + ((s.color || "") === c) + '">' + (c ? esc(COLOR_LABEL[c]) : "なし") + '</button>';
          }).join("") + '</div></td>'
        + '<td><input type="checkbox" data-f="daily" style="width:32px;height:32px"' + (s.daily ? " checked" : "") + '></td></tr>';
    };
    var slVis = SU.slots.filter(function(s){ return s.slot <= 5 || s.name; });
    var slHid = SU.slots.filter(function(s){ return s.slot > 5 && !s.name; });
    h += '<div class="sec"><h2>' + icon("paper") + '品目の枠と色</h2>'
      + '<p class="note">「いつも出す」にした品目が毎日の既定の品目になります。その日だけ変えるときは「今日の表」で。'
      + '「列の色」は、係の画面の列と、先生の画面（宿題の欄・表・未提出の一覧・記録の整理の棒・分析・児童）で、その品目の色になります。</p>'
      + '<div style="overflow-x:auto"><table class="tbl slottbl"><thead>' + slHead + '</thead><tbody>'
      + slVis.map(slRow).join("")
      + (slHid.length ? '<tr class="slotmore-r"><td colspan="5"><button type="button" class="slotmore" data-t="slots-more" aria-label="さらに枠を増やす">' + icon("plus") + '</button></td></tr>'
        + slHid.map(function(s){ return slRow(s).replace('<tr ', '<tr class="xmore" '); }).join("") : "")
      + '</tbody></table></div>'
      + '<div class="line"><button class="btn primary" data-t="sl-save">' + icon("save") + '品目を保存</button></div></div>';

    /* 係の指定は名簿の名前を押して選ぶ。メアドが名簿に無い児童は選べない
       （係は自分のアドレスで開くので、アドレスが無いと開けない）。
       係シートにあって名簿に無いアドレスは、保存すると消えるので先に見せる */
    var hp = SU.helpers || [], hpMail = {}, stray = [];
    hp.forEach(function(x){ hpMail[x.email] = x; });
    var hpc = list.map(function(r){
      var x = r.email && hpMail[r.email];
      if(x) x._hit = true;
      return r;
    });
    hp.forEach(function(x){ if(!x._hit) stray.push(x); });
    hpc = hpc.filter(function(r){ return !gone(r); });
    h += '<div class="sec"><h2>' + icon("hand") + '係の画面を開ける児童（' + hpc.filter(function(r){ return r.email && hpMail[r.email]; }).length + '人）</h2>'
      + '<p class="note">選んだ児童は、自分のアドレスでこのアプリを開くと係の画面（今日の入力）だけが見えます。'
      + '期限は学期末（3月・8月・12月）で自動的に切れます。すでに係の児童は今の期限のままです。</p>'
      + (stray.length ? '<p class="note">' + icon("alert") + ' 名簿に無い登録（保存すると消えます）：'
          + stray.map(function(x){ return esc(x.email); }).join("、") + '</p>' : "")
      + '<div class="chips">'
      + hpc.map(function(r){
          var on = !!(r.email && hpMail[r.email] && hpMail[r.email].active);
          return '<button class="pick" data-hpc="' + r.no + '" aria-pressed="' + on + '"'
            + (r.email ? '' : ' disabled') + '>' + r.no + ' ' + esc(r.name) + '</button>';
        }).join("") + '</div>'
      + '<div class="line"><label class="field">新しく選ぶ児童の期限（空欄＝学期末）<input type="date" id="hp-until"></label></div>'
      + '<div class="line"><button class="btn primary" data-t="hp-save">' + icon("save") + '係を保存</button></div></div>';
    return h;
  }

  /* ────────── 設定 ────────── */
  function hm5(min){ return ("0" + Domain.hhmm(min)).slice(-5); }
  function settingsHtml(){
    var s = SU.settings;
    var h = '<div class="sec"><h2>' + icon("paper") + '画面のデザイン</h2>'
      + '<div class="field" role="group" aria-label="先生の画面のデザイン">先生の画面（この端末だけ）' + bgPickHtml() + '</div>'
      + '<div class="field" role="group" aria-label="係の画面のデザイン">係の画面（係の端末すべて。開いている端末は15秒ほどで変わります）' + helperLookHtml(s.helperLook) + '</div></div>';
    h += '<div class="sec"><h2>' + icon("chart") + '分析の目安</h2><div class="line">'
      + '<label class="field">提出率（%）がこれより低い児童に印<input type="number" id="se-rate" min="1" max="100" value="' + s.ratePct + '" style="width:7em"></label>'
      + '<label class="field">連続未提出がこの日数以上で印<input type="number" id="se-streak" min="1" max="30" value="' + s.streakMin + '" style="width:7em"></label>'
      + '<label class="field">集計の開始日<input type="date" id="se-from" value="' + esc(s.from) + '"></label></div></div>';
    var o = s.open;
    h += '<div class="sec"><h2>' + icon("calendar") + '係の画面が開く時刻</h2>'
      + '<p class="note">この時間の外と、休みの日は、係の端末に名簿を送りません。登校日と長い休みは、校務盤の「時間割」で決めます。'
      + '「休み」が付いている係の端末も、その日は閉じます。先生はいつでも開けます。</p>'
      + '<div class="line"><label class="field">開ける時刻<input type="time" id="so-from" value="' + hm5(o.from) + '"></label>'
      + '<label class="field">閉じる時刻<input type="time" id="so-to" value="' + hm5(o.to) + '"></label></div>'
      + '<p class="note">いまの長い休み：' + (o.breaks.filter(function(b){ return b[1] && b[2]; }).map(function(b){ return esc(b[0] + " " + b[1] + "〜" + b[2]); }).join("・") || "なし") + '</p>'
      + '<div class="line"><button class="btn primary" data-t="se-save">' + icon("save") + '設定を保存</button></div></div>';
    h += '<div class="sec"><h2>' + icon("shield") + '係の画面に氏名を出すネットワーク</h2>'
      + '<div class="line"><label class="field">校内の IP<input id="se-net" value="' + esc(s.netIps || "") + '" placeholder="例 203.0.113.5, 203.0.113.0/24" style="width:22em"></label></div>'
      + '<p class="note">' + (s.netIps ? '係の画面は番号だけが基本で、この IP の端末にだけ氏名が出ます。' : '<b>未登録なので、係の画面は番号だけです。</b>校内の IP を登録すると、その端末にだけ氏名が出ます。')
      + '校内 Wi-Fi の端末で係の画面を開くと、下に IP が出ます。手で入れるときはカンマ区切り、範囲は /24 の形です</p>'
      + '<div id="net-seen">' + netSeenHtml(s.netIps || "") + '</div></div>';
    h += '<div class="sec"><h2>' + icon("users") + '係の画面の氏名</h2><div class="chips">'
      + '<button class="pick" data-names="1" aria-pressed="' + s.showNames + '">校内で表示する</button>'
      + '<button class="pick" data-names="0" aria-pressed="' + !s.showNames + '">表示しない（番号のみ）</button></div>'
      + '<div class="line"><button class="btn primary" data-t="se-save">' + icon("save") + '設定を保存</button></div></div>';
    h += '<div class="sec"><h2>' + icon("clock") + '操作記録（新しい順）</h2>'
      + (logs ? (logs.length ? '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>時刻</th><th>操作</th><th>アカウント</th></tr></thead><tbody>'
          + logs.map(function(l){ return '<tr><td>' + esc(l.at) + '</td><td>' + esc(l.kind) + (l.detail ? " " + esc(l.detail) : "") + '</td><td>' + esc(l.who) + '</td></tr>'; }).join("")
          + '</tbody></table></div>' : '<div class="empty-msg">まだありません</div>')
        : '<div class="line"><button class="btn" data-t="logs">' + icon("clock") + '表示する</button></div>')
      + '</div>';
    return h;
  }

  /* ────────── 操作 ────────── */
  function onClick(e){
    if(!active || !root.contains(e.target)) return;
    var tb = e.target.closest("[data-tab], [data-group]");
    if(tb){
      flushTaps(); Forms.flush();
      var gp = tb.getAttribute("data-group");
      tab = gp ? lastTab[gp] || groups().filter(function(x){ return x[0] === gp; })[0][3][0][0] : tb.getAttribute("data-tab");
      if(tb.hasAttribute("data-sview")) statsView = tb.getAttribute("data-sview");
      logs = null; show(); if(tab === "settings" && SU) netSeenRefresh();
      return;
    }
    var rc = e.target.closest("[data-range]");
    if(rc){ e.preventDefault(); return Ranges.open(rc.getAttribute("data-range"), tcall, function(){ D = null; loadHome(); }); }
    var pk = e.target.closest("[data-abs]");
    if(pk){
      var on = pk.getAttribute("aria-pressed") !== "true";
      pk.setAttribute("aria-pressed", on);
      pk.innerHTML = (on ? icon("bed") : "") + pk.textContent;
      return;
    }
    var hc = e.target.closest("[data-hpc]");   /* 係の指定：名簿の名前チップ */
    if(hc){ if(!hc.disabled) hc.setAttribute("aria-pressed", hc.getAttribute("aria-pressed") !== "true"); return; }
    var ic = e.target.closest("[data-icon]");
    if(ic){
      $$("[data-icon]", ic.closest("td")).forEach(function(b){ b.setAttribute("aria-pressed", b === ic); });
      return;
    }
    var co = e.target.closest("[data-color]");
    if(co){
      $$("[data-color]", co.closest("td")).forEach(function(b){ b.setAttribute("aria-pressed", b === co); });
      $(".slno", co.closest("tr")).className = "num slno" + tint(co.getAttribute("data-color"));
      return;
    }
    var nm = e.target.closest("[data-names]");
    if(nm){ $$("[data-names]", root).forEach(function(b){ b.setAttribute("aria-pressed", b === nm); }); return; }
    var hl = e.target.closest("[data-hlook]");
    if(hl){
      if(hl.getAttribute("aria-pressed") === "true") return;
      var press = function(v){ $$("[data-hlook]", root).forEach(function(x){ x.setAttribute("aria-pressed", x.getAttribute("data-hlook") === v); }); };
      var was = SU.settings.helperLook, want = hl.getAttribute("data-hlook");
      press(want);
      /* 画面は建て直さない（下の欄に書きかけがあっても消さない） */
      tcall("apiSaveHelperLook", want).then(function(r){
        SU.settings.helperLook = r.helperLook; Look.remember(r.helperLook === "neumo"); press(r.helperLook); toast("係の画面を「" + (r.helperLook === "neumo" ? "ニューモ" : "いつもの") + "」にしました");
      }, function(){ press(was); });
      return;
    }
    var bg = e.target.closest("[data-bgv]");
    if(bg){
      bgTheme = bg.getAttribute("data-bgv");
      try{ localStorage.setItem("hs-bg", bgTheme); }catch(ignored){}
      var tw = $(".teacher", root);
      if(tw){
        tw.setAttribute("data-bg", bgTheme);
        Look.set(bgTheme === "neumo");
        $$("[data-bgv]", root).forEach(function(x){ x.setAttribute("aria-pressed", x === bg); });
      }else show();
      return;
    }
    var iso = e.target.closest("[data-iso]");
    if(iso){ isoPick(iso); return; }
    var cl = e.target.closest("[data-cell]");
    if(cl){ hotRow(cl.closest("tr"), true); tapCell(cl.getAttribute("data-cell")); return; }
    var b = e.target.closest("[data-t]");
    if(!b || b.disabled) return;
    busyBtn = b;   /* tcall がここからボタンを拾って「処理中…」にする */
    try{ act(b.getAttribute("data-t"), b); } finally { busyBtn = null; }
  }
  /* 係の端末が校外として閉じたときの IP（サーバの操作記録から）。
     児童の端末は先生の端末と出口の IP が違うことがあるので、実際に閉じた IP をここで足せるようにする */
  function netSeenHtml(spec){
    var list = (SU && SU.netSeen) || [];
    if(!list.length) return '';
    return '<p class="note">番号だけになった係の端末の IP（新しい順）。校内で開いた時刻と合うものだけを登録してください。係が1人だけの IP は、家の回線かもしれません</p>'
      + '<table class="tbl netseen"><thead><tr><th>IP</th><th class="num">係</th><th>最後</th><th></th></tr></thead><tbody>'
      + list.map(function(x){
          var last = esc(String(x.last).slice(5, 16).replace("-", "/"));
          if(!x.ip) return '<tr><td>調べられなかった</td><td class="num">' + x.people + '人</td><td>' + last + '</td>'
            + '<td class="note">端末のフィルタが api.ipify.org と ipv4.icanhazip.com を止めていると、校内でも番号だけになります。'
            + 'この2つを通してもらう必要があります</td></tr>';
          var ok = spec && Domain.ipAllowed(x.ip, spec);
          return '<tr><td>' + esc(x.ip) + '</td><td class="num">' + x.people + '人</td><td>' + last + '</td><td>'
            + (ok ? '登録済み' : '<button class="btn" data-t="net-add" data-ip="' + esc(x.ip) + '">' + icon("plus") + '校内として登録</button>')
            + '</td></tr>';
        }).join("") + '</tbody></table>';
  }
  /* 設定タブを開くたび、閉じたときの IP だけを取り直して、その箱だけ描き直す
     （SU は一度しか読まないので、開きっぱなしだと朝に閉じた分が出ない。入力中の欄は消さない） */
  function netSeenRefresh(){
    call("apiNetSeenList").then(function(r){
      if(!SU || !r) return;
      SU.netSeen = r.list;
      var box = $("#net-seen", root), inp = $("#se-net", root);
      if(box && tab === "settings") box.innerHTML = netSeenHtml(inp ? inp.value.trim() : (SU.settings.netIps || ""));
    }).catch(function(){});
  }
  function act(t, b){
    if(t === "year-now") return setYear(0);
    if(t === "back"){ flushTaps(); Forms.flush(); return back(); }
    if(t === "save-marks") return flushTaps();
    if(t === "seat"){
      IsoLook.seat(tab === "forms" ? "once" : "form");
      if(tab === "forms") Forms.redraw(); else show();
      var sb = $('[data-t="seat"]', root); if(sb) sb.focus({preventScroll:true});
      return;
    }
    if(t === "prev") return loadDay(Domain.addDays(D.date, -1));
    if(t === "next") return loadDay(Domain.addDays(D.date, 1));
    if(t === "today") return loadDay("");
    if(/^day-/.test(t)){
      var to = t.slice(4), box = $(".matbox", root), y = box ? box.scrollTop : 0;
      dayPanel = to === "close" || dayPanelNow() === to ? "" : to;
      show();
      if((box = $(".matbox", root))) box.scrollTop = y;
      var key = $('[data-t="' + t + '"]', root) || $('[data-t="day-view"]', root), side = $(".dayside", root);
      if(key) key.focus({preventScroll:true});
      if(side && dayPanel && window.innerWidth <= 900) side.scrollIntoView({block:"start"});
      return;
    }
    if(t === "save-day") return saveDay();
    if(t === "save-pane") return savePane(b.getAttribute("data-saveof"), b);
    if(t === "retry") return show();
    if(t === "save-seats") return saveSeats();
    if(t === "home-re") return loadHome(true);
    if(t === "skip-day") return skipDay(b);
    if(t === "slots-more"){ var g = b.closest(".slots, table"); if(g) g.classList.toggle("xopen"); return; }
    if(t === "save-abs") return saveAbs();
    if(t === "stats-run") return loadStats($("#st-from").value, $("#st-to").value, $("#st-item").value);
    if(t === "open-student") return openStudent(b.getAttribute("data-no"));
    if(t === "sd-run") return loadStudents($("#sd-from").value, $("#sd-to").value);
    if(t === "sd-prev" || t === "sd-next"){
      var i = SD.students.findIndex(function(x){ return x.no === sdNo; });
      var nx = SD.students[i + (t === "sd-next" ? 1 : -1)];
      if(nx){ sdNo = nx.no; updateStudentCard(); }
      return;
    }
    if(t === "sd-print"){
      var cur = SD && SD.students.filter(function(x){ return x.no === sdNo; })[0];
      if(cur) printStudents([cur]);
      return;
    }
    if(t === "sd-print-all") return printStudents(here(SD));
    if(t === "ex-add"){
      SU.exemptions = readExempt();
      SU.exemptions.push({no:SU.roster[0].no, slot:0, from:D ? D.today : "", to:"", memo:""});
      return show();
    }
    if(t === "ex-del"){ SU.exemptions = readExempt(); SU.exemptions.splice(Number(b.getAttribute("data-i")), 1); return show(); }
    if(t === "ex-save") return tcall("apiSaveExemptions", readExempt()).then(function(r){ SU = r; dropStats(); D = null; show(); toast("免除を保存しました"); });
    if(t === "hp-save"){
      var nos = $$("[data-hpc]", root).filter(function(c){ return c.getAttribute("aria-pressed") === "true"; })
        .map(function(c){ return Number(c.getAttribute("data-hpc")); });
      var until = $("#hp-until") ? $("#hp-until").value : "";
      return tcall("apiSaveHelpers", nos, until).then(function(r){ SU = r; D = null; dropStats(); show(); toast("係を保存しました"); });
    }
    if(t === "mv-out"){
      if(!$("#mv-no").value || !$("#mv-out").value) return toast("児童と、最後に登校する日を選んでください", true);
      return saveMove("転出を登録しました", "apiSaveMove", Number($("#mv-no").value), "out", $("#mv-out").value);
    }
    if(t === "mv-add") return saveMove("転入を登録しました", "apiAddStudent",
      {no:$("#mv-new").value, name:$("#mv-name").value, email:$("#mv-mail").value, date:$("#mv-in").value});
    if(t === "yt-see"){
      var f = turnForm();
      return tcall("apiYearTurn", f).then(function(r){ YT = Object.assign(f, {say:r.say, stop:r.stop, sig:r.sig}); ytOpen = true; show(); }, function(){});
    }
    if(t === "yt-go"){
      var ys = YT;
      return tcall("apiYearTurn", {text:ys.text, grade:ys.grade, cls:ys.cls}, ys.sig).then(function(r){
        SU = r; D = H1 = H2 = null; YT = null; ytOpen = false; dropStats(); show();
        toast("新しい年度の名簿に替えました");
      }, function(){});
    }
    if(t === "mv-del"){
      var mk = b.getAttribute("data-k");
      return saveMove((mk === "in" ? "転入" : "転出") + "の日付を取り消しました", "apiSaveMove", Number(b.getAttribute("data-no")), mk, "");
    }
    if(t === "sl-save"){
      var slots = $$("[data-sl]", root).map(function(tr){
        var p = $('[data-icon][aria-pressed="true"]', tr);
        var pc = $('[data-color][aria-pressed="true"]', tr);
        return {slot:Number(tr.getAttribute("data-sl")), name:$('[data-f="name"]', tr).value.trim(),
                icon: p ? p.getAttribute("data-icon") : "", daily:$('[data-f="daily"]', tr).checked,
                color: pc ? pc.getAttribute("data-color") : ""};
      });
      return tcall("apiSaveSlots", slots).then(function(r){ SU = r; D = H1 = H2 = null; dropStats(); show(); toast("品目を保存しました"); });
    }
    if(t === "net-add"){
      var inp = $("#se-net"), ip = b.getAttribute("data-ip");
      if(!Domain.ipAllowed(ip, inp.value.trim() || "0.0.0.0/32")) inp.value = inp.value.trim() ? inp.value.trim() + ", " + ip : ip;
      t = "se-save";
    }
    if(t === "se-save"){
      var sn = $('[data-names][aria-pressed="true"]', root);
      return tcall("apiSaveSettings", {ratePct:Number($("#se-rate").value), streakMin:Number($("#se-streak").value),
                                       from:$("#se-from").value, showNames: !sn || sn.getAttribute("data-names") === "1",
                                       netIps:$("#se-net").value.trim(),
                                       open:{from:Domain.stampMinutes($("#so-from").value), to:Domain.stampMinutes($("#so-to").value)}})
        .then(function(r){ SU = r; dropStats(); show(); toast("設定を保存しました"); });
    }
    if(t === "logs") return tcall("apiLogs").then(function(r){ logs = r.list; show(); });
  }
  /* 転入・転出の保存。児童の顔ぶれが変わるので、持っている表は全部読み直す */
  function saveMove(msg){
    return tcall.apply(null, Array.prototype.slice.call(arguments, 1)).then(function(r){
      SU = r; D = H1 = H2 = null; dropStats(); show(); toast(msg);
    }, function(){});
  }
  function onChange(e){
    if(!active || !root.contains(e.target)) return;
    if(e.target.id === "st-sort"){
      sortBy = e.target.value;
      var tb = $("#st-tbody", root);
      if(tb) tb.innerHTML = statsRowsHtml(); else show();
    }
    if(e.target.id === "yr") return setYear(Number(e.target.value));
    if(e.target.id === "st-item") return loadStats($("#st-from").value, $("#st-to").value, e.target.value);
    if(e.target.id === "sd-no"){ sdNo = Number(e.target.value); updateStudentCard(); }
    if(e.target.id === "day-pick"){
      var v = e.target.value, lo = Domain.yearStart(D.today);
      if(v && v >= lo && v <= D.today) return loadDay(v);
      e.target.value = D.date; toast((Past.year ? Past.year + "年度（" + lo + "〜" + D.today : "今年度（" + lo + "〜今日") + "）の日を選んでください", true); return;
    }
    if(e.target.matches("[data-slot]") || e.target.matches("[data-pslot]"))
      e.target.closest(".slot").classList.toggle("on", e.target.checked);
  }
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  document.addEventListener("pointerover", overRow);
  document.addEventListener("focusin", function(e){ if(e.target.matches && e.target.matches(":focus-visible")) overRow(e); });
  document.addEventListener("toggle", function(e){ if(e.target.classList && e.target.classList.contains("mvbox")){ if(e.target.id === "ytbox") ytOpen = e.target.open; else mvOpen = e.target.open; } }, true);
  /* 貼り直したら、前に見せた内容では替えられないようにする */
  document.addEventListener("input", function(e){ if(e.target.id && e.target.id.indexOf("yt-") === 0 && YT){ YT = null; $("#yt-out").innerHTML = ""; } });
  /* 画面が見えている間に戻ったら、ホームの未提出をすぐ取り直す */
  document.addEventListener("visibilitychange", function(){
    if(document.hidden){ flushTaps(); Forms.flush(); }
    if(active && !document.hidden && tab === "home") homeTick();
  });
  window.addEventListener("pagehide", function(){ flushTaps(); Forms.flush(); });

  function mount(el, o){
    root = el; opts = o || {}; active = true;
    tab = "home"; logs = null;
    /* 日付が変わっていなければ保持データをそのまま即時表示し、裏で差分確認する */
    var todayNow = Domain.jstDate(Date.now());
    if(H1 && H1.today !== todayNow){ D = SU = H1 = H2 = null; dropStats(); date = ""; }
    clearTimeout(homeT);
    IsoLook.load();
    try{ bgTheme = localStorage.getItem("hs-bg") || "grad"; }catch(ignored){ bgTheme = "grad"; }
    Look.set(bgTheme === "neumo");
    show();
    if(H1 && H2) homeTick();
  }
  function unmount(){ if(Past.year) goNow(); else flushTaps(); active = false; clearTimeout(homeT); }
  function goNow(){ Past.year = 0; D = SU = H1 = H2 = null; Seats.reset(); date = ""; dropStats(); Term.reset(); Forms.reset(); }

  return {mount:mount, unmount:unmount, back:back};
})();
