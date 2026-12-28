/* ZINO home: time-of-day greeting (replaces "Plan something great today") and light seasonal effects.
   Load after app.js. */
(function(){try{
 const el=i=>document.getElementById(i);
 function greet(d){const h=d.getHours(),m=d.getMonth(),day=d.getDate();
  if(m===11&&day===25)return['Merry Christmas, Prime 🎄','Enjoy the day.'];
  if(m===11&&day===31)return['Last day of the year, Prime 🎆','See the new one in well.'];
  if(m===0&&day===1)return['Happy New Year, Prime 🎉','A fresh start.'];
  if(h>=5&&h<12)return['Good morning, Prime ☀️','What are we doing first?'];
  if(h>=12&&h<17)return['Good afternoon, Prime 🌤️','How is the day going?'];
  if(h>=17&&h<22)return['Good evening, Prime 🌆','What do you need tonight?'];
  return['Up late, Prime 🌙','I’m here if you need me.']}
 function paintGreeting(){const t=el('ft'),g=greet(new Date());if(!t)return;t.contentEditable='false';t.onblur=null;t.textContent=g[0];
  const card=t.parentNode,lb=card&&card.querySelector('.lbl'),p=card&&card.querySelector('.fd');if(lb)lb.style.display='none';if(p)p.textContent=g[1]}

 /* ---- ambient effects: few particles, about 30 frames a second, only on the home screen ---- */
 function pick(){const c=ls.get('fx','auto');if(c!=='auto')return c;const d=new Date(),h=d.getHours();let m=d.getMonth();
  if(ls.get('hemi','n')==='s')m=(m+6)%12;
  if(m===11||m<=1)return'snow';if(m<=4)return'petals';if(m<=7)return h>=19||h<5?'fireflies':'sun';return'leaves'}
 const cv=document.createElement('canvas');cv.style.cssText='position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:3';document.body.appendChild(cv);
 const cx=cv.getContext&&cv.getContext('2d');let parts=[],kind='',last=0;
 const rnd=(a,b)=>a+Math.random()*(b-a);
 function reset(){kind=pick();cv.width=window.innerWidth;cv.height=window.innerHeight;const n={snow:35,rain:45,petals:18,leaves:16,fireflies:14,stars:30,sun:10}[kind]||0;
  parts=[];for(let i=0;i<n;i++)parts.push({x:rnd(0,cv.width),y:rnd(0,cv.height),r:rnd(1.5,4),v:rnd(.4,1.2),p:rnd(0,6.28)})}
 function step(p,t){const W=cv.width,H=cv.height;cx.beginPath();
  if(kind==='rain'){p.y+=p.v*14;cx.strokeStyle='rgba(190,215,255,.45)';cx.moveTo(p.x,p.y);cx.lineTo(p.x-2,p.y+12);cx.stroke()}
  else if(kind==='fireflies'||kind==='stars'||kind==='sun'){if(kind!=='stars'){p.x+=Math.sin(t/900+p.p)*.5;p.y+=Math.cos(t/1100+p.p)*.4}
   const a=.25+.55*Math.abs(Math.sin(t/700+p.p));cx.fillStyle=(kind==='stars'?'rgba(255,255,255,':'rgba(255,225,120,')+a+')';cx.arc(p.x,p.y,p.r*(kind==='sun'?1.8:.8),0,6.29);cx.fill()}
  else{p.y+=p.v*(kind==='snow'?1.1:1.5);p.x+=Math.sin(t/800+p.p)*.8;cx.fillStyle=kind==='snow'?'rgba(255,255,255,.85)':kind==='petals'?'rgba(255,175,200,.8)':'rgba(215,125,45,.8)';
   if(kind==='snow')cx.arc(p.x,p.y,p.r,0,6.29);else cx.ellipse(p.x,p.y,p.r*2,p.r,Math.sin(t/500+p.p),0,6.29);cx.fill()}
  if(p.y>H+12){p.y=-12;p.x=rnd(0,W)}}
 function frame(t){requestAnimationFrame(frame);if(!cx||t-last<33)return;last=t;
  const show=!document.hidden&&!document.body.classList.contains('chat')&&!document.body.classList.contains('assist');
  cv.style.display=show?'block':'none';if(!show)return;cx.clearRect(0,0,cv.width,cv.height);parts.forEach(p=>step(p,t))}

 /* ---- menu (settings) ---- */
 const d=document.createElement('details');
 d.innerHTML='<summary>🌦 Greeting and effects</summary><label>Ambient effect</label><select id="fx"><option value="auto">Auto (by season)</option><option value="off">Off</option><option value="snow">Snow</option><option value="rain">Rain</option><option value="petals">Petals</option><option value="leaves">Leaves</option><option value="fireflies">Fireflies</option><option value="stars">Stars</option></select><label>Hemisphere (for seasons)</label><select id="hemi"><option value="n">Northern</option><option value="s">Southern</option></select>';
 const card=el('card2');if(card){const sv=el('svmsg');card.insertBefore(d,sv&&sv.parentNode===card?sv:null)}
 ['fx','hemi'].forEach(i=>{const s=el(i);if(!s)return;s.value=ls.get(i,i==='fx'?'auto':'n');s.onchange=()=>{ls.set(i,s.value);reset()}});
 paintGreeting();reset();requestAnimationFrame(frame);setInterval(paintGreeting,600000);
 window.addEventListener('resize',reset);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)paintGreeting()});
}catch(e){if(window.zerr)window.zerr('home.js: '+(e&&e.message))}})();
