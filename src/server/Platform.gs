/* ==================================================================
   Platform.gs — Apps Script の API に触る唯一の場所。

   Api.gs はシートやキャッシュを直接呼ばず、ここの P.… だけを使う。
   デモ版と手元の検査は、同じ名前の P を別に用意して Api.gs を動かす
   （src/js/mock-platform.js、tests/harness.js）。
================================================================== */

var P = (function(){

  function book(){ return SpreadsheetApp.getActive(); }

  /* ── 呼び出し内メモ ────────────────────────────
     google.script.run の1回は GAS の1実行なので、このオブジェクトのメモは
     その api 呼び出しの中だけで効く（TTL も他端末の影響も持たない、鮮度リスクゼロ）。
     sheet() の解決と rows() の内容を覚え、書き込み系はメモ内データも同時に直す
     ——書いた直後の同じ呼び出しでの再読も RPC なしで済む。 */
  var memo = {sheet:{}, data:{}, cache:{}, headOk:null};
  /* 見出しを確かめた表の一覧（名前:列の数）。列を足した版では数が変わるので、また確かめる */
  var HEAD_KEY = "schema:v3";
  function mkey(name, w){ return name + "|" + w; }
  function normRow(row, w){
    var out = [];
    for(var i = 0; i < w; i++) out.push(row[i] == null ? "" : String(row[i]));
    return out;
  }
  /* name のメモ済み行データ（幅ごとに別口）を、書き込んだ内容に合わせて直す */
  function memoSync(name, fn){
    Object.keys(memo.data).forEach(function(k){
      if(k.indexOf(name + "|") === 0) fn(memo.data[k], Number(k.slice(name.length + 1)));
    });
  }

  /* 見出しを確かめるのは、表ごとに6時間に1回だけ。確かめたら、その場で覚える
     （まとめて読んでいる間は hold にためて、preload の終わりに1回で書く） */
  var hold = null;
  function headKnown(name){
    if(!memo.headOk){
      memo.headOk = {};
      try{ (cacheGet(HEAD_KEY) || "").split(",").forEach(function(k){ if(k) memo.headOk[k] = true; }); }catch(err){}
    }
    return !!memo.headOk[name + ":" + width(name)];
  }
  function headMark(name){
    headKnown(name);
    memo.headOk[name + ":" + width(name)] = true;
    var v = Object.keys(memo.headOk).join(",");
    if(hold){ hold.head = v; return; }
    try{ cachePut(HEAD_KEY, v, 21600); }catch(err){}
  }

  /* シートが無ければ見出し付きで作る。列は文字として持つ（日付の自動変換を止める）。
     確認済みの環境では毎回の見出し読み込み RPC を省く */
  function sheet(name){
    var head = Domain.schemaOf(name);   /* 表の定義は Domain が正本 */
    if(!head) throw new Error("知らない表: " + name);
    if(memo.sheet[name]) return memo.sheet[name];
    var ss = book(), sh = ss.getSheetByName(name);
    if(!sh){
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold");
      sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat("@");
      sh.setFrozenRows(1);
      var defs = Domain.DEFAULT_ROWS[name];
      if(defs) sh.getRange(2, 1, defs.length, head.length).setValues(defs);
    }else if(Domain.SCHEMA[name] && !headKnown(name)){   /* 前の年度の写しには触らない */
      var hasHead = sh.getRange(1, 1, 1, head.length).getValues()[0];
      if(String(hasHead[head.length - 1]) === ""){
        if(sh.getMaxColumns() < head.length) sh.insertColumnsAfter(sh.getMaxColumns(), head.length - sh.getMaxColumns());
        sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold");
      }
      headMark(name);
    }
    memo.sheet[name] = sh;
    return sh;
  }

  function width(name){ return Domain.schemaOf(name).length; }

  /* 前の年度の写しがある年度（新しい順）。シートの一覧を読むのは少し遅いので10分覚える */
  function has(name){ return !!book().getSheetByName(name); }
  function years(raw){
    var hit = null;
    try{ hit = raw ? null : cacheGet("years"); }catch(err){}
    if(hit != null) return hit ? hit.split(",").map(Number) : [];
    var out = book().getSheets().map(function(s){ var m = /^名簿_(\d{4})$/.exec(s.getName()); return m ? Number(m[1]) : 0; })
      .filter(Boolean).sort(function(a, b){ return b - a; });
    try{ cachePut("years", out.join(","), 600); }catch(err){}
    return out;
  }

  function rows(name){
    var k = mkey(name, width(name));
    if(memo.data[k]) return memo.data[k];
    var sh = sheet(name), n = sh.getLastRow() - 1;
    var r = n < 1 ? [] : sh.getRange(2, 1, n, width(name)).getValues();
    memo.data[k] = r;
    return r;
  }
  function tail(name, count){
    var sh = sheet(name), last = sh.getLastRow(), n = Math.min(count, last - 1);
    if(n < 1) return [];
    return sh.getRange(last - n + 1, 1, n, width(name)).getValues();
  }
  /* 先頭 n 列だけ読む（「記録」の日付索引など、行を絞るための軽いスキャン）。
     幅ごとにメモに乗るので、同じ呼び出しで二度読まない */
  function cols(name, n){
    var w = width(name);
    if(n >= w) return rows(name);
    var k = mkey(name, n);
    if(memo.data[k]) return memo.data[k];
    var sh = sheet(name), last = sh.getLastRow() - 1;
    var r = last < 1 ? [] : sh.getRange(2, 1, last, n).getValues();
    memo.data[k] = r;
    return r;
  }
  /* 指定したデータ行（0起きの添字の並び）だけ取り、{添字: 行} で返す。
     近い添字は、間の行ごと1つの getRange に束ねる（100行を余分に読むより、1往復ふえる方が遅い）。全幅メモがあればそこから切る */
  function rowsAt(name, idx){
    var out = {}, w = width(name), t = memo.data[mkey(name, w)];
    if(t){
      idx.forEach(function(i){ out[i] = t[i] ? t[i].slice() : null; });
      return out;
    }
    var ord = idx.slice().sort(function(a, b){ return a - b; }), p = 0;
    while(p < ord.length){
      var q = p;
      while(q + 1 < ord.length && ord[q + 1] - ord[q] <= 100) q++;
      var vals = sheet(name).getRange(ord[p] + 2, 1, ord[q] - ord[p] + 1, w).getValues();
      for(var j = p; j <= q; j++) out[ord[j]] = vals[ord[j] - ord[p]];
      p = q + 1;
    }
    return out;
  }
  /* データ行の from 番目（0起き）から終わりまでを、1回で読む。n は全部の行の数 */
  function since(name, from){
    var t = memo.data[mkey(name, width(name))];
    if(t) return {n:t.length, rows:t.slice(from).map(function(r){ return r.slice(); })};
    var sh = sheet(name), n = Math.max(0, sh.getLastRow() - 1);
    return {n:n, rows: n > from ? sh.getRange(from + 2, 1, n - from, width(name)).getValues() : []};
  }
  function append(name, list){
    if(!list.length) return;
    /* rows() はメモ配列そのものを返すので、それをそのまま渡されると
       下の memoSync が配列を足しながら自分を伸ばして止まらなくなる。
       先に別の並びにしておく */
    list = list.slice();
    var sh = sheet(name), w = width(name);
    var r = sh.getLastRow() + 1;
    var rng = sh.getRange(r, 1, list.length, w);
    if(r + list.length - 1 > sh.getMaxRows()) rng.setNumberFormat("@");
    rng.setValues(list.map(function(row){ return normRow(row, w); }));
    dropCache(name);
    memoSync(name, function(arr, w){
      for(var i = 0; i < list.length; i++) arr.push(normRow(list[i], w));
    });
  }
  /* startIdx から連続するデータ行をまとめて書きかえる（1回の setValues） */
  function putRows(name, startIdx, list){
    if(!list.length) return;
    var sh = sheet(name), w = width(name);
    var rng = sh.getRange(startIdx + 2, 1, list.length, w);
    rng.setValues(list.map(function(row){ return normRow(row, w); }));
    dropCache(name);
    memoSync(name, function(arr, w){
      for(var i = 0; i < list.length; i++) arr[startIdx + i] = normRow(list[i], w);
    });
  }
  function replace(name, list){
    /* rows() の返り値（メモ配列）をそのまま渡されると、下の memoSync が
       それを空にして append まで全部消える。先に別の並びにしておく */
    var cp = list.slice();
    var sh = sheet(name), w = width(name), last = sh.getLastRow(), oldN = Math.max(0, last - 1);
    if(cp.length){
      var rng = sh.getRange(2, 1, cp.length, w);
      if(cp.length + 1 > sh.getMaxRows()) rng.setNumberFormat("@");
      rng.setValues(cp.map(function(row){ return normRow(row, w); }));
    }
    if(oldN > cp.length){
      sh.getRange(2 + cp.length, 1, oldN - cp.length, w).clearContent();
    }
    dropCache(name);
    memoSync(name, function(arr, mw){
      arr.length = 0;
      for(var i = 0; i < cp.length; i++) arr.push(normRow(cp[i], mw));
    });
  }

  function cache(){ return CacheService.getScriptCache(); }
  function cacheGet(key){
    if(key in memo.cache) return memo.cache[key];
    var v = cache().get(key);
    memo.cache[key] = v;
    return v;
  }
  function cachePut(key, val, sec){
    var s = String(val);
    memo.cache[key] = s;
    cache().put(key, s, sec);
  }
  function cacheDel(key){
    delete memo.cache[key];
    cache().remove(key);
  }

  /* 一時保存を1回（getAll）でまとめて読み、呼び出し内メモに載せる。names は表の名前か、一時保存の鍵そのもの。
     readers（表の名前 → 読み方）を渡すと、切れていた表をシートから読み、まとめて（putAll）入れ直す。
     切れるのは全部の表がほぼ同時なので、1つずつ入れると、その回だけ往復が表の数だけふえる */
  function preload(names, readers){
    var keys = [HEAD_KEY].concat((names || []).map(function(n){ return CACHED[n] ? "t:" + n : n; }))
      .filter(function(k){ return !(k in memo.cache); });
    if(keys.length) try{
      var got = cache().getAll(keys) || {};
      keys.forEach(function(k){ memo.cache[k] = (k in got) ? got[k] : null; });
    }catch(err){}
    if(!readers) return;
    hold = {head:""};
    var by = {};
    try{
      names.forEach(function(n){
        if(!CACHED[n] || !readers[n] || memo.cache["t:" + n] != null) return;
        var s = JSON.stringify(readers[n]()), sec = ttl(n);
        memo.cache["t:" + n] = s;
        (by[sec] = by[sec] || {})["t:" + n] = s;
      });
      if(hold.head) (by[21600] = by[21600] || {})[HEAD_KEY] = hold.head;
    }finally{ hold = null; }
    Object.keys(by).forEach(function(sec){
      try{ cache().putAll(by[sec], Number(sec)); }
      catch(err){   /* 1つでも大きすぎる（10万バイト超）と全部断られるので、入る物だけ入れる */
        Object.keys(by[sec]).forEach(function(k){ try{ cache().put(k, by[sec][k], Number(sec)); }catch(e){} });
      }
    });
  }
  /* 「欠席」は校務盤もシートへ直接書く（ここの一時保存は消えない）ので、短くして早く追いつく。「設定」の休みの日も校務盤が書くが、当日に急ぐ物ではない。
     OWN はこのアプリしか書かない表。書けば消えるので長く覚える（校務盤が書くようにしたら、ここから外す） */
  var OWN = {"品目":1, "日の品目":1, "未チェック":1, "範囲":1, "範囲の計画":1};
  function ttl(name){ return name === "欠席" ? 45 : OWN[name] ? 600 : 180; }

  /* キャッシュする表（書き込みは必ずここを通るので append/replace/putRows が消す）。
     「欠席」も含め、記録・マスターの変更時は今日の状態キャッシュ（hstate）も同時に消す。 */
  var CACHED = {"名簿":1, "転入転出":1, "品目":1, "設定":1, "免除":1, "係":1, "日の品目":1, "欠席":1, "未チェック":1, "範囲":1, "範囲の計画":1};
  function dropCache(name){
    var ks = [];
    if(CACHED[name]) ks.push("t:" + name);
    if(CACHED[name] || name === "記録") ks.push("hstate");
    if(!ks.length) return;
    ks.forEach(function(k){ memo.cache[k] = null; });   /* この呼び出しの中では「無い」と分かっている */
    if(locked){ ks.forEach(function(k){ locked[k] = true; }); return; }   /* 書き終えてから、まとめて消す（lock） */
    try{ cache().removeAll(ks); }catch(err){}
  }
  /* 「現在の状態に更新」：覚えている表を全部捨てる。シートを手で直した分が、ほかの端末にも出る。more は一緒に捨てる鍵 */
  function forget(more){
    var ks = Object.keys(CACHED).map(function(n){ return "t:" + n; }).concat("hstate", "years", more || []);
    ks.forEach(function(k){ memo.cache[k] = null; });
    try{ cache().removeAll(ks); }catch(err){}
  }
  function cachedRows(name, reader, raw){
    if(raw) return reader();
    var key = "t:" + name, hit = null;
    try{ hit = cacheGet(key); }catch(err){}
    if(hit != null){ try{ return JSON.parse(hit); }catch(err){} }
    var r = reader();
    try{ cachePut(key, JSON.stringify(r), ttl(name)); }catch(err){}
    return r;
  }

  /* 鍵を離す前に、シートへ書き終え（flush）、一時保存を消す。
     先に離すと、次の人が書く前の行を読み、同じ児童の行を二重に足すことがある。
     先に消すと、書き終わる前の中身を、ほかの端末が新しい物として覚えてしまう */
  var locked = null;
  function lock(fn){
    var l = LockService.getScriptLock();
    l.waitLock(20000);
    locked = {};
    try{ return fn(); }
    finally{
      var ks = Object.keys(locked); locked = null;
      try{
        SpreadsheetApp.flush();
        if(ks.length) try{ cache().removeAll(ks); }catch(err){}
      }finally{ l.releaseLock(); }
    }
  }

  function now(){ return Date.now(); }
  function sheetUrl(){ try{ return book().getUrl() || ""; }catch(err){ return ""; } }

  return {rows:rows, tail:tail, cols:cols, rowsAt:rowsAt, since:since,
          append:append, replace:replace, putRows:putRows, cachedRows:cachedRows, preload:preload, forget:forget,
          cacheGet:cacheGet, cachePut:cachePut, cacheDel:cacheDel,
          has:has, years:years,
          lock:lock, now:now, sheetUrl:sheetUrl,
          who:function(){ return Gate.checkAny(); }};
})();

/* 足りない表を作る。読み込み係の hwCheck（配る人がエディタで動かす）が呼ぶ */
function hwTables_(){
  try{ P.cacheDel("schema:v3"); }catch(err){}
  Object.keys(Domain.SCHEMA).forEach(function(name){ P.rows(name); });
  var first = SpreadsheetApp.getActive().getSheetByName("シート1");
  if(first && first.getLastRow() === 0 && SpreadsheetApp.getActive().getSheets().length > 1)
    SpreadsheetApp.getActive().deleteSheet(first);
}

/* ------------------------------------------------------------------
   入口。通らない人には画面もデータも渡さない。
   名簿はページに埋め込まない（ページの控えとして端末に残さないため）。
   画面が開いてから apiToday で取り、サーバが時刻・休業日・欠席を見て渡すか決める。
------------------------------------------------------------------ */
var HW_NEED = 1;   /* 要る読み込み係の版（gas/Loader.gs の HW_LOADER）。足りない時は、先生の画面に「貼り直してください」が出る */
function hwOpen_(e){
  var w = Gate.who();
  if(w.role === "none") return Gate.denyPage(w);
  var q = (e && e.parameter) || {}, url = "";
  var view = (w.role === "staff" && q.view === "teacher") ? "teacher" : "helper";
  try{ url = ScriptApp.getService().getUrl() || ""; }catch(err){}
  /* rel＝この画面の版。画面からの呼び出しに付け、同じ版のサーバ側で動かす。url＝開き直す時の行き先 */
  var boot = {view:view, role:w.role, v:API_VER, rel:HW_NOW.ver, url:url, old:HW_LOADER < HW_NEED};
  var out = HtmlService.createHtmlOutput(HW_NOW.text["Index.html"].replace("<?!= boot ?>", function(){ return JSON.stringify(boot).replace(/</g, "\\u003c"); }))
    .setTitle("宿題チェック")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  try{ out.setFaviconUrl("https://cdn.jsdelivr.net/gh/" + HW_REPO + "@" + HW_NOW.ver + "/icon.png"); }catch(err){ /* アイコンが無くても開く */ }
  return out;
}
