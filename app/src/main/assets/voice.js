/* ZINO voice view: when ZINO opens over your screen (orb or assistant button) it appears as a floating
   orb with captions, listens, answers out loud and listens again. Load after app.js. */
(function(){try{
 if(!/assist=1/.test(location.search)||!N||!N.startListening)return;
 let live=true,timer=0;
 const css=document.createElement('style');
 css.textContent='body.assist.zv #chat{height:auto;max-height:46%;background:rgba(10,14,32,.92);color:#eef2ff}body.assist.zv header,body.assist.zv #bar{display:none}body.assist.zv #log{max-height:28vh}'
  +'#zvb{display:flex;flex-direction:column;align-items:center;gap:8px;padding:8px 12px 16px}#zvo{width:84px;height:84px;border-radius:50%;border:0;background:radial-gradient(circle at 32% 28%,#eef4ff,hsl(var(--oh) 90% 62%) 35%,hsl(calc(var(--oh) + 30) 80% 22%));box-shadow:0 0 28px hsl(var(--oh) 90% 60% / .7);animation:breathe 3s ease-in-out infinite}'
  +'body.listen #zvo{animation:breathe .8s ease-in-out infinite}#zvs{font-size:13px;opacity:.8}#zvr{display:flex;gap:10px}#zvr button{border:0;border-radius:99px;padding:10px 18px;background:rgba(255,255,255,.16);color:#fff}';
 document.head.appendChild(css);
 const box=document.createElement('div');box.id='zvb';
 box.innerHTML='<button id="zvo" aria-label="Talk or interrupt"></button><div id="zvs">Tap the orb to talk</div><div id="zvr"><button id="zvk">⌨️ Type</button><button id="zvx">✕ Stop</button></div>';
 document.getElementById('chat').appendChild(box);document.body.classList.add('zv');
 const status=t=>{const s=document.getElementById('zvs');if(s)s.textContent=t};
 function listen(){clearTimeout(timer);if(!live||document.hidden)return;if(busy){timer=setTimeout(listen,700);return}
  const r=N.startListening();status(r==='perm'?'Allow the microphone, then tap the orb.':r==='none'?'This phone has no speech recognition.':'Listening…')}
 function stopAll(){clearTimeout(timer);if(N.stopSpeak)N.stopSpeak();if(N.stopListening)N.stopListening()}
 document.getElementById('zvo').onclick=()=>{live=true;stopAll();timer=setTimeout(listen,250)};
 document.getElementById('zvx').onclick=()=>{live=false;stopAll();N.closeAssist()};
 document.getElementById('zvk').onclick=()=>{live=false;stopAll();document.body.classList.remove('zv');box.style.display='none'};
 const heard=window.onHeard,err=window.onSttErr,speak=window.speakIt;
 window.onHeard=function(t){status(t&&t.trim()?'Thinking…':'Tap the orb to talk');return heard.apply(this,arguments)};
 window.onSttErr=function(c){status('Tap the orb to talk');if(c===6||c===7){document.body.classList.remove('listen');return err.apply(this,arguments)}return err.apply(this,arguments)};
 /* after a reply, wait roughly as long as it takes to say it, then listen again */
 window.speakIt=function(t){const out=speak.apply(this,arguments);if(live){status('Speaking… tap the orb to interrupt');clearTimeout(timer);
   const n=Math.min(600,String(t||'').length);timer=setTimeout(listen,ls.get('speak','1')==='1'?1500+n*72:1200)}return out};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stopAll()});
 if(!/wake=1|ask=|shot=1/.test(location.search))timer=setTimeout(listen,600);
}catch(e){if(window.zerr)window.zerr('voice.js: '+(e&&e.message))}})();
