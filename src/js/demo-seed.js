/* デモ版の初期データ。名前は架空。
   過去70日（登校日）ぶんの「記録」行を作って、分析の画面に中身が出るようにする。 */
function demoSeed(){
  if(!P._empty()) return;
  var names = ["あおき はると", "いしかわ めい", "うえだ そうた", "えんどう ゆい", "おおの れん",
    "かとう ひまり", "きむら ゆうと", "くどう あおい", "けんもち りく", "こばやし さくら",
    "さいとう はやと", "しみず こはる", "すずき たいが", "せきぐち みお", "そのだ いつき",
    "たなか ゆな", "ちば けんた", "つじ りこ", "てらだ かいと", "ながい ひなた",
    "にしだ あかり", "ぬまた こうき", "のむら ことね", "はしもと そら", "ひらの ゆづき",
    "ふじい しょう", "ほんだ まな", "まつもと だいち", "みやざき えま", "むらかみ はる",
    "もりた あんな", "やまだ ゆうま", "よしだ かのん"];
  /* 名簿の並びは本物と同じ メアド,学年,組,番号,氏名。メアドはデモ用の架空のもの */
  P.replace("名簿", names.map(function(n, i){
    return ["90" + ("000000" + (i + 1)).slice(-6) + "@kyoiku.edu.nishi.or.jp", 3, 1, i + 1, n];
  }));
  P.replace("係", [["90000002@kyoiku.edu.nishi.or.jp", Domain.termEnd(Domain.jstDate(P.now())), "デモ"],
                   ["90000019@kyoiku.edu.nishi.or.jp", Domain.termEnd(Domain.jstDate(P.now())), ""]]);

  var seed = 7;
  function rnd(){ seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
  var today = Domain.jstDate(P.now());
  var days = [], recs = [], abs = [];
  var d = today, n = 0;
  while(days.length < 70 && n < 110){
    d = Domain.addDays(d, -1); n++;
    var wd = Domain.weekday(d);
    if(wd === "土" || wd === "日") continue;
    days.push(d);
  }
  /* 宿題が無かったのに「いつも出す」で並んだ品目（全員空白）と、係が途中で止めた日 */
  var NONE = {6:[2], 17:[1, 2], 28:[2], 39:[2], 50:[1, 2], 61:[2]}, HALF = {33:2};
  days.reverse().forEach(function(date, di){
    var items = [[1, "漢字ドリル"], [2, "計算ドリル"], [3, "連絡帳"]];
    if(di % 3 === 1) items.push([4, "音読カード"]);
    items.forEach(function(it){ P.append("日の品目", [[date, it[0], it[1]]]); });
    names.forEach(function(_, i){
      var no = i + 1;
      if(no === 12 && di === 6){ abs.push([date, no]); return; }
      var weak = no === 7 || no === 23;
      var row = [date, String(no), "", "", "", "", "", "", "", "", ""], wrote = false;
      items.forEach(function(it){
        if(no === 15 && it[0] === 2) return;
        if((NONE[di] || []).indexOf(it[0]) >= 0 || (HALF[di] === it[0] && no > 5)) return;
        var p = weak ? 0.55 : 0.96;
        if(no === 29 && di >= 66) p = 0;
        else if(no === 29 && di >= 40) p = 0.5;   /* 学期の後半に崩れた子 */
        if(no === 18) p = di < 30 ? 0.6 : 0.96;   /* 持ち直した子 */
        if(it[0] === 2 && Domain.weekday(date) === "月") p -= 0.1;
        var base = weak ? 8 * 60 + 25 : 8 * 60 + 5;
        var m = Math.round(base + rnd() * 20 - 5);
        var hm = "0" + Math.floor(m / 60) + ":" + Domain.pad(m % 60);
        var cell = "○ " + hm;
        if(rnd() > p){
          var r = rnd();
          if(r < 0.2) return;                     /* 空白（押されなかった） */
          cell = (r < 0.75 ? "忘 " : "△ ") + hm;
        }
        row[1 + it[0]] = cell; wrote = true;
      });
      if(wrote) recs.push(row);
    });
  });
  P.append("記録", recs);
  P.append("欠席", abs);
  P.append("免除", [[days[0], "", 15, 2, "計算ドリルは別の課題"]]);
  /* 一回の提出物。1件目は残り1人（押すと裏方へ回るところを試せる） */
  function nos(skip){ return names.map(function(_, i){ return i + 1; }).filter(function(n){ return skip.indexOf(n) < 0; }).join(","); }
  function day(k){ return Domain.addDays(today, k); }
  P.replace("一回の提出物", [
    ["d1", "懇談日時希望書", day(-1), "書類", day(-9), "", "", nos([7]), ""],
    ["d2", "転出予定調査書", day(2), "書類", day(-5), "", "", nos([3, 7, 12, 23, 29, 30]), ""],
    ["d3", "校外学習の承諾書", day(6), "書類", day(-3), "", "", nos([2, 7, 9, 14, 18, 21, 23, 26, 28, 29, 31, 33]), "5"],
    ["d4", "冬休みのめあて", "", "学習 休み明け", day(-2), "", "", "1,2,4,6,8", ""],
    ["d6", "学級写真の申込", day(8), "書類", day(-2), "", "", "1,3,4,8,10,11,16,20", ""],
    ["d7", "読書感想文", day(10), "学習", day(-2), "", "", "4,10,16", ""],
    ["d8", "検尿の容器", day(11), "休み明け", day(-1), "", "", "", ""],
    ["d9", "教材費の振込票", day(14), "書類", day(-1), "", "", "1,6,8,13", ""],
    ["d5", "緊急連絡カード", day(-40), "書類", day(-50), day(-38), "済", nos([]), ""]
  ]);
  P.replace("設定", Domain.DEFAULT_ROWS["設定"].map(function(r){ return r.slice(); }).map(function(r){
    if(r[0] === "集計の開始日") r[1] = days[0];
    return r;
  }));
  pastSeed(Number(Domain.yearStart(today).slice(0, 4)) - 1);
  /* 前の年度（去年の学級）。年度替わりに校務盤が作る写しと同じ形。1〜2月の登校日の記録を入れる */
  function pastSeed(y){
    var old = ["あべ こう", "いのうえ ゆめ", "うちだ りん", "おがわ そうま", "かわい つむぎ", "きのした なお", "くぼ はな", "こんどう けい", "さとう まひろ", "しのはら えいと",
      "すぎもと かなで", "たけだ ひより", "ちかま じん", "てらい すず", "なかの ともき", "にしむら あさひ", "はらだ りお", "ふくい せな", "まるやま いと", "もり たくみ"];
    P.replace("名簿_" + y, old.map(function(n, i){ return ["80" + ("000000" + (i + 1)).slice(-6) + "@kyoiku.edu.nishi.or.jp", 2, 3, i + 1, n]; }));
    P.replace("転入転出_" + y, [["17", "", (y + 1) + "-02-10"]]);
    P.replace("免除_" + y, []); P.replace("座席_" + y, []);
    P.replace("品目_" + y, [["1", "漢字ドリル", "book", "○", "red"], ["2", "音読カード", "paper", "○", "green"]]);
    var ds = [], rs = [], at = (y + 1) + "-01-08";
    for(; at <= (y + 1) + "-02-27"; at = Domain.addDays(at, 1)){
      if(!Domain.schoolDay || Domain.schoolDay(at) !== at) continue;
      ds.push([at, 1, "漢字ドリル"], [at, 2, "音読カード"]);
      old.forEach(function(_, i){
        if(i === 16 && at > (y + 1) + "-02-10") return;
        rs.push([at, String(i + 1)].concat([1, 2].map(function(){ return rnd() < (i === 4 ? 0.6 : 0.94) ? "○ 8:" + (10 + Math.floor(rnd() * 15)) : "忘 8:20"; }), ["", "", "", "", "", "", ""]));
      });
    }
    P.replace("日の品目", ds.concat(P.rows("日の品目"))); P.replace("記録", rs.concat(P.rows("記録")));
    P.append("一回の提出物", [["p1", "学年末アンケート", (y + 1) + "-02-20", "書類", (y + 1) + "-02-06", "", "", "1,2,3,5,6,7,8,9,10,11,12,13,14,15,16,18,19", "17"],
      ["p2", "文集の原稿", (y + 1) + "-01-30", "学習", (y + 1) + "-01-14", (y + 1) + "-02-02", "済", old.map(function(_, i){ return i + 1; }).join(","), ""]]);
  }
}
demoSeed();
