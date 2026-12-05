/* ZINO debug helper: shows the REAL error message and file name instead of "Script error (line 0)".
   Load it right after the first inline <script> block and before app.js. Safe to remove later. */
(function(){
 var _st=window.setTimeout,_si=window.setInterval,_ae=EventTarget.prototype.addEventListener,_re=EventTarget.prototype.removeEventListener;
 function where(e){return String((e&&e.stack)||'').split('\n').slice(1,3).join(' ').replace(/\s+/g,' ').trim().slice(0,170)}
 function show(msg){if(window.zerr)window.zerr(msg)}
 function late(msg){_st.call(window,function(){show(msg)},80)}
 window.onerror=function(m,u,l,c,e){
  var cs=document.currentScript,f=(cs&&cs.src)?cs.src.split('/').pop():(u?String(u).split('/').pop():'');
  var msg=(e&&e.message)?e.message:m;
  show(msg+' ('+(f||'unknown file')+(l?' line '+l:'')+', '+(cs?'while loading the file':'after loading')+')'+(e&&e.stack?' | '+where(e):''))};
 function wrap(fn){
  if(typeof fn!=='function')return fn;if(fn.__zw)return fn.__zw;
  var w=function(){try{return fn.apply(this,arguments)}catch(e){late('Runtime: '+((e&&e.message)||e)+' | '+where(e));throw e}};
  try{fn.__zw=w}catch(x){}return w}
 window.setTimeout=function(f){arguments[0]=wrap(f);return _st.apply(this,arguments)};
 window.setInterval=function(f){arguments[0]=wrap(f);return _si.apply(this,arguments)};
 EventTarget.prototype.addEventListener=function(t,f,o){return _ae.call(this,t,typeof f==='function'?wrap(f):f,o)};
 EventTarget.prototype.removeEventListener=function(t,f,o){return _re.call(this,t,(typeof f==='function'&&f.__zw)?f.__zw:f,o)};
 window.addEventListener('unhandledrejection',function(e){var r=e&&e.reason;show('Promise: '+((r&&r.message)||r)+(r&&r.stack?' | '+where(r):''))});
})();
