/* 立体の見た目の設定。この端末だけに残す（hs-iso）。「この日の表」と「一回切り」で共用し、形だけ別に持つ */
var IsoLook = (function(){
  var LISTS = {
    form:["表の形", [["table", "表"], ["list", "立体の名簿"], ["room", "立体の座席"]]],
    once:["表の形", [["table", "表"], ["iso", "立体"], ["room", "立体の座席"]]],
    look:["色", [["clay", "素焼き"], ["neon", "ネオン"]]],
    turn:["回す角度", [[0, "0度"], [15, "15度"], [30, "30度"], [45, "45度"]]],
    rturn:["回す角度", [[0, "0度"], [15, "15度"], [30, "30度"], [45, "45度"]]],   /* 座席だけの角度。0度がいちばん大きく映る */
    tilt:["見下ろす高さ", [[35.26, "低め"], [50, "高め"]]],
    still:["動き", [[0, "動く"], [1, "動かない"]]],
    fade:["済んだ所", [[1, "薄くする"], [0, "そのまま"]]],
    flip:["見る向き", [[0, "児童視点"], [1, "教師視点"]]]   /* 児童＝黒板が奥／教師＝黒板が手前。よく切り替えるので、座席の上の帯に出す */
  };
  var now = {form:"table", once:"table", look:"clay", turn:15, rturn:0, tilt:50, still:0, fade:1, flip:0};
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
  /* 表と座席を1回で切り替える。座席から戻る時は、その前に見ていた形へ */
  var from = {};
  function seat(key){
    if(now[key] === "room") set(key, from[key] || "table");
    else{ from[key] = now[key]; set(key, "room"); }
  }
  /* 切り替えのボタン。絵と字は、いま出している形 */
  function seatBtn(key){
    var on = now[key] === "room";
    return '<button class="tbtn seatbtn" data-t="seat" data-fkey="seat" aria-label="表の形：' + (on ? "座席" : "表") + '。押すと' + (on ? "表" : "座席") + 'に替わる">' + icon(on ? "seats" : "check") + (on ? "座席" : "表") + '</button>';
  }
  /* names＝選ぶ物の名を替える時（係の画面） */
  function picks(key, names){
    return '<div class="chips">' + LISTS[key][1].map(function(x, i){
      return '<button class="pick" data-iso="' + key + '" data-v="' + x[0] + '" aria-pressed="' + (now[key] === x[0]) + '">' + (names ? names[i] : x[1]) + '</button>'; }).join("") + '</div>';
  }
  /* 立体の見た目を選ぶ欄。右の「表示」の中に置く。座席の見る向きは、座席の上の帯に置く */
  function html(room){
    return ["look", room ? "rturn" : "turn", "tilt", "still"].map(function(k){
      return '<div class="field" role="group" aria-label="' + LISTS[k][0] + '">' + LISTS[k][0] + picks(k) + '</div>'; }).join("");
  }
  function opt(o){ ["look", "turn", "tilt"].forEach(function(k){ o[k] = now[k]; }); o.still = !!now.still; return o; }
  /* 座席：角度は座席だけの設定。どの角度でも、教室の全体が1画面に入る大きさまで縮める */
  function room(o){ opt(o); o.turn = now.rturn; o.fit = true; return o; }
  return {now:now, load:load, set:set, picks:picks, seat:seat, seatBtn:seatBtn, html:html, opt:opt, room:room};
})();

/* 席の並び（先生の画面）。「今日の表」と「一回切り」で共用し、座席の形を選んだ時に1回だけ読む。年度を替えたら捨てる */
var Seats = {
  list:null, log:[], busy:null,
  load:function(){
    if(!Seats.busy) var p = Seats.busy = call("apiSeats").then(function(r){ if(Seats.busy === p){ Seats.busy = null; Seats.list = r.seats; Seats.log = r.log || []; } }, function(err){ if(Seats.busy === p) Seats.busy = null; throw err; });
    return Seats.busy;
  },
  on:function(date){ return Domain.seatsOn(date, Seats.list, Seats.log); },
  any:function(roster, list){ return roster.some(function(r){ return (list || Seats.list).some(function(s){ return s[0] === r.no; }); }); },
  reset:function(){ Seats.list = Seats.busy = null; Seats.log = []; }
};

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
    /* いちばん大きく映る段の分け方を選ぶ。キーを折ると板が机の形に近づき、間隔を保ったまま全体が縮む */
    return function(size, keySize){
      best = null;
      for(c = m.items.length || 1; c >= Math.min(2, m.items.length || 1); c--){
        var t = plan(c); t.z = keySize ? keySize([{x:0, y:0, w:t.w, d:t.h}]) : -Math.max(t.w, t.h * 1.5);
        if(!best || t.z > best.z + .2) best = t;
      }
      var W = best.W, D = best.D, put = best.put, x0 = best.x0, y0 = best.y0, w = best.w, h = best.h;
      return {boards:[{x:0, y:0, w:w, d:h, texts:[{x:w / 2, y:flip ? h - 20 : 21, z:18, t:"黒　板"}],
        strips:put.map(function(p){
          var x = p.x - x0 + 10, y = p.y - y0 + HEAD, nm = names[m.roster.indexOf(p.r)];
          if(flip){ x = w - x - W; y = h - y - D; }
          return {x:x, y:y, w:W, d:D, texts:nm ? [{x:16, y:14, z:13, t:p.r.no}, {x:W / 2 + 8, y:14, z:fitSize(nm, W - 40, 19), t:nm}] : [{x:W / 2, y:17, z:22, t:p.r.no}],   /* 係の画面で氏名を出せない時は、番号だけを大きく */
            keys:keys(m, p.r, (W - best.c * R + R - Iso.KEY) / 2, 38, R, best.c)};
        }).sort(function(a, b){ return a.y - b.y || a.x - b.x; })}]};
    };
  }
  return {list:list, room:room, once:once};
})();
