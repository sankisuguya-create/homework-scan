/* 共通の道具：サーバ呼び出し・文字の逃がし・音・トースト */

/* 上の帯。text＝文、url＝あれば「開き直す」を付ける */
function topBar(text, url){
  if($(".verwarn")) return;
  var d = document.createElement("div");
  d.className = "verwarn";
  d.setAttribute("role", "alert");
  d.innerHTML = icon("alert") + "<span>" + esc(text) + "</span>" + (url ? '<a class="btn" target="_top" href="' + esc(url) + '">開き直す</a>' : "");
  document.body.appendChild(d);
}
/* 画面が古すぎて、同じ版のサーバ側が用意できない時（gas/Loader.gs の HW_AGAIN）。自動では開き直さない（書きかけが消える）。係の未送信の印は端末に残っていて、開き直すと送られる */
function newCheck(err){
  if(!/新しくなりました/.test(String(err && err.message || err))) return;
  var staff = BOOT.role === "staff";
  topBar(staff ? "宿題チェックが新しくなりました。" : "あたらしく なりました。ひらきなおしてください。", BOOT.url ? BOOT.url + (BOOT.view === "teacher" ? "?view=teacher" : "") : "");
}

/* 読み込めなかった時に「読み込み中」の代わりに出す。わけを添え、そのまま伝えてもらえるようにする */
function troubleHtml(err, btn){
  var raw = String(err && err.message || err || "").replace(/^Error:\s*/, "").slice(0, 200), t = errText(err);
  return '<div class="empty-msg" role="alert">読み込めませんでした。' + (t === raw || /^うまくいきません/.test(t) ? "" : esc(t)) + ' ' + btn
    + (raw ? '<p class="note">わけ：' + esc(raw) + '</p>' : '') + '</div>';
}

/* 本番は、読み込み係の hwCall に画面の版を付けて頼む。デモは版が無く、関数をそのまま呼ぶ */
/* （デモ版ではサーバ側と同じ場所で動くので、Api.gs の PAST と名前を分ける）
   過年度を見ている間は、読む口だけを、その年度の控えから読む（Api.gs の apiPast）。書く口は送らない。
   年度を切り替えた後に、前の年度の返事が遅れて届いても、画面には出さない */
var Past = {year:0, read:{apiTeacherDay:1, apiTerm:1, apiStats:1, apiForms:1, apiSeats:1}};
function call(name){
  var args = Array.prototype.slice.call(arguments, 1), y = Past.year, reads = Past.read[name];
  if(y){
    if(!reads) return Promise.reject(new Error("過年度は見るだけです。直せません。"));
    args = [y, name, args]; name = "apiPast";
  }
  return new Promise(function(done, reject){
    function resolve(v){ if(!reads || y === Past.year) done(v); }
    var r = google.script.run.withSuccessHandler(resolve).withFailureHandler(function(err){ newCheck(err); reject(err); });
    if(BOOT.rel) r.hwCall(BOOT.rel, name, args); else r[name].apply(r, args);
  });
}
function errText(err){
  var m = String(err && err.message || err || "");
  if(/network|NetworkError|Failed to fetch|通信/i.test(m)) return "つながりませんでした。少しして、もう一度ためしてください。";
  var t = m.replace(/^Error:\s*/, "").slice(0, 120);
  /* 日本語の入っていないメッセージ（GAS内部エラー等）は読み手に伝わらないので畳む */
  if(t && !/[ぁ-んァ-ヶ一-龥]/.test(t)) t = "";
  return t || "うまくいきませんでした。もう一度ためしてください。";
}

function esc(s){
  return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
    return {"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c];
  });
}
function $(sel, root){ return (root || document).querySelector(sel); }
function $$(sel, root){ return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

function dateLabel(date, wd){
  var p = String(date).split("-");
  return Number(p[1]) + "月" + Number(p[2]) + "日（" + (wd || Domain.weekday(date)) + "）";
}

/* 短い音。出した＝高い音1回、とりけし＝低い音、押せない＝低い音2回 */
var Sound = (function(){
  var ctx = null;
  function beep(freq, ms, when){
    try{
      if(!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      var t = ctx.currentTime + (when || 0);
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = freq;
      g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + ms / 1000);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + ms / 1000 + 0.02);
    }catch(e){}
  }
  return {
    ok: function(){ beep(1175, 120); },
    tick: function(){ beep(784, 90); },
    undo: function(){ beep(523, 160); },
    no: function(){ beep(330, 110); beep(330, 110, 0.16); }
  };
})();

function toast(msg, ng){
  var old = $(".toast"); if(old) old.remove();
  var t = document.createElement("div");
  t.className = "toast" + (ng ? " ng" : "");
  t.setAttribute("role", "status");
  t.innerHTML = icon(ng ? "alert" : "check") + "<span>" + esc(msg) + "</span>";
  document.body.appendChild(t);
  if(!ng) Look.typeToast(t);   /* できなかった知らせは、すぐ全文を出す */
  setTimeout(function(){ t.remove(); }, ng ? 5000 : 2200);
}
