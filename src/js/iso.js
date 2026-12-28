/* 立体の名簿（ぴったりの設計）を描いて動かす部品。見た目は css/iso.css。
   ほかの js を使わず、何の表かも知らない。別のアプリへは、この2つのファイルを写せば使える。

   Iso.mount(box, plan, {look, turn, tilt, still, tap, hold})
     plan(size, keySize, turn) … 置き方を返す関数。size＝{w, h}（使える広さ px）。
       keySize(台の並び) は、その並びにした時のキー1辺の px（大きくなる並びを選ぶのに使う）。返す形は
       {boards:[{x, y, w, d, texts:[{x, y, z, t}], strips:[
         {x, y, w, d, texts:[…], keys:[{id, x, y, c, label, state}]}]}]}
       板に group を付けると、同じ group の板は、全部の中身がそろった時に一緒に沈む（1つの列を台ごとに分けて置く時）
       c＝色（red blue green yellow）。x y w d は面の上の長さで、キーは1辺 Iso.KEY。
       head:{h, items:[{group, x, w, label, texts:[{x, y, z, t}], note:{x, y, z, t}}]} を付けると、台1枚を縦に送る形になる。見出しは台をまたぐ橋の上に
       載って動かず、台は橋の下の隙間を、自分の列に沿って滑る（斜めでも、どの行も同じ場所に来る）。
       h＝橋の奥行き。note＝後から書き替えられる1行（残りの数など）。group の板が沈むと、その見出しも薄くなる。size.face は、横に送らずに収まる台の幅。
       横には送らせない：入りきらない時は、回す角度を浅くし、それでも足りなければキーを縮める
     state … {st, mark, say, fixed}
       st    1＝まだ（浮く）／0＝済んだ（ぴったり）／-1＝やり直し（沈みすぎ）
       mark  "o"＝丸／"t"＝三角／それ以外の1字＝その字／""＝なし
       say   読み上げに足す状態の名。fixed＝押せない
     fit   true なら、全体が1画面に入るまで縮める（キーが LOWEST px になる所まで。それより小さくなる広さなら送る）。無ければ、キーは44pxより縮めずに送る
     look  "clay"（素焼き）か "neon"。turn＝回す角度、tilt＝見下ろす角度、still＝動かさない
     head(group) … 橋の上の見出しを押した（渡すと見出しがボタンになる）
     tap(id)・hold(id) … 押した・長く押した。state を返すと、そこへ動く
   戻り値の set(id, state) で、外から1つだけ変えられる。head(group, 字) は見出しの note を書き替える。 */
var Iso = (function(){
  var KEY = 47, Q = Math.PI / 180, HOLD = 450, DWELL = 110, uid = 0;
  /* ばね [強さ, 止める力]。いったん深く沈み、戻ってぴったり止まる（利用者が触って選んだ動き） */
  var DOWN = [620, 46], UP = [330, 23], DIP = -.62;
  /* LEAST＝縦に送る形で、横に入れるために縮めてよいキーの下限 px。橋。LOW＝下の面の高さ（浮いたキーの上の面は 40 なので、当たらずにくぐる）、TOP＝上の面、OUT＝台の外へ張り出す長さ、LEG＝脚の幅 */
  var LOW = 58, TOP = 72, OUT = 30, LEG = 16, LEAST = 32, LOWEST = 14;
  var live = new Set(), raf = 0, last = 0;
  function calm(){ return window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches; }
  function safe(s){ return String(s == null ? "" : s).replace(/[&<>"]/g, function(c){ return "&#" + c.charCodeAt(0) + ";"; }); }

  /* ── 動き ── 1つの物は高さ z を1つだけ持つ */
  function paint(o){
    var flat = o.z === 0;
    o.els.forEach(function(e){ e.style.setProperty("--z", o.z.toFixed(3)); if(flat !== o.flat) e.classList.toggle("iso-flat", flat); });
    o.flat = flat;
    /* 台が沈むにつれて、奥の線だけを消していく（台の中の線は、みな同じ薄れ方を使う） */
    if(o.fade){ var a = Math.min(1, Math.abs(o.z)); o.fade.setAttribute("stop-opacity", a.toFixed(3)); o.els[0].classList.toggle("iso-out", a < 1); }
  }
  function go(o, to, k){
    o.to = to; o.k = k;
    if(o.still || calm()){ o.z = to; o.v = 0; live.delete(o); paint(o); return; }
    live.add(o);
    if(!raf){ last = 0; raf = requestAnimationFrame(step); }
  }
  function step(t){
    var dt = Math.min(.034, last ? (t - last) / 1000 : .016), h = dt / 8;
    last = t;
    live.forEach(function(o){
      for(var i = 0; i < 8; i++){ o.v += (o.k[0] * (o.to - o.z) - o.k[1] * o.v) * h; o.z += o.v * h; }
      if(Math.abs(o.to - o.z) < .003 && Math.abs(o.v) < .05){ o.z = o.to; o.v = 0; live.delete(o); }
      paint(o);
    });
    raf = live.size ? requestAnimationFrame(step) : 0;
  }
  function body(els, st, still){ var o = {els:els, z:st, v:0, to:st, st:st, k:UP, still:still}; paint(o); return o; }

  /* ── 見る向き ── 面の上の点を画面の点に移す */
  function view(turn, tilt){
    var k = 1.2247, ca = Math.cos(turn * Q) * k, sa = Math.sin(turn * Q) * k, sf = Math.sin(tilt * Q);
    return {turn:turn, kh:Math.cos(tilt * Q) / .8165, side:KEY * k * Math.sqrt(sf),
      m:"matrix(" + [ca, sa * sf, -sa, ca * sf, 0, 0].join(" ") + ")",
      p:function(x, y){ return [x * ca - y * sa, (x * sa + y * ca) * sf]; }};
  }
  /* 置いた台ぜんぶが入る画面の範囲 */
  function bounds(V, boards){
    var c = [];
    boards.forEach(function(b){ [[0, 0], [b.w, 0], [0, b.d], [b.w, b.d]].forEach(function(q){ c.push(V.p(b.x + q[0], b.y + q[1])); }); });
    var xs = c.map(function(p){ return p[0]; }), ys = c.map(function(p){ return p[1]; });
    var x = Math.min.apply(0, xs) - 14, y = Math.min.apply(0, ys) - 20 * V.kh - 6;
    return {x:x, y:y, w:Math.max.apply(0, xs) - x + 16, h:Math.max.apply(0, ys) - y + 16};
  }

  function mount(box, plan, opt){
    var pre = "iso" + (++uid) + "_", made = {}, defs = "", left0 = 0, rows = [], glide = null, V, slope, P, size;
    function lay(turn){
      V = view(turn, opt.tilt); slope = Math.tan(turn * Q) / Math.sin(opt.tilt * Q);
      size = {w:box.clientWidth - 16, h:roomH()};
      size.face = (size.w - 30 - size.h * slope) / V.p(1, 0)[0] * V.side / 44 - OUT * 2;
      P = plan(size, function(boards){ var b = bounds(V, boards); return Math.min(size.w / b.w, size.h / b.h) * V.side; }, turn);
    }
    box.className = "iso"; lay(opt.turn);
    /* 縦に送る形は横に送らせない。縦のバーの幅を先に空けて（iso-tall）測り直し、
       キーが44pxで横に入りきらない角度なら、入る所まで回す角度を浅くする */
    if(P.head){
      box.className = "iso iso-tall"; lay(opt.turn);
      for(var turn = opt.turn; turn > 0 && need(44 / V.side) > size.w;) lay(--turn);
    }
    /* 縦に送る形を k 倍で描くのに要る横幅。lean＝画面の高さの分だけ台が斜めに張り出す長さ */
    function lean(k){ return Math.min(roomH() * slope, -V.p(0, P.boards[0].d)[0] * k); }
    function need(k){ return V.p(P.boards[0].w + OUT * 2, 0)[0] * k + lean(k) + 30; }

    function pts(a){ return a.map(function(p){ return p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("L"); }
    function shape(w, d, r){
      var id = pre + w + "_" + d;
      if(made[id]) return made[id];
      function arc(x, y, a, b){
        var o = [];
        for(var i = 0; i < 9; i++){ var t = (a + (b - a) * i / 8) * Q; o.push(V.p(x + r * Math.cos(t), y + r * Math.sin(t))); }
        return o;
      }
      var T = V.turn;
      var front = arc(w - r, r, -T, 0).concat(arc(w - r, d - r, 0, 90), arc(r, d - r, 90, 180 - T));
      var all = front.concat(arc(r, d - r, 180 - T, 180), arc(r, r, 180, 270), arc(w - r, r, 270, 360 - T));
      var a = front[0], z = front[front.length - 1], mid = (V.p(w, d)[0] - z[0]) / (a[0] - z[0]), g = Math.min(.12, 20 / (a[0] - z[0]));
      defs += '<clipPath id="c' + id + '"><path d="M' + pts([[z[0] - .6, -300], [a[0] + .6, -300], a].concat(front, [[z[0] - .6, z[1]]])) + 'Z"/></clipPath>'
        + '<clipPath id="t' + id + '"><path d="M' + pts(all) + 'Z"/></clipPath>'
        + '<linearGradient id="g' + id + '"><stop offset="' + (mid - g) + '" stop-opacity="0"/><stop offset="' + (mid + g) + '" stop-opacity=".1"/></linearGradient>';
      return made[id] = {id:id, front:front, top:"M" + pts(all) + "Z", base:"M" + pts(front),
        side:"M" + pts([z, a]) + "L" + pts(front.map(function(p){ return [p[0], p[1] + 60]; })) + "Z"};
    }
    function at(o){ var p = V.p(o.x, o.y); return ' transform="translate(' + p[0].toFixed(1) + " " + p[1].toFixed(1) + ')"'; }
    function drop(s, o, ref){
      return '<g class="iso-drop" data-d="' + ref + '"' + (o.c ? ' data-c="' + o.c + '"' : "") + at(o) + '><path class="iso-lit" d="' + s.top + '" stroke-width="10"/><path class="iso-shd" d="' + s.top + '" stroke-width="8"/></g>';
    }
    function slab(s, o, ref, cls, face, more){
      return '<g class="iso-z ' + cls + '" data-o="' + ref + '"' + (more || "") + at(o) + '><path class="iso-pit" d="' + s.top + '"/><g clip-path="url(#c' + s.id + ')"><g class="iso-mv">'
        + '<path class="iso-side" d="' + s.side + '"/><path class="iso-shade" d="' + s.side + '" fill="url(#g' + s.id + ')"/><path class="iso-top" d="' + s.top + '"/>' + face
        + '</g></g><path class="iso-base" d="' + s.base + '"/><path class="iso-edge" d="' + s.top + '"/></g>';
    }
    /* 影は、載っている面の外へはみ出さない */
    function within(s, h){ return '<g clip-path="url(#t' + s.id + ')">' + h + '</g>'; }
    function texts(list){
      return (list || []).map(function(t){ return '<text transform="' + V.m + '" x="' + t.x + '" y="' + t.y + '" font-size="' + t.z + '">' + safe(t.t) + '</text>'; }).join("");
    }
    var kS = shape(KEY, KEY, 11), c = KEY / 2;
    function ring(r){ return "M" + (c - r) + " " + c + "a" + r + " " + r + " 0 1 0 " + 2 * r + " 0a" + r + " " + r + " 0 1 0 " + (-2 * r) + " 0Z"; }
    var marks = '<g transform="' + V.m + '"><circle class="iso-mk iso-o" cx="' + c + '" cy="' + c + '" r="14"/><path class="iso-mk iso-o iso-thin" d="' + ring(16.2) + ring(11.8) + '"/><path class="iso-mk iso-t" d="M' + c + " " + (c - 15) + "L" + (c + 11.5) + " " + (c + 5) + "H" + (c - 11.5) + 'Z"/>'
      + '<text class="iso-mk iso-x" x="' + c + '" y="' + c + '" font-size="25"></text></g>';
    function stripHtml(st, ref, bS){
      var s = shape(st.w, st.d, 12);
      return within(bS, drop(s, st, ref)) + slab(s, st, ref, "iso-strip", texts(st.texts)
        + within(s, st.keys.map(function(k, i){ return drop(kS, k, ref + "_" + i); }).join(""))
        + st.keys.map(function(k, i){ return slab(kS, k, ref + "_" + i, "iso-key", marks, ' role="button" tabindex="0" data-c="' + k.c + '"'); }).join(""));
    }
    var html = P.boards.map(function(b, i){
      var s = shape(b.w, b.d, 22);
      defs += '<linearGradient id="' + pre + 'f' + i + '" x1=".15" y1="0" x2=".6" y2="1"><stop class="iso-far" data-f="' + i + '" offset=".3"/><stop class="iso-near" offset=".85"/></linearGradient>';
      return drop(s, b, i) + slab(s, b, i, "iso-board", texts(b.texts) + b.strips.map(function(st, j){ return stripHtml(st, i + "_" + j, s); }).join(""), ' style="--fade:url(#' + pre + "f" + i + ')"');
    }).join("");

    var B = bounds(V, P.boards);
    if(P.head){ var over = B.y - (V.p(-OUT, 0)[1] - TOP * V.kh - 6); if(over > 0){ B.y -= over; B.h += over; } }
    var bridge = P.head ? headHtml(P.head, P.boards[0].w) : "";
    box.setAttribute("data-look", opt.look);
    html = '<svg class="iso-svg" style="--kh:' + V.kh + '" viewBox="' + [B.x, B.y, B.w, B.h].join(" ") + '"><defs>' + defs + '</defs>' + html + '</svg>';
    box.innerHTML = P.head ? '<div class="iso-slide"><div class="iso-stick">' + bridge + '</div>' + html + '</div>' : html;
    var svg = box.querySelector(".iso-svg:not(.iso-top-svg)"), refO = {}, refD = {};
    /* 大きさ：入るだけ大きく。ただしキーが44pxより小さくなるなら、縮めずに横へ送る */
    function fit(){
      if(!box.isConnected){ window.removeEventListener("resize", fit); return; }
      if(P.head){ slideFit(); return; }
      var k = Math.max((opt.fit ? LOWEST : 44) / V.side, Math.min((box.clientWidth - 16) / B.w, roomH() / B.h));
      svg.style.width = Math.floor(B.w * k) + "px"; svg.style.height = Math.floor(B.h * k) + "px";
    }
    /* 縦に送る形。1px 送るごとに横へ slope px ずらすと、台は自分の列に沿って滑る */
    function headHtml(h, w){
      var far = 4000, a = V.p(-far, h.h / 2), b = V.p(far, h.h / 2), up = TOP * V.kh;
      function lift(z){ return ' transform="translate(0 ' + (-z * V.kh).toFixed(1) + ')"'; }
      /* 上の面から下へ厚み t の側面。角の丸みに沿う */
      function block(s, t){
        var d = "M" + pts(s.front.concat(s.front.slice().reverse().map(function(p){ return [p[0], p[1] + t]; }))) + "Z";
        return '<path class="iso-wall" d="' + d + '"/><path d="' + d + '" fill="url(#g' + s.id + ')"/>';
      }
      function leg(x){
        var s = shape(LEG, h.h - 8, 6), p = V.p(x, 4);
        return '<g transform="translate(' + p[0].toFixed(1) + " " + (p[1] - LOW * V.kh).toFixed(1) + ')">' + block(s, LOW * V.kh) + '</g>';
      }
      /* 台に落ちる影。濃さの違う2枚を重ねて、端をやわらげる */
      function shade(y){ return '<path class="iso-under" d="M' + pts([V.p(0, 0), V.p(w, 0), V.p(w, h.h + y), V.p(0, h.h + y)]) + 'Z"' + lift(20) + '/>'; }
      var deck = shape(w + OUT * 2, h.h, 10), at0 = V.p(-OUT, 0);
      return '<svg class="iso-svg iso-top-svg"><path class="iso-cover" d="M' + pts([[a[0], Math.min(a[1], -far) - up], [b[0], -far - up], [b[0], b[1] - up], [a[0], a[1] - up]]) + 'Z"/>'
        + shade(8) + shade(15) + leg(-OUT + 2) + leg(w + OUT - LEG - 2)
        + '<g transform="translate(' + at0[0].toFixed(1) + " " + (at0[1] - up).toFixed(1) + ')">' + block(deck, (TOP - LOW) * V.kh) + '<path class="iso-plate" d="' + deck.top + '"/></g><g' + lift(TOP) + '>'
        + h.items.map(function(m){
            return '<g class="iso-head" data-g="' + safe(m.group) + '" transform="' + V.m + '"' + (opt.head ? ' role="button" tabindex="0" aria-label="' + safe(m.label) + '"' : "") + '><rect x="' + m.x + '" y="2" width="' + m.w + '" height="' + (h.h - 4) + '" rx="8"/>'
              + m.texts.concat(m.note || []).map(function(t){ return '<text' + (t === m.note ? ' class="iso-note"' : "") + ' x="' + t.x + '" y="' + t.y + '" font-size="' + t.z + '">' + safe(t.t) + '</text>'; }).join("") + '</g>'; }).join("") + '</g></svg>';
    }
    /* 見えていない段のキーは描かない（全部描くと、押した時の動きが重い）。押せる物としては残す */
    function cull(){
      var y = box.scrollTop - 160, z = box.scrollTop + box.clientHeight + 160;
      rows.forEach(function(r){
        var off = r.y + r.h < y || r.y > z;
        if(off !== r.off){ r.off = off; r.els.forEach(function(e){ e.classList.toggle("iso-off", off); }); }
      });
    }
    function reveal(v){
      rows.forEach(function(r){ if(r.off && r.els[0] === v.target){ box.scrollTop = r.y + r.h / 2 - box.clientHeight / 2; slide(); } });
    }
    function shift(y){ return "translateX(" + (left0 + y * slope).toFixed(2) + "px)"; }
    function slide(){ cull(); if(!glide) svg.style.transform = shift(box.scrollTop); }
    /* 縦の送りはブラウザが先に描くので、横のずらしを js で追うと1拍遅れて横に揺れる。
       横も送りの量に直接つなぎ、同じコマで動かす。つなげないブラウザだけ、js で追う */
    function link(){
      var most = box.scrollHeight - box.clientHeight;
      if(glide) glide.cancel();
      glide = null;
      if(window.ScrollTimeline && slope && most > 0) glide = svg.animate({transform:[shift(0), shift(most)]}, {timeline:new ScrollTimeline({source:box, axis:"block"}), fill:"both"});
    }
    /* 置いた所から画面の下までの高さ */
    function roomH(){ return Math.max(opt.fit ? 200 : 420, window.innerHeight - (box.getBoundingClientRect().top + window.scrollY) - (opt.fit ? 26 : 16)); }
    function slideFit(){
      var cw = box.clientWidth - 16, b = P.boards[0], H = roomH(), k = 46 / V.side;
      /* 横に入る大きさまで縮める。押せない小ささ（LEAST）になる時だけ、横に送る */
      while(k * V.side > LEAST && need(k) > cw) k -= .25 / V.side;
      var full = need(k), wide = Math.max(cw, full);
      box.classList.toggle("iso-wide", full > cw);
      var x0 = (wide - full) / 2 + lean(k) + 14 + V.p(OUT, 0)[0] * k, wrap = svg.parentNode, top = svg.previousElementSibling.firstChild, h = (V.p(b.w + OUT, P.head.h)[1] - B.y) * k + 8;
      box.style.height = H + "px"; box.style.scrollPaddingTop = Math.ceil(h) + "px";
      wrap.style.width = wide + "px"; wrap.style.height = Math.ceil(B.h * k) + "px";
      svg.style.width = Math.ceil(B.w * k) + "px"; svg.style.height = Math.ceil(B.h * k) + "px";
      top.style.width = wide + "px"; top.style.height = Math.ceil(h) + "px";
      top.setAttribute("viewBox", [-x0 / k, B.y, wide / k, Math.ceil(h) / k].join(" "));
      left0 = x0 + B.x * k;
      rows.forEach(function(r){ r.y = (r.p - B.y - 24 * V.kh) * k; r.h = (V.side + 60) * k; });
      link(); slide();
    }
    Array.from(svg.querySelectorAll("[data-o]")).forEach(function(e){ refO[e.getAttribute("data-o")] = e; });
    Array.from(svg.querySelectorAll("[data-d]")).forEach(function(e){ refD[e.getAttribute("data-d")] = e; });
    function pair(ref){ return [refO[ref], refD[ref]]; }
    if(P.head) P.boards[0].strips.forEach(function(s, j){ s.keys.forEach(function(q, n){
      rows.push({els:pair("0_" + j + "_" + n), p:V.p(s.x + q.x, s.y + q.y)[1], off:false}); }); });
    fit(); if(P.head) box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;   /* 縮めても横に入りきらない数の時は、まん中から見せる */
    window.addEventListener("resize", fit);
    box.onscroll = P.head ? slide : null;
    if(P.head) svg.addEventListener("focusin", reveal); else box.style.height = "";

    /* ── 状態 ── 板と台は、中がそろうと自分で沈む */
    var byId = {};
    function done(list){ return list.every(function(o){ return o.st === 0; }) ? 0 : 1; }
    function follow(ref, kids){ var o = body(pair(ref), done(kids), opt.still); o.kids = kids; return o; }
    var boards = P.boards.map(function(b, i){
      return follow(String(i), b.strips.map(function(s, j){
        return follow(i + "_" + j, s.keys.map(function(k, n){ return keyOf(k, i + "_" + j + "_" + n); }));
      }));
    });
    boards.forEach(function(b, i){ b.fade = svg.querySelector('[data-f="' + i + '"]'); });
    P.boards.forEach(function(b, i){ b.strips.forEach(function(s, j){ boards[i].kids[j].group = s.group; }); });
    /* 同じ group の板は、全部の中身を合わせて見る */
    function stripDone(s){
      if(s.group == null) return done(s.kids);
      return boards.some(function(b){ return b.kids.some(function(x){ return x.group === s.group && done(x.kids); }); }) ? 1 : 0;
    }
    function settle(o, wait, st){
      if(st === o.st) return;
      o.st = st; clearTimeout(o.w);
      o.w = setTimeout(function(){
        if(st === 0 && !opt.still && !calm()){ go(o, -.55, DOWN); o.w = setTimeout(function(){ go(o, 0, UP); }, 130); }
        else go(o, st, UP);
      }, st === 0 ? wait : 0);
    }
    function heads(){ if(P.head) box.querySelector(".iso-stick").classList.toggle("iso-all", done(boards[0].kids) === 0); if(P.head) boards[0].kids.forEach(function(s){ Array.from(box.querySelectorAll(".iso-head")).forEach(function(t){
      if(t.getAttribute("data-g") === String(s.group)) t.classList.toggle("iso-done", s.st === 0); }); }); }
    function tidy(){ boards.forEach(function(b){ b.kids.forEach(function(s){ settle(s, 230, stripDone(s)); }); settle(b, 600, done(b.kids)); }); heads(); }
    boards.forEach(function(b){
      b.kids.forEach(function(s){ var st = stripDone(s); if(st !== s.st){ s.st = s.z = s.to = st; paint(s); } });
      b.st = b.z = b.to = done(b.kids); paint(b);
    });
    heads();

    function show(o, s){
      var e = o.els[0], m = s.mark || "";
      o.st = s.st; o.fixed = !!s.fixed;
      e.setAttribute("data-st", s.st);
      e.setAttribute("data-mark", m === "" || m === "o" || m === "t" ? m : "x");
      e.querySelector(".iso-x").textContent = m === "o" || m === "t" ? "" : m;
      e.setAttribute("aria-label", o.label + " " + (s.say || ""));
      if(o.fixed) e.setAttribute("aria-disabled", "true"); else e.removeAttribute("aria-disabled");
    }
    function keyOf(k, ref){
      var o = body(pair(ref), k.state.st, opt.still), e = o.els[0], t0 = 0, timer = 0, over = false;
      o.label = k.label; show(o, k.state); byId[k.id] = o;
      function press(){
        if(t0 || o.fixed) return;
        clearTimeout(o.w); t0 = performance.now(); over = false;
        go(o, DIP, DOWN);
        timer = setTimeout(function(){ over = true; var s = opt.hold && opt.hold(k.id); if(s){ show(o, s); tidy(); } go(o, -1.12, DOWN); }, HOLD);
      }
      function end(ok){
        if(!t0) return;
        clearTimeout(timer);
        var wait = over || !ok ? 0 : Math.max(0, DWELL - (performance.now() - t0));
        t0 = 0;
        if(ok && !over){ var s = opt.tap && opt.tap(k.id); if(s){ show(o, s); tidy(); } }
        o.w = setTimeout(function(){ go(o, o.st, UP); }, wait);
      }
      e.addEventListener("pointerdown", function(v){ if(v.button) return; try{ e.setPointerCapture(v.pointerId); }catch(x){} press(); });
      e.addEventListener("pointerup", function(){ end(true); });
      e.addEventListener("pointercancel", function(){ end(false); });
      e.addEventListener("contextmenu", function(v){ v.preventDefault(); });
      e.addEventListener("keydown", function(v){ if(v.key === " " || v.key === "Enter"){ v.preventDefault(); if(!v.repeat) press(); } });
      e.addEventListener("keyup", function(v){ if(v.key === " " || v.key === "Enter") end(true); });
      e.addEventListener("blur", function(){ end(false); });
      o.busy = function(){ return t0 > 0; };
      return o;
    }
    if(P.head && opt.head) Array.from(box.querySelectorAll(".iso-head")).forEach(function(g){
      function open(){ opt.head(g.getAttribute("data-g")); }
      g.addEventListener("click", open);
      g.addEventListener("keydown", function(v){ if(v.key === " " || v.key === "Enter"){ v.preventDefault(); open(); } });
    });
    return {
      head:function(group, text){
        Array.from(box.querySelectorAll(".iso-head")).forEach(function(g){ var n = g.querySelector(".iso-note"); if(n && g.getAttribute("data-g") === String(group)) n.textContent = text; });
      },
      set:function(id, s){
        var o = byId[id];
        if(!o) return false;
        var same = o.st === s.st;
        show(o, s); tidy();
        if(!same && !o.busy()) go(o, s.st, UP);
        return true;
      }
    };
  }
  return {mount:mount, KEY:KEY};
})();
