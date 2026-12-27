/* 立体の見た目の設定。この端末だけに残す（hs-iso）。「この日の表」と「一回切り」で共用し、形だけ別に持つ */
var IsoLook = (function(){
  var LISTS = {
    form:["表の形", [["table", "表"], ["list", "立体の名簿"], ["room", "立体の座席"]]],
    once:["表の形", [["table", "表"], ["iso", "立体"]]],
    look:["色", [["clay", "素焼き"], ["neon", "ネオン"]]],
    turn:["回す角度", [[0, "0度"], [15, "15度"], [30, "30度"], [45, "45度"]]],
    tilt:["見下ろす高さ", [[35.26, "低め"], [50, "高め"]]],
    still:["動き", [[0, "動く"], [1, "動かない"]]],
    fade:["済んだ所", [[1, "薄くする"], [0, "そのまま"]]],
    flip:["見る向き", [[0, "児童視点"], [1, "教師視点"]]]   /* 児童＝黒板が奥／教師＝黒板が手前。よく切り替えるので、座席の上の帯に出す */
  };
  var now = {form:"table", once:"table", look:"clay", turn:15, tilt:50, still:0, fade:1, flip:0};
  function load(){
    try{
      var o = JSON.parse(localStorage.getItem("hs-iso")) || {};
      Object.keys(LISTS).forEach(function(k){ if(LISTS[k][1].some(function(x){ return x[0] === o[k]; })) now[k] = o[k]; });
    }catch(ignored){}
  }
  function set(key, v){
    now[key] = LISTS[key][1].filter(function(x){ return String(x[0]) === v; })[0][0];
    try{ localStorage.setItem("hs-iso", JSON.stringify(now)); }catch(ignored){}
  }
  function picks(key){
    return '<div class="chips">' + LISTS[key][1].map(function(x){
      return '<button class="pick" data-iso="' + key + '" data-v="' + x[0] + '" aria-pressed="' + (now[key] === x[0]) + '">' + x[1] + '</button>'; }).join("") + '</div>';
  }
  function html(){
    return '<details class="fold isolook"><summary>' + icon("gear") + '見た目を変える</summary><div class="isoopts">' + ["look", "turn", "tilt", "still"].map(function(k){
      return '<div class="field" role="group" aria-label="' + LISTS[k][0] + '">' + LISTS[k][0] + picks(k) + '</div>'; }).join("") + '</div></details>';
  }
  function opt(o){ ["look", "turn", "tilt"].forEach(function(k){ o[k] = now[k]; }); o.still = !!now.still; return o; }
  return {now:now, load:load, set:set, picks:picks, html:html, opt:opt};
})();

/* 「この日の表」を立体で並べる置き方。描くのは iso.js、どの印にするかは teacher.js。
   list＝番号順に台を1〜4枚／room＝教室の席の形に1枚。
   once は「一回切り」の置き方：板が児童ごとでなく提出物ごと（縦の列）になり、台は1枚のまま縦に送る */
var IsoDay = (function(){
  var GAP = 54, HEAD = 56, ROW = 62;
  function fitSize(s, room, most){ return Math.min(most, Math.floor(room / Math.max(1, Array.from(s).length) * 10) / 10); }
  /* 苗字だけで区別がつく児童は苗字だけにする（字を大きくするため） */
  function shortNames(roster){
    var fam = roster.map(function(r){ return String(r.name).trim().split(/[ \u3000]+/)[0]; });
    return roster.map(function(r, i){ return fam.filter(function(f){ return f === fam[i]; }).length > 1 ? String(r.name).replace(/[ \u3000]+/g, "") : fam[i]; });
  }
  /* 品目の見出し。4字からは2行に分けて字を大きくする（漢字とかなの切れ目があれば、そこで） */
  function headTexts(name, x){
    var a = Array.from(name), n = a.length;
    if(n < 4) return [{x:x, y:30, z:fitSize(name, 51, 17), t:name}];
    var cut = a.findIndex(function(c, i){ return i > 0 && /[\u4e00-\u9fff]/.test(a[i - 1]) && /[\u3040-\u30ff]/.test(c); });
    if(cut < 1 || cut > n - 2) cut = Math.ceil(n / 2);
    return [a.slice(0, cut).join(""), a.slice(cut).join("")].map(function(t, i){ return {x:x, y:21 + i * 17, z:fitSize(t, 51, 15), t:t}; });
  }
  /* m＝{roster:[{no,name}], items:[{slot,name,color}], state(no, slot)} */
  /* cols を渡すと折る。段の間は ROW（前の段のキーの立ち上がりが、後ろのキーにかぶらない幅） */
  function keys(m, r, x, y, gap, cols){
    return m.items.map(function(it, i){
      return {id:r.no + ":" + it.slot, x:x + (cols ? i % cols : i) * gap, y:y + (cols ? Math.floor(i / cols) : 0) * ROW, c:it.color || "yellow", label:r.no + "番 " + r.name + " " + it.name, state:m.state(r.no, it.slot)};
    });
  }
  function list(m){
    var names = shortNames(m.roster), n = m.roster.length, W = 122 + m.items.length * GAP, RH = 56;
    function boards(count, k, turn){
      var per = Math.ceil(n / count), out = [];
      for(var b = 0; b * per < n; b++){
        var part = m.roster.slice(b * per, b * per + per), x = b * (W + 26);
        out.push({x:x, y:-x * Math.tan(turn * Math.PI / 180) * k, w:W, d:HEAD + per * RH + 8,
          texts:[].concat.apply([{x:56, y:30, z:16, t:part[0].no + "〜" + part[part.length - 1].no + "番"}], (m.items.map(function(it, i){
            return headTexts(it.name, 135 + i * GAP); }))),
          strips:part.map(function(r, i){
            return {x:8, y:HEAD + i * RH, w:W - 16, d:RH - 4,
              texts:[{x:16, y:26, z:13, t:r.no}, {x:65, y:26, z:fitSize(names[b * per + i], 70, 19), t:names[b * per + i]}], keys:keys(m, r, 104, 2.5, GAP)};
          })});
      }
      return out;
    }
    return biggest(boards);
  }
  /* キーが一番大きくなる枚数と、2枚目からを奥へずらす量（0＝段差のまま、1＝画面で上がそろう）を選ぶ */
  function biggest(boards){
    return function(size, keySize, turn){
      var best = null, top = 0;
      for(var c = 1; c <= 4; c++) for(var k = 0; k <= 10; k += 2){
        var bs = boards(c, k / 10, turn), z = keySize(bs);
        if(z > top + .2){ top = z; best = bs; }
      }
      return {boards:best};
    };
  }
  /* m＝{roster, items:[{id, name, color}], state(id, no)}。児童を分けずに台1枚。長いので iso.js の slide で縦に送る */
  function once(m){
    var names = shortNames(m.roster), CW = 58, RH = 54, X = 104, HEAD = 46, W = X + m.items.length * CW + 4, y0 = HEAD + 6, k0 = 18;
    return function(){
      return {head:{h:HEAD, texts:[].concat.apply([], m.items.map(function(it, i){
          return headTexts(it.name, X + i * CW + (CW - 4) / 2).map(function(t){ t.y -= 3; t.group = it.id; return t; }); }))},
        boards:[{x:0, y:0, w:W, d:y0 + k0 + m.roster.length * RH + 10,
          texts:[].concat.apply([], m.roster.map(function(r, i){
            var y = y0 + k0 + i * RH + 24;
            return [{x:16, y:y, z:13, t:r.no}, {x:63, y:y, z:fitSize(names[i], 70, 19), t:names[i]}];
          })),
          strips:m.items.map(function(it, i){
            return {x:X + i * CW, y:y0, w:CW - 4, d:k0 + m.roster.length * RH, group:it.id,
              keys:m.roster.map(function(r, j){ return {id:it.id + ":" + r.no, x:3.5, y:k0 + j * RH, c:it.color, label:r.no + "番 " + r.name + " " + it.name, state:m.state(it.id, r.no)}; })};
          })}]};
    };
  }
  /* seats＝[[番号, 横, 縦], …]（縦は大きいほど後ろ）。flip＝教卓から見た向き。席の無い児童は一番後ろの列に並べる */
  function room(m, seats, flip){
    var names = shortNames(m.roster), R = 50, G = 4, pos = {}, best = null, c;
    seats.forEach(function(s){ pos[s[0]] = [s[1], s[2]]; });
    var sat = m.roster.filter(function(r){ return pos[r.no]; }), rest = m.roster.filter(function(r){ return !pos[r.no]; });
    function each(f){ sat.forEach(function(a, i){ sat.slice(i + 1).forEach(function(b){ var p = pos[a.no], q = pos[b.no]; f(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])); }); }); }
    /* キーを1段に c 個ずつ並べた時の置き方。
       席替えで決めた間隔のまま描く。横と縦は同じ縮尺で、通路も詰めない（間隔は、席替えで決めた教室の形そのもの）。
       縮尺は、机どうしが重ならない一番小さい物。席替えの机は横80・奥行き60。机どうしが重なった記録では、机半分より詰まった分は重ねて描く */
    function plan(c){
      var W = Math.max(112, 9 + c * R), D = 90 + (Math.ceil(m.items.length / c) - 1) * ROW, s = 0, deep = 1e9;
      each(function(dx, dy){ s = Math.max(s, Math.min((W + G) / Math.max(40, dx), (D + G) / Math.max(30, dy))); });
      s = s || (W + G) / 80;
      /* 板の奥行きも机に合わせて伸ばす（伸ばさないと、前後の間だけが広く見える）。後ろの机には重ねない */
      each(function(dx, dy){ if(dx * s < W + G - .1) deep = Math.min(deep, dy * s - G); });
      D = Math.max(D, Math.min(60 * s - G, deep));
      var put = sat.map(function(r){ return {r:r, x:pos[r.no][0] * s, y:pos[r.no][1] * s}; });
      var xs = put.map(function(p){ return p.x; }), ys = put.map(function(p){ return p.y; });
      var x0 = Math.min.apply(0, xs), y0 = Math.min.apply(0, ys), y1 = Math.max.apply(0, ys), w = Math.max.apply(0, xs) - x0 + W + 20;
      var per = Math.max(1, Math.floor((w - 20 + G) / (W + G)));
      rest.forEach(function(r, i){ put.push({r:r, x:x0 + (i % per) * (W + G), y:y1 + (1 + Math.floor(i / per)) * (D + G) + 16, out:true}); });
      y1 = Math.max.apply(0, put.map(function(p){ return p.y; }));
      return {c:c, W:W, D:D, put:put, x0:x0, y0:y0, w:w, h:y1 - y0 + D + HEAD + 12};
    }
    /* 横長の画面にいちばん大きく入る段の分け方を選ぶ。キーを折ると板が机の形に近づき、間隔を保ったまま全体が縮む */
    for(c = m.items.length || 1; c >= Math.min(2, m.items.length || 1); c--){ var t = plan(c); if(!best || Math.max(t.w, t.h * 1.5) < Math.max(best.w, best.h * 1.5) - 1) best = t; }
    var W = best.W, D = best.D, put = best.put, x0 = best.x0, y0 = best.y0, w = best.w, h = best.h;
    return function(){
      return {boards:[{x:0, y:0, w:w, d:h, texts:[{x:w / 2, y:flip ? h - 20 : 21, z:18, t:"黒　板"}],
        strips:put.map(function(p){
          var x = p.x - x0 + 10, y = p.y - y0 + HEAD, nm = names[m.roster.indexOf(p.r)];
          if(flip){ x = w - x - W; y = h - y - D; }
          return {x:x, y:y, w:W, d:D, texts:[{x:16, y:14, z:13, t:p.r.no}, {x:W / 2 + 8, y:14, z:fitSize(nm, W - 40, 19), t:nm}],
            keys:keys(m, p.r, (W - best.c * R + R - Iso.KEY) / 2, 38, R, best.c)};
        }).sort(function(a, b){ return a.y - b.y || a.x - b.x; })}]};
    };
  }
  return {list:list, room:room, once:once};
})();
