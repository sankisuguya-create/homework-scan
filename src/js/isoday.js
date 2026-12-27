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
    flip:["座席の向き", [[0, "黒板が上"], [1, "黒板が下（教卓から）"]]]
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
  /* 立体の見た目を選ぶ欄。右の「表示」の中に置く */
  function html(room){
    return ["look", "turn", "tilt", "still"].concat(room ? ["flip"] : []).map(function(k){
      return '<div class="field" role="group" aria-label="' + LISTS[k][0] + '">' + LISTS[k][0] + picks(k) + '</div>'; }).join("");
  }
  function opt(o){ ["look", "turn", "tilt"].forEach(function(k){ o[k] = now[k]; }); o.still = !!now.still; return o; }
  return {now:now, load:load, set:set, picks:picks, html:html, opt:opt};
})();

/* 「この日の表」を立体で並べる置き方。描くのは iso.js、どの印にするかは teacher.js。
   list＝番号順に台を1〜4枚／room＝教室の席の形に1枚。
   once は「一回切り」の置き方：板が児童ごとでなく提出物ごと（縦の列）になり、台は1枚のまま縦に送る */
var IsoDay = (function(){
  var GAP = 54, HEAD = 56;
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
  /* 橋の上の題名。語の切れ目で3行までに分け、一番長い行が短くなる分け方を選ぶ（同じなら行の少ない方）。
     3行に入らない長さは「…」で止める（全部の名は上の一覧に出ている） */
  function width(s){ return Array.from(s).reduce(function(n, c){ return n + (/[\u0020-\u007e\uff61-\uff9f]/.test(c) ? .6 : 1); }, 0); }
  function wrap(name, most){
    var a = Array.from(String(name).trim()), out = null, top = 1e9;
    if(width(a.join("")) > most * 3){ while(width(a.join("")) > most * 3 - 1) a.pop(); a.push("…"); }
    var s = a.join(""), words = window.Intl && Intl.Segmenter ? Array.from(new Intl.Segmenter("ja", {granularity:"word"}).segment(s), function(x){ return x.segment; }) : a;
    /* 1行に入らない語は字で切る。閉じかっこ・長音・助詞の「の」などは行の頭に置かない */
    words = [].concat.apply([], words.map(function(w){ return width(w) > most ? Array.from(w) : [w]; })).reduce(function(o, w){
      if(o.length && /^[)\]）」』】、。・ー…ぁぃぅぇぉっゃゅょァィゥェォッャュョのはがをにへとでも]$/.test(w) && width(o[o.length - 1] + w) <= most) o[o.length - 1] += w; else o.push(w);
      return o;
    }, []);
    (function cut(i, lines){
      if(i === words.length){ var z = Math.max.apply(0, lines.map(width)), v = Math.max(z, most - 1) + lines.length * 1.1 + z * .001 + (width(lines[lines.length - 1]) - width(lines[0])) * .0001; if(v < top){ top = v; out = lines; } return; }
      if(lines.length === 3) return;
      for(var j = i + 1; j <= words.length; j++) cut(j, lines.concat(words.slice(i, j).join("").trim()));
    })(0, []);
    return out || [s];
  }
  /* m＝{roster:[{no,name}], items:[{slot,name,color}], state(no, slot)} */
  function keys(m, r, x, y, gap){
    return m.items.map(function(it, i){
      return {id:r.no + ":" + it.slot, x:x + i * gap, y:y, c:it.color || "yellow", label:r.no + "番 " + r.name + " " + it.name, state:m.state(r.no, it.slot)};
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
  /* m＝{roster, items:[{id, name, color, note}], state(id, no)}。note＝橋の題名の下に出す残りの人数。児童を分けずに台1枚。長いので iso.js の slide で縦に送る */
  function once(m){
    var names = shortNames(m.roster), RH = 54, X = 104, k0 = 18, LH = 18;
    var CW0 = 58, CW1 = 76, heads = m.items.map(function(it){ return wrap(it.name, 5); });
    /* 板の頭は橋の下に入れ、1人目のキーは橋のすぐ手前から始める */
    var HEAD = Math.max.apply(0, heads.map(function(h){ return h.length; })) * LH + 28, y0 = HEAD - 10;
    return function(size){
      /* 横に余りがあれば列を広げ、題名の字を大きくする */
      var CW = Math.max(CW0, Math.min(CW1, Math.floor((size.face - X - 4) / m.items.length))), W = X + m.items.length * CW + 4;
      return {head:{h:HEAD, items:m.items.map(function(it, i){
          var h = heads[i], z = Math.min(16, Math.floor((CW - 6) / Math.max.apply(0, h.map(width)) * 10) / 10), x = X + i * CW, c = x + (CW - 4) / 2, y = (HEAD - h.length * LH - 14) / 2;
          return {group:it.id, x:x, w:CW - 4, label:it.name + " の中身を開く", note:{x:c, y:y + h.length * LH + 7, z:12.5, t:it.note},
            texts:h.map(function(t, j){ return {x:c, y:y + (j + .5) * LH, z:z, t:t}; })}; })},
        boards:[{x:0, y:0, w:W, d:y0 + k0 + m.roster.length * RH + 10,
          texts:[].concat.apply([], m.roster.map(function(r, i){
            var y = y0 + k0 + i * RH + 24;
            return [{x:16, y:y, z:13, t:r.no}, {x:63, y:y, z:fitSize(names[i], 70, 19), t:names[i]}];
          })),
          strips:m.items.map(function(it, i){
            return {x:X + i * CW, y:y0, w:CW - 4, d:k0 + m.roster.length * RH, group:it.id,
              keys:m.roster.map(function(r, j){ return {id:it.id + ":" + r.no, x:(CW - 4 - Iso.KEY) / 2, y:k0 + j * RH, c:it.color, label:r.no + "番 " + r.name + " " + it.name, state:m.state(it.id, r.no)}; })};
          })}]};
    };
  }
  /* seats＝[[番号, 横, 縦], …]（縦は大きいほど後ろ）。flip＝教卓から見た向き。席の無い児童は一番後ろの列に並べる */
  function room(m, seats, flip){
    var names = shortNames(m.roster), R = 50, W = Math.max(112, 9 + m.items.length * R), D = 90, G = 4, pos = {};
    seats.forEach(function(s){ pos[s[0]] = [s[1], s[2]]; });
    var sat = m.roster.filter(function(r){ return pos[r.no]; }), rest = m.roster.filter(function(r){ return !pos[r.no]; });
    /* 机どうしが重ならない一番小さい縮尺。まず横、次に、横で離れていない組を縦で離す */
    var sx = W / 200, sy = D / 200;
    function each(f){ sat.forEach(function(a, i){ sat.slice(i + 1).forEach(function(b){ var p = pos[a.no], q = pos[b.no]; f(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])); }); }); }
    each(function(dx, dy){ if(dy < 30 && dx > 0) sx = Math.max(sx, (W + G) / Math.max(30, dx)); });
    each(function(dx, dy){ if(dx * sx < W + G - .1 && dy > 0) sy = Math.max(sy, (D + G) / Math.max(10, dy)); });
    /* 通路は、班の切れ目が分かる幅（14）まで詰める。その分、キーが大きくなる */
    function squeeze(i, scale, pitch){
      var to = {}, last = null, at = 0;
      sat.map(function(r){ return pos[r.no][i]; }).sort(function(a, b){ return a - b; }).forEach(function(v){
        if(last !== null) at += Math.min((v - last) * scale, pitch + 14);
        to[v] = at; last = v;
      });
      return to;
    }
    var tx = squeeze(0, sx, W + G), ty = squeeze(1, sy, D + G);
    var put = sat.map(function(r){ return {r:r, x:tx[pos[r.no][0]], y:ty[pos[r.no][1]]}; });
    var x0 = Math.min.apply(0, put.map(function(p){ return p.x; })), x1 = Math.max.apply(0, put.map(function(p){ return p.x; }));
    var y0 = Math.min.apply(0, put.map(function(p){ return p.y; })), y1 = Math.max.apply(0, put.map(function(p){ return p.y; }));
    var per = Math.max(1, Math.floor((x1 - x0 + W + G) / (W + G)));
    rest.forEach(function(r, i){ put.push({r:r, x:x0 + (i % per) * (W + G), y:y1 + (1 + Math.floor(i / per)) * (D + G) + 16, out:true}); });
    y1 = Math.max.apply(0, put.map(function(p){ return p.y; }));
    var w = x1 - x0 + W + 20, h = y1 - y0 + D + HEAD + 12;
    return function(){
      return {boards:[{x:0, y:0, w:w, d:h, texts:[{x:w / 2, y:flip ? h - 20 : 21, z:18, t:"黒　板"}],
        strips:put.map(function(p){
          var x = p.x - x0 + 10, y = p.y - y0 + HEAD, nm = names[m.roster.indexOf(p.r)];
          if(flip){ x = w - x - W; y = h - y - D; }
          return {x:x, y:y, w:W, d:D, texts:[{x:16, y:14, z:13, t:p.r.no}, {x:W / 2 + 8, y:14, z:fitSize(nm, W - 40, 19), t:nm}],
            keys:keys(m, p.r, (W - m.items.length * R + R - Iso.KEY) / 2, 38, R)};
        }).sort(function(a, b){ return a.y - b.y || a.x - b.x; })}]};
    };
  }
  return {list:list, room:room, once:once};
})();
