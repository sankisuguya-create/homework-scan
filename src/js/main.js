/* 入口。役（BOOT.role）はサーバがアカウントから決める。
     係の児童（helper）… 係の画面だけ
     教職員（staff）   … 係の画面と先生の画面。?view=teacher なら先生の画面から */
(function(){
  var app = document.getElementById("app");
  var staff = BOOT.role === "staff";
  if(BOOT.old && staff) topBar("読み込み係が古いままです。配った人に、Loader.gs の貼り直しを頼んでください。");

  function helper(){ Teacher.unmount(); Helper.mount(app, {staff:staff, openTeacher:teacher}); }
  function teacher(){
    Helper.unmount();
    Teacher.mount(app, {back:helper, backLabel:"係の画面へ"});
  }

  if(staff && BOOT.view === "teacher") teacher();
  else helper();
})();
