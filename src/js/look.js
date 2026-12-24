/* ニューモ（浮き彫り）の見た目。<html class="neu"> の時だけ css/neumo.css と下の動きが効く。
     係の画面   … 先生が「設定 → 全般」で選び、サーバの設定から全部の係の端末に届く（helper.js）
     先生の画面 … その端末だけの設定（teacher.js の bgTheme）
   動きは2つ。say＝表示窓に1文字ずつ、spark＝部品のまわりに短い線。どちらも 0.5 秒以内で、
   入力を止めない。動きを減らす設定の端末では、線は出さず文字は一度に出す。 */
var Look = (function(){
  var text = "", timer = null, KEY = "hs-look";
  function on(){ return document.documentElement.classList.contains("neu"); }
  function set(v){ document.documentElement.classList.toggle("neu", !!v); }
  function calm(){ return window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches; }

  /* 前に開いた時の係の見た目。サーバの返事が来る前に、違う見た目がちらつくのを防ぐ */
  function remembered(){ try{ return localStorage.getItem(KEY) === "neumo"; }catch(e){ return false; } }
  function remember(v){ try{ localStorage.setItem(KEY, v ? "neumo" : "flat"); }catch(e){} }

  function reveal(s, draw){
    var a = Array.from(s), t0 = Date.now(), per = Math.min(35, 450 / Math.max(1, a.length));
    if(calm()){ draw(s, ""); return null; }
    draw("", s);
    var iv = setInterval(function(){
      var k = Math.min(a.length, Math.ceil((Date.now() - t0) / per));
      draw(a.slice(0, k).join(""), a.slice(k).join(""));
      if(k >= a.length) clearInterval(iv);
    }, 16);
    return iv;
  }
  /* 係の画面の表示窓。表を建て直しても、最後の文を出したままにする */
  function windowHtml(){
    return '<div class="saywin"><span class="say" aria-hidden="true">' + esc(text) + '</span><i></i><span class="sr" role="status"></span></div>';
  }
  function say(s){
    clearInterval(timer);
    text = s;
    if(!on()) return;
    var live = $(".saywin [role=status]"); if(live) live.textContent = s;
    timer = reveal(s, function(shown){ var el = $(".saywin .say"); if(el) el.textContent = shown; });
  }
  /* 知らせ（toast）を1文字ずつ出す。先に全文の幅を取るので、出ている間に箱が動かない */
  function typeToast(t){
    if(!on() || calm()) return;
    var el = t.querySelector("span:last-child"), s = el.textContent, a = document.createElement("span"), b = document.createElement("span");
    el.textContent = ""; b.style.opacity = 0; el.appendChild(a); el.appendChild(b);
    reveal(s, function(shown, rest){ a.textContent = shown; b.textContent = rest; });
    spark(t, true);
  }
  /* 部品の縁を1周する等間隔の点から、短い線が外へ飛び出す */
  function spark(el, big){
    if(!el || !el.animate || !on() || calm()) return;
    var r = el.getBoundingClientRect(), box = document.createElement("span"), n = big ? 20 : 12, far = big ? 26 : 14, last;
    box.className = "spark"; box.setAttribute("aria-hidden", "true");
    box.style.left = r.left + r.width / 2 + "px"; box.style.top = r.top + r.height / 2 + "px";
    for(var i = 0; i < n; i++){
      var u = (i + .5) / n * 2 * (r.width + r.height), x, y;
      if(u < r.width){ x = u; y = 0; }
      else if((u -= r.width) < r.height){ x = r.width; y = u; }
      else if((u -= r.height) < r.width){ x = r.width - u; y = r.height; }
      else{ x = 0; y = r.height - (u - r.width); }
      last = line(box, x - r.width / 2, y - r.height / 2, r, far, big ? 500 : 350);
    }
    document.body.appendChild(box);
    last.onfinish = function(){ box.remove(); };
  }
  function line(box, x, y, r, far, ms){
    var q = Math.atan2(y / r.height, x / r.width), c = Math.cos(q), d = Math.sin(q), b = document.createElement("i");
    function at(o, w){ return "translate(" + (x + c * o) + "px," + (y + d * o) + "px) rotate(" + q + "rad) scaleX(" + w + ")"; }
    box.appendChild(b);
    return b.animate([{transform:at(-4, .2), opacity:1}, {transform:at(far * .6, 1), opacity:1, offset:.55}, {transform:at(far, 0), opacity:0}],
                     {duration:ms, easing:"ease-out", fill:"both"});
  }
  /* 先生の表で ○ が付いた時の線。押すと表が描き直されるので、同じ場所に今ある部品を見る */
  function marked(x){ return x.matches(".s-on,.ok"); }
  document.addEventListener("click", function(e){
    var c = on() && e.target.closest(".mat .c, .fv-c");
    if(!c || marked(c)) return;
    var r = c.getBoundingClientRect();
    setTimeout(function(){
      var p = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), n = p && p.closest(".mat .c, .fv-c");
      if(n && marked(n)) spark(n);
    }, 40);
  }, true);

  return {on:on, set:set, remembered:remembered, remember:remember, windowHtml:windowHtml, say:say, typeToast:typeToast, spark:spark};
})();
