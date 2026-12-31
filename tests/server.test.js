/* サーバ側の決まりを確かめる。  node tests/server.test.js */
const {load, ok, done, throws} = require("./harness");

const T0 = Date.UTC(2026, 8, 24, 23, 30);          /* 日本時間 9/25（金）8:30 */
const JST = (d, hm) => Date.parse(d + "T" + hm + ":00+09:00");

console.log("■ 日付と時刻（日本時間）");
{
  const s = load();
  const D = s.Domain;
  ok("UTC 23:30 は日本時間の翌日", D.jstDate(T0) === "2026-09-25", D.jstDate(T0));
  ok("時刻の文字列", D.jstStamp(T0) === "2026-09-25 08:30:00", D.jstStamp(T0));
  ok("曜日", D.weekday("2026-09-25") === "金");
  ok("月をまたいで日を足す", D.addDays("2026-09-30", 1) === "2026-10-01");
  ok("次の登校日：金→月", D.nextSchoolDay("2026-09-25") === "2026-09-28");
  ok("次の登校日：土→月", D.nextSchoolDay("2026-09-26") === "2026-09-28");
  ok("次の登校日：日→月", D.nextSchoolDay("2026-09-27") === "2026-09-28");
  ok("次の登校日：月→火", D.nextSchoolDay("2026-09-28") === "2026-09-29");
  ok("登校日読み替え：平日はそのまま", D.schoolDay("2026-09-25") === "2026-09-25");
  ok("登校日読み替え：土→月", D.schoolDay("2026-09-26") === "2026-09-28");
  ok("登校日読み替え：日→月", D.schoolDay("2026-09-27") === "2026-09-28");
  ok("分を時刻に", D.hhmm(8 * 60 + 5) === "8:05");
  ok("シートの Date を日付に", D.asDate(new Date(JST("2026-09-25", "00:10"))) === "2026-09-25");
  ok("スラッシュ区切りの日付", D.asDate("2026/9/5") === "2026-09-05");
  ok("開室の境目 8:00", D.openAt(JST("2026-09-25", "08:00")) === true && D.openAt(JST("2026-09-25", "07:59")) === false);
  ok("閉室の境目 14:00", D.openAt(JST("2026-09-25", "13:59")) === true && D.openAt(JST("2026-09-25", "14:00")) === false);
  ok("猶予ありなら14:10まで", D.openAt(JST("2026-09-25", "14:09"), 10) === true && D.openAt(JST("2026-09-25", "14:10"), 10) === false);
  ok("土日は開かない", D.openAt(JST("2026-09-26", "10:00")) === false && D.openAt(JST("2026-09-26", "10:00"), 10) === false && D.openAt(JST("2026-09-27", "12:00")) === false);

  ok("IP許可: 空なら無制限", D.ipAllowed("1.2.3.4", "") === true && D.ipAllowed("x", "  ") === true);
  ok("IP許可: 完全一致", D.ipAllowed("203.0.113.5", "203.0.113.5") === true && D.ipAllowed("203.0.113.6", "203.0.113.5") === false);
  ok("IP許可: CIDR", D.ipAllowed("203.0.113.99", "203.0.113.0/24") === true && D.ipAllowed("203.0.114.1", "203.0.113.0/24") === false);
  ok("IP許可: 並びと端の範囲", D.ipAllowed("10.0.0.1", "203.0.113.5, 10.0.0.0/8") === true
     && D.ipAllowed("0.0.0.0", "0.0.0.0/0") === true && D.ipAllowed("9.9.9.9", "10.0.0.0/8, 203.0.113.5") === false);
  ok("IP許可: 変なIPは合わない", D.ipAllowed("999.1.1.1", "0.0.0.0/0") === false && D.ipAllowed("", "0.0.0.0/0") === false);
  ok("IP許可: 壊れた範囲は無視", D.ipAllowed("1.2.3.4", "abc, 1.2.3.4/99") === false && D.ipAllowed("1.2.3.4", "abc, 1.2.3.4") === true);
}

console.log("■ 係の開閉の境目（nextOpenChange）");
{
  const D = load().Domain;
  /* T0 は 2026-09-25（金）の 8:30 ごろ。週をまたぐ境目の計算を確かめる */
  const b1 = D.nextOpenChange(JST("2026-09-25", "07:59"));
  const p1 = D.jstParts(b1);
  ok("金曜の8:00前 → その日の8:00", p1.wd === 5 && p1.h === 8 && p1.mi === 0, p1);
  const b2 = D.nextOpenChange(JST("2026-09-25", "08:00"));
  const p2 = D.jstParts(b2);
  ok("金曜の8:00ちょうど → 14:00", p2.wd === 5 && p2.h === 14 && p2.mi === 0, p2);
  const b3 = D.nextOpenChange(JST("2026-09-25", "13:59"));
  const p3 = D.jstParts(b3);
  ok("金曜の14:00前 → その日の14:00", p3.wd === 5 && p3.h === 14 && p3.mi === 0, p3);
  const b4 = D.nextOpenChange(JST("2026-09-25", "14:00"));
  const p4 = D.jstParts(b4);
  ok("金曜の14:00ちょうど → 月曜の8:00", p4.wd === 1 && p4.h === 8 && p4.mi === 0, p4);
  const b5 = D.nextOpenChange(JST("2026-09-26", "12:00"));
  const p5 = D.jstParts(b5);
  ok("土曜 → 月曜の8:00", p5.wd === 1 && p5.h === 8 && p5.mi === 0 && p5.d === 28, p5);
  const b6 = D.nextOpenChange(JST("2026-09-28", "07:00"));
  const p6 = D.jstParts(b6);
  ok("月曜の朝 → その日の8:00", p6.wd === 1 && p6.h === 8 && p6.d === 28, p6);
}

function fresh(){
  const s = load();
  s.P._reset();
  s.P._setNow(T0);
  s.P.replace("名簿", [[1, "あお"], [2, "いし"], [3, "うえ"], [19, "てら"]]);
  return s;
}

console.log("■ 新しい行に1回で2マス");
{
  const s = fresh();
  const d = "2026-09-25";
  s.apiMark([{id:"ev-dup-01", date:d, no:2, slot:1, op:"on", at:T0},
             {id:"ev-dup-02", date:d, no:2, slot:2, op:"forgot", at:T0}]);
  const rows = s.P.rows("記録");
  ok("行は1つだけ（二重にならない）", rows.length === 1, rows);
  ok("2マスとも入る", rows[0][2] === "○ 8:30" && rows[0][3] === "忘 8:30", rows[0]);
}

console.log("■ 係の画面");
{
  const s = fresh();
  const st = s.apiToday();
  ok("きょうの日付", st.date === "2026-09-25" && st.wd === "金", st.date);
  ok("「いつも出す」3品目が並ぶ", st.items.map(i => i.name).join() === "漢字ドリル,計算ドリル,連絡帳", st.items);
  ok("開いただけでは数える日にならない（休日に開いても分母が増えない）", s.P.rows("日の品目").length === 0);

  const r = s.apiMark([{id:"ev-000001", date:st.date, no:2, slot:1, op:"on", at:JST(st.date, "08:12"), via:"tap"}]);
  ok("○が付く", r.state.cells["2:1"] === "on", r.state.cells);
  ok("記録は1日×児童ごとの1行", s.P.rows("記録").length === 1 && s.P.rows("記録")[0].slice(0, 2).join() === "2026-09-25,2", s.P.rows("記録"));
  ok("最初の印で、その日が数える日になる", s.P.rows("日の品目").length === 3);
  s.apiMark([{id:"ev-000009", date:st.date, no:3, slot:3, op:"on", at:JST(st.date, "08:12")}]);
  ok("2回目の印では品目は増えない", s.P.rows("日の品目").length === 3);
  ok("セルの形（○と時刻）", s.P.rows("記録")[0][2] === "○ 8:12" && s.P.rows("記録")[1][4] === "○ 8:12", s.P.rows("記録"));
  s.apiMark([{id:"ev-000001", date:st.date, no:2, slot:1, op:"on", at:JST(st.date, "08:12")}]);
  ok("同じ記録を送り直しても増えない", s.P.rows("記録").length === 2 && s.P.rows("記録")[0][2] === "○ 8:12");
  const r2 = s.apiMark([{id:"ev-000002", date:st.date, no:2, slot:1, op:"off", at:JST(st.date, "08:13")}]);
  ok("空白に戻すと外れる", !r2.state.cells["2:1"]);
  ok("空白に戻した印は「消」で残る", s.P.rows("記録")[0][2] === "消 8:13", s.P.rows("記録")[0]);
  const cyc = ["rest", "forgot", "doing"].map((op, i) =>
    s.apiMark([{id:"ev-cyc-0" + i, date:st.date, no:2, slot:2, op, at:JST(st.date, "08:1" + i)}]).state.cells["2:2"]);
  ok("休・忘・△ をそのまま記録する", cyc.join() === "rest,forgot,doing", cyc);
  ok("セルの文字は休・忘・△", s.P.rows("記録")[0][3] === "△ 8:12", s.P.rows("記録")[0]);

  const bad = s.apiMark([
    {id:"ev-000003", date:st.date, no:5, slot:1, op:"on"},
    {id:"ev-000004", date:st.date, no:1, slot:7, op:"on"},
    {id:"ev-000005", date:"2026-09-24", no:1, slot:1, op:"on"},
    {id:"x", date:st.date, no:1, slot:1, op:"on"},
    {id:"ev-000006", date:st.date, no:1, slot:1, op:"zap"}]);
  ok("名簿に無い番号・きょう無い品目・きのう・変なID・変な操作は書かない", s.P.rows("記録").length === 2, s.P.rows("記録"));
  ok("書かなかった分も「処理した」として返す（端末で消せる）", bad.processed.length === 4, bad.processed);

  s.P.replace("記録", []);
  /* 端末の時計が10分進んでいても、送った時の差で直す */
  s.apiMark([{id:"ev-skew-01", date:st.date, no:1, slot:2, op:"forgot", at:T0 + 10 * 60000 - 60000}], T0 + 10 * 60000);
  ok("端末の時計のずれを直して記録する", s.P.rows("記録")[0][3] === "忘 8:29", s.P.rows("記録")[0]);
  s.apiMark([{id:"ev-skew-02", date:st.date, no:1, slot:2, op:"on", at:T0 - 30000}], T0);
  ok("あとで押した方が、いまの状態になる", s.apiToday().cells["1:2"] === "on", s.apiToday().cells);

  s.apiMark([{id:"ev-000007", date:st.date, no:1, slot:1, op:"on", at:JST(st.date, "08:20"), via:"teacher"}]);
  ok("教職員は先生の印を付けられる", s.P.rows("記録")[0][2] === "*○ 8:20", s.P.rows("記録")[0]);
  s.apiMark([{id:"ev-000008", date:st.date, no:3, slot:1, op:"on", at:T0 + 3600e3}]);
  ok("未来の時刻は受け取った時刻にする", s.P.rows("記録").filter(r => r[1] === "3")[0][2] === "○ 8:30", s.P.rows("記録"));
}

console.log("■ 欠席は「休」、免除は係に理由を見せない");
{
  const s = fresh();
  s.apiSetAbsent("2026-09-25", [3]);
  s.apiSaveExemptions([{no:19, slot:2, from:"2026-09-01", to:"2026-09-30", memo:"けが"}]);
  const st = s.apiToday();
  ok("先生が欠席にした子は全品目が「休」", [1, 2, 3].every(n => st.cells["3:" + n] === "rest"), st.cells);
  ok("免除は枠ごとに excused", !!st.excused["19:2"] && !st.excused["19:1"], st.excused);
  const r = s.apiMark([{id:"ev-abs-01", date:st.date, no:3, slot:1, op:"off", at:JST(st.date, "08:10")}]);
  ok("欠席の子でも係が空白に戻せる（消は休より強い）", !r.state.cells["3:1"] && r.state.cells["3:2"] === "rest", r.state.cells);
  ok("理由（メモ）は係に渡さない", JSON.stringify(st).indexOf("けが") < 0);
}

console.log("■ 係が名前をタップして休みを切り替える（apiMark の abs イベント）");
{
  const s = fresh();
  const st = s.apiToday();
  ok("はじめは欠席なし", (st.absent || []).length === 0, st.absent);

  const r = s.apiMark([{id:"ab-000001", date:st.date, no:2, abs:true, at:JST(st.date, "08:30"), via:"tap"}]);
  ok("欠席シートに行が増える", s.P.rows("欠席").some(x => x[0] === st.date && Number(x[1]) === 2), s.P.rows("欠席"));
  ok("state.absent に番号が入る", r.state.absent.indexOf(2) >= 0, r.state.absent);
  ok("その子の全マスが「休」", [1, 2, 3].every(n => r.state.cells["2:" + n] === "rest"), r.state.cells);

  const r2 = s.apiMark([{id:"ab-000002", date:st.date, no:2, abs:false, at:JST(st.date, "08:35"), via:"tap"}]);
  ok("出席に戻すと欠席行が消える", !s.P.rows("欠席").some(x => x[0] === st.date && Number(x[1]) === 2));
  ok("state.absent から消え、マスは元に戻る", r2.state.absent.indexOf(2) < 0 && !r2.state.cells["2:1"], r2.state);

  /* 先に○を付けてから休み→出席に戻すと、押した印が残っている */
  s.apiMark([{id:"ab-000003", date:st.date, no:3, slot:1, op:"on", at:JST(st.date, "08:10"), via:"tap"}]);
  s.apiMark([{id:"ab-000004", date:st.date, no:3, abs:true, at:JST(st.date, "08:20"), via:"tap"}]);
  const r3 = s.apiMark([{id:"ab-000005", date:st.date, no:3, abs:false, at:JST(st.date, "08:40"), via:"tap"}]);
  ok("戻すと押した○が残る", r3.state.cells["3:1"] === "on", r3.state.cells);

  /* 同じ abs:true を2回送っても行は1行だけ（送り直しに強い） */
  s.apiMark([{id:"ab-000006", date:st.date, no:19, abs:true, at:JST(st.date, "08:50"), via:"tap"},
             {id:"ab-000007", date:st.date, no:19, abs:true, at:JST(st.date, "08:50"), via:"tap"}]);
  ok("重複して欠席行が増えない", s.P.rows("欠席").filter(x => Number(x[1]) === 19).length === 1, s.P.rows("欠席"));

  /* rows() の返り値は呼び出し内メモそのもの。それを push/splice して replace に
     戻すと、実機では「メモを空にしてから書き戻す」順で中身ごと消えたことがある */
  s.P.append("欠席", [["2026-09-24", "1"], ["2026-09-23", "5"]]);
  s.apiMark([{id:"ab-000008", date:st.date, no:2, abs:true, at:JST(st.date, "08:55"), via:"tap"}]);
  ok("切替えても他の日の欠席が残る",
     s.P.rows("欠席").some(x => x[0] === "2026-09-24" && Number(x[1]) === 1)
     && s.P.rows("欠席").some(x => x[0] === "2026-09-23" && Number(x[1]) === 5),
     s.P.rows("欠席"));
  ok("今日の欠席も残る", s.P.rows("欠席").some(x => x[0] === st.date && Number(x[1]) === 2), s.P.rows("欠席"));
}

console.log("■ 年度替わり：過年度は控えの名簿で、見るだけ");
{
  const s = load(); s.P._reset(); s.P._setNow(JST("2027-04-20", "08:30"));
  s.P.replace("名簿", [["", 4, 2, 1, "新 一"], ["", 4, 2, 2, "新 二"]]);
  s.P.replace("名簿_2026", [["", 3, 1, 1, "旧 一"], ["", 3, 1, 2, "旧 二"], ["", 3, 1, 3, "旧 三"]]);
  s.P.replace("転入転出_2026", [["3", "", "2026-12-10"]]);
  s.P.replace("品目_2026", [["1", "音読", "book", "○", "green"]]);
  s.P.replace("日の品目", [["2026-05-11", 1, "音読"], ["2027-03-10", 1, "音読"], ["2027-04-12", 1, "漢字ドリル"]]);
  s.P.replace("記録", [["2026-05-11", "1", "忘 8:10"], ["2026-05-11", "3", "○ 8:10"], ["2027-03-10", "1", "○ 8:11"], ["2027-04-12", "1", "○ 8:12"]]);
  s.P.replace("一回の提出物", [["a", "旧の票", "", "", "2026-06-01", "", "", "1", ""], ["b", "新の票", "", "", "2027-04-10", "", "", "2", ""]]);
  s.P.replace("座席", [["1", "10", "20"]]);
  const sheets = JSON.stringify(s.P._db().tables), nm = r => r.map(x => x.name).join();
  ok("控えのある年度を返す", s.apiTeacherHome().years.join() === "2026");
  const d = s.apiPast(2026, "apiTeacherDay", [""]);
  ok("日を選ぶ前は、その年度で最後に提出物があった日", d.date === "2027-03-10" && d.past === 2026, d.date);
  ok("名前は、その年度の名簿（転出した日より後の児童は出ない）", nm(d.roster) === "旧 一,旧 二", d.roster);
  ok("転出する前の日には出る", nm(s.apiPast(2026, "apiTeacherDay", ["2026-05-11"]).roster) === "旧 一,旧 二,旧 三");
  ok("品目の色も、その年度のもの", d.items[0].color === "green", d.items);
  ok("ほかの年度の日は断る", /2026年度の日/.test(throws(() => s.apiPast(2026, "apiTeacherDay", ["2027-04-12"]))));
  const st = s.apiPast(2026, "apiStats", ["", "", "", true]);
  ok("分析は、その年度の中だけを数える", st.from === "2026-04-01" && st.to === "2027-03-31" && st.availableItems.join() === "音読", st);
  ok("一回の提出物も、その年度に作ったものだけ", s.apiPast(2026, "apiForms", []).list.map(f => f.id).join() === "a" && s.apiForms().list.map(f => f.id).join() === "b");
  ok("学期の一覧は、その年度の最後の学期から", s.apiPast(2026, "apiTerm", ["", ""]).from === "2027-01-01");
  ok("席の控えが無ければ、空（今年度の席を出さない）", s.apiPast(2026, "apiSeats", []).seats.length === 0);
  ok("書く口・無い口は断る", ["apiSaveDay", "apiMark", "apiFormMark", "toString"].every(n => /見るだけ/.test(throws(() => s.apiPast(2026, n, [])) || "")));
  ok("控えの無い年度は断る", /控えがありません/.test(throws(() => s.apiPast(2025, "apiForms", []))));
  ok("過年度を見ても、どのシートも変わらない", JSON.stringify(s.P._db().tables) === sheets);
  ok("見た後は今年度に戻る（断った時も）", s.today() === "2027-04-20" && nm(s.apiTeacherDay("").roster) === "新 一,新 二");
  const now = s.apiStats("2026-04-01", "", "", true);
  ok("今年度の分析に、前の年度の記録を混ぜない", now.from === "2027-04-01" && now.availableItems.join() === "漢字ドリル", now.from);
}

console.log("■ 年度替わり：このアプリだけで、控えを作って名簿を入れ替える");
{
  const old = () => { const s = load(); s.P._reset(); s.P._setNow(JST("2027-04-06", "08:30"));
    s.P.replace("名簿", [["11111111@kyoiku.edu.nishi.or.jp", 3, 1, 1, "旧 一"], ["", 3, 1, 2, "旧 二"], ["", 3, 1, 3, "旧 三"]]);
    s.P.replace("転入転出", [["3", "", "2026-12-10"]]); s.P.replace("免除", [["", "", "2", "1", ""]]); s.P.replace("座席", [["1", "10", "20"]]);
    s.P.replace("記録", [["2027-03-10", "1", "○ 8:11"]]); return s; };
  const T = s => JSON.stringify(s.P._db().tables), X = {text:"番号\t氏名\tメール\n1\t新　一\t22222222@kyoiku.edu.nishi.or.jp\n２\t新 二\t", grade:"4", cls:"2"};
  const s = old(), was = {}; ["名簿", "転入転出", "免除", "座席", "品目"].forEach(n => { was[n] = JSON.stringify(s.P.rows(n)); });
  s.P.rows("日の品目"); const t0 = T(s), see = s.apiYearTurn(X);
  ok("見せるだけでは1件も書かない", T(s) === t0 && !see.stop && /2026年度の控えを作る/.test(see.say[0]) && /4年2組の2人/.test(see.say[1]), see);
  const r = s.apiYearTurn(X, see.sig);
  ok("控えは元と同じ中身", Object.keys(was).every(n => JSON.stringify(s.P.rows(n + "_2026")) === was[n]));
  ok("新しい名簿に替わり、番号に付く物は空く。記録と品目は残る", r.roster.map(x => x.name).join() === "新 一,新 二" && ["転入転出", "免除", "座席"].every(n => !s.P.rows(n).length) && s.P.rows("記録").length === 1 && JSON.stringify(s.P.rows("品目")) === was["品目"], r.roster);
  ok("前の年度を見られる", s.apiTeacherHome().years.join() === "2026" && s.apiPast(2026, "apiTeacherDay", [""]).roster[0].name === "旧 一");
  ok("2回目は、前の年度の控えに触らない", (() => { const k = JSON.stringify(s.P.rows("名簿_2026")), a = s.apiYearTurn(X); s.apiYearTurn(X, a.sig); return JSON.stringify(s.P.rows("名簿_2026")) === k; })());
  const h = old(); h.P.replace("名簿_2026", h.P.rows("名簿")); h.P.replace("転入転出_2026", h.P.rows("転入転出")); h.P.replace("転入転出", []);
  h.apiYearTurn(X, h.apiYearTurn(X).sig);
  ok("途中で止まっていても、続きから進む", JSON.stringify(h.P.rows("転入転出_2026")) === was["転入転出"] && JSON.stringify(h.P.rows("座席_2026")) === was["座席"] && h.P.rows("名簿").length === 2);
  const u = old(); u.P.append("記録", [["2027-04-05", "1", "○ 8:11"]]);
  ok("今年度の記録があれば、別の学級には替えない", /別の学級の名簿には替えられません/.test(u.apiYearTurn(X).stop) && !!throws(() => u.apiYearTurn(X, "x")) && !u.P.has("名簿_2026"));
  const S = {text:"1 旧 一\n2 旧 二\n3 旧 三", grade:4, cls:1}; u.apiYearTurn(S, u.apiYearTurn(S).sig);
  ok("持ち上がりなら控えだけを作り、免除と座席を残す", u.P.rows("名簿")[0].join() === "11111111@kyoiku.edu.nishi.or.jp,4,1,1,旧 一" && String(u.P.rows("名簿_2026")[0][1]) === "3" && u.P.rows("座席").length === 1 && u.P.rows("免除").length === 1);
  const m = old(); m.apiYearTurn(S, m.apiYearTurn(S).sig);
  ok("持ち上がりは、同じ児童のアドレスを引き継ぐ", m.P.rows("名簿")[0][0] === "11111111@kyoiku.edu.nishi.or.jp");
  const c = old(), sig = c.apiYearTurn(X).sig; c.P.append("名簿", [["", 3, 1, 4, "旧 四"]]); c.P.append("記録", [["2027-04-05", "1", "○ 8:11"]]);
  ok("見せた後に変わっていれば書かない", !!throws(() => c.apiYearTurn(X, sig)) && !c.P.has("名簿_2026"));
  ok("読めない名簿は、わけを言う", /2回あります/.test(throws(() => c.apiYearTurn({text:"1 あ\n1 い", grade:1, cls:1}))) && /学年と組/.test(throws(() => c.apiYearTurn({text:"1 あ"}))) && /2つ以上の組/.test(throws(() => c.apiYearTurn({text:"4\t1\t1\tあ\n4\t2\t1\tい"}))) && /番号の読めない/.test(throws(() => c.apiYearTurn({text:"あ い", grade:1, cls:1}))));
}

console.log("■ 応答の版（API_VER）と棚卸し");
{
  const s = fresh();
  ok("apiToday は版番号を返す", s.apiToday().v === s.API_VER, s.apiToday().v);
  ok("apiMark も版番号を返す", s.apiMark([]).v === s.API_VER);
  ok("apiTeacherDay も", s.apiTeacherDay("").v === s.API_VER);
  ok("apiSetup も", s.apiSetup().v === s.API_VER);
  ok("apiStats も", s.apiStats().v === s.API_VER);
  const src = n => require("fs").readFileSync(__dirname + "/../" + n, "utf8");
  const names = /\["apiToday"[\s\S]*?\]/.exec(src("src/js/mock-run.js"))[0].match(/api\w+/g);
  ok("画面が呼ぶ関数は、すべて function で宣言されている", names.every(n => new RegExp("^function " + n + "\\(", "m").test(src("src/server/Api.gs"))), names);
  const lg = s.apiLogs();
  ok("apiLogs は {v, list} の形", lg.v === s.API_VER && Array.isArray(lg.list), lg);
  ok("係の応答に未使用の now は無い", s.apiToday().now === undefined);
  ok("設定の応答に未使用の url は無い", s.apiSetup().url === undefined);
}

console.log("■ 呼び出し内メモ（A2）");
{
  const a = fresh(), b = fresh();
  b.P._setMemo(false);
  /* 同じ下ごしらえで、メモ経路と非経路の api 応答が一致する */
  const sa = a.apiToday(), sb = b.apiToday();
  ok("apiToday が一致", JSON.stringify(sa) === JSON.stringify(sb));
  ok("apiTeacherDay が一致", JSON.stringify(a.apiTeacherDay("")) === JSON.stringify(b.apiTeacherDay("")));
  ok("apiSetup が一致", JSON.stringify(a.apiSetup()) === JSON.stringify(b.apiSetup()));
  ok("apiStats が一致", JSON.stringify(a.apiStats()) === JSON.stringify(b.apiStats()));
  /* 書き込み直後の同じ呼び出しでの再読もメモ同期で正しい */
  const e = {id:"m-000001", date:sa.date, no:1, slot:1, op:"on", at:JST(sa.date, "08:10"), via:"tap"};
  a.apiMark([e]); b.apiMark([e]);
  ok("書き込み後の apiToday.cells が一致",
    JSON.stringify(a.apiToday().cells) === JSON.stringify(b.apiToday().cells));
}

console.log("■ 記録の行が日付順でなくても索引で正しい行を書き直す（A1+P2）");
{
  const s = fresh();
  const d0 = s.apiToday().date;
  const past = s.Domain.addDays(d0, -3);
  s.apiSaveDay(past, [{slot:1, name:"漢字"}, {slot:2, name:"計算"}]);
  /* 対象日の行が他の日の行に挟まれた配置（列がずれないかの確かめ） */
  s.P.append("記録", [
    [d0,   "1", "○ 8:00", "", "", "", "", "", "", "", ""],
    [past, "2", "", "", "", "", "", "", "", "", ""],
    [d0,   "2", "", "", "", "", "", "", "", "", ""],
    [past, "1", "", "", "", "", "", "", "", "", ""],
    [d0,   "3", "△", "", "", "", "", "", "", "", ""]
  ]);
  /* 先生が過去の日のマスを直す → 添字3の行の枠2だけが変わるはず */
  const r = s.apiMark([{id:"t-000001", date:past, no:1, slot:2, op:"forgot", at:JST(past, "08:30"), via:"teacher"}]);
  ok("受理された", r.processed.indexOf("t-000001") >= 0, r);
  const rows = s.P.rows("記録");
  ok("過去の日の行（添字3）の枠2が 忘 になる", rows[3][3] === "*忘", rows[3]);
  ok("他の日の行は変わらない", rows[0][3] === "" && rows[2][3] === "" && rows[4][3] === "", rows);
  ok("行数が増えない", rows.length === 5, rows.length);
  /* 索引経由の読み取りできょうの行だけが見える */
  const st2 = s.apiToday();
  ok("きょうのセルが読める", st2.cells["1:1"] === "on" && st2.cells["3:1"] === "doing", st2.cells);
  ok("過去の日の変更はきょうの表に出ない", st2.cells["1:2"] === undefined, st2.cells);
  ok("先生の画面では過去の変更が見える", s.apiTeacherDay(past).cells["1:2"].state === "forgot",
     s.apiTeacherDay(past).cells["1:2"]);
}

console.log("■ 小表のキャッシュ（P1）");
{
  const a = fresh(), b = fresh();
  b.P._setCache(false);
  ok("キャッシュ経路と非経路で apiToday が一致",
    JSON.stringify(a.apiToday()) === JSON.stringify(b.apiToday()));
  ok("apiTeacherDay が一致",
    JSON.stringify(a.apiTeacherDay("")) === JSON.stringify(b.apiTeacherDay("")));
  /* 書き込みは P の append/replace/putRows が消すので、保存直後に新しい値が見える */
  a.apiSaveSettings({ratePct:70, streakMin:5, showNames:false, from:"", netIps:""});
  ok("設定保存後の apiToday に反映（名前を出さない）",
    a.apiToday().roster.every(x => x.name === ""), a.apiToday().roster);
  a.apiSaveDay("2026-09-26", [{slot:1, name:"漢字"}]);
  ok("品目保存後の apiTeacherDay は新しい品目",
    a.apiTeacherDay("2026-09-26").items.length === 1);
}

console.log("■ 先生のマス直しは1往復（apiMark の day 応答）");
{
  const s = fresh();
  const d0 = s.apiToday().date;
  const past = s.Domain.addDays(d0, -2);
  s.apiSaveDay(past, [{slot:1, name:"漢字"}, {slot:2, name:"計算"}]);
  const r = s.apiMark([{id:"t-900001", date:past, no:2, slot:2, op:"forgot", at:JST(past, "08:30"), via:"teacher"}]);
  ok("apiMark が直した日の表を返す", r.day && r.day.date === past, r.day && r.day.date);
  ok("直した印が表に入っている", r.day.cells["2:2"].state === "forgot", r.day.cells["2:2"]);
  ok("apiTeacherDay と同じ内容", JSON.stringify(r.day) === JSON.stringify(s.apiTeacherDay(past)));
}

console.log("■ 先生が品目・名簿・過去の日を直す");
{
  const s = fresh();
  const day = s.apiSaveDay("2026-09-25", [{slot:1, name:"漢字ドリル"}, {slot:4, name:"音読カード"}]);
  ok("その日の品目を入れ替える", day.items.map(i => i.slot).join() === "1,4", day.items);
  ok("係の画面にも出る", s.apiToday().items.map(i => i.name).join() === "漢字ドリル,音読カード");
  s.apiSaveDay("2026-09-25", []);
  ok("品目を0にした日は「提出物なし」", s.apiToday().items.length === 0 && s.P.rows("日の品目").length === 1);

  /* 「きょうとあした」画面の前提：あしたは未決定で品目が空、決めると hasDay になる */
  const tm = s.apiTeacherDay("2026-09-26");
  ok("あしたはまだ決まっていない", tm.hasDay === false && tm.items.length === 0, tm);
  const tm2 = s.apiSaveDay("2026-09-26", [{slot:2, name:"計算ドリル"}]);
  ok("あしたの宿題を先に決められる", tm2.hasDay === true && tm2.items.length === 1 && tm2.items[0].name === "計算ドリル", tm2.items);
  ok("あしたを決めても、きょうの「提出物なし」は変わらない", s.apiToday().items.length === 0);

  s.apiSaveDay("2026-09-24", [{slot:1, name:"漢字ドリル"}]);
  s.apiMark([{id:"ev-past-01", date:"2026-09-24", no:1, slot:1, op:"on", at:T0, via:"teacher"}]);
  const row = s.P.rows("記録").filter(r => r[0] === "2026-09-24")[0];
  ok("先生は前の日に印を付けられる（先生の印として残る）", row && row[0] === "2026-09-24" && row[2] === "*○", row);
  ok("先生の画面は理由と時刻まで持つ", s.apiTeacherDay("2026-09-24").cells["1:1"].via === "teacher");
  s.P.append("記録", [["2026-09-24", "2", "○ 8:40", "", "", "", "", "", "", "", ""]]);
  s.apiMark([{id:"ev-past-03", date:"2026-09-24", no:2, slot:1, op:"forgot", at:T0, via:"teacher"}]);
  ok("前の日の直しはあと勝ち（係の印を上書きする）",
     s.apiTeacherDay("2026-09-24").cells["2:1"].state === "forgot");
  ok("直す前の係の印は残らない（セル上書き）", s.P.rows("記録").filter(r => r[0] === "2026-09-24" && r[1] === "2")[0][2] === "*忘");
  s.apiSaveDay("2026-05-12", [{slot:1, name:"漢字ドリル"}]);
  s.apiMark([{id:"ev-past-02", date:"2026-05-12", no:1, slot:1, op:"on", via:"teacher"}]);
  ok("先生は今年度の何か月も前の日も直せる", s.P.rows("記録").some(r => r[0] === "2026-05-12" && r[2] === "*○"));
  s.apiSaveDay("2026-03-31", [{slot:1, name:"漢字ドリル"}]);
  ok("前の年度の日は直せない", (s.apiMark([{id:"ev-past-04", date:"2026-03-31", no:1, slot:1, op:"on", via:"teacher"}]), !s.P.rows("記録").some(r => r[0] === "2026-03-31")));

  /* 名簿は「名簿」シートが正本（サイトでは編集しない）。算数TA式の列と旧式の両方を読む */
  s.P.replace("名簿", [["12345678@kyoiku.edu.nishi.or.jp", 3, 1, 2, "いし"],
                       [1, "あお"],
                       ["87654321@kyoiku.edu.nishi.or.jp", 3, 1, 1, "だぶり"],
                       [0, "x"]]);
  const su = s.apiSetup();
  ok("名簿は番号順・重複と0番を捨てる", su.roster.map(r => r.no).join() === "1,2", su.roster);
  ok("メアド列つきの行はメアドを持つ", su.roster[1].email === "12345678@kyoiku.edu.nishi.or.jp" && su.roster[0].email === "", su.roster);
  const sl = s.apiSaveSlots([{slot:1, name:"漢字", icon:"book", daily:true}, {slot:2, name:"", icon:"calc", daily:true}, {slot:3, icon:"evil"}]);
  ok("名前の無い枠は「いつも出す」にしない", sl.slots[1].daily === false && sl.slots[0].daily === true, sl.slots.slice(0, 2));
  ok("知らないアイコンは既定に戻す", sl.slots[2].icon === "note", sl.slots[2]);
  const se = s.apiSaveSettings({ratePct:70, streakMin:2, showNames:false, from:"2026/9/1", netIps:"203.0.113.0/24, 210.1.2.3"});
  ok("設定を保存", se.settings.ratePct === 70 && se.settings.streakMin === 2 && se.settings.from === "2026-09-01"
     && se.settings.netIps === "203.0.113.0/24, 210.1.2.3", se.settings);
  ok("氏名を出さない設定では係の画面に名前が来ない", s.apiToday().roster.every(r => r.name === ""));
  ok("校内のIPの設定は画面に送らない", !/203\.0\.113|210\.1\.2/.test(JSON.stringify(s.apiToday())));
}

console.log("■ 分析");
{
  const s = fresh();
  const d = ["2026-09-21", "2026-09-22", "2026-09-23", "2026-09-24"];
  d.forEach(x => s.apiSaveDay(x, [{slot:1, name:"漢字ドリル"}, {slot:2, name:"計算ドリル"}]));
  /* 「記録」はセルが最後の状態を持つので、書くのは各マスの最終形だけ */
  const rows = [];
  const cell = (date, no, slot, txt) => {
    let r = rows.find(r => r[0] === date && String(r[1]) === String(no));
    if(!r){ r = [date, String(no), "", "", "", "", "", "", "", "", ""]; rows.push(r); }
    r[1 + slot] = txt;
  };
  d.forEach(x => { cell(x, 1, 1, "○ 8:00"); cell(x, 1, 2, "○ 8:10"); });
  cell(d[0], 2, 1, "○ 8:30"); cell(d[0], 2, 2, "○ 8:30");
  cell(d[1], 2, 1, "忘"); cell(d[2], 2, 1, "△");
  cell(d[3], 2, 1, "消");                    /* 出してから取消 → 最後は空白 */
  cell(d[0], 3, 1, "○ 8:00"); cell(d[1], 3, 1, "○ 8:20"); cell(d[2], 3, 1, "*○ 15:00");
  s.P.append("記録", rows);
  s.apiSetAbsent(d[3], [3]);
  s.apiSaveExemptions([{no:3, slot:2}]);
  const r = s.apiStats();
  const by = {}; r.students.forEach(x => by[x.no] = x);
  ok("既定はきのうまで（きょうの 9/25 は入れない）", r.to === "2026-09-24" && r.dates.length === 4, r.dates);
  ok("全部出した子は 100%", by[1].rate === 1 && by[1].flag === false, by[1]);
  ok("平均時刻", by[1].avg === "8:05", by[1].avg);
  ok("2番は 2/8、続けて3日出ていない", by[2].submitted === 2 && by[2].required === 8 && by[2].streak === 3 && by[2].flag, by[2]);
  ok("忘・△は未提出として数え、数も出す", by[2].forgot === 1 && by[2].doing === 1, by[2]);
  ok("「消」（空白に戻した印）は空白として読む", by[2].submitted === 2);
  ok("免除と欠席の日は分母から外す（3番は 3/3、欠席は休の数に入れない）", by[3].required === 3 && by[3].submitted === 3 && by[3].rest === 0, by[3]);
  ok("先生が後から付けた印は時刻の平均に入れない", by[3].avg === "8:10", by[3].avg);
  ok("品目ごとの数", by[2].perItem["漢字ドリル"].sub === 1 && by[2].perItem["漢字ドリル"].req === 4, by[2].perItem);
  /* 児童の詳細画面が使う：品目ごとの状態別の数・時刻・順位、クラスの代表値 */
  ok("品目ごとの状態別の数", by[2].perItem["漢字ドリル"].forgot === 1 && by[2].perItem["漢字ドリル"].doing === 1
     && by[2].perItem["漢字ドリル"].rest === 0 && by[2].perItem["計算ドリル"].forgot === 0, by[2].perItem);
  ok("品目ごとの率・時刻・先生の印を除く", by[1].perItem["漢字ドリル"].rate === 1 && by[1].perItem["漢字ドリル"].avg === "8:00"
     && by[3].perItem["漢字ドリル"].avg === "8:10", by[3].perItem);
  ok("品目ごとの順位（同率は同じ番号・空白も分母に入るので19番は最下位）", by[1].perItem["漢字ドリル"].rank === 1
     && by[3].perItem["漢字ドリル"].rank === 1 && by[2].perItem["漢字ドリル"].rank === 3
     && by[19].perItem["漢字ドリル"].rank === 4, by[19].perItem["漢字ドリル"]);
  ok("免除だけの品目は持たない", !by[3].perItem["計算ドリル"], by[3].perItem);
  ok("全体の順位（出すべき数 0 の子だけ対象外）", by[1].rank === 1 && by[3].rank === 1 && by[2].rank === 3
     && by[19].rank === 4 && r.classAgg.rankN === 4, {r3:by[3].rank, r19:by[19].rank});
  ok("忘・時刻の順位（少ない・早いが先頭・時刻なしは対象外）", by[3].rankForgot === 1 && by[1].rankForgot === 1 && by[2].rankForgot === 4
     && by[19].rankForgot === 1 && by[19].rankTime == null
     && by[3].rankTime === 2 && by[1].rankTime === 1 && by[2].rankTime === 3, {t3:by[3].rankTime, t1:by[1].rankTime, t2:by[2].rankTime});
  ok("クラスの代表値", Math.abs(r.classAgg.rateMean - 0.5625) < 1e-9 && r.classAgg.rateMed === 0.625
     && Math.abs(r.classAgg.forgotMean - 0.25) < 1e-9 && r.classAgg.timeN === 3, r.classAgg);
  ok("クラスの品目ごとの平均", r.itemClass["漢字ドリル"].n === 4 && Math.abs(r.itemClass["漢字ドリル"].rateMean - 0.5625) < 1e-9
     && r.itemClass["計算ドリル"].n === 3 && Math.abs(r.itemClass["計算ドリル"].rateMean - 0.4166666666666667) < 1e-9, r.itemClass);
  const kanji = s.apiStats("", "", "漢字ドリル");
  const math = s.apiStats("", "", "計算ドリル");
  const k1 = kanji.students.find(x => x.no === 1), m1 = math.students.find(x => x.no === 1);
  ok("品目別の分母・提出数・時刻を分離", k1.required === 4 && k1.submitted === 4 && k1.avg === "8:00" && m1.avg === "8:10");
  ok("忘・△は該当品目にだけ計上", kanji.students.find(x => x.no === 2).forgot === 1 && math.students.find(x => x.no === 2).forgot === 0 && math.students.find(x => x.no === 2).doing === 0);
  ok("品目別でも欠席・免除を除外", kanji.students.find(x => x.no === 3).required === 3 && math.students.find(x => x.no === 3).required === 0);
  ok("免除された品目も選択肢に残る", math.availableItems.includes("計算ドリル"));
  ok("初回表示は一品目、明示した全品目は合算", s.apiStats("", "", null).item === "漢字ドリル" && s.apiStats("", "", "").students.find(x => x.no === 1).required === 8);
  const missing = s.apiStats("", "", "連絡帳");
  ok("期間内にない品目は合算へ戻さず空集計", missing.dates.length === 0 && missing.students.every(x => x.required === 0 && x.rate === null && !x.flag));
  const r2 = s.apiStats("2026-09-23", "2026-09-24");
  ok("期間を絞れる", r2.dates.join() === "2026-09-23,2026-09-24");
  s.apiSaveDay("2026-09-22", []);
  ok("「提出物なし」にした日は数えない", s.apiStats().dates.length === 3);
  s.apiSaveDay("2026-09-23", [{slot:1, name:"連絡帳"}]);
  const separate = s.apiStats("", "", "漢字ドリル");
  ok("同じ枠でも違う品目名を混ぜない", separate.dates.join() === "2026-09-21,2026-09-24" && separate.students.find(x => x.no === 1).required === 2);
  ok("品目がない日は連続未提出を増やさない", separate.students.find(x => x.no === 2).streak === 1);
  ok("期間内の過去の品目名も選択できる", separate.availableItems.includes("連絡帳"));
}

console.log("■ 関門（アカウントで役を分ける）");
{
  const s = load({gate:true});
  s.P._reset(); s.P._setNow(T0);
  s.P.replace("名簿", [["12345678@kyoiku.edu.nishi.or.jp", 3, 1, 1, "あお"],
                       ["87654321@kyoiku.edu.nishi.or.jp", 3, 1, 2, "いし"]]);
  const as = (e, fn) => { s.EMAIL = e; return throws(fn); };
  const KID = "12345678@kyoiku.edu.nishi.or.jp", KID2 = "87654321@kyoiku.edu.nishi.or.jp";
  const SEN = "tanaka@edu.nishi.or.jp";
  ok("係に登録していない児童は係の画面も開けない", !!as(KID, () => s.apiToday()));
  ok("教職員ドメインでも8桁の数字は通さない", !!as("12345678@edu.nishi.or.jp", () => s.apiToday()));
  ok("メールが取れないと通さない", !!as("", () => s.apiToday()));
  ok("よそのドメインは通さない", !!as("sensei@gmail.com", () => s.apiToday()));
  ok("末尾だけ似たドメインは通さない", !!as("a@xedu.nishi.or.jp", () => s.apiToday()));
  ok("教職員は通る", as(SEN, () => s.apiToday()) === null);
  s.EMAIL = SEN;
  s.apiSaveHelpers([1]);
  ok("名簿の番号で選んだ係の児童は係の画面を開ける", as(KID, () => s.apiToday()) === null);
  ok("登録していない児童は開けない", !!as(KID2, () => s.apiToday()));
  ["apiSetup", "apiStats", "apiLogs", "apiTeacherDay", "apiTerm", "apiSaveDays", "apiForms", "apiFormSave", "apiFormMark", "apiFormMove"].forEach(f =>
    ok("係の児童は " + f + " を呼べない", /先生のアカウント/.test(as(KID, () => s[f]()) || "")));
  ok("係の児童は係の指定を変えられない", !!as(KID, () => s.apiSaveHelpers([2])) && !s.P.rows("係").some(r => r[0] === KID2));
  s.EMAIL = KID;
  s.apiMark([{id:"kid-00001", date:"2026-09-25", no:1, slot:1, op:"on", at:T0, via:"teacher"}]);
  ok("係の児童の印は先生の印にならない", s.P.rows("記録")[0][2] === "○ 8:30", s.P.rows("記録")[0]);
  s.apiMark([{id:"kid-00002", date:"2026-09-24", no:1, slot:1, op:"on", at:T0}]);
  ok("係の児童は前の日を直せない", s.P.rows("記録").length === 1);
  ok("全角の＠でも寄せて比べる", s.Gate.judge("ＴＡＮＡＫＡ＠edu.nishi.or.jp").ok === true);
  ok("係の児童の役", s.Gate.who().role === "helper");
}

console.log("■ 係の児童のアカウント（係シート）");
{
  const s = load({gate:true});
  s.P._reset(); s.P._setNow(T0);           /* 日本時間 2026-09-25 → 学期末は 2026-12-31 */
  s.P.replace("名簿", [[1, "あお"], [2, "いし"]]);
  s.P.replace("係", [["12345678@kyoiku.edu.nishi.or.jp", "2026-12-31", "テスト係"],
                     ["87654321@kyoiku.edu.nishi.or.jp", "2026-09-24", "期限切れ"],
                     ["55555555@kyoiku.edu.nishi.or.jp", "", "期限なし"]]);

  s.EMAIL = "12345678@kyoiku.edu.nishi.or.jp";
  ok("係リストの児童は helper", s.Gate.who().role === "helper", s.Gate.who());
  ok("係はきょうの表を見られる", throws(() => s.apiToday()) === null);
  const hp = s.apiMark([{id:"hp-000001", date:"2026-09-25", no:1, slot:1, op:"on", at:JST("2026-09-25","08:30"), via:"tap"}]);
  ok("係もタップを書ける", hp.state.cells["1:1"] === "on", hp.state.cells);
  s.apiMark([{id:"hp-000002", date:"2026-09-24", no:1, slot:1, op:"on", at:JST("2026-09-24","08:30"), via:"tap"}]);
  ok("きのう分は書けない（本日だけ）", s.P.rows("記録").length === 1);
  ok("先生の口は呼べない", !!throws(() => s.apiSetup()));

  s.EMAIL = "87654321@kyoiku.edu.nishi.or.jp";
  ok("期限切れの係は入れない", s.Gate.who().role === "none" && !!throws(() => s.apiToday()));
  s.EMAIL = "55555555@kyoiku.edu.nishi.or.jp";
  ok("期限の無い行は開けない（閉じる側）", s.Gate.who().role === "none");
  s.EMAIL = "99999999@kyoiku.edu.nishi.or.jp";
  ok("リストにない児童は入れない", s.Gate.who().role === "none" && !!throws(() => s.apiToday()));
  s.EMAIL = "tanaka@edu.nishi.or.jp";
  ok("先生はそのまま staff", s.Gate.who().role === "staff" && throws(() => s.apiToday()) === null);
}

console.log("■ 係の期限は学期末が上限");
{
  const s = load({gate:true});
  s.P._reset(); s.P._setNow(T0);
  s.EMAIL = "tanaka@edu.nishi.or.jp";
  s.P.replace("名簿", [["12345678@kyoiku.edu.nishi.or.jp", 3, 1, 1, "あお"],
                       ["87654321@kyoiku.edu.nishi.or.jp", 3, 1, 2, "いし"],
                       ["55555555@kyoiku.edu.nishi.or.jp", 3, 1, 3, "うえ"],
                       [4, "めあどなし"]]);
  s.P.replace("係", [["12345678@kyoiku.edu.nishi.or.jp", "2026-10-15", "引き継ぎメモ"]]);
  const r = s.apiSaveHelpers([1, 2, 4, 9]);                    // 4=メアド無し、9=名簿外
  ok("名簿の番号で係を選ぶ（メアド無し・名簿外は選べない）", r.helpers.length === 2, r.helpers);
  ok("シートには名簿のメアドが書かれる", s.P.rows("係").every(x => String(x[0]).indexOf("@") > 0), s.P.rows("係"));
  ok("すでに係の子は期限とメモが残る", r.helpers[0].until === "2026-10-15" && s.P.rows("係").some(x => x[2] === "引き継ぎメモ"), r.helpers);
  ok("新しく選んだ子の期限は学期末が上限", r.helpers[1].until === "2026-12-31", r.helpers);
  const rr = s.apiSaveHelpers([1, 3], "2026-10-20");
  ok("新しく選んだ子には早い期限を入れられる", rr.helpers[1].until === "2026-10-20", rr.helpers);
  ok("すでに係の子は指定の日付に変わらない", rr.helpers[0].until === "2026-10-15", rr.helpers);

  s.apiSaveHelpers([2]);                                       // 2番（学期末まで）で切替を試す
  s.EMAIL = "87654321@kyoiku.edu.nishi.or.jp";
  s.P._setNow(JST("2026-12-31", "20:00"));       /* 日本時間 12/31 */
  ok("学期末当日は開ける", s.Gate.who().role === "helper");
  s.P._setNow(JST("2027-01-01", "08:00"));       /* 日本時間 1/1 */
  ok("学期を越えると失効する", s.Gate.who().role === "none" && !!throws(() => s.apiToday()));

  s.EMAIL = "tanaka@edu.nishi.or.jp";
  const r2 = s.apiSaveHelpers([3]);
  ok("新学期に保存し直すと次の学期末になる（期限切れは延びる）", r2.helpers[0].until === "2027-03-31", r2.helpers);
  s.EMAIL = "55555555@kyoiku.edu.nishi.or.jp";
  ok("再登録すれば開ける", s.Gate.who().role === "helper");
}

console.log("■ 係の画面は 8:00〜14:00（日本時間）だけ");
{
  const s = load({gate:true});
  s.P._reset(); s.P._setNow(JST("2026-09-25", "07:30"));
  s.P.replace("名簿", [["12345678@kyoiku.edu.nishi.or.jp", 3, 1, 1, "あお"],
                       [2, "いし"]]);
  s.EMAIL = "tanaka@edu.nishi.or.jp";
  s.apiSaveHelpers([1]);
  const KID = "12345678@kyoiku.edu.nishi.or.jp";

  s.EMAIL = KID;
  ok("8:00より前は閉室（closed を返す）", s.apiToday().closed === true);
  ok("8:00より前は書けない", s.apiMark([{id:"h-000001", date:"2026-09-25", no:1, slot:1, op:"on", at:JST("2026-09-25","07:59")}]).closed === true
                            && s.P.rows("記録").length === 0);

  s.P._setNow(JST("2026-09-25", "08:00"));
  ok("8:00ちょうどに開く", s.apiToday().date === "2026-09-25");

  s.P._setNow(JST("2026-09-25", "14:05"));
  ok("14:00を過ぎると係は読めない", s.apiToday().closed === true);
  const late = s.apiMark([{id:"h-000002", date:"2026-09-25", no:1, slot:1, op:"on", at:JST("2026-09-25","13:59")}]);
  ok("閉室直後の10分は、直前に押した分を受ける", late.state && late.state.cells["1:1"] === "on", late);

  s.P._setNow(JST("2026-09-25", "14:11"));
  const out = s.apiMark([{id:"h-000003", date:"2026-09-25", no:1, slot:2, op:"on", at:JST("2026-09-25","14:11")}]);
  ok("猶予を越えると書けない", out.closed === true && s.P.rows("記録")[0][3] === "", s.P.rows("記録"));

  s.EMAIL = "tanaka@edu.nishi.or.jp";
  ok("先生は時間外でもきょうの表を見られる", s.apiToday().date === "2026-09-25" && s.apiToday().cells["1:1"] === "on");
  const fix = s.apiMark([{id:"t-000001", date:"2026-09-25", no:1, slot:2, op:"forgot", at:JST("2026-09-25","14:11"), via:"teacher"}]);
  ok("先生は時間外でも直せる", !fix.closed && s.P.rows("記録")[0][3] === "*忘 14:11", s.P.rows("記録")[0]);

  s.EMAIL = KID;
  s.P._setNow(JST("2026-09-26", "10:00"));
  ok("土曜は終日閉室", s.apiToday().closed === true
     && s.apiMark([{id:"h-000004", date:"2026-09-26", no:1, slot:1, op:"on", at:JST("2026-09-26","10:00")}]).closed === true);
  s.P._setNow(JST("2026-09-27", "08:00"));
  ok("日曜の8:00も開かない", s.apiToday().closed === true);
  s.P._setNow(JST("2026-09-28", "08:00"));
  ok("月曜の8:00にはまた開く（金曜の行はそのまま）",
     s.apiToday().date === "2026-09-28" && s.P.rows("記録").length === 1);
}

console.log("■ 係の画面が開く日（祝日・長期休業・先生が決めた日）");
{
  const D = load().Domain, shut = (d, r) => { const w = D.shutWhy(JST(d, "10:00"), r); return w ? w.k : ""; };
  const hol = [];
  for(let d = "2026-01-01"; d <= "2027-12-31"; d = D.addDays(d, 1)) if(D.isHoliday(d)) hol.push(d);
  ok("2026年・2027年の祝日", hol.join() === ["2026-01-01","2026-01-12","2026-02-11","2026-02-23","2026-03-20","2026-04-29","2026-05-03","2026-05-04","2026-05-05","2026-05-06",
    "2026-07-20","2026-08-11","2026-09-21","2026-09-22","2026-09-23","2026-10-12","2026-11-03","2026-11-23",
    "2027-01-01","2027-01-11","2027-02-11","2027-02-23","2027-03-21","2027-03-22","2027-04-29","2027-05-03","2027-05-04","2027-05-05",
    "2027-07-19","2027-08-11","2027-09-20","2027-09-23","2027-10-11","2027-11-03","2027-11-23"].join(), hol);
  ok("冬休みは 12/26 から（年をまたぐ）", shut("2026-12-25") === "" && shut("2028-12-26") === "break" && shut("2026-12-28") === "break" && shut("2027-01-07") === "break" && shut("2027-01-08") === "");
  ok("夏休みは 7/28 から", shut("2026-07-27") === "" && shut("2026-07-28") === "break" && shut("2026-08-31") === "break" && shut("2026-09-01") === "");
  const r = {from:480, to:660, breaks:[["冬休み", "12/24", "1/6"], ["夏休み", "", ""]], days:"11/4、3/25〜4/7"};
  ok("設定を変えるとそちらに従う", shut("2026-12-24", r) === "break" && shut("2027-01-07", r) === "" && shut("2026-07-28", r) === "" && shut("2026-11-04", r) === "day" && shut("2026-04-07", r) === "day" && D.shutWhy(JST("2026-11-05", "10:59"), r) === null && D.shutWhy(JST("2026-11-05", "11:00"), r).k === "after");
  const p = D.jstStamp(D.nextOpenChange(JST("2026-12-25", "15:00")));
  ok("次に開くのは休み明け", p === "2027-01-08 08:00:00", p);
  ok("無い日付は読まない", D.asMD("2/30") === "" && D.asMD("13/1") === "" && D.parseDays("11/4, あした") === null && D.parseDays("").length === 0);
}

console.log("■ 欠席・休業日の係には名簿を送らない");
{
  const s = load({gate:true}), day = "2026-09-25";
  s.P._reset(); s.P._setNow(JST(day, "08:30"));
  const A = "12345678@kyoiku.edu.nishi.or.jp", B = "12345679@kyoiku.edu.nishi.or.jp", SEN = "tanaka@edu.nishi.or.jp";
  s.P.replace("名簿", [[A, 3, 1, 1, "あおの"], [B, 3, 1, 2, "いしの"], [3, "うえの"]]);
  s.EMAIL = SEN; s.apiSaveHelpers([1, 2]);
  s.apiSaveSettings({ratePct:80, streakMin:3, showNames:true, from:"", netIps:"203.0.113.5"});
  const IN = "203.0.113.5", hid = r => r.closed === true && !/の"/.test(JSON.stringify(r).replace(/冬|夏|春/g, "")) && !/あおの|いしの|うえの/.test(JSON.stringify(r));
  s.EMAIL = A;
  ok("登校していれば氏名つきで見える", /あおの/.test(JSON.stringify(s.apiToday(false, "", IN))));
  s.EMAIL = SEN; s.apiSetAbsent(day, [1]);
  s.EMAIL = A;
  const ab = s.apiToday();
  ok("休みの係には氏名を返さない", hid(ab) && ab.why.k === "absent", ab);
  const m = s.apiMark([{id:"x-000001", date:day, no:3, slot:1, op:"on", at:JST(day, "08:30")}]);
  ok("休みの係は書けない。端末の分は捨てさせない", hid(m) && m.processed.length === 0 && s.P.rows("記録").length === 0, m);
  s.EMAIL = B;
  ok("ほかの係はそのまま使える", s.apiToday().date === day);
  s.apiMark([{id:"x-000002", date:day, no:1, abs:false, at:JST(day, "08:31")}]);
  s.EMAIL = A;
  ok("休みを取り消すとまた開く", s.apiToday().date === day);
  const self = s.apiMark([{id:"x-000003", date:day, no:3, slot:1, op:"on", at:JST(day, "08:32")}, {id:"x-000004", date:day, no:1, abs:true, at:JST(day, "08:32")}]);
  ok("自分を休みにした応答にも氏名が無い。印は残る", hid(self) && !self.state && self.processed.length === 2 && /^○/.test(s.P.rows("記録")[0][2]), self);
  s.P._setNow(JST("2026-09-28", "08:30"));
  ok("次の日は開く", s.apiToday().date === "2026-09-28");
  s.EMAIL = SEN;
  const st = s.apiSetup().settings, set = o => s.apiSaveSettings(Object.assign({}, st, {open:Object.assign({}, st.open, o)}));
  ok("初期値：12/26・7/28 から、8:00〜14:00", st.open.from === 480 && st.open.to === 840 && st.open.breaks[0][1] === "12/26" && st.open.breaks[1][1] === "7/28", st.open);
  const HUB = [["係の画面を閉じる：冬休み", "12/25〜1/8"], ["係の画面を閉じる：夏休み", ""], ["係の画面を閉じる：春休み", "3/25〜4/7"], ["係の画面を閉じる日", ""], ["臨時の休み", "20260929"], ["臨時の登校日", "20261003 20261103"]];
  s.P.append("設定", HUB);   /* 校務盤の「時間割」が書く行 */
  const n = set({to:600, breaks:[["冬休み", "1/1", "1/2"]], days:"9/30"}).settings.open;
  ok("直した設定が残る（空にした行は空のまま）", n.to === 600 && n.breaks[0].join() === "冬休み,12/25,1/8" && n.breaks[1].join() === "夏休み,," && n.days === "" && n.off.join() === "2026-09-29", n);
  ok("休みの日は、ここからは変えられない。時刻を保存しても消えない", HUB.every(h => s.P.rows("設定").some(r => r[0] === h[0] && String(r[1]) === h[1])), s.P.rows("設定"));
  { const D = s.Domain; ok("臨時の登校日は、土曜でも祝日でも登校日", !D.dayShut("2026-10-03", n) && !D.dayShut("2026-11-03", n) && !!D.dayShut("2026-10-10", n)); }
  s.EMAIL = A; s.P._setNow(JST("2026-09-28", "10:00"));
  ok("直した時刻で閉じる", hid(s.apiToday()));
  s.P._setNow(JST("2026-09-29", "08:30"));
  ok("先生が決めた日は閉じる", hid(s.apiToday()) && s.apiToday().why.k === "day");
  s.EMAIL = SEN;
  ok("先生は閉じている日も開ける", s.apiToday().date === "2026-09-29");
  ok("逆の時刻は保存しない", /後にして/.test(throws(() => set({to:400})) || "") && s.apiSetup().settings.open.to === 600);
  ok("ページに名簿を埋め込まない", !/hstate|boot\.init/.test(require("fs").readFileSync(__dirname + "/../src/server/Platform.gs", "utf8").split("function doGet")[1]));
}

console.log("■ 係の画面の見た目（先生が選び、係の端末すべてに届く）");
{
  const s = load({gate:true}), day = "2026-09-25", KID = "12345678@kyoiku.edu.nishi.or.jp", SEN = "tanaka@edu.nishi.or.jp";
  s.P._reset(); s.P._setNow(JST(day, "08:30"));
  s.P.replace("名簿", [[KID, 3, 1, 1, "あおの"]]);
  s.EMAIL = SEN; s.apiSaveHelpers([1]);
  s.apiSaveSettings({ratePct:70, streakMin:5, showNames:false, from:"2026-09-01", netIps:"203.0.113.5", open:Object.assign({}, s.apiSetup().settings.open, {days:"9/29"})});
  const was = s.apiSetup().settings;
  s.EMAIL = KID; const a = s.apiToday(false, "", "");
  ok("初めは今までの見た目", a.look === "flat" && was.helperLook === "flat");
  ok("係は見た目を変えられない", /先生/.test(throws(() => s.apiSaveHelperLook("neumo")) || ""));
  s.EMAIL = SEN; const r = s.apiSaveHelperLook("neumo"), now = s.apiSetup().settings;
  ok("選んだ見た目が残り、ほかの設定は変わらない", r.v === s.API_VER && r.helperLook === "neumo" && JSON.stringify(Object.assign({}, now, {helperLook:"flat"})) === JSON.stringify(was), now);
  s.EMAIL = KID; const b = s.apiToday(false, a.rev, "");
  ok("開いている係の端末に、変わりなしにせず届く", !b.unchanged && b.look === "neumo", b);
  s.EMAIL = SEN; s.apiSaveSettings({ratePct:80, streakMin:3, showNames:true, from:"", netIps:""});
  ok("ほかの設定を保存しても見た目は残る", s.apiSetup().settings.helperLook === "neumo");
  ok("知らない値は今までの見た目にする", s.apiSaveHelperLook("x").helperLook === "flat");
}

console.log("■ 係の氏名は校内と分かった端末にだけ送る");
{
  const s = load({gate:true}), day = "2026-09-25", KID = "12345678@kyoiku.edu.nishi.or.jp", SEN = "tanaka@edu.nishi.or.jp";
  s.P._reset(); s.P._setNow(JST(day, "08:30"));
  s.P.replace("名簿", [[KID, 3, 1, 1, "あおの"], [2, "いしの"]]);
  s.EMAIL = SEN; s.apiSaveHelpers([1]);
  const set = (ips, show) => { s.EMAIL = SEN; s.apiSaveSettings({ratePct:80, streakMin:3, showNames:show !== false, from:"", netIps:ips}); s.EMAIL = KID; };
  const has = r => /あおの|いしの/.test(JSON.stringify(r)), IN = "203.0.113.5", OUT = "198.51.100.7";
  s.EMAIL = KID;
  let r = s.apiToday(false, "", IN);
  ok("校内のIPが未登録なら番号だけ", !has(r) && r.names === "unset" && r.roster.length === 2 && r.roster[1].no === 2, r);
  set(IN);
  r = s.apiToday(false, "", IN);
  ok("登録した IP の端末には氏名を送る", has(r) && r.names === "on");
  const out = s.apiToday(false, r.rev, OUT);
  ok("校外に移ると、変わりなしにせず番号だけを返す", !out.unchanged && !has(out) && out.names === "net", out);
  ok("同じ状態なら変わりなし", s.apiToday(false, out.rev, OUT).unchanged === true);
  ok("IP を伝えない・読めない・一覧をまねた文字は番号だけ", [undefined, "", "x", "203.0.113.5, 1.1.1.1", null, {}].every(v => !has(s.apiToday(false, "", v))));
  ok("キャッシュに先生や校内の応答が載っていても漏れない", (s.EMAIL = SEN, has(s.apiToday())) && (s.EMAIL = KID, !has(s.apiToday(false, "", OUT))));
  const ev = [{id:"n-000001", date:day, no:2, slot:1, op:"on", at:JST(day, "08:30")}];
  const m = s.apiMark(ev, null, {ip:OUT});
  ok("番号だけでも入力できる。応答にも氏名は無い", m.state.cells["2:1"] === "on" && !has(m), m);
  ok("校内からの入力の応答には氏名がある", has(s.apiMark(ev, null, {ip:IN})) && !has(s.apiMark(ev)));
  ok("登録した IP は端末に送らない", !JSON.stringify([out, m, s.apiToday(false, "", OUT)]).includes(IN));
  set(IN, false);
  ok("「表示しない」なら校内でも番号だけ", !has(s.apiToday(false, "", IN)));
}

console.log("■ 今日と明日を1回で（apiTeacherHome）");
{
  const s = fresh();
  const h = s.apiTeacherHome(true);
  const d1 = s.Domain.schoolDay(s.today()), d2 = s.Domain.nextSchoolDay(d1);
  ok("h1 は個別に取った今日と同じ", JSON.stringify(h.h1) === JSON.stringify(s.apiTeacherDay(d1)));
  ok("h2 は個別に取った次の登校日と同じ", JSON.stringify(h.h2) === JSON.stringify(s.apiTeacherDay(d2)));
  ok("版番号を返す", h.v === s.API_VER);
  const n = s.P.rows("操作記録").length;
  s.apiTeacherHome(false);
  ok("2回目以降は開いた記録を書かない", s.P.rows("操作記録").length === n);
}

console.log("■ 係の端末が校外として閉じたときの IP（apiNetSeen）");
{
  const s = load({gate:true});
  s.P._reset(); s.P._setNow(JST("2026-09-25", "08:30"));
  s.P.replace("名簿", [["12345678@kyoiku.edu.nishi.or.jp", 3, 1, 1, "あお"], [2, "いし"]]);
  const SEN = "tanaka@edu.nishi.or.jp", KID = "12345678@kyoiku.edu.nishi.or.jp";
  s.EMAIL = SEN; s.apiSaveHelpers([1]);
  s.apiSaveSettings({ratePct:80, streakMin:3, showNames:true, from:"", netIps:"203.0.113.5"});
  s.EMAIL = KID;
  s.apiNetSeen("198.51.100.7");
  s.apiNetSeen("198.51.100.7");
  ok("同じ結果は10分に1行まで", s.P.rows("操作記録").filter(r => r[1] === s.NET_SEEN).length === 1);
  s.apiNetSeen("");
  s.apiNetSeen("<script>");
  ok("IPでないものは「調べられなかった」にまとめる",
     s.P.rows("操作記録").filter(r => r[1] === s.NET_SEEN && r[2] === "IPを調べられなかった").length === 1);
  s.EMAIL = "sensei@gmail.com";
  ok("よそのアカウントは記録できない", !!throws(() => s.apiNetSeen("1.2.3.4")));
  s.EMAIL = SEN;
  const seen = s.apiSetup().netSeen;
  ok("先生の設定に IP ごとにまとめて出る", seen.length === 2 && seen.some(x => x.ip === "198.51.100.7" && x.n === 1 && x.people === 1)
     && seen.some(x => x.ip === "" && x.n === 1), seen);
  ok("設定タブ用の軽い取り直しも同じ一覧", JSON.stringify(s.apiNetSeenList().list) === JSON.stringify(seen));
  s.EMAIL = KID;
  ok("係の児童は一覧を読めない", /先生のアカウント/.test(throws(() => s.apiNetSeenList()) || ""));
  s.EMAIL = SEN;
  ok("最後の時刻を持つ", seen.every(x => /^2026-09-25 08:30/.test(x.last)), seen);
}

console.log("■ 学期の一覧（apiTerm）とまとめ直し（apiSaveDays）");
{
  const s = fresh();
  const D = s.Domain;
  ok("学期の初日", D.termStart("2026-12-21") === "2026-08-20" && D.termStart("2026-07-01") === "2026-04-01" && D.termStart("2027-01-10") === "2027-01-01");
  s.P.replace("日の品目", [["2026-09-22", 1, "漢字ドリル"], ["2026-09-22", 2, "計算ドリル"], ["2026-09-24", 1, "漢字ドリル"]]);
  s.P.replace("記録", [["2026-09-22", "1", "○ 8:10", "", "", "", "", "", "", "", ""],
                       ["2026-09-22", "2", "*忘", "", "", "", "", "", "", "", ""],
                       ["2026-09-24", "1", "休 8:10", "", "", "", "", "", "", "", ""]]);
  s.P.replace("欠席", [["2026-09-24", "2"]]);
  s.P.replace("免除", [["", "", "3", "1", ""]]);
  const r = s.apiTerm();
  const d22 = r.days.filter(d => d.date === "2026-09-22")[0], d24 = r.days.filter(d => d.date === "2026-09-24")[0];
  ok("既定は学期の初日から、きのうまで", r.from === "2026-08-20" && r.to === "2026-09-24", [r.from, r.to]);
  ok("版番号を返す", r.v === s.API_VER);
  ok("1人1文字で返す（○・忘・免除・空白）", d22.marks[1].slice(0, 3) === "ofx" && /^-+$/.test(d22.marks[2]), d22.marks);
  ok("休と、先生が欠席にした日", d24.marks[1].slice(0, 3) === "rax", d24.marks);
  ok("名簿のアドレスは渡さない", !/@/.test(JSON.stringify(r.roster)));
  const same = () => {
    const a = s.apiTerm(), st = s.apiStats("", "", "");
    return a.roster.every((k, i) => {
      let req = 0, sub = 0;
      a.days.forEach(d => (d.items || []).forEach(it => { const c = d.marks[it.slot][i]; if(c === "a" || c === "x") return; req++; if(c === "o" || c === "r") sub++; }));
      const x = st.students.filter(y => y.no === k.no)[0];
      return x.required === req && x.submitted === sub;
    });
  };
  ok("分析の集計と一致する", same());
  const before = JSON.stringify(s.P.rows("記録"));
  const r2 = s.apiSaveDays([{date:"2026-09-22", items:[{slot:1, name:"漢字プリント"}]}, {date:"2026-09-24", items:[]}]);
  ok("何日分かをまとめて直す", r2.days[0].items.length === 1 && r2.days[0].items[0].name === "漢字プリント" && r2.days[1].items.length === 0, r2.days);
  ok("記録のセルは消えない", JSON.stringify(s.P.rows("記録")) === before);
  ok("外した枠も記録が残っていれば見える", r2.days[1].marks[1].slice(0, 1) === "r");
  ok("直した後も分析と一致する", same());
  s.apiSaveDays([{date:"2026-09-24", items:[{slot:1, name:"漢字ドリル"}]}]);
  ok("品目を戻すと元どおり数える", s.apiTerm().days[1].marks[1].slice(0, 2) === "ra" && s.apiTerm().days[1].items.length === 1);
  const n = s.P.rows("日の品目").length;
  ok("きょう以降と前の年度は断り、何も書かない", !!throws(() => s.apiSaveDays([{date:"2026-09-22", items:[]}, {date:"2026-09-25", items:[]}]))
     && !!throws(() => s.apiSaveDays([{date:"2026-03-31", items:[]}])) && s.P.rows("日の品目").length === n);
}

console.log("■ 一回の提出物");
{
  const s = fresh(), nos = s.readRoster().map(r => r.no);
  let r = s.apiFormSave({name:" 懇談日時希望書 ", due:"2026-09-30", tags:["休み明け", "書類", "書類", "そのほか"]});
  const f = () => s.apiForms().list[0], id = r.list[0].id;
  ok("作る（名前を整え、タグは決めた3種だけ残す）", f().name === "懇談日時希望書" && f().tags.join() === "書類,休み明け" && f().due === "2026-09-30" && f().made === "2026-09-25", f());
  ok("名前が空なら断る", !!throws(() => s.apiFormSave({name:"  "})));
  ok("名簿のアドレスは渡さない", !/@/.test(JSON.stringify(r)));
  ok("式として動く文字で始めない", s.apiFormSave({name:"=1+1", tags:""}).list[1].name === "1+1");
  s.apiFormMove(s.apiForms().list[1].id, "delete");
  ok("消す", s.apiForms().list.length === 1);
  s.apiFormMark(nos.slice(0, -1).map(no => ({id, no, state:"ok"})));
  ok("1人残っていれば表のまま", f().done === "" && f().ok.length === nos.length - 1);
  s.apiFormMark([{id, no:nos[0], state:""}, {id, no:nos[0], state:"na"}, {id, no:999, state:"ok"}]);
  ok("対象外に変えられる。名簿に無い番号は入れない", f().na.join() === String(nos[0]) && f().ok.indexOf(nos[0]) < 0 && f().ok.indexOf(999) < 0, f());
  s.apiFormMark([{id, no:nos[nos.length - 1], state:"ok"}]);
  ok("提出済みと対象外で全員になったら、裏方へ回して知らせを残す", f().done === "2026-09-25" && f().seen === false, f());
  s.apiFormMove(id, "seen");
  ok("知らせを確かめた", f().seen === true && f().done !== "");
  s.apiFormMove(id, "front");
  ok("表に戻すと、開いただけでは裏へ戻らない", f().done === "" && s.apiForms().list[0].done === "");
  s.apiFormMark([{id, no:nos[1], state:""}]);
  ok("表に戻して外す", f().done === "");
  s.apiFormMark([{id, no:nos[1], state:"ok"}]);
  ok("もう一度そろうと、また裏方へ", f().done === "2026-09-25" && f().seen === false);
  ok("消された提出物への印は数えて捨てる", s.apiFormMark([{id:"none", no:nos[0], state:"ok"}]).lost === 1);
  s.apiFormSave({id, name:"懇談希望", tags:"書類"});
  ok("内容を直しても印は残る", f().name === "懇談希望" && f().ok.length === nos.length - 1);
  ok("係の画面には出ない", JSON.stringify(s.apiToday()).indexOf("懇談") < 0);
  const one = s.apiFormSave({name:"漢字の直し", only:[nos[2], nos[0], 999]}).list.filter(x => x.name === "漢字の直し")[0], again = () => s.apiForms().list.filter(x => x.id === one.id)[0];
  ok("わたす児童だけに出す：ほかは対象外。表には残る", one.na.join() === nos.filter((n, i) => i !== 0 && i !== 2).join() && one.done === "", one);
  s.apiFormSave({id:one.id, name:"漢字の直し", only:[nos[1]]});
  ok("内容を直しても、わたす児童は変わらない", again().na.join() === one.na.join());
  s.apiFormMark([{id:one.id, no:nos[0], state:"ok"}, {id:one.id, no:nos[2], state:"ok"}]);
  ok("わたした児童が全員出すと裏方へ", again().done === "2026-09-25");
  ok("だれも選ばない・名簿に無い番号だけなら断る", [[], "", [999]].every(v => /わたす児童/.test(throws(() => s.apiFormSave({name:"x", only:v})) || "")));
  s.apiFormMove(one.id, "delete");
  s.P.append("一回の提出物", [["old", "去年の票", "", "", "2026-03-01", "", "", "1", ""]]);
  ok("前の年度に作ったものは出さない（番号が別の子になるため）", s.apiForms().list.length === 1);
}

console.log("■ 品目の色");
{
  const s = fresh();
  s.P.replace("日の品目", [["2026-09-22", 1, "漢字ドリル"], ["2026-09-22", 4, "音読カード"]]);
  const c = s.apiStats("", "", "", true);
  ok("分析に品目名ごとの色が付く（色なしは空）", c.colors["漢字ドリル"] === "red" && c.colors["音読カード"] === "" && !!c.bundle["漢字ドリル"].colors, c.colors);
}

console.log("■ 転入・転出");
{
  const s = load({gate:true});
  const as = (e, fn) => { s.EMAIL = e; try{ return throws(fn); } finally { s.EMAIL = "t@edu.nishi.or.jp"; } };
  const A = "12345678@kyoiku.edu.nishi.or.jp", B = "22345678@kyoiku.edu.nishi.or.jp";
  s.EMAIL = "t@edu.nishi.or.jp";
  s.P._setNow(JST("2026-09-25", "08:30"));                       // 金
  s.P.replace("名簿", [[A, 3, 1, 1, "あお はる"], [B, 3, 1, 2, "いし めい"], ["", 3, 1, 3, "うえ そう"]]);
  ok("アドレスがまだ無い児童も名簿として読む", s.apiSetup(1).roster.map(r => r.no).join() === "1,2,3");
  const D3 = ["2026-09-22", "2026-09-24", "2026-09-25"];
  s.P.replace("日の品目", D3.map(d => [d, 1, "漢字"]));
  s.P.replace("記録", [["2026-09-22", 1, "○ 8:10"], ["2026-09-22", 2, "○ 8:10"], ["2026-09-22", 3, "○ 8:10"], ["2026-09-24", 1, "○ 8:10"]]);
  s.P.replace("係", [[B, "2026-12-31", "メモ"]]);

  s.apiSaveMove(2, "out", "2026-09-25");
  const nos = d => s.apiTeacherDay(d).roster.map(r => r.no).join();
  ok("最後に登校する日は、まだ表にいる", nos("2026-09-25") === "1,2,3", nos("2026-09-25"));
  ok("係の期限が最後に登校する日まで縮む。メモは残る", s.P.rows("係")[0].slice(1).join() === "2026-09-25,メモ", s.P.rows("係"));
  ok("係を保存し直しても、その日より延びない", (s.apiSaveHelpers([1, 2]), s.P.rows("係").filter(r => r[0] === B)[0][1] === "2026-09-25"), s.P.rows("係"));
  s.apiFormSave({name:"希望票"});
  const fid = s.apiForms().list[0].id;

  s.P._setNow(JST("2026-09-28", "08:30"));                       // 月
  ok("翌日から、今日の表と係の画面に出ない", s.apiTeacherHome().h1.roster.length === 2 && s.apiToday().roster.length === 2);
  ok("前の日の表には残る", nos("2026-09-24") === "1,2,3", nos("2026-09-24"));
  ok("転出した児童は係の画面を開けない", as(B, () => s.apiToday()) !== null);
  s.P.replace("係", [[B, "2026-12-31", ""]]);                    // シートに直接書かれた場合
  s.EMAIL = B; const sh = s.apiToday(); s.EMAIL = "t@edu.nishi.or.jp";
  ok("係シートに残っていても名簿は渡さない", sh.closed === true && !sh.roster, sh);
  const ev = (id, no, date) => ({id:id, date:date, no:no, slot:1, op:"on", at:s.P.now(), via:"teacher"});
  s.P.append("日の品目", [["2026-09-28", 1, "漢字"]]);
  const n0 = s.P.rows("記録").length;
  s.apiMark([ev("mark-aaaa1", 2, "2026-09-28")], s.P.now());
  ok("転出後の日には印を書かない", s.P.rows("記録").length === n0, s.P.rows("記録"));
  s.apiMark([ev("mark-aaaa2", 2, "2026-09-24")], s.P.now());
  ok("いた日の印は後から直せる", s.P.rows("記録").length === n0 + 1);

  let st = s.apiStats("2026-09-01", "2026-09-27", "");
  const of = no => st.students.filter(x => x.no === no)[0];
  ok("転出した児童は left。本人の数は残り、順位と印は付かない", of(2).left && of(2).required === 3 && of(2).rank == null && !of(2).flag, of(2));
  ok("順位とクラスの人数は、いまの学級で数える", st.classAgg.n === 2 && st.classAgg.rankN === 2, st.classAgg);
  ok("転出のあとだけの期間には出ない", s.apiStats("2026-09-28", "2026-09-28", "").students.map(x => x.no).join() === "1,3");
  ok("学期の図は、いまの学級の児童だけ", s.apiTerm("2026-09-01").roster.map(x => x.no).join() === "1,3");
  s.apiFormMark([{id:fid, no:1, state:"ok"}, {id:fid, no:3, state:"ok"}]);
  ok("一回の提出物は、転出した児童を待たずにそろう", s.apiForms().list[0].done !== "" && s.apiForms().roster.length === 2, s.apiForms());

  let su = s.apiAddStudent({no:"4", name:"えの　りく", email:"32345678", date:"2026-09-24"});
  ok("転入生を名簿の最後に足す。学年・組は名簿に合わせ、アドレスを補う", s.P.rows("名簿")[3].join() === "32345678@kyoiku.edu.nishi.or.jp,3,1,4,えの りく", s.P.rows("名簿"));
  ok("名簿のほかの行は変わらない", s.P.rows("名簿").length === 4 && su.roster[3].in === "2026-09-24", su.roster);
  st = s.apiStats("2026-09-01", "2026-09-27", "");
  ok("転入の前の日は出すべき数に入らない", of(4).required === 2, of(4));
  const tm = s.apiTerm("2026-09-01");
  ok("学期の図でも、転入の前は数えない", tm.days.map(d => d.marks[1].charAt(2)).join("") === "x--", tm.days);
  ok("転入の前の日の表には出ない", nos("2026-09-22") === "1,2,3" && nos("2026-09-24") === "1,2,3,4");

  const bad = x => throws(() => s.apiAddStudent(Object.assign({no:5, name:"おの けん", email:"", date:"2026-09-28"}, x)));
  ok("転出した児童の番号は使えない", /いし めい/.test(bad({no:2}) || ""), bad({no:2}));
  ok("番号・氏名・アドレス・日付の誤りは断る", [{no:0}, {no:"x"}, {name:" "}, {email:"abc"}, {email:"12345678"}, {date:""}, {date:"2026-03-31"}, {date:"2027-04-01"}].every(x => bad(x)));
  ok("断ったときは名簿に足さない", s.P.rows("名簿").length === 4);
  s.apiAddStudent({no:3, name:"うえそう", date:"2026-09-01"});
  ok("先に名簿へ書いてあった児童には、日付だけを付ける", s.P.rows("名簿").length === 4 && s.apiSetup(1).roster[2].in === "2026-09-01");
  ok("最初の日より前の転出は断る", throws(() => s.apiSaveMove(4, "out", "2026-09-10")) !== null);
  ok("名簿にいない番号は断る", throws(() => s.apiSaveMove(50, "out", "2026-09-28")) !== null);
  ok("係の児童は転入・転出を変えられない", as(A, () => s.apiSaveMove(1, "out", "2026-09-28")) !== null && as(A, () => s.apiAddStudent({})) !== null);

  s.apiSaveMove(1, "out", "2026-10-02"); s.P.replace("係", [[A, "2026-10-02", ""]]);
  s.apiSaveMove(1, "out", "");
  ok("転出を取り消すと、係の期限が学期末に戻る", s.P.rows("係")[0][1] === "2026-12-31" && !s.apiSetup(1).roster[0].out, s.P.rows("係"));
  s.P._setNow(JST("2027-04-08", "08:30"));
  ok("年度が変わると、前の年度の転出は同じ番号の子に付かない", s.apiTeacherDay("").roster.length === 4, s.apiTeacherDay("").roster);
}
{
  const s = load();
  s.P._setNow(JST("2026-09-25", "08:30"));
  s.P.replace("名簿", [[1, "あお"], [2, "いし"]]);
  s.apiAddStudent({no:3, name:"うえ", date:"2026-09-25"});
  ok("旧式の並び（番号,氏名）の名簿には、その並びで足す", s.P.rows("名簿")[2].slice(0, 2).join() === "3,うえ" && s.apiSetup(1).roster.length === 3, s.P.rows("名簿"));
}

console.log("■ 立体の座席（番号と机の位置）");
{
  const s = load({gate:true}), D = s.Domain;
  s.EMAIL = "tanaka@edu.nishi.or.jp";
  s.P._setNow(JST("2026-09-25", "08:30"));
  s.P.replace("名簿", [["90000001@kyoiku.edu.nishi.or.jp", 3, 1, 1, "あお はると"], ["", 3, 1, 2, "いし めい"], ["", 3, 1, 3, "うえ　そう"]]);
  const R = s.apiSetup(1).roster;
  const log = ["回（決めた日時）\tテンプレート\t児童番号\t班\tx\ty", "2026/04/08 08:30\t標準\t1\t1\t-40\t0", "2026/04/08 08:30\t標準\t2\t1\t40\t0",
    "2026/09/01 08:30\t標準\t2\t1\t-40\t0", "2026/09/01 08:30\t標準\t1\t1\t40.4\t100", "2026/09/01 08:30\t標準\t9\t2\t200\t0"].join("\r\n");
  const a = D.parseSeats(log, R);
  ok("「席」シートは一番新しい回だけを使い、番号と位置だけを残す", JSON.stringify(a.seats) === "[[2,-40,0],[1,40,100]]", a);
  ok("名簿にいない番号は入れずに知らせる", a.unknown.join() === "9番", a.unknown);
  const g = D.parseSeats("いしめい\t\t３\n\tあお　はると\tおの", R);
  ok("席の表は番号でも氏名でも読める（空のマスは通路）", JSON.stringify(g.seats) === "[[2,0,0],[3,200,0],[1,100,100]]" && g.unknown.join() === "おの", g);
  ok("同じ児童が2つの席にいたら断る", /1番/.test(throws(() => D.parseSeats("1\t2\n1", R)) || ""));
  ok("空の時は席なし", D.parseSeats("", R).seats.length === 0 && s.apiSeats().seats.length === 0);
  ok("保存して読み直すと同じ", JSON.stringify(s.apiSaveSeats(a.seats).seats) === "[[2,-40,0],[1,40,100]]" && JSON.stringify(s.apiSeats().seats) === "[[2,-40,0],[1,40,100]]");
  {
    const j = JSON.stringify, L = () => s.P.rows("座席の記録").map(r => r.join(" "));
    ok("日時の無い席を入れると、いま決めた席として記録に1回分足す（押し直しは置き換え）", j(L()) === j(["2026/09/25 08:30 2 -40 0 手", "2026/09/25 08:30 1 40 100 手"]), L());
    const r = s.apiSaveSeats(a.seats, a.log);
    ok("「席」シートを貼ると、全部の回が決めた日時つきで残り、手で入れた席は消えない", r.log.map(x => x.at + "=" + x.seats.length).join() === "2026-04-08 08:30=2,2026-09-01 08:30=3,2026-09-25 08:30=2", r.log);
    s.P.append("座席の記録", [["2025/06/01 08:30", 1, 5, 5, "席替え"]]);
    ok("前の年度の席は、今年度に混ぜない", s.apiSeats().log.length === 3 && s.apiSaveSeats(a.seats, a.log).log.length === 3 && L()[0].startsWith("2025/06/01"));
    const g = r.log, on = d => { const o = D.seatsOn(d, [[1, 9, 9]], g); return [o.from, o.to, o.early, j(o.seats) === "[[1,9,9]]"].join(); };
    ok("その日の席：決めた日から、次に決めた日の前の日まで", on("2026-04-08") === "2026-04-08,2026-08-31,false,false" && on("2026-08-31") === on("2026-04-08") && on("2026-09-01") === "2026-09-01,2026-09-24,false,false", [on("2026-04-08"), on("2026-09-01")]);
    ok("一番新しい回の間は、手で直した分も入っている、いまの席", on("2026-09-25") === "2026-09-25,,false,true" && on("2026-12-01") === on("2026-09-25"), on("2026-12-01"));
    ok("記録より前の日は、一番古い席を出し、そう知らせる", on("2026-04-07") === "2026-04-08,2026-08-31,true,false", on("2026-04-07"));
    ok("記録が無い時は、いまの席", j(D.seatsOn("2026-05-01", [[1, 9, 9]], [])) === j({seats:[[1, 9, 9]], from:"", to:"", early:false}));
  }
  ok("壊れた席・重なる席・空は断り、前の席を残す", [[[1, "x", 0]], [[0, 1, 1]], [[1, 0, 0], [1, 9, 9]], [[1, 0, 0], [2, 0, 0]], [], null].every(x => throws(() => s.apiSaveSeats(x)) !== null) && s.apiSeats().seats.length === 2);
  s.P.replace("係", [["90000001@kyoiku.edu.nishi.or.jp", "2026-12-31", ""]]);
  s.EMAIL = "90000001@kyoiku.edu.nishi.or.jp";
  ok("係の児童は、先生用の口では座席を読めない・変えられない", [() => s.apiSeats(), () => s.apiSaveSeats([[1, 0, 0]])].every(f => /先生/.test(throws(f) || "")));
  ok("係の児童に渡る座席は、番号と机の位置だけ", JSON.stringify(s.apiSeatsHelper()) === JSON.stringify({v:s.API_VER, seats:[[2, -40, 0], [1, 40, 100]]}), s.apiSeatsHelper());
  s.P._setNow(JST("2026-09-25", "15:00"));
  ok("閉室中は、係に座席を渡さない", s.apiSeatsHelper().closed === true && !s.apiSeatsHelper().seats);
  s.P._setNow(JST("2026-09-25", "08:30"));
  s.EMAIL = "90000099@kyoiku.edu.nishi.or.jp";
  ok("係でない児童には、座席を渡さない", throws(() => s.apiSeatsHelper()) !== null);
}

console.log("■ 立体の座席の置き方（席替えの間隔のまま）");
{
  const src = require("fs").readFileSync(require("path").join(__dirname, "../src/js/isoday.js"), "utf8");
  const Day = new Function("localStorage", "icon", "Iso", src + ";return IsoDay;")({getItem(){ return null; }}, () => "", {KEY:46});
  const std = [], u = [];
  for(let r = 0, n = 1; r < 5; r++) for(let c = 0; c < 6; c++) std.push([n++, 100 + (c >> 1) * 220 + (c % 2) * 80, 140 + (r >> 1) * 220 + (r % 2) * 100]);
  for(let i = 0; i < 16; i++) u.push([i + 1, (i < 8 ? 60 : 900) + (i % 2) * 80, 100 + ((i % 8) >> 1) * 100]);
  for(let i = 0; i < 14; i++) u.push([i + 17, 220 + (i % 7) * 90, 560 + (i / 7 | 0) * 100]);
  const near = (a, b) => Math.abs(a - b) < .01, see = (seats, items, flip) => {
    const roster = seats.map(s => ({no:s[0], name:"児童" + s[0]})).concat({no:99, name:"席なし"});
    const b = Day.room({roster, items:Array.from({length:items}, (_, i) => ({slot:i + 1, name:"品" + i})), state:() => ""}, seats, flip)().boards[0], at = {};
    b.strips.forEach(p => { at[p.texts[0].t] = p; });
    const A = at[seats[0][0]], far = seats[seats.length - 1], scale = Math.abs((at[far[0]].x - A.x) / (far[1] - seats[0][1])), sign = flip ? -1 : 1;
    const true2 = seats.every(s => near(at[s[0]].x - A.x, sign * scale * (s[1] - seats[0][1])) && near(at[s[0]].y - A.y, sign * scale * (s[2] - seats[0][2])));
    const clear = b.strips.every((p, i) => b.strips.slice(i + 1).every(q => Math.abs(p.x - q.x) >= Math.min(p.w, q.w) || Math.abs(p.y - q.y) >= Math.min(p.d, q.d)));
    const inside = b.strips.every(p => p.x >= 0 && p.y >= 0 && p.x + p.w <= b.w && p.y + p.d <= b.d && p.keys.every(k => k.x >= 0 && k.x + 46 <= p.w && k.y + 46 <= p.d));
    return {true2, clear, inside, all:b.strips.length === seats.length + 1 && b.strips.every(p => p.keys.length === items), w:b.w};
  };
  [["標準", std], ["コの字", u]].forEach(([name, seats]) => [1, 3, 4, 6, 9].forEach(n => [false, true].forEach(flip => {
    const r = see(seats, n, flip); ok(name + "・" + n + "品" + (flip ? "・教卓から" : "") + "：横も縦も同じ縮尺で、通路を詰めない。重ならず、板からはみ出さない", r.true2 && r.clear && r.inside && r.all, r); })));
}

console.log("■ 欠席は、変えた人だけを書く");
{
  const s = load(), d = "2026-10-14", at = () => s.P.rows("欠席").filter(r => r[0] === d).map(r => +r[1]).sort((a, b) => a - b).join();
  s.P._reset(); s.P._setNow(Date.parse("2026-10-14T00:00:00Z"));
  s.apiSetAbsent(d, [3], []); ok("1人入れる", at() === "3", at());
  s.P.append("欠席", [[d, "18"]]); s.P.append("欠席", [["", ""]]);
  s.apiSetAbsent(d, [3, 5], [3]); ok("古い画面から保存しても、校務盤で入れた18番が残る", at() === "3,5,18", at());
  s.apiSetAbsent(d, [5], [3, 5]); ok("外した人だけが消える", at() === "5,18", at());
  s.apiSetAbsent(d, [7]); ok("前の版の画面（was なし）は、今までどおり一覧にそろえる", at() === "7", at());
}
console.log("■ 漢字ドリルの範囲（同じ所を何日かくり返す）");
{
  const s = load(), K = "漢字ドリル"; s.P._reset(); s.P._setNow(Date.parse("2026-10-29T03:00:00Z"));
  const see = () => s.apiRanges().books[0].spans.map(x => (x.r.page || "-") + "/" + x.r.a + "-" + x.r.b + "x" + x.dates.length + "@" + x.dates[0].slice(5)).join(" "), days = () => s.P.rows("範囲").length;
  s.apiRangeSave({name:K, start:"2026-10-30", from:1, to:20, per:10, rep:3, sheets:2, unit:"ページ"});
  ok("1〜10番を3日、11〜20番を3日。ページは未定のまま", see() === "-/1-10x3@10-30 -/11-20x3@11-05 -/1-10x3@11-10 -/11-20x3@11-13", see());
  let r = s.apiTeacherDay("2026-11-02").ranges[K]; ok("何日目かが分かる", r.text === "1〜10番" && r.nth === 2 && r.of === 3 && r.sum === 0, r);
  s.apiRangeStretch(K, "2026-11-04", 1); s.apiRangeStretch(K, "2026-11-05", 1); ok("＋で3日を5日にのばすと、後の分が動く", see() === "-/1-10x5@10-30 -/11-20x3@11-09 -/1-10x3@11-12 -/11-20x3@11-17", see());
  s.apiRangeStretch(K, "2026-11-06", -1); ok("−で1日へらす", see().startsWith("-/1-10x4@10-30 -/11-20x3@11-06") && days() === 13, see());
  s.apiRangePage(K, 1, "１２"); ok("ページは後から入れられ、同じ練習の両方に付く。日程は動かない", see().startsWith("12/1-10x4@10-30 12/11-20x3@11-06 -/1-10x3@11-11") && s.apiTeacherDay("2026-11-02").ranges[K].text === "12ページ　1〜10番", see());
  s.apiSaveDay("2026-10-30", [{slot:3, name:"連絡帳"}]); ok("品目から外した日は送られ、ページも日数も残る", see().startsWith("12/1-10x4@11-02 12/11-20x3@11-09"), see());
  s.apiSaveDay("2026-10-30", [{slot:1, name:K}]);
  s.apiRangePage(K, 1, ""); ok("ページは消せる", see().startsWith("-/1-10x4@10-30"), see());
  for(let i = 0; i < 6; i++) s.apiRangeStretch(K, s.apiRanges().books[0].spans[0].dates[0], -1); ok("1日より少なくはならない", see().startsWith("-/1-10x1@10-30"), see());
  s.apiRangeSave({name:K, start:"2026-10-30", from:1, to:20, per:20, rep:3, sheets:2}); ok("1回で20番まで出しても、次のページとは別に数える", see() === "-/1-20x3@10-30 -/1-20x3@11-05", see());
  ok("誤りは断る", !!throws(() => s.apiRangeSave({name:K, start:"2026-10-30", from:1, to:20, per:10, rep:0, sheets:1})) && !!throws(() => s.apiRangePage(K, 1, "あ")) && see() === "-/1-20x3@10-30 -/1-20x3@11-05");
}
console.log("■ カレンダーと、チェックできなかった日");
{
  const s = load(), K = "漢字ドリル"; s.P._reset(); s.P._setNow(Date.parse("2026-10-29T03:00:00Z"));
  const see = () => s.apiRanges().books[0].spans.map(x => x.r.a + "-" + x.r.b + "x" + x.dates.length + "@" + x.dates[0].slice(5)).join(" "), day = (m, d) => s.apiCal(m).days.filter(x => x.date === d)[0];
  s.apiRangeSave({name:K, start:"2026-11-02", from:1, to:20, per:10, rep:3, sheets:1});
  let c = s.apiCal("2026-11"); ok("平日だけが並び、祝日はわけが付く", c.days.length === 21 && c.days[1].date === "2026-11-03" && c.days[1].shut === "祝日" && !c.days[1].items.length && c.hi === "2027-03", c.days.length);
  ok("まだ決めていない日は、いつも出す物の見込み。範囲と何日目かが付く", !c.days[0].set && c.days[0].items.length === 3 && c.days[2].ranges[K].text === "1〜10番" && c.days[2].ranges[K].nth === 2 && c.days[2].ranges[K].of === 3, c.days[2]);
  const items = d => day(d.slice(0, 7), d).items, less = d => ({date:d, items:items(d).filter(i => i.name !== K)});
  s.apiCalSave([less("2026-11-04")], "2026-11"); ok("漢字だけを1日後ろへ：後の分が1日ずつ動き、計算ドリルは残る", see() === "1-10x3@11-02 11-20x3@11-09" && items("2026-11-04").map(i => i.name).join() === "計算ドリル,連絡帳", see());
  s.apiCalSave([{date:"2026-11-04", items:[{slot:1, name:K}].concat(items("2026-11-04"))}], "2026-11"); ok("戻すと、元に戻る", see() === "1-10x3@11-02 11-20x3@11-06", see());
  s.apiCalSave([less("2026-11-05"), less("2026-11-06")], "2026-11"); ok("何日かまとめて外しても、順に送られる", see() === "1-10x3@11-02 11-20x3@11-10" && !day("2026-11", "2026-11-06").ranges[K], see());
  s.apiCalSave([{date:"2027-02-10", items:[{slot:4, name:"日記"}]}], "2027-02"); ok("数か月先も決められる", day("2027-02", "2027-02-10").set && items("2027-02-10")[0].name === "日記");
  ok("今年度の外は断る", !!throws(() => s.apiCalSave([{date:"2027-04-08", items:[]}])) && s.apiCal("2030-01").ym === "2027-03");
  const D = "2026-10-29"; s.apiSaveDay(D, [{slot:1, name:K}]); s.P._setNow(Date.parse("2026-10-30T03:00:00Z"));
  const n = () => s.apiStats("2026-10-29", "2026-10-29", "").availableItems.length, was = JSON.stringify(s.P.rows("記録"));
  ok("はじめは集計に入る", n() === 1); let r = s.apiSkipDay(D, true); ok("チェックできなかった日は、集計と一覧から外れる。宿題と記録は残る", r.skip && r.items.length === 1 && n() === 0 && !s.apiTerm("2026-10-29", "2026-10-29").days.some(x => x.date === D && x.items && x.items.length) && JSON.stringify(s.P.rows("記録")) === was);
  s.apiSkipDay(D, true); ok("2回押しても1行", s.P.rows("未チェック").length === 1); ok("取り消すと、数え直す", s.apiSkipDay(D, false, "2026-10").days.every(x => !x.skip) && n() === 1);
  ok("先の日は選べない", !!throws(() => s.apiSkipDay("2026-11-05", true)));
}
console.log("■ 宿題の範囲");
{
  const s = load(), K = "計算ドリル"; s.P._reset(); s.P._setNow(Date.parse("2026-10-29T03:00:00Z"));   /* 木曜。11/3（火）は祝日 */
  const see = () => s.P.rows("範囲").filter(r => r[1] === K).map(r => r[0].slice(5) + ":" + r[2] + "-" + r[3]).join(" ");
  const x = (o) => s.apiRangeSave(Object.assign({name:K, start:"2026-10-30", from:12, to:18, per:2, unit:"ページ", goal:"2026-11-04"}, o));
  x({}); ok("土日と祝日をとばして割り振り、最後は残りの量だけ", see() === "10-30:12-13 11-02:14-15 11-04:16-17 11-05:18-18", see());
  const r = s.apiTeacherDay("2026-10-30").ranges[K];
  ok("その日の範囲・残り・テストまでの不足", r.text === "12〜13ページ" && r.left === 4 && r.sum === 7 && r.late === 1, r);
  s.apiRangeShift(K, "2026-11-02", 1); ok("1日ずらす：その日から後だけが動く", see() === "10-30:12-13 11-04:14-15 11-05:16-17 11-06:18-18", see());
  s.apiRangeShift(K, "2026-11-02", -1); ok("1日早める：元に戻る", see() === "10-30:12-13 11-02:14-15 11-04:16-17 11-05:18-18", see());
  s.apiSaveDay("2026-10-30", [{slot:3, name:"連絡帳"}]); ok("品目から外して決定すると、範囲は次の日へ送られる", see() === "11-02:12-13 11-04:14-15 11-05:16-17 11-06:18-18", see());
  s.apiSaveDay("2026-10-30", [{slot:3, name:"連絡帳"}, {slot:1, name:K}]); ok("戻すと、元に戻る", see() === "10-30:12-13 11-02:14-15 11-04:16-17 11-05:18-18", see());
  const was = see(); s.apiSaveDay("2026-10-30", [{slot:1, name:K}]); ok("出すまま決定しても、範囲は動かない", see() === was, see());
  x({start:"2026-11-04", from:30, to:33, per:2}); ok("途中の日から決め直すと、それより前は残る", see() === "10-30:12-13 11-02:14-15 11-04:30-31 11-05:32-33", see());
  ok("漢字ドリルの範囲とは混ざらない。出さないと決めた日は、とばして割り振る", (s.apiRangeSave({name:"漢字ドリル", start:"2026-10-30", from:1, to:2, per:1, rep:1, sheets:1}), see() === "10-30:12-13 11-02:14-15 11-04:30-31 11-05:32-33") && s.apiTeacherDay("2026-11-02").ranges["漢字ドリル"].text === "1番");
  ok("入れ方の誤りは、何も変えずに断る", !!throws(() => x({to:3})) && !!throws(() => x({start:"2026-10-01"})) && !!throws(() => x({name:"連絡帳"})) && !!throws(() => x({to:999, per:1})) && see().startsWith("10-30:12-13"));
  s.apiRangeSave({name:K, start:"2026-10-29", from:""}); ok("これからの範囲を消す", see() === "" && s.P.rows("範囲").length === 2, see());
  s.P._setNow(Date.parse("2026-11-02T03:00:00Z")); const h = s.apiTeacherHome(false);
  ok("「明日」は祝日をとばす", h.h1.date === "2026-11-02" && h.h2.date === "2026-11-04" && s.apiRanges().first === "2026-11-04", [h.h1.date, h.h2.date]);
}

/* 校務盤（homeroom-tools/apps/homeroom-hub）は、このアプリのシートを列の場所で直接読み書きする。links.json の _sheets は、その見出しの約束 */
{
  const want = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../links.json"), "utf8"))._sheets, real = load().Domain.SCHEMA;
  Object.keys(want).forEach(k => ok("校務盤との約束：「" + k + "」の見出し（変える時は、先に校務盤を両方の形に対応させる）", JSON.stringify((real[k] || []).slice(0, want[k].length)) === JSON.stringify(want[k]), real[k]));
  ok("校務盤との約束：年度の控えを作るシート", load().Domain.YEARLY.join() === "名簿,転入転出,免除,座席,品目", load().Domain.YEARLY);
}

done();
