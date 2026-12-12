/* ZINO IMAGE STUDIO: make and edit pictures with Gemini image models.
   Load it after app.js, studio.js and gemini.js. It never edits app.js. */
(function(){try{
 const IS={last:null,awaiting:false,busy:false,gallery:[],cardn:0};
 const FB='gemini-3.1-flash-lite-image, gemini-2.5-flash-image';
 const el=id=>document.getElementById(id);

 function models(){const p=String(ls.get('ismodel','gemini-3.1-flash-image')).trim()||'gemini-3.1-flash-image';
  return[p].concat(String(ls.get('isfb',FB)).split(',').map(s=>s.trim()).filter(Boolean)).filter((v,i,a)=>a.indexOf(v)===i).slice(0,4)}
 function body(prompt,imgs,ar){const parts=[{text:prompt}];(imgs||[]).forEach(i=>parts.push({inline_data:{mime_type:i.mime,data:i.data}}));
  const gc={responseModalities:['TEXT','IMAGE']};if(ar)gc.imageConfig={aspectRatio:ar};
  return{contents:[{role:'user',parts:parts}],generationConfig:gc}}
 function parse(r){let j={};try{j=JSON.parse(r.body)}catch(e){}
  const o={ok:false,images:[],text:'',error:'',code:r.code};
  if(r.code!==200){o.error=String((j.error&&j.error.message)||r.body||('Error '+r.code)).slice(0,220);return o}
  const cd=(j.candidates||[])[0]||{};
  (((cd.content||{}).parts)||[]).forEach(p=>{const d=p.inlineData||p.inline_data;
   if(d&&d.data)o.images.push({mime:d.mimeType||d.mime_type||'image/png',data:d.data});else if(p.text)o.text+=p.text});
  if(o.images.length)o.ok=true;
  else o.error=o.text||(j.promptFeedback&&j.promptFeedback.blockReason?'Blocked by the safety filter ('+j.promptFeedback.blockReason+')':(cd.finishReason&&cd.finishReason!=='STOP'?'Stopped: '+cd.finishReason:'No image came back'));
  return o}
 function callOnce(m,b){return new Promise(res=>{const id='is'+Date.now()+'_'+Math.floor(Math.random()*1e4);let done=false;
  const t=setTimeout(()=>{if(!done){done=true;delete pend[id];res({code:-1,body:'No answer after 2 minutes'})}},120000);
  pend[id]=r=>{if(done)return;done=true;clearTimeout(t);res(r)};
  try{if(window.GI)GI.last=m;N.ask(id,m,JSON.stringify(b))}catch(e){done=true;clearTimeout(t);delete pend[id];res({code:0,body:String(e&&e.message||e)})}})}
 async function generate(prompt,imgs,onStatus,callFn){const call=callFn||callOnce,ar=ls.get('isar','');let lastErr='';
  for(const m of models()){
   for(let a=0;a<2;a++){
    const r=await call(m,body(prompt,imgs,a===0?ar:'')),p=parse(r);
    if(p.ok){p.model=m;return p}
    lastErr=p.error;
    if(r.code===400&&a===0&&ar&&/imageconfig|aspect/i.test(String(r.body)))continue;
    if(r.code===0||r.code===-1||r.code===401||r.code===403)return{ok:false,error:p.error,code:r.code,model:m};
    break}
   if(onStatus)onStatus('Trying a backup image model…')}
  return{ok:false,error:lastErr||'No image came back'}}

 /* What counts as an image request */
 const GEN1=/^(?:hey\s+)?(?:zino[,:]?\s+)?(?:please\s+)?(?:can you\s+|could you\s+)?(?:generate|create|make|draw|paint|design|render|imagine)\s+(?:me\s+)?(?:an?\s+|the\s+|some\s+)?(?:[\w-]+\s+){0,4}?(?:image|picture|photo|illustration|logo|poster|wallpaper|artwork|sticker|icon|avatar|thumbnail|banner|portrait|drawing)\s+(?:of|showing|with|where|that|for)\b/i;
 const GEN2=/^(?:hey\s+)?(?:zino[,:]?\s+)?(?:please\s+)?(?:draw|paint|imagine)\s+(?:me\s+)?(?:an?\s+|the\s+)?\w[\w\s,'-]{3,}$/i;
 const EDIT=/^(?:(?:and|now|also|then|ok)\s+)*(?:edit|change|make|remove|add|turn|replace|put|give|recolou?r|restyle|crop|blur|brighten|darken|erase|swap|convert|fix|clean)\b/i;
 function detect(t){t=String(t||'').trim();if(!t)return null;let m;
  if((m=t.match(/^\/(?:image|img)\b\s*([\s\S]*)$/i)))return{kind:'gen',prompt:m[1].trim()};
  if((m=t.match(/^\/edit\b\s*([\s\S]*)$/i)))return{kind:'edit',prompt:m[1].trim()};
  if(GEN1.test(t)||GEN2.test(t))return{kind:'gen',prompt:t};
  if(IS.awaiting&&IS.last&&EDIT.test(t))return{kind:'edit',prompt:t};
  return null}

 /* Shrink a picked photo so it uploads fast and costs less */
 function shrink(dataUrl,max,cb){const im=new Image();im.onload=()=>{let w=im.width,h=im.height;const k=Math.min(1,max/Math.max(w,h));w=Math.round(w*k);h=Math.round(h*k);
  const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(im,0,0,w,h);const u=c.toDataURL('image/jpeg',0.9);cb({mime:'image/jpeg',data:u.split(',')[1]})};
  im.onerror=()=>cb(null);im.src=dataUrl}
 function pickPhoto(){const f=document.createElement('input');f.type='file';f.accept='image/*';
  f.onchange=()=>{const file=f.files&&f.files[0];if(!file)return;const rd=new FileReader();
   rd.onload=()=>shrink(rd.result,1536,img=>{if(!img){add('e','I could not read that photo.');return}IS.last=img;IS.awaiting=true;show2(img,'📎 Photo ready. Type what to change, for example: make it look like anime.')});
   rd.readAsDataURL(file)};f.click()}

 function show2(img,note){const d=add('a','');d.classList.add('trk');const i=document.createElement('img');i.src='data:'+img.mime+';base64,'+img.data;i.style.cssText='width:100%;border-radius:12px;margin-top:6px';
  const t=document.createElement('div');t.className='tl';t.textContent=note;d.appendChild(t);d.appendChild(i);return d}

 async function run(d){if(IS.busy){add('e','Image Studio is still working. Please wait.');return}
  if(!N||!N.hasKey||!N.hasKey()){add('e','Image Studio needs your Gemini key. Add it in Settings first.');return}
  let prompt=d.prompt,imgs=[];
  if(d.kind==='edit'){
   if(IS.last)imgs=[IS.last];
   else if(typeof pendImg!=='undefined'&&pendImg){imgs=[{mime:'image/jpeg',data:pendImg}];pendImg='';pendTxt=''}
   if(!imgs.length){add('a','I need a picture to edit. Tap 📎 on a picture, or make one first with /image.');return}
   if(!prompt){add('a','Tell me what to change, for example: /edit make the sky purple.');return}}
  else if(!prompt){add('a','Describe the picture after the command, for example: /image a neon cat on a skateboard.');return}
  IS.busy=true;IS.awaiting=false;
  const card=add('a','');card.classList.add('trk');
  const draw=(status,res)=>{card.innerHTML='';const h=document.createElement('div');h.innerHTML='<b>🎨 Image Studio</b>'+(d.kind==='edit'?' · edit':'');card.appendChild(h);
   const t=document.createElement('div');t.className='tl';t.textContent=status;card.appendChild(t);
   if(res&&res.ok){res.images.forEach(im=>{const i=document.createElement('img');i.src='data:'+im.mime+';base64,'+im.data;i.style.cssText='width:100%;border-radius:12px;margin-top:6px';card.appendChild(i)});
    if(res.text){const x=document.createElement('div');x.className='tl';x.textContent=res.text.slice(0,300);card.appendChild(x)}
    const tb=document.createElement('div');tb.className='tb';
    [['edit','✏️ Edit this'],['again','🔁 Another'],['photo','📎 Use my photo'],['save','💾 Save']].forEach(b=>{const x=document.createElement('button');x.className='cbb';x.textContent=b[1];x.dataset.is=b[0]+':'+card.dataset.n;tb.appendChild(x)});
    const a=document.createElement('a');a.href='data:'+res.images[0].mime+';base64,'+res.images[0].data;a.download='zino-image.png';a.textContent='⬇ Download';a.className='cbb';a.style.cssText='text-decoration:none;display:inline-block';tb.appendChild(a);card.appendChild(tb)}
   $('#log').scrollTop=1e9};
  card.dataset.n=String(++IS.cardn);draw(d.kind==='edit'?'Editing your picture…':'Making your picture…');
  let res;try{res=await generate(prompt,imgs,s=>draw(s))}catch(e){res={ok:false,error:String(e&&e.message||e)}}
  IS.busy=false;
  if(res.ok){IS.last=res.images[0];IS.awaiting=true;IS.gallery.push({n:card.dataset.n,prompt:prompt,img:res.images[0],kind:d.kind});if(IS.gallery.length>8)IS.gallery.shift();
   draw('Done'+(res.model?' · '+res.model:'')+'. Tell me what to change, or tap Edit.',res)}
  else{draw('⚠ '+(res.error||'No image came back'));card.classList.add('e')}}

 document.addEventListener('click',e=>{const b=e.target&&e.target.closest&&e.target.closest('[data-is]');if(!b)return;const i=b.dataset.is.indexOf(':'),k=b.dataset.is.slice(0,i),n=b.dataset.is.slice(i+1);
  const g=IS.gallery.find(x=>x.n===n);
  if(k==='photo'){pickPhoto();return}
  if(!g)return;
  if(k==='edit'){IS.last=g.img;IS.awaiting=true;const inp=$('#in');inp.value='/edit ';inp.focus();return}
  if(k==='again'){run({kind:g.kind,prompt:g.prompt});return}
  if(k==='save'){let r=null;try{if(N&&N.fileOp)r=JSON.parse(N.fileOp(JSON.stringify({op:'img_save',name:'zino-'+n+'.png',mime:g.img.mime,data:g.img.data})))}catch(x){}
   add('a',r&&r.ok?'💾 '+r.msg:'Saving to the gallery needs the Android update. For now tap ⬇ Download, or take a screenshot.')}});

 /* Hook into chat without changing app.js */
 if(typeof window.send==='function'){const _s=window.send;
  window.send=function(text,img){try{if(mode==='z'&&!img&&typeof text==='string'&&!busy){const t=text.trim(),d=detect(t);
    if(d){$('#in').value='';add('u',t);run(d);return}IS.awaiting=false}}catch(e){}
   return _s.apply(this,arguments)}}

 /* Settings and the 🎨 button */
 const d2=document.createElement('details');
 d2.innerHTML='<summary>🎨 Image Studio</summary><label>Image model</label><input id="ismodel"><label>Backup image models (comma separated)</label><input id="isfb"><label>Shape</label><select id="isar"><option value="">Auto</option><option value="1:1">Square</option><option value="9:16">Tall (phone)</option><option value="16:9">Wide</option><option value="4:3">4:3</option></select>'
  +'<div class="st">Say “make a picture of a neon cat”, “draw a dragon”, or use /image. After a picture, say “make it darker” or “remove the background” to edit it. Pictures are made by Gemini image models with your Gemini key. Image models may not be free on every key and they use your quota. Pictures stay in the chat only until you leave ZINO; Download works if your phone allows it.</div>';
 const card=el('card2');
 if(card){const all=[].slice.call(card.querySelectorAll('details')),ph=all.find(x=>/Phone/.test(x.textContent.slice(0,16)));if(ph)card.insertBefore(d2,ph);else card.appendChild(d2)}
 const sync=()=>{const v=(i,x)=>{const e=el(i);if(e)e.value=x};v('ismodel',ls.get('ismodel','gemini-3.1-flash-image'));v('isfb',ls.get('isfb',FB));v('isar',ls.get('isar',''))};sync();
 ['ismodel','isfb','isar'].forEach(i=>{const e=el(i);if(e)e.onchange=()=>ls.set(i,e.value.trim())});
 const st=el('st');if(st)st.addEventListener('click',()=>setTimeout(sync,0));
 const bar=el('bar'),mic=el('mic');
 if(bar&&mic){const b=document.createElement('button');b.id='isb';b.textContent='🎨';b.title='Make a picture';b.style.cssText='background:var(--bubU);color:#fff;border:0;border-radius:22px;padding:0 12px;font-size:17px';
  b.onclick=()=>{const inp=$('#in');inp.value='/image ';inp.focus()};bar.insertBefore(b,mic)}
 IS.detect=detect;IS.parse=parse;IS.body=body;IS.generate=generate;IS.models=models;window.ISTUDIO=IS;
}catch(e){if(window.zerr)window.zerr('imagestudio.js: '+(e&&e.message))}})();
