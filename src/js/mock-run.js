/* デモ版の google.script.run。同じ名前のサーバ関数を少し遅らせて呼ぶ。
   引数と戻り値は JSON を通して、本物と同じく「値だけが渡る」ようにする。
   window.DEMO_OFFLINE = true にすると通信の失敗を真似る。 */
/* IP を調べる窓口もデモでは外に聞きに行かず、架空の IP を返す（window.DEMO_IP で変えられる。"" は調べられない） */
(function(){
  var real = window.fetch;
  window.fetch = function(url){
    if(!/api\.ipify\.org|icanhazip\.com/.test(String(url))) return real.apply(window, arguments);
    var ip = window.DEMO_IP === undefined ? "203.0.113.5" : window.DEMO_IP;
    return ip && !window.DEMO_OFFLINE ? Promise.resolve(new Response(ip)) : Promise.reject(new Error("NetworkError"));
  };
})();
var google = {script: {run: (function(){
  function runner(ok, ng){
    var r = {
      withSuccessHandler: function(f){ return runner(f, ng); },
      withFailureHandler: function(f){ return runner(ok, f); }
    };
    ["apiToday", "apiLogOpen", "apiNetSeen", "apiNetUse", "apiNetSeenList", "apiMark", "apiTeacherDay", "apiTeacherHome",
     "apiSaveDay", "apiSaveDays", "apiTerm", "apiForms", "apiFormSave", "apiFormMark", "apiFormMove", "apiSetAbsent", "apiSetup", "apiSaveSlots",
     "apiSaveExemptions", "apiSaveSettings", "apiStats", "apiLogs", "apiSaveHelpers"].forEach(function(name){
      r[name] = function(){
        var args = JSON.parse(JSON.stringify(Array.prototype.slice.call(arguments)));
        setTimeout(function(){
          if(window.DEMO_OFFLINE){ if(ng) ng(new Error("NetworkError: デモの通信切れ")); return; }
          var out, err = null;
          try{
            var v = window[name].apply(null, args);
            out = v === undefined ? null : JSON.parse(JSON.stringify(v));
          }
          catch(e){ err = e; }
          if(err){ if(ng) ng(err); }
          else if(ok) ok(out);
        }, 60);
      };
    });
    return r;
  }
  return runner(null, null);
})()}};
