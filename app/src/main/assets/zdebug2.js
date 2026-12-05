/* ZINO debug helper, part 2. Load it as the LAST script (after animate3.js).
   It wraps every ZINO ANIMATE function so an error shows the function name and the real message. */
(function(){
 var _st=window.setTimeout;
 function where(e){return String((e&&e.stack)||'').split('\n').slice(1,3).join(' ').replace(/\s+/g,' ').trim().slice(0,170)}
 function rep(n,e){var msg='ZINO ANIMATE '+n+'(): '+((e&&e.message)||e)+(e&&e.stack?' | '+where(e):'');_st.call(window,function(){if(window.zerr)window.zerr(msg)},120)}
 var names=Object.getOwnPropertyNames(window).filter(function(n){return /^(an[A-Z]\w*|alog)$/.test(n)&&typeof window[n]==='function'});
 names.forEach(function(n){
  var f=window[n];if(f.__zw2)return;
  var w=function(){
   try{var r=f.apply(this,arguments);if(r&&typeof r.then==='function')return r.then(function(v){return v},function(e){rep(n,e);throw e});return r}
   catch(e){rep(n,e);throw e}};
  w.__zw2=1;try{window[n]=w}catch(x){}});
 if(window.zerr&&window.__zdebugNote!==1){window.__zdebugNote=1;window.ZDEBUG2=names.length}
})();
