
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=s=>{const a=String(s).split('-').map(Number);return new Date(a[0],a[1]-1,a[2])};
const add=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const today=()=>{const d=new Date();d.setHours(0,0,0,0);return d};
const diff=(a,b)=>Math.round((a-b)/864e5);
const DN=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const DS=['dom','lun','mar','mié','jue','vie','sáb'];
const MS=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const fmt=d=>DS[d.getDay()]+' '+d.getDate()+' '+MS[d.getMonth()];
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const clone=o=>JSON.parse(JSON.stringify(o||{}));
const COLORS=['#1a8a4a','#f28c00','#0050aa','#d6001c','#7b3fa0','#00838f','#6d4c41','#455a64'];
const norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');

import {initializeApp} from 'firebase/app';
import {getAuth,GoogleAuthProvider,signInWithPopup,signInWithRedirect,getRedirectResult,onAuthStateChanged,signOut} from 'firebase/auth';
import {initializeFirestore,persistentLocalCache,persistentMultipleTabManager,doc,collection,setDoc,updateDoc,deleteDoc,getDoc,onSnapshot,writeBatch,arrayUnion} from 'firebase/firestore';
import {firebaseConfig} from './firebase-config.js';

const S={products:{},stores:{},config:{shopDay:6},hogar:null,view:'lista',filter:'all',mode:'loading'};
const app=initializeApp(firebaseConfig);
const auth=getAuth(app);
const fs=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})});
let H=null,me=null,unsubs=[];

/* ---------- datos ---------- */
function fail(e){
  console.error(e);
  toast(e&&e.code==='permission-denied'?'No tienes permiso para cambiar esta lista.':'No se pudo guardar. Se reintentará al volver la conexión.');
}
function save(col,id,data){
  if(col==='config'){S.config=data;render();updateDoc(doc(fs,'hogares',H),{shopDay:+data.shopDay}).catch(fail);return}
  if(col==='stores')data=normStore(data);
  S[col][id]=data;render();
  const body=clone(data);delete body.id;
  setDoc(doc(fs,'hogares',H,col,id),body).catch(fail);
}
function remove(col,id){delete S[col][id];render();deleteDoc(doc(fs,'hogares',H,col,id)).catch(fail)}
const upd=(p,ch)=>save('products',p.id,Object.assign(clone(p),ch));
const updStore=(s,ch)=>save('stores',s.id,Object.assign(clone(s),ch));

function startDb(){
  unsubs.forEach(u=>u());unsubs=[];
  const got={p:0,s:0};
  const timer=setTimeout(()=>{if(S.mode==='loading'){S.mode='slow';render()}},10000);
  const done=()=>{if(got.p&&got.s&&S.mode!=='ready'){S.mode='ready';clearTimeout(timer);render()}};
  const err=e=>{console.error(e);clearTimeout(timer);S.mode='error';render()};
  const take=(key,flag)=>snap=>{const o={};snap.docs.forEach(d=>{o[d.id]=Object.assign({},d.data(),{id:d.id});if(key==='stores')o[d.id]=normStore(o[d.id])});if(key==='products'){if(!firstProducts){const nw=Object.values(o).filter(p=>{const old=S.products[p.id];return isNewFromOther(p)&&(!old||old.addedAt!==p.addedAt)});notifyNew(nw)}firstProducts=false}S[key]=o;if(!snap.metadata.fromCache)got[flag]=1;else if(S.mode==='loading'&&snap.size)S.mode='cache';done();render()};
  unsubs.push(onSnapshot(collection(fs,'hogares',H,'products'),{includeMetadataChanges:true},take('products','p'),err));
  unsubs.push(onSnapshot(collection(fs,'hogares',H,'stores'),{includeMetadataChanges:true},take('stores','s'),err));
  unsubs.push(onSnapshot(doc(fs,'hogares',H),s=>{if(s.exists()){const d=s.data();S.hogar=d;S.config={shopDay:d.shopDay==null?6:d.shopDay};render()}},err));
}

const rnd=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>'abcdefghjkmnpqrstuvwxyz23456789'[b%31]).join('');
const DEFAULT_STORES=[
  ['mercadona','Mercadona','#1a8a4a',['Fruta y verdura','Panadería','Carne y pescado','Lácteos y huevos','Despensa','Bebidas','Limpieza y hogar','Higiene','Congelados']],
  ['consum','Consum','#f28c00',['Fruta y verdura','Lácteos y huevos','Despensa','Limpieza y hogar']],
  ['lidl','Lidl','#0050aa',['Fruta y verdura','Panadería','Despensa','Limpieza y hogar']]];
async function createHogar(u){
  const hid=rnd(12);
  const b=writeBatch(fs);
  b.set(doc(fs,'hogares',hid),{owner:u.uid,members:[u.uid],names:{[u.uid]:u.displayName||u.email||'Yo'},code:rnd(10),shopDay:6,created:iso(today())});
  DEFAULT_STORES.forEach(([id,name,color,cats],i)=>b.set(doc(fs,'hogares',hid,'stores',id),{name,color,order:i,...(()=>{const aisles=[],cs=[];cats.forEach(n=>{const k=uid();aisles.push({id:'a'+k,name:n});cs.push({id:'c'+k,name:n,aisle:'a'+k})});return{aisles,cats:cs}})()}));
  b.set(doc(fs,'usuarios',u.uid),{hogar:hid});
  await b.commit();
  return hid;
}
async function joinHogar(u,hid,code){
  await updateDoc(doc(fs,'hogares',hid),{members:arrayUnion(u.uid),joinCode:code,['names.'+u.uid]:u.displayName||u.email||'Invitado'});
  await setDoc(doc(fs,'usuarios',u.uid),{hogar:hid});
  return hid;
}
async function enter(u){
  me=u;
  const params=new URLSearchParams(location.search);const inv=params.get('unir');
  let hid=null;try{hid=localStorage.getItem('compras-hogar-'+u.uid)}catch(e){}
  try{
    if(inv&&inv.includes('.')){
      const [ih,ic]=inv.split('.');
      if(ih!==hid){
        const ok=await askConfirm('Unirte a una lista compartida','Vas a usar la lista de la compra que te han compartido. Si ya tenías una lista propia en esta cuenta, dejarás de verla aquí.','Unirme');
        if(ok){hid=await joinHogar(u,ih,ic);toast('Ya compartís la misma lista')}
      }
      history.replaceState(null,'',location.pathname);
    }
    if(!hid){const s=await getDoc(doc(fs,'usuarios',u.uid));hid=s.exists()?s.data().hogar:null}
    if(!hid)hid=await createHogar(u);
  }catch(e){
    console.error(e);
    if(!hid){showLogin('No se pudo abrir tu lista. Comprueba la conexión e inténtalo de nuevo.');return}
    if(inv)toast('El enlace para unirte no es válido o ha caducado');
  }
  try{localStorage.setItem('compras-hogar-'+u.uid,hid)}catch(e){}
  H=hid;$('#login').hidden=true;S.mode='loading';startDb();render();
}
function showLogin(msg){$('#login').hidden=false;$('#loginmsg').textContent=msg||''}
async function login(){
  const p=new GoogleAuthProvider();
  try{await signInWithPopup(auth,p)}
  catch(e){
    if(e&&(e.code==='auth/popup-blocked'||e.code==='auth/operation-not-supported-in-this-environment'))return signInWithRedirect(auth,p);
    if(e&&e.code!=='auth/popup-closed-by-user'&&e.code!=='auth/cancelled-popup-request')showLogin('No se pudo iniciar sesión ('+(e.code||'error')+').');
  }
}

/* ---------- lógica de fechas ---------- */
function shopDate(){const t=today();const sd=S.config.shopDay==null?6:+S.config.shopDay;return add(t,(sd-t.getDay()+7)%7)}
function dueOf(p){return p.days>0&&p.last?add(parse(p.last),+p.days):null}
function status(p){
  const shop=shopDate(),hz=add(shop,7),t=today();
  if(p.gotFor===iso(shop))return{in:true,got:true,why:'Comprado'};
  const se=season(p),m=shop.getMonth()+1;
  if(se&&!se.includes(m)){
    if(p.want)return{in:true,why:'Añadido a mano',kind:''};
    let b=m;for(let i=0;i<12;i++){b=b%12+1;if(se.includes(b))break}
    return{in:false,sleep:true,back:b,why:'Fuera de temporada, vuelve en '+MN[b-1]};
  }
  let seasonStart=false;
  if(se&&p.last){let k=0,mm=m;while(k<11&&se.includes((mm+10)%12+1)){mm=(mm+10)%12+1;k++}
    const st0=new Date(shop.getFullYear(),shop.getMonth()-k,1);seasonStart=parse(p.last)<st0}
  const due=dueOf(p);let eff=due;
  const sn=p.snooze?parse(p.snooze):null;
  const snoozed=sn&&(!eff||sn>eff);
  if(snoozed)eff=sn;
  if(p.want)return{in:true,why:p.addedBy&&me&&p.addedBy!==me.uid?'Añadido por '+nameOf(p.addedBy):'Añadido a mano',kind:isNewFromOther(p)?'fresh':''};
  if(!eff)return{in:false};
  if(eff<hz){
    if(snoozed)return{in:true,why:'Pospuesto, vuelve esta semana',kind:''};
    const d=diff(due,t);
    if(seasonStart&&d<0)return{in:true,why:'Vuelve de temporada',kind:'season'};
    if(d<0)return{in:true,why:'Se acabó hace '+(-d)+(d===-1?' día':' días'),kind:'late'};
    if(d===0)return{in:true,why:'Se acaba hoy',kind:'late'};
    if(due<=shop)return{in:true,why:'Se acaba el '+fmt(due),kind:''};
    return{in:true,why:'Se acabaría el '+fmt(due)+', antes del otro '+DN[shop.getDay()],kind:'early'};
  }
  if(eff<add(hz,7))return{in:false,next:true,eff,snoozed,why:(snoozed?'Pospuesto hasta el ':'Se acabaría el ')+fmt(eff)};
  return{in:false,eff,snoozed};
}
const okImg=v=>typeof v==='string'&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
const thumb=p=>okImg(p.img)?`<button class="thumbb" data-act="photo" data-id="${esc(p.id)}" aria-label="Ver foto de ${esc(p.name)}"><img src="${p.img}" alt=""></button>`:'';
const wantCh=()=>({want:true,addedBy:me?me.uid:null,addedAt:Date.now()});
const nameOf=id=>(S.hogar&&S.hogar.names&&S.hogar.names[id])||'Alguien';
const isNewFromOther=p=>p.want&&p.addedBy&&me&&p.addedBy!==me.uid&&p.addedAt&&Date.now()-p.addedAt<36e5*24&&p.gotFor!==iso(shopDate());
let firstProducts=true;
function notifyNew(list){
  if(!list.length)return;
  const who=nameOf(list[0].addedBy);
  const txt=who+' ha añadido '+(list.length===1?list[0].name:list.length+' productos')+' a la lista';
  toast(txt);
  try{navigator.vibrate&&navigator.vibrate([200,100,200])}catch(e){}
  try{if('Notification' in window&&Notification.permission==='granted'&&document.visibilityState!=='visible'){
    navigator.serviceWorker&&navigator.serviceWorker.ready.then(r=>r.showNotification('Compras',{body:txt,icon:'icon-192.png',tag:'nuevo',renotify:true})).catch(()=>{})}}catch(e){}
  S.newBanner=txt;
}
function heads(pl,st){let h='';if(pl.cat!==st.c){st.c=pl.cat;st.sh=null;h+=`<div class="cat">${esc(pl.cat)}</div>`}
  if(pl.shelf&&pl.shelf!==st.sh){st.sh=pl.shelf;h+=`<div class="subcat">${esc(pl.shelf)}</div>`}else if(!pl.shelf)st.sh=null;return h}
const key=n=>norm(n).replace(/[^a-z0-9ñ ]/g,' ').split(/\s+/).filter(Boolean).map(w=>w.length>3?w.replace(/(es|s)$/,''):w).join(' ');
const dupOf=(name,exceptId)=>{const k=key(name);return k?Object.values(S.products).find(p=>p.id!==exceptId&&key(p.name)===k):null};
function season(p){const a=Array.isArray(p.season)?p.season.filter(x=>x>=1&&x<=12):[];return a.length&&a.length<12?a:null}
const MN=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const storeList=()=>Object.values(S.stores).sort((a,b)=>(a.order||0)-(b.order||0)||String(a.name).localeCompare(b.name));
const storeOf=p=>S.stores[p.store]?p.store:'none';
/* Modelo: cada súper tiene estantes (aisles) en orden de recorrido; cada categoría pertenece a un estante.
   p.loc[sid]=id de categoría (o id de estante antiguo); p.aisle[sid]=estante elegido a mano (opcional). */
function normStore(st){
  if(!st||Array.isArray(st.aisles))return st;
  const o=Object.assign({},st),aisles=[],cats=[];
  (st.cats||[]).forEach(c=>{
    const shs=c.shelves||[];
    if(shs.length){shs.forEach(x=>aisles.push({id:x.id,name:x.name,fromCat:c.id}));cats.push({id:c.id,name:c.name,aisle:shs[0].id})}
    else{const aid='a-'+c.id;aisles.push({id:aid,name:c.name});cats.push({id:c.id,name:c.name,aisle:aid})}
  });
  o.aisles=aisles;o.cats=cats;o.legacy={};aisles.forEach(a=>{if(a.fromCat)o.legacy[a.id]=a.fromCat});
  const mv=bl=>{const b=Object.assign({},bl||{});cats.forEach(c=>{if(b[c.id]){if(!b[c.aisle])b[c.aisle]=b[c.id];delete b[c.id]}});return b};
  if(Array.isArray(st.maps))o.maps=st.maps.map(m=>Object.assign({},m,{blocks:mv(m.blocks)}));
  else if(st.map)o.map=Object.assign({},st.map,{blocks:mv(st.map.blocks)});
  return o;
}
function resolve(p,sid){
  const s=S.stores[sid];if(!s)return null;
  const l=p.loc&&p.loc[sid];let cat=(s.cats||[]).find(c=>c.id===l),aisle=null;
  if(!cat&&l){const a=(s.aisles||[]).find(a=>a.id===l);if(a)aisle=a;const lc=(s.legacy||{})[l]||(a&&a.fromCat);if(lc)cat=(s.cats||[]).find(c=>c.id===lc)}
  const ov=p.aisle&&p.aisle[sid];const oa=ov&&(s.aisles||[]).find(a=>a.id===ov);
  if(oa)aisle=oa;
  if(!aisle&&cat)aisle=(s.aisles||[]).find(a=>a.id===cat.aisle);
  return{cat:cat||null,aisle:aisle||null,ov:!!oa||(!!aisle&&!!cat&&aisle.id!==cat.aisle)};
}
function place(p,sid){
  const r=resolve(p,sid);const s=S.stores[sid];
  if(!r||(!r.cat&&!r.aisle))return{ci:999,si:0,cat:'Sin colocar',shelf:''};
  const ai=r.aisle?s.aisles.findIndex(a=>a.id===r.aisle.id):998;
  const ci=r.cat?s.cats.findIndex(c=>c.id===r.cat.id):-1;
  return{ci:ai,si:ci,cat:r.aisle?r.aisle.name:'Sin estante',shelf:r.cat?r.cat.name:''};
}
function suggestWeeks(p){const d=+p.days||0;return Math.min(4,Math.max(1,Math.round(d/14)))}

/* ---------- render ---------- */
function render(){renderTop();renderChips();renderList();renderProds();renderSuper();renderCfg()}

function renderTop(){
  const shop=shopDate(),t=today(),eve=add(shop,-1);
  const items=Object.values(S.products).map(p=>[p,status(p)]).filter(x=>x[1].in);
  const got=items.filter(x=>x[1].got).length;
  let alert='';
  if(diff(shop,t)===0)alert='Hoy es día de compra';
  else if(diff(shop,t)===1)alert='Hoy toca repasar la lista para mañana';
  let state='';
  if(S.mode==='loading')state=' · cargando…';else if(S.mode==='cache')state=' · sin conexión, usando lo guardado';
  else if(S.mode==='slow')state=' · sin conexión, puede no estar al día';
  else if(S.mode==='error')state=' · sin conexión con tus datos';
  const title=diff(shop,t)===0?'Hoy, '+fmt(shop):DN[shop.getDay()][0].toUpperCase()+DN[shop.getDay()].slice(1)+' '+shop.getDate()+' '+MS[shop.getMonth()];
  $('#top').innerHTML=`<h1>${esc(title)}</h1>
   <div class="sub">Lista preparada el ${esc(DN[eve.getDay()])} ${eve.getDate()} por la tarde${esc(state)}</div>
   ${alert?`<div class="alert">${esc(alert)}</div>`:''}
   <div class="bar"><i style="width:${items.length?Math.round(got/items.length*100):0}%"></i></div>
   <div class="prog">${got} de ${items.length} en el carro</div>`;
}

function renderChips(){
  const items=Object.values(S.products).filter(p=>status(p).in);
  const cnt={};items.forEach(p=>{const s=storeOf(p);cnt[s]=(cnt[s]||0)+1});
  if(S.filter!=='all'&&!S.stores[S.filter]&&S.filter!=='none')S.filter='all';
  let h=`<button class="chip" data-act="filter" data-id="all" aria-pressed="${S.filter==='all'}">Todos · ${items.length}</button>`;
  storeList().forEach(s=>{h+=`<button class="chip" data-act="filter" data-id="${esc(s.id)}" aria-pressed="${S.filter===s.id}"><span class="dot" style="background:${esc(s.color||'#888')}"></span>${esc(s.name)} · ${cnt[s.id]||0}</button>`});
  if(cnt.none)h+=`<button class="chip" data-act="filter" data-id="none" aria-pressed="${S.filter==='none'}">Sin súper · ${cnt.none}</button>`;
  $('#storeChips').innerHTML=h;
}

function rowHtml(p,st,sid){
  const pl=place(p,sid);
  const where=pl.ci===999?'':(pl.shelf?pl.cat+' › '+pl.shelf:pl.cat);
  return `<div class="row ${st.got?'got':''} ${st.kind||''}">
    <button class="tick" data-act="tick" data-id="${esc(p.id)}" aria-label="${st.got?'Desmarcar':'Marcar comprado'} ${esc(p.name)}"><span>${st.got?'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>':''}</span></button>
    ${thumb(p)}<button class="main" data-act="item" data-id="${esc(p.id)}"><b>${esc(p.name)}${st.kind==='early'?'<span class="pill">adelantado</span>':st.kind==='season'?'<span class="pill">temporada</span>':st.kind==='fresh'?'<span class="pill new">nuevo</span>':''}</b><small><span class="why">${esc(st.why)}</span>${where?' · '+esc(where):''}${p.note?' · '+esc(p.note):''}</small></button>
  </div>`;
}

function renderList(){
  const all=Object.values(S.products);
  if(!all.length){
    $('#listBody').innerHTML=S.mode==='loading'?'<div class="empty">Cargando…</div>':`<div class="empty">Aún no tienes productos.<div class="btns" style="justify-content:center"><button class="btn" data-act="newprod">Añadir el primero</button></div></div>`;
    return;
  }
  const rows=all.map(p=>[p,status(p)]);
  const inl=rows.filter(x=>x[1].in&&(S.filter==='all'||storeOf(x[0])===S.filter));
  const groups={};inl.forEach(x=>{const s=storeOf(x[0]);(groups[s]=groups[s]||[]).push(x)});
  const order=storeList().map(s=>s.id).concat('none');
  let h='';
  order.forEach(sid=>{
    const g=groups[sid];if(!g)return;
    const s=S.stores[sid];
    const mm=s?mapOf(s):null,useMap=mm&&Object.keys(mm.blocks).length;
    const mk=p=>{if(!useMap)return 0;const b=blockFor(p,sid);const k=b&&mm.blocks[b];return k?k.y*100+k.x:1e6};
    g.sort((a,b)=>{const pa=place(a[0],sid),pb=place(b[0],sid);return mk(a[0])-mk(b[0])||pa.ci-pb.ci||pa.si-pb.si||String(a[0].name).localeCompare(b[0].name)});
    const left=g.filter(x=>!x[1].got).length;
    h+=`<div class="store"><h2><span class="dot" style="background:${esc(s?s.color:'#888')}"></span>${esc(s?s.name:'Sin súper')}<small>${left?left+' por coger':'todo cogido'}</small>${s?`<button class="mini mapb" data-act="map" data-id="${esc(s.id)}">${branches(s).length>1?esc(mapOf(s).name):'Mapa'}</button>`:''}</h2>`;
    const hs={};
    g.filter(x=>!x[1].got).forEach(x=>{h+=heads(place(x[0],sid),hs)+rowHtml(x[0],x[1],sid)});
    const inCart=g.filter(x=>x[1].got);
    if(inCart.length){h+=`<div class="cat">En el carro · ${inCart.length}</div>`;inCart.forEach(x=>{h+=rowHtml(x[0],x[1],sid)})}
    h+='</div>';
  });
  if(!inl.length)h+=`<div class="empty">Nada que comprar${S.filter==='all'?' esta semana':' en este súper'}.</div>`;
  const closed=S.hogar&&S.hogar.closedFor===iso(shopDate());
  document.querySelector('#v-lista .search').hidden=!!closed&&!S.addOpen;
  if(closed){
    h+=`<div class="closedbar"><span>Lista finalizada: solo ves lo que hay que comprar.</span><button class="mini" data-act="addopen">+ Añadir</button><button class="mini" data-act="reopen">Reabrir</button></div>`;
  }else{
    const rest=rows.filter(x=>!x[1].in&&!x[1].sleep&&(S.filter==='all'||storeOf(x[0])===S.filter));
    const sOrd=sid=>{const x=S.stores[sid];return x?(x.order||0):1e9};
    rest.sort((a,b)=>{const sa=storeOf(a[0]),sb=storeOf(b[0]);const pa=place(a[0],sa),pb=place(b[0],sb);return sOrd(sa)-sOrd(sb)||String(sa).localeCompare(sb)||pa.ci-pb.ci||pa.si-pb.si||String(a[0].name).localeCompare(b[0].name)});
    let lastS=null,lastC=null;
    if(inl.length)h+=`<div class="btns"><button class="btn" style="flex:1" data-act="close">Finalizar lista</button></div>`;
    if(rest.length){
      h+=`<div class="divider"><span>Otros productos · ${rest.length}</span></div><p class="note">No tocan esta semana. Toca + para añadirlos.</p>`;
      rest.forEach(x=>{const p=x[0];const s=S.stores[storeOf(p)];const st=x[1];const pl=place(p,storeOf(p));
        if(storeOf(p)!==lastS){lastS=storeOf(p);lastC={};h+=`<div class="store"><h2><span class="dot" style="background:${esc(s?s.color:'#888')}"></span>${esc(s?s.name:'Sin súper')}</h2></div>`}
        h+=heads(pl,lastC);
        const why=st.next?st.why:st.snoozed?'Pospuesto hasta el '+fmt(st.eff):st.eff?'Le quedan ~'+diff(st.eff,today())+' días':'Solo a mano';
        h+=`<div class="row other">${thumb(p)}<button class="main" style="padding-left:14px" data-act="item" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc(why)}${pl.shelf?' · '+esc(pl.shelf):''}</small></button><div class="side"><button class="addbtn" data-act="want" data-id="${esc(p.id)}" aria-label="Añadir ${esc(p.name)} a la lista">+</button></div></div>`});
    }
  }
  if(S.newBanner)h=`<div class="newbanner" role="status"><span>${esc(S.newBanner)}</span><button class="mini" data-act="bannerx">Vale</button></div>`+h;
  $('#listBody').innerHTML=h;
}

function stepDays(d,dir){d=+d||0;const st=d<14?1:d<60?7:15;return Math.max(0,d+dir*st)}
function renderProds(){
  const q=norm($('#pq').value.trim());
  const list=Object.values(S.products).filter(p=>!q||norm(p.name).includes(q)).sort((a,b)=>String(a.name).localeCompare(b.name));
  if(!Object.keys(S.products).length){$('#prodBody').innerHTML='<div class="empty">Sin productos todavía.</div>';return}
  if(!list.length){$('#prodBody').innerHTML=`<div class="empty">No hay ningún «${esc($('#pq').value)}».<div class="btns" style="justify-content:center"><button class="btn" data-act="newprod" data-name="${esc($('#pq').value)}">Crear producto</button></div></div>`;return}
  const t=today();
  const isSleep=p=>{const st=status(p);return !st.in&&(st.sleep||(st.snoozed&&st.eff>=add(shopDate(),7)))};
  const awake=list.filter(p=>!isSleep(p)),asleep=list.filter(isSleep);
  const groupsD={};Object.values(S.products).forEach(p=>{const k=key(p.name);(groupsD[k]=groupsD[k]||[]).push(p)});
  const dups=Object.values(groupsD).filter(g=>g.length>1);
  const dupHtml=dups.length&&!q?`<div class="banner"><b>Productos repetidos:</b> ${dups.map(g=>esc(g.map(p=>p.name).join(' / '))).join(' · ')}. Elimina el que sobre desde su ficha.</div>`:'';
  const sleepHtml=asleep.length?`<div class="divider"><span>Dormidos · ${asleep.length}</span></div><p class="note">Fuera de temporada o pospuestos. No salen en la lista hasta que les toque.</p>`+asleep.map(p=>{const st=status(p);const s=S.stores[storeOf(p)];
    return `<div class="row other">${thumb(p)}<button class="main" style="padding-left:14px" data-act="edit" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc(st.sleep?st.why:'Pospuesto hasta el '+fmt(st.eff))}${s?' · '+esc(s.name):''}</small></button><div class="side"><button class="mini" data-act="wake" data-id="${esc(p.id)}">Despertar</button></div></div>`}).join(''):'';
  const sOrd=sid=>{const x=S.stores[sid];return x?(x.order||0):1e9};
  awake.sort((a,b)=>{const sa=storeOf(a),sb=storeOf(b);const pa=place(a,sa),pb=place(b,sb);return sOrd(sa)-sOrd(sb)||String(sa).localeCompare(sb)||pa.ci-pb.ci||pa.si-pb.si||String(a.name).localeCompare(b.name)});
  let lastS=null,lastC=null;
  $('#prodBody').innerHTML=dupHtml+awake.map(p=>{
    const st=status(p),s=S.stores[storeOf(p)],pl=place(p,storeOf(p));
    let head='';
    if(storeOf(p)!==lastS){lastS=storeOf(p);lastC={};head+=`<div class="store"><h2><span class="dot" style="background:${esc(s?s.color:'#888')}"></span>${esc(s?s.name:'Sin súper')}</h2></div>`}
    head+=heads(pl,lastC);
    let info;
    if(st.in)info=st.got?'Comprado esta semana':'En la lista';
    else if(st.snoozed)info='Pospuesto hasta el '+fmt(st.eff);
    else if(st.eff){const d=diff(st.eff,t);info='Quedan ~'+d+(d===1?' día':' días')}
    else info=+p.days?'Sin fecha de compra':'Solo cuando lo añadas';
    const loc=pl.shelf?' · '+pl.shelf:'';
    return head+`<div class="row">${thumb(p)}<button class="main" style="padding-left:14px" data-act="edit" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${s?`<span class="dot" style="background:${esc(s.color)}"></span> ${esc(s.name)}`:'Sin súper'}${esc(loc)} · ${esc(info)}</small></button>
      <div class="side"><button class="step" data-act="dminus" data-id="${esc(p.id)}" aria-label="Menos días">−</button><button class="days" data-act="edit" data-id="${esc(p.id)}">${+p.days?esc(p.days)+' d':'—'}</button><button class="step" data-act="dplus" data-id="${esc(p.id)}" aria-label="Más días">+</button></div></div>`;
  }).join('')+sleepHtml;
}

function renderSuper(){
  const ss=storeList();
  if(!ss.length){$('#superBody').innerHTML='<div class="empty">Añade tu primer supermercado.</div>';return}
  const used={};Object.values(S.products).forEach(p=>{Object.keys(S.stores).forEach(sid=>{const r=resolve(p,sid);if(r&&r.cat)used[sid+'|'+r.cat.id]=(used[sid+'|'+r.cat.id]||0)+1})});
  $('#superBody').innerHTML=ss.map((s,i)=>{
    const ai=s.aisles||[],cats=s.cats||[];const n=Object.values(S.products).filter(p=>p.store===s.id).length;
    const orphan=cats.filter(c=>!ai.some(a=>a.id===c.aisle));
    const catChip=c=>`<button class="shelf catchip" data-act="catedit" data-id="${esc(s.id)}" data-cat="${esc(c.id)}">${esc(c.name)}${used[s.id+'|'+c.id]?' · '+used[s.id+'|'+c.id]:''}</button>`;
    return `<div class="scard"><h3><span class="dot" style="background:${esc(s.color)}"></span>${esc(s.name)} <span class="note" style="font:400 14px Inter">${n} productos por defecto</span></h3>
      <div class="tools"><button class="mini" data-act="srename" data-id="${esc(s.id)}">Renombrar</button><button class="mini" data-act="scolor" data-id="${esc(s.id)}">Color</button><button class="mini" data-act="mapedit" data-id="${esc(s.id)}">Mapa</button>${i?`<button class="mini" data-act="sup" data-id="${esc(s.id)}" aria-label="Subir">↑</button>`:''}${i<ss.length-1?`<button class="mini" data-act="sdown" data-id="${esc(s.id)}" aria-label="Bajar">↓</button>`:''}<button class="mini" data-act="sdel" data-id="${esc(s.id)}">Eliminar</button></div>
      <p class="note" style="margin:10px 0 0">Estantes en el orden de tu recorrido. Toca el nombre de un estante para renombrarlo y una categoría para cambiarla de estante.</p>
      ${ai.map((a,k)=>`<div class="catrow"><div class="ch"><span class="anum">${k+1}</span><button class="aname" data-act="aren" data-id="${esc(s.id)}" data-c="${k}" aria-label="Renombrar estante ${esc(a.name)}">${esc(a.name)}</button>
        ${k?`<button class="mini" data-act="aup" data-id="${esc(s.id)}" data-c="${k}" aria-label="Subir estante">↑</button>`:''}${k<ai.length-1?`<button class="mini" data-act="adown" data-id="${esc(s.id)}" data-c="${k}" aria-label="Bajar estante">↓</button>`:''}
        <button class="mini" data-act="adel" data-id="${esc(s.id)}" data-c="${k}" aria-label="Eliminar estante">✕</button></div>
        <div class="shelves">${cats.filter(c=>c.aisle===a.id).map(catChip).join('')}<button class="shelf add" data-act="catadd" data-id="${esc(s.id)}" data-aisle="${esc(a.id)}">+ categoría</button></div></div>`).join('')}
      ${orphan.length?`<div class="catrow"><div class="ch"><b>Sin estante</b></div><div class="shelves">${orphan.map(catChip).join('')}</div></div>`:''}
      <div class="btns"><button class="btn small ghost" data-act="aadd" data-id="${esc(s.id)}">+ Estante</button></div></div>`;
  }).join('');
}

function inviteLink(){const h=S.hogar;return h&&H?location.origin+location.pathname+'?unir='+H+'.'+h.code:''}
function renderCfg(){
  $('#shopday').value=String(S.config.shopDay==null?6:S.config.shopDay);
  const h=S.hogar;
  $('#who').textContent=me?'Has entrado como '+(me.displayName||me.email||'')+'.':'';
  const names=h&&h.names?Object.values(h.names):[];
  $('#members').textContent=names.length>1?'Compartís esta lista: '+names.join(', ')+'.':'De momento solo la usas tú.';
  $('#invlink').value=inviteLink();
  const np=$('#notifstate');if(np){const ok='Notification' in window;const st=ok?Notification.permission:'unsupported';
    np.textContent=st==='granted'?'Avisos activados en este móvil.':st==='denied'?'Has bloqueado los avisos. Actívalos en los ajustes del navegador para esta web.':ok?'Te avisará cuando alguien añada algo a la lista.':'Este navegador no permite avisos.';
    $('#notifbtn').hidden=!(ok&&st==='default')}
}

/* ---------- hojas ---------- */
function openSheet(html,onMount){
  $('#sheetRoot').innerHTML=`<div class="ov" data-act="closeov"><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  const sh=$('#sheetRoot .sheet');onMount&&onMount(sh);
  const f=sh.querySelector('[autofocus]');f&&f.focus();
  return sh;
}
function closeSheet(){$('#sheetRoot').innerHTML=''}
function askText(title,val,ph){return new Promise(res=>{
  const sh=openSheet(`<h2>${esc(title)}</h2><form><div class="field"><input id="at" value="${esc(val||'')}" placeholder="${esc(ph||'')}" autofocus></div><div class="btns"><button class="btn" type="submit">Aceptar</button><button class="btn ghost" type="button" data-x>Cancelar</button></div></form>`);
  sh.querySelector('form').onsubmit=e=>{e.preventDefault();const v=sh.querySelector('#at').value.trim();closeSheet();res(v||null)};
  sh.querySelector('[data-x]').onclick=()=>{closeSheet();res(null)};
})}
function askConfirm(title,msg,yes){return new Promise(res=>{
  const sh=openSheet(`<h2>${esc(title)}</h2><p>${esc(msg)}</p><div class="btns"><button class="btn" style="background:var(--warn)" data-y>${esc(yes||'Eliminar')}</button><button class="btn ghost" data-x>Cancelar</button></div>`);
  sh.querySelector('[data-y]').onclick=()=>{closeSheet();res(true)};sh.querySelector('[data-x]').onclick=()=>{closeSheet();res(false)};
})}
function storeOptions(sel,withNone){return (withNone?'<option value="">Sin súper</option>':'')+storeList().map(s=>`<option value="${esc(s.id)}" ${s.id===sel?'selected':''}>${esc(s.name)}</option>`).join('')}
function locOptions(s,sel){
  let h='<option value="">Sin colocar</option>';const ai=s.aisles||[],cats=s.cats||[];
  ai.forEach((a,k)=>{const cs=cats.filter(c=>c.aisle===a.id);if(cs.length)h+=`<optgroup label="${k+1}. ${esc(a.name)}">`+cs.map(c=>`<option value="${esc(c.id)}" ${c.id===sel?'selected':''}>${esc(c.name)}</option>`).join('')+'</optgroup>'});
  const or=cats.filter(c=>!ai.some(a=>a.id===c.aisle));if(or.length)h+='<optgroup label="Sin estante">'+or.map(c=>`<option value="${esc(c.id)}" ${c.id===sel?'selected':''}>${esc(c.name)}</option>`).join('')+'</optgroup>';
  return h+'<option value="__new">+ Nueva categoría…</option>';
}

function productSheet(p,preset){
  const isNew=!p;
  p=p?clone(p):{id:uid(),name:preset&&preset.name||'',days:7,last:iso(today()),store:(storeList()[0]||{}).id||'',loc:{},note:''};
  const ss=storeList();
  const sh=openSheet(`<h2>${isNew?'Nuevo producto':'Editar producto'}</h2><form>
    <div class="field"><label for="pn">Nombre</label><input id="pn" value="${esc(p.name)}" required ${isNew?'autofocus':''}></div>
    <div class="field"><span class="lbl">¿Cuánto te dura?</span><div class="daysbox"><button type="button" class="step" data-d="-1" aria-label="Menos">−</button><input id="pd" type="number" inputmode="numeric" min="0" value="${esc(p.days||0)}" aria-label="Días"><button type="button" class="step" data-d="1" aria-label="Más">+</button><span>días</span></div>
      <div class="chips">${[3,7,14,21,30,60,90].map(d=>`<button type="button" class="chip" data-pre="${d}">${d<30?d+' días':d===30?'1 mes':(d/30)+' meses'}</button>`).join('')}<button type="button" class="chip" data-pre="0">Solo a mano</button></div></div>
    <div class="field"><span class="lbl">Temporada</span><p class="note" style="margin:0 0 4px">Marca los meses en que lo compras. Sin marcar = todo el año.</p><div class="months">${'EFMAMJJASOND'.split('').map((l,i)=>`<button type="button" class="chip mon" data-m="${i+1}" aria-pressed="${(p.season||[]).includes(i+1)}" aria-label="${MN[i]}">${l}</button>`).join('')}</div></div>
    <div class="field"><label for="ps">Súper donde lo compras</label><select id="ps">${storeOptions(p.store,true)}</select></div>
    ${ss.map(s=>{const r=resolve(p,s.id)||{};return `<div class="field locf" data-locf="${esc(s.id)}"><label for="pl-${esc(s.id)}">Categoría en ${esc(s.name)}</label><select id="pl-${esc(s.id)}" data-loc="${esc(s.id)}">${locOptions(s,r.cat&&r.cat.id)}</select>
      <div class="newcat" hidden><input data-ncn placeholder="Nombre de la categoría nueva" aria-label="Nombre de la categoría nueva"><select data-nca aria-label="Estante de la categoría nueva">${aisleOptions(s,((s.aisles||[])[0]||{}).id,true)}</select><input data-nan placeholder="Nombre del estante nuevo" aria-label="Nombre del estante nuevo" hidden></div>
      <div class="ovrow"><span class="note" data-ovt></span><select data-ov="${esc(s.id)}" aria-label="Estante en ${esc(s.name)}"><option value="">El de la categoría</option>${aisleOptions(s,r.ov&&r.aisle?r.aisle.id:'',false)}</select></div></div>`}).join('')}
    <div class="field"><label for="pb">Última vez que lo compraste</label><input id="pb" type="date" value="${esc(p.last||'')}"></div>
    <div class="field"><span class="lbl">Foto (opcional)</span><div class="photo"><img id="pimg" alt="" ${okImg(p.img)?`src="${p.img}"`:'hidden'}><label class="btn small ghost" style="display:inline-flex;align-items:center">${okImg(p.img)?'Cambiar foto':'Hacer foto o elegir'}<input type="file" id="pfile" accept="image/*" hidden></label><button type="button" class="btn small ghost" id="pdel" ${okImg(p.img)?'':'hidden'}>Quitar</button></div></div>
    <div class="field"><label for="po">Nota (marca, cantidad…)</label><input id="po" value="${esc(p.note||'')}"></div>
    ${isNew?`<label class="check"><input type="checkbox" id="pw" ${preset&&preset.want?'checked':''}> Ponerlo en la lista de esta semana</label>`:''}
    <div class="btns"><button class="btn" type="submit">Guardar</button><button class="btn ghost" type="button" data-x>Cancelar</button>${isNew?'':'<button class="btn danger" type="button" data-del>Eliminar</button>'}</div></form>`);
  const pd=sh.querySelector('#pd');
  sh.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{pd.value=stepDays(pd.value,+b.dataset.d)});
  sh.querySelectorAll('[data-pre]').forEach(b=>b.onclick=()=>{pd.value=b.dataset.pre});
  const showLoc=()=>{const v=sh.querySelector('#ps').value;sh.querySelectorAll('[data-locf]').forEach(f=>{f.style.order='';f.querySelector('label').textContent='Categoría en '+(S.stores[f.dataset.locf]||{}).name+(f.dataset.locf===v?' (habitual)':'')})};
  sh.querySelector('#ps').onchange=showLoc;showLoc();
  sh.querySelectorAll('.locf').forEach(f=>{const st=S.stores[f.dataset.locf],sel=f.querySelector('[data-loc]'),nc=f.querySelector('.newcat'),nca=f.querySelector('[data-nca]'),nan=f.querySelector('[data-nan]'),ovt=f.querySelector('[data-ovt]');
    const upd3=()=>{nc.hidden=sel.value!=='__new';const c=(st.cats||[]).find(x=>x.id===sel.value);const a=c&&(st.aisles||[]).find(x=>x.id===c.aisle);ovt.textContent=a?'Estante: '+a.name+' · cambiar:':sel.value==='__new'?'':'Estante:'};
    sel.onchange=()=>{upd3();if(!nc.hidden)f.querySelector('[data-ncn]').focus()};nca.onchange=()=>{nan.hidden=nca.value!=='__new'};upd3()});
  let img=okImg(p.img)?p.img:null;
  sh.querySelector('#pfile').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{img=await shrink(f);const im=sh.querySelector('#pimg');im.src=img;im.hidden=false;sh.querySelector('#pdel').hidden=false}catch(err){toast('No se pudo leer la imagen')}};
  sh.querySelector('#pdel').onclick=()=>{img=null;sh.querySelector('#pimg').hidden=true;sh.querySelector('#pdel').hidden=true};
  sh.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true')));
  sh.querySelector('[data-x]').onclick=closeSheet;
  const del=sh.querySelector('[data-del]');
  if(del)del.onclick=async()=>{if(await askConfirm('Eliminar «'+p.name+'»','Se quitará del inventario y de la lista.'))remove('products',p.id)};
  sh.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    const name=sh.querySelector('#pn').value.trim().replace(/\s+/g,' ');if(!name)return;
    const dup=dupOf(name,p.id);
    if(dup){
      const wantIt=isNew&&sh.querySelector('#pw')&&sh.querySelector('#pw').checked;
      const ds=S.stores[storeOf(dup)];
      const d2=openSheet(`<h2>Ya tienes «${esc(dup.name)}»</h2><p class="note">${ds?'En '+esc(ds.name)+'. ':''}No se puede crear otro producto con el mismo nombre para que no se dupliquen.</p>
        <div class="btns">${isNew&&!status(dup).in?'<button class="btn" data-dw>Añadir el que ya tengo a la lista</button>':''}<button class="btn ghost" data-de>Abrir el que ya tengo</button><button class="btn ghost" data-dx>Volver</button></div>`);
      const dw=d2.querySelector('[data-dw]');if(dw)dw.onclick=()=>{closeSheet();upd(dup,wantCh());toast(dup.name+' añadido a la lista')};
      d2.querySelector('[data-de]').onclick=()=>productSheet(S.products[dup.id]);
      d2.querySelector('[data-dx]').onclick=()=>productSheet(isNew?null:S.products[p.id],isNew?{name,want:wantIt}:undefined);
      return;
    }
    p.name=name;p.days=Math.max(0,parseInt(pd.value,10)||0);p.store=sh.querySelector('#ps').value;
    p.last=sh.querySelector('#pb').value||null;p.note=sh.querySelector('#po').value.trim();
    p.img=img;
    p.season=[...sh.querySelectorAll('[data-m][aria-pressed=true]')].map(b=>+b.dataset.m);
    p.loc={};p.aisle={};const stCh={};
    for(const f of sh.querySelectorAll('.locf')){const sid=f.dataset.locf,st=S.stores[sid],v=f.querySelector('[data-loc]').value;
      let cid=v;
      if(v==='__new'){const cn=f.querySelector('[data-ncn]').value.trim();if(!cn){f.querySelector('[data-ncn]').focus();return}
        const ex=(st.cats||[]).find(x=>key(x.name)===key(cn));
        if(ex)cid=ex.id;else{const nav=f.querySelector('[data-nca]').value,nan=f.querySelector('[data-nan]').value.trim();if(nav==='__new'&&!nan){f.querySelector('[data-nan]').focus();return}
          const na=newAisleFrom(st,nav,nan);cid='c'+uid();stCh[sid]={cats:clone(st.cats||[]).concat([{id:cid,name:cn,aisle:na.id}])};if(na.aisles)stCh[sid].aisles=na.aisles}}
      if(cid)p.loc[sid]=cid;
      const ov=f.querySelector('[data-ov]').value;if(ov&&cid){const c=(st.cats||[]).find(x=>x.id===cid);if(!c||c.aisle!==ov)p.aisle[sid]=ov}}
    Object.entries(stCh).forEach(([sid,ch])=>updStore(S.stores[sid],ch));
    if(isNew){p.want=!!(sh.querySelector('#pw')&&sh.querySelector('#pw').checked);if(p.want)Object.assign(p,wantCh());p.created=iso(today())}
    else if(S.products[p.id]&&S.products[p.id].last!==p.last)p.snooze=null;
    closeSheet();save('products',p.id,p);toast(isNew?'Producto creado':'Guardado');
  };
}

function itemSheet(p){
  const st=status(p),shop=shopDate(),sug=suggestWeeks(p);
  const opts=[1,2,3,4];
  const sh=openSheet(`<h2>${esc(p.name)}</h2><p class="note">${esc(st.why||'')}${p.note?' · '+esc(p.note):''}</p>
    <div class="field"><span class="lbl">¿No lo necesitas? Posponer</span>
      <div class="chips">${opts.map(w=>`<button class="chip ${w===sug?'sug':''}" data-w="${w}">${w===4?'1 mes':w+(w===1?' semana':' semanas')}${w===sug?' · sugerido':''}</button>`).join('')}<button class="chip" data-w="0">Hasta…</button></div>
      <div class="field" id="untilf" hidden><label for="until">Hasta el día</label><input type="date" id="until" min="${iso(add(today(),1))}" value="${iso(add(shop,56))}"></div>
      <p class="note" id="snt"></p>
      ${+p.days?`<label class="check"><input type="checkbox" id="lng"> <span id="lngt"></span></label>`:''}
      <div class="btns"><button class="btn" data-snooze>Posponer</button></div></div>
    <div class="field"><label for="is">Lo compro en</label><select id="is">${storeOptions(p.store,true)}</select></div>
    ${(()=>{const sid=storeOf(p),st=S.stores[sid];if(!st||!(st.aisles||[]).length)return'';const r=resolve(p,sid)||{};
      return `<div class="field"><label for="ia">Está en el estante</label><select id="ia">${r.aisle?'':'<option value="">Sin estante</option>'}${aisleOptions(st,r.aisle&&r.aisle.id,false)}</select><p class="note" style="margin:4px 0 0">${r.cat?'Categoría: '+esc(r.cat.name)+'. Si lo han cambiado de sitio, elige el estante nuevo: la categoría no cambia.':'Sin categoría en este súper.'}</p></div>`})()}
    <div class="btns">${p.want?'<button class="btn ghost" data-unwant>Quitar de la lista</button>':''}${S.stores[storeOf(p)]&&blockFor(p,storeOf(p))?'<button class="btn ghost" data-map>Ver en el mapa</button>':''}<button class="btn ghost" data-edit>Editar producto</button><button class="btn ghost" data-x>Cerrar</button></div>`);
  let w=sug;
  const due=dueOf(p);
  const target=()=>{if(w)return add(shop,7*w);const v=sh.querySelector('#until').value;return v?parse(v):add(shop,7)};
  const upd2=()=>{
    sh.querySelectorAll('[data-w]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.w===w)));
    sh.querySelector('#untilf').hidden=w!==0;
    const tgt=target();
    const sd=S.config.shopDay==null?6:+S.config.shopDay;const ld=add(tgt,-((tgt.getDay()-sd+7)%7));sh.querySelector('#snt').textContent='Volverá a salir en la lista de la compra del '+fmt(ld)+'.';
    const l=sh.querySelector('#lngt');
    if(l){const nd=due?Math.max(+p.days,+p.days+diff(tgt,due)):+p.days+7*w;l.textContent='Me dura más de lo que pensaba: subir la duración de '+p.days+' a '+nd+' días';l.dataset.nd=nd}
  };
  sh.querySelectorAll('[data-w]').forEach(b=>b.onclick=()=>{w=+b.dataset.w;upd2()});upd2();
  sh.querySelector('#until').onchange=upd2;
  sh.querySelector('[data-snooze]').onclick=()=>{
    const tg=target();const ch={snooze:iso(tg),want:false};
    const l=sh.querySelector('#lng');if(l&&l.checked)ch.days=+sh.querySelector('#lngt').dataset.nd;
    closeSheet();upd(p,ch);toast('Pospuesto hasta el '+fmt(tg));
  };
  const ia=sh.querySelector('#ia');if(ia)ia.onchange=e=>{const sid=storeOf(p),st=S.stores[sid],cur=S.products[p.id],r=resolve(cur,sid)||{};const v=e.target.value;
    const a=Object.assign({},cur.aisle||{});if(!v||(r.cat&&r.cat.aisle===v))delete a[sid];else a[sid]=v;
    upd(cur,{aisle:a});const an=(st.aisles||[]).find(x=>x.id===v);toast(an?cur.name+' ahora está en '+an.name:'Guardado')};
  sh.querySelector('#is').onchange=e=>{upd(p,{store:e.target.value});const s=S.stores[e.target.value];toast(s?'Desde ahora lo comprarás en '+s.name:'Sin súper asignado')};
  const uw=sh.querySelector('[data-unwant]');if(uw)uw.onclick=()=>{closeSheet();upd(p,{want:false})};
  sh.querySelector('[data-edit]').onclick=()=>productSheet(S.products[p.id]);
  const mb=sh.querySelector('[data-map]');if(mb)mb.onclick=()=>mapSheet(storeOf(p),{find:p.id});
  sh.querySelector('[data-x]').onclick=closeSheet;
}

function shrink(file){return new Promise((res,rej)=>{
  const url=URL.createObjectURL(file);const im=new Image();
  im.onload=()=>{const N=256,c=document.createElement('canvas');c.width=c.height=N;const x=c.getContext('2d');
    const m=Math.min(im.naturalWidth,im.naturalHeight);x.fillStyle='#fff';x.fillRect(0,0,N,N);
    x.drawImage(im,(im.naturalWidth-m)/2,(im.naturalHeight-m)/2,m,m,0,0,N,N);URL.revokeObjectURL(url);res(c.toDataURL('image/jpeg',0.72))};
  im.onerror=()=>{URL.revokeObjectURL(url);rej()};im.src=url})}
function photoSheet(p){
  const sh=openSheet(`<h2>${esc(p.name)}</h2><img class="big" src="${p.img}" alt="Foto de ${esc(p.name)}">${p.note?`<p class="note">${esc(p.note)}</p>`:''}<div class="btns"><button class="btn ghost" data-x>Cerrar</button></div>`);
  sh.querySelector('[data-x]').onclick=closeSheet;
}
/* ---------- minimapa ---------- */
function zones(s){return (s.aisles||[]).map(a=>({id:a.id,name:a.name,isCat:true}))}
function branches(s){if(Array.isArray(s.maps)&&s.maps.length)return s.maps;const m=s.map||{};return[{id:'m1',name:'Principal',cols:m.cols||8,rows:m.rows||10,blocks:m.blocks||{}}]}
function branchOf(s){const bs=branches(s);return bs.find(b=>b.id===s.activeMap)||bs[0]}
function mapOf(s){const m=branchOf(s);return{id:m.id,name:m.name,cols:m.cols||8,rows:m.rows||10,blocks:m.blocks||{}}}
function saveBranch(s,m){const bs=clone(branches(s));const i=bs.findIndex(b=>b.id===m.id);if(i<0)bs.push(m);else bs[i]=m;updStore(s,{maps:bs,activeMap:m.id,map:null})}
function blockFor(p,sid){
  const s=S.stores[sid];if(!s)return null;const r=resolve(p,sid);if(!r||!r.aisle)return null;
  return mapOf(s).blocks[r.aisle.id]?r.aisle.id:null;
}
function mapSheet(sid,o){
  o=o||{};const s0=S.stores[sid];if(!s0)return;
  let edit=!!o.edit,sel=null,hl=o.find?blockFor(S.products[o.find],sid):null,pick=edit?null:hl,corner=null,draft=null,q='';
  const sh=openSheet(`<div class="maphead"><h2></h2><button class="mini" data-x aria-label="Cerrar">✕</button></div><div id="brs"></div><div id="mapctl"></div><div class="mapwrap"><div class="map" id="map"></div></div><div id="mapinfo"></div>`);
  sh.classList.add('wide');
  const save2=m=>{draft=m;saveBranch(S.stores[sid],m)};
  const draw=()=>{
    const s=S.stores[sid];if(!s){closeSheet();return}
    const m=draft||mapOf(s),zs=zones(s),zn=id=>id==='_door'?{name:'Entrada'}:zs.find(z=>z.id===id);
    sh.querySelector('h2').textContent=(edit?'Dibujar mapa · ':'Mapa · ')+s.name;
    const bs=branches(s);
    let bh=`<div class="branches">${bs.map(b=>`<button class="chip" data-br="${esc(b.id)}" aria-pressed="${b.id===m.id}">${esc(b.name)}</button>`).join('')}<button class="chip" data-bradd>+ Otra tienda</button></div>`;
    if(edit)bh+=`<div class="btns" style="margin-top:4px"><button class="mini" data-brren>Renombrar «${esc(m.name)}»</button>${bs.length>1?'<button class="mini" data-brdel>Eliminar esta tienda</button>':''}</div>`;
    sh.querySelector('#brs').innerHTML=bh;
    // items from this week's list in this store
    const items=Object.values(S.products).filter(p=>storeOf(p)===sid&&status(p).in);
    const cnt={};items.forEach(p=>{const b=blockFor(p,sid);if(b&&!status(p).got)cnt[b]=(cnt[b]||0)+1});
    const found=q?Object.values(S.products).filter(p=>norm(p.name).includes(norm(q))&&blockFor(p,sid)).map(p=>blockFor(p,sid)):[];
    let ctl='';
    if(edit){
      const opts=zs.filter(z=>!m.blocks[z.id]||z.id===sel);
      ctl=`<p class="note">1. Elige la zona. 2. Toca la esquina de arriba a la izquierda y luego la de abajo a la derecha. Toca una zona ya dibujada para editarla.</p>
       <div class="field"><select id="zsel" aria-label="Zona a colocar"><option value="">Elige qué colocar…</option>${!m.blocks._door||sel==='_door'?`<option value="_door" ${sel==='_door'?'selected':''}>Entrada</option>`:''}${opts.map(z=>`<option value="${esc(z.id)}" ${z.id===sel?'selected':''}>${esc(z.isCat?z.name:z.cat+' › '+z.name)}</option>`).join('')}</select></div>
       <p class="note" id="mstep">${sel?(corner?'Ahora toca la esquina de abajo a la derecha.':'Toca la esquina de arriba a la izquierda.'):''}</p>
       <div class="btns" style="margin-top:0">${sel&&m.blocks[sel]?'<button class="btn small danger" data-mdel>Quitar del mapa</button>':''}<span class="note" style="align-self:center">Tamaño</span><button class="mini" data-gs="c-">− ancho</button><button class="mini" data-gs="c+">+ ancho</button><button class="mini" data-gs="r-">− largo</button><button class="mini" data-gs="r+">+ largo</button><button class="btn small" data-done>Listo</button></div>`;
    }else{
      ctl=`<div class="search"><input id="mq" type="search" placeholder="¿Dónde está…?" value="${esc(q)}" autocomplete="off" aria-label="Buscar producto en el mapa"></div>`;
    }
    const c=sh.querySelector('#mapctl');
    if(edit||!c.querySelector('#mq'))c.innerHTML=ctl;
    const map=sh.querySelector('#map');
    map.style.gridTemplateColumns=`repeat(${m.cols},minmax(0,1fr))`;map.style.gridTemplateRows=`repeat(${m.rows},minmax(28px,1fr))`;
    map.style.aspectRatio=m.cols+'/'+(m.rows*1.1);
    let g='';
    if(edit)for(let y=1;y<=m.rows;y++)for(let x=1;x<=m.cols;x++)g+=`<button class="cell ${corner&&corner.x===x&&corner.y===y?'on':''}" data-cx="${x}" data-cy="${y}" style="grid-column:${x};grid-row:${y}" aria-label="Casilla ${x},${y}"></button>`;
    Object.entries(m.blocks).forEach(([id,b])=>{
      const z=zn(id);if(!z)return;
      const n=cnt[id]||0,isF=found.includes(id),isH=id===hl||id===pick;
      g+=`<button class="blk ${id==='_door'?'door':''} ${n?'has':''} ${isF||isH?'hl':''} ${edit&&id===sel?'sel':''}" data-blk="${esc(id)}" style="grid-column:${b.x}/span ${b.w};grid-row:${b.y}/span ${b.h}"><span>${esc(z.name)}</span>${n&&!edit?`<b>${n}</b>`:''}</button>`;
    });
    map.innerHTML=g;
    // info
    let inf='';
    if(!edit){
      const placed=Object.keys(m.blocks).length;
      if(!placed)inf=`<div class="empty">Este súper aún no tiene mapa.<div class="btns" style="justify-content:center"><button class="btn" data-medit>Dibujar el mapa</button></div></div>`;
      else{
        if(pick&&pick!=='_door'){
          const z=zn(pick);
          const here=Object.values(S.products).filter(p=>storeOf(p)===sid&&status(p).in&&blockFor(p,sid)===pick);
          inf+=`<h3 class="mh">${esc(z?z.name:'')}${z&&!z.isCat?` <span class="note">${esc(z.cat)}</span>`:''}</h3>`;
          inf+=here.length?here.map(p=>rowHtml(p,status(p),sid)).join(''):'<p class="note">Nada de tu lista en esta zona.</p>';
        }else if(q){
          const ps=Object.values(S.products).filter(p=>norm(p.name).includes(norm(q)));
          inf+=ps.length?ps.slice(0,8).map(p=>{const b=blockFor(p,sid);const z=b&&zn(b);return `<p class="note">${esc(p.name)}: ${z?'<b>'+esc(z.name)+'</b>':'sin colocar en el mapa de este súper'}</p>`}).join(''):'<p class="note">No hay ningún producto así.</p>';
        }else inf+=`<p class="note">Las zonas en naranja tienen productos de tu lista, con el número de cosas que te faltan por coger. Toca una zona para ver qué hay.</p>`;
        const lost=items.filter(p=>!blockFor(p,sid)&&!status(p).got).length;
        if(lost)inf+=`<p class="note">${lost} producto${lost>1?'s':''} de la lista sin zona en el mapa. Asígnales categoría o estante en su ficha.</p>`;
        inf+=`<div class="btns"><button class="btn small ghost" data-medit>Editar mapa</button></div>`;
      }
    }
    sh.querySelector('#mapinfo').innerHTML=inf;
    // bind
    sh.querySelectorAll('[data-br]').forEach(b=>b.onclick=()=>{if(b.dataset.br===m.id)return;draft=null;sel=null;corner=null;pick=null;const st=S.stores[sid];if(Array.isArray(st.maps)&&st.maps.length)updStore(st,{activeMap:b.dataset.br});else saveBranch(st,mapOf(st));setTimeout(()=>{hl=o.find?blockFor(S.products[o.find],sid):null;draw()},0);toast('Usando el mapa de '+b.textContent)});
    const ba=sh.querySelector('[data-bradd]');if(ba)ba.onclick=async()=>{const n=await askText('Nueva tienda de '+s.name,'','Ej. Mercadona del centro');if(!n){mapSheet(sid,{edit});return}const st=S.stores[sid];const bs2=clone(branches(st));const nb={id:'m'+uid(),name:n,cols:8,rows:10,blocks:{}};bs2.push(nb);updStore(st,{maps:bs2,activeMap:nb.id,map:null});mapSheet(sid,{edit:true})};
    const br=sh.querySelector('[data-brren]');if(br)br.onclick=async()=>{const n=await askText('Nombre de esta tienda',m.name);const st=S.stores[sid];if(n)saveBranch(st,Object.assign(mapOf(st),{name:n}));mapSheet(sid,{edit:true})};
    const bd=sh.querySelector('[data-brdel]');if(bd)bd.onclick=async()=>{const ok=await askConfirm('Eliminar «'+m.name+'»','Se borrará el mapa de esta tienda. Las categorías y los productos no cambian.');const st=S.stores[sid];if(ok){const bs2=branches(st).filter(b=>b.id!==m.id);updStore(st,{maps:bs2,activeMap:bs2[0].id,map:null})}mapSheet(sid,{edit:true})};
    const zs2=sh.querySelector('#zsel');if(zs2)zs2.onchange=e=>{sel=e.target.value||null;corner=null;draw()};
    sh.querySelectorAll('[data-gs]').forEach(b=>b.onclick=()=>{const mm=clone(m);const k=b.dataset.gs;
      if(k==='c+')mm.cols=Math.min(16,mm.cols+1);if(k==='c-')mm.cols=Math.max(3,mm.cols-1);if(k==='r+')mm.rows=Math.min(24,mm.rows+1);if(k==='r-')mm.rows=Math.max(3,mm.rows-1);
      Object.values(mm.blocks).forEach(x=>{x.w=Math.max(1,Math.min(x.w,mm.cols-x.x+1));x.h=Math.max(1,Math.min(x.h,mm.rows-x.y+1));if(x.x>mm.cols)x.x=mm.cols;if(x.y>mm.rows)x.y=mm.rows});
      save2(mm);draw()});
    const md=sh.querySelector('[data-mdel]');if(md)md.onclick=()=>{const mm=clone(m);delete mm.blocks[sel];sel=null;save2(mm);draw()};
    const dn=sh.querySelector('[data-done]');if(dn)dn.onclick=()=>{edit=false;sel=null;corner=null;draw()};
    sh.querySelectorAll('[data-medit]').forEach(b=>b.onclick=()=>{edit=true;pick=null;draw()});
    const mq=sh.querySelector('#mq');if(mq)mq.oninput=e=>{q=e.target.value;pick=null;hl=null;draw()};
  };
  sh.addEventListener('click',e=>{
    const cell=e.target.closest('[data-cx]'),blk=e.target.closest('[data-blk]');
    if(edit&&blk&&!sel){sel=blk.dataset.blk;corner=null;draw();return}
    if(edit&&(cell||blk)&&sel){
      const r=(cell||blk).getBoundingClientRect(),map=sh.querySelector('#map').getBoundingClientRect(),m=draft||mapOf(S.stores[sid]);
      const x=cell?+cell.dataset.cx:Math.min(m.cols,Math.floor((e.clientX-map.left)/map.width*m.cols)+1),y=cell?+cell.dataset.cy:Math.min(m.rows,Math.floor((e.clientY-map.top)/map.height*m.rows)+1);
      if(!corner){corner={x,y};draw();return}
      const mm=clone(m);mm.blocks[sel]={x:Math.min(x,corner.x),y:Math.min(y,corner.y),w:Math.abs(x-corner.x)+1,h:Math.abs(y-corner.y)+1};
      corner=null;sel=null;save2(mm);draw();return;
    }
    if(!edit&&blk){pick=blk.dataset.blk===pick?null:blk.dataset.blk;hl=null;draw();return}
    const t=e.target.closest('[data-act=tick]');if(t){setTimeout(draw,0)}
  });
  sh.querySelector('[data-x]').onclick=closeSheet;
  draw();
  if(o.find){const b=sh.querySelector('.blk.hl');b&&b.scrollIntoView({block:'center'})}
}
function aisleOptions(s,sel,withNew){return (s.aisles||[]).map((a,k)=>`<option value="${esc(a.id)}" ${a.id===sel?'selected':''}>${k+1}. ${esc(a.name)}</option>`).join('')+(withNew?'<option value="__new">+ Nuevo estante…</option>':'')}
function newAisleFrom(s,val,name){if(val!=='__new')return{aisles:null,id:val};const id='a'+uid();return{aisles:clone(s.aisles||[]).concat([{id,name}]),id}}
function catSheet(s,catId,aisleId){
  const isNew=!catId;const c=isNew?{id:'c'+uid(),name:'',aisle:aisleId||((s.aisles||[])[0]||{}).id}:clone((s.cats||[]).find(x=>x.id===catId));
  if(!c)return;
  const sh=openSheet(`<h2>${isNew?'Nueva categoría':'Categoría'}</h2><form><div class="field"><label for="cn">Nombre</label><input id="cn" value="${esc(c.name)}" placeholder="Ej. Lácteos" ${isNew?'autofocus':''}></div>
    <div class="field"><label for="ca">Está en el estante</label><select id="ca">${aisleOptions(s,c.aisle,true)}</select><input id="can" placeholder="Nombre del estante nuevo" hidden style="margin-top:8px"></div>
    ${isNew?'':`<div class="btns"><button type="button" class="btn small ghost" data-mv="-1">← Antes</button><button type="button" class="btn small ghost" data-mv="1">Después →</button><span class="note" style="align-self:center">orden dentro del estante</span></div>`}
    <div class="btns"><button class="btn" type="submit">Guardar</button><button class="btn ghost" type="button" data-x>Cancelar</button>${isNew?'':'<button class="btn danger" type="button" data-del>Eliminar</button>'}</div></form>`);
  const ca=sh.querySelector('#ca'),can=sh.querySelector('#can');
  ca.onchange=()=>{can.hidden=ca.value!=='__new';if(!can.hidden)can.focus()};
  sh.querySelectorAll('[data-mv]').forEach(b=>b.onclick=()=>{const st=S.stores[s.id];const cats=clone(st.cats);const same=cats.filter(x=>x.aisle===c.aisle);const k=same.findIndex(x=>x.id===c.id),j=k+ +b.dataset.mv;if(j<0||j>=same.length)return;
    const i1=cats.findIndex(x=>x.id===same[k].id),i2=cats.findIndex(x=>x.id===same[j].id);[cats[i1],cats[i2]]=[cats[i2],cats[i1]];updStore(st,{cats});toast('Orden cambiado')});
  const del=sh.querySelector('[data-del]');if(del)del.onclick=async()=>{if(await askConfirm('Eliminar «'+c.name+'»','Los productos de esta categoría quedarán sin colocar en '+s.name+'.')){const st=S.stores[s.id];updStore(st,{cats:st.cats.filter(x=>x.id!==c.id)})}};
  sh.querySelector('[data-x]').onclick=closeSheet;
  sh.querySelector('form').onsubmit=e=>{e.preventDefault();const n=sh.querySelector('#cn').value.trim();if(!n)return;
    const st=S.stores[s.id];if((st.cats||[]).some(x=>x.id!==c.id&&key(x.name)===key(n))){toast('Ya hay una categoría «'+n+'» en '+st.name);return}
    if(ca.value==='__new'&&!can.value.trim()){can.focus();return}
    const na=newAisleFrom(st,ca.value,can.value.trim());const cats=clone(st.cats||[]);const i=cats.findIndex(x=>x.id===c.id);
    const nc={id:c.id,name:n,aisle:na.id};if(i<0)cats.push(nc);else cats[i]=nc;
    const ch={cats};if(na.aisles)ch.aisles=na.aisles;closeSheet();updStore(st,ch);toast('Guardado')};
}

function colorSheet(s){
  const sh=openSheet(`<h2>Color de ${esc(s.name)}</h2><div class="chips">${COLORS.map(c=>`<button class="chip" data-c="${c}" aria-label="Color ${c}" aria-pressed="${c===s.color}"><span class="dot" style="background:${c};width:22px;height:22px"></span></button>`).join('')}</div><div class="btns"><button class="btn ghost" data-x>Cerrar</button></div>`);
  sh.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{closeSheet();updStore(s,{color:b.dataset.c})});
  sh.querySelector('[data-x]').onclick=closeSheet;
}

/* ---------- acciones ---------- */
let toastT;
function toast(m){let t=$('.toast');if(!t){t=document.createElement('div');t.className='toast';t.setAttribute('role','status');document.body.appendChild(t)}t.textContent=m;clearTimeout(toastT);toastT=setTimeout(()=>t.remove(),2600)}

function tick(p){
  const shopI=iso(shopDate());
  if(p.gotFor===shopI){upd(p,{gotFor:null,last:p.prevLast===undefined?p.last:p.prevLast,want:!!p.prevWant,snooze:p.prevSnooze||null});return}
  upd(p,{gotFor:shopI,prevLast:p.last||null,prevWant:!!p.want,prevSnooze:p.snooze||null,last:iso(today()),want:false,snooze:null});
}

async function act(el){
  const a=el.dataset.act,id=el.dataset.id,p=S.products[id],s=S.stores[id];
  const ci=+el.dataset.c,si=+el.dataset.s;
  switch(a){
    case 'close':updateDoc(doc(fs,'hogares',H),{closedFor:iso(shopDate())}).catch(fail);S.hogar=Object.assign({},S.hogar,{closedFor:iso(shopDate())});render();window.scrollTo(0,0);toast('Lista finalizada');break;
    case 'reopen':updateDoc(doc(fs,'hogares',H),{closedFor:null}).catch(fail);S.hogar=Object.assign({},S.hogar,{closedFor:null});render();break;
    case 'filter':S.filter=id;renderChips();renderList();break;
    case 'tick':p&&tick(p);break;
    case 'item':p&&itemSheet(p);break;
    case 'edit':p&&productSheet(p);break;
    case 'photo':if(p&&okImg(p.img))photoSheet(p);break;
    case 'addopen':S.addOpen=true;renderList();$('#addq').focus();break;
    case 'bannerx':S.newBanner=null;renderList();break;
    case 'notif':if('Notification' in window){Notification.requestPermission().then(()=>renderCfg())}break;
    case 'map':mapSheet(id);break;
    case 'mapedit':mapSheet(id,{edit:true});break;
    case 'wake':if(p){const st=status(p);if(st.sleep){upd(p,Object.assign(wantCh(),{snooze:null}));toast(p.name+' añadido a la lista')}else{upd(p,{snooze:null});toast(p.name+' despierto')}}break;
    case 'want':p&&upd(p,wantCh());toast('Añadido a la lista');break;
    case 'newprod':productSheet(null,{name:el.dataset.name||''});break;
    case 'dminus':case 'dplus':p&&upd(p,{days:stepDays(p.days,a==='dplus'?1:-1)});break;
    case 'newstore':{const n=await askText('Nuevo supermercado','','Ej. Mercadona');if(n){const ss=storeList();const nid=uid();save('stores',nid,{id:nid,name:n,color:COLORS[ss.length%COLORS.length],order:ss.length?Math.max(...ss.map(x=>x.order||0))+1:0,cats:[]})}break}
    case 'srename':{const n=await askText('Renombrar súper',s.name);if(n)updStore(s,{name:n});break}
    case 'scolor':colorSheet(s);break;
    case 'sup':case 'sdown':{const ss=storeList();const i=ss.findIndex(x=>x.id===id);const j=a==='sup'?i-1:i+1;if(ss[j]){ss.splice(j,0,ss.splice(i,1)[0]);ss.forEach((x,k)=>{if((x.order||0)!==k)updStore(x,{order:k})})}break}
    case 'sdel':{if(await askConfirm('Eliminar '+s.name,'Sus productos se quedarán sin súper asignado, pero no se borran.'))remove('stores',id);break}
    case 'aadd':{const n=await askText('Nuevo estante en '+s.name,'','Ej. Pasillo 1, Nevera, Cajas');if(n){updStore(s,{aisles:clone(s.aisles||[]).concat([{id:'a'+uid(),name:n}])})}break}
    case 'aren':{const ai=clone(s.aisles);const n=await askText('Renombrar estante',ai[ci].name);if(n){ai[ci].name=n;updStore(S.stores[s.id],{aisles:ai})}break}
    case 'aup':case 'adown':{const ai=clone(s.aisles);const j=a==='aup'?ci-1:ci+1;if(ai[j]){ai.splice(j,0,ai.splice(ci,1)[0]);updStore(s,{aisles:ai})}break}
    case 'adel':{const ai=clone(s.aisles);const x=ai[ci];const nc=(s.cats||[]).filter(c=>c.aisle===x.id).length;if(await askConfirm('Eliminar estante «'+x.name+'»',nc?'Sus '+nc+' categorías quedarán «Sin estante» hasta que las pongas en otro. No se borra ningún producto.':'No tiene categorías.')){ai.splice(ci,1);updStore(S.stores[s.id],{aisles:ai})}break}
    case 'catadd':catSheet(s,null,el.dataset.aisle);break;
    case 'catedit':catSheet(s,el.dataset.cat);break;
    case 'download':download();break;
    case 'copyjson':try{await navigator.clipboard.writeText(backupJson());toast('Copia copiada al portapapeles')}catch(e){toast('No se pudo copiar')}break;
  }
}

document.addEventListener('click',e=>{
  if(e.target.classList&&e.target.classList.contains('ov')){closeSheet();return}
  const tab=e.target.closest('[data-tab]');
  if(tab){S.view=tab.dataset.tab;document.querySelectorAll('[data-tab]').forEach(b=>b.toggleAttribute('aria-current',b===tab));tab.setAttribute('aria-current','page');document.querySelectorAll('.view').forEach(v=>v.classList.toggle('on',v.id==='v-'+S.view));window.scrollTo(0,0);return}
  const el=e.target.closest('[data-act]');
  if(el&&el.dataset.act!=='closeov')act(el);
  if(!e.target.closest('.search'))$('#adddrop').hidden=true;
});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheet()});

/* añadir a la lista */
const addq=$('#addq'),drop=$('#adddrop');
function renderDrop(){
  const raw=addq.value.trim(),q=norm(raw);
  if(!q){drop.hidden=true;return}
  const m=Object.values(S.products).filter(p=>norm(p.name).includes(q)).slice(0,6);
  drop.innerHTML=m.map(p=>{const st=status(p);const s=S.stores[storeOf(p)];return `<button data-add="${esc(p.id)}"><span>${esc(p.name)}</span><small>${st.in?'ya en la lista':(s?esc(s.name):'')}</small></button>`}).join('')+(dupOf(raw)?'':`<button data-create="1"><span>Crear «${esc(raw)}»</span></button>`);
  drop.hidden=false;
}
addq.addEventListener('input',renderDrop);addq.addEventListener('focus',renderDrop);
drop.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.add){const p=S.products[b.dataset.add];if(p&&!status(p).in){upd(p,wantCh());toast(p.name+' añadido')}}
  else productSheet(null,{name:addq.value.trim(),want:true});
  addq.value='';drop.hidden=true;S.addOpen=false;
});
$('#pq').addEventListener('input',renderProds);
$('#shopday').addEventListener('change',e=>save('config','main',Object.assign(clone(S.config),{shopDay:+e.target.value})));

/* copia */
function backupJson(){return JSON.stringify({app:'compras',version:1,fecha:iso(today()),products:S.products,stores:S.stores,config:S.config},null,1)}
function download(){
  const url=URL.createObjectURL(new Blob([backupJson()],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='compras-copia-'+iso(today())+'.json';document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
$('#importf').addEventListener('change',async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  let d;try{d=JSON.parse(await f.text())}catch(err){toast('Ese archivo no es una copia válida');return}
  if(!d||d.app!=='compras'){toast('Ese archivo no es una copia de Compras');return}
  const np=Object.keys(d.products||{}).length,ns=Object.keys(d.stores||{}).length;
  if(!await askConfirm('Restaurar copia','Se añadirán o actualizarán '+np+' productos y '+ns+' supermercados de la copia del '+(d.fecha||'?')+'.','Restaurar'))return;
  Object.entries(d.stores||{}).forEach(([k,v])=>save('stores',k,Object.assign({},v,{id:k})));
  Object.entries(d.products||{}).forEach(([k,v])=>save('products',k,Object.assign({},v,{id:k})));
  if(d.config)save('config','main',d.config);
  toast('Copia restaurada');
});

render();
setInterval(()=>{if(!$('#sheetRoot').innerHTML)renderTop()},60000);
$('#loginbtn').addEventListener('click',login);
$('#logout').addEventListener('click',async()=>{if(await askConfirm('Cerrar sesión','Tus datos siguen guardados. Para verlos, vuelve a entrar con la misma cuenta de Google.','Cerrar sesión')){unsubs.forEach(u=>u());unsubs=[];await signOut(auth);S.products={};S.stores={};render()}});
$('#copyinv').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(inviteLink());toast('Enlace copiado')}catch(e){$('#invlink').select();toast('Selecciónalo y cópialo')}});
$('#shareinv').addEventListener('click',async()=>{if(navigator.share){try{await navigator.share({title:'Lista de la compra',text:'Únete a nuestra lista de la compra:',url:inviteLink()})}catch(e){}}else{$('#copyinv').click()}});
$('#newinv').addEventListener('click',async()=>{if(await askConfirm('Crear un enlace nuevo','El enlace anterior dejará de servir para unirse. Quien ya esté dentro sigue dentro.','Crear nuevo'))updateDoc(doc(fs,'hogares',H),{code:rnd(10)}).catch(fail)});
getRedirectResult(auth).catch(e=>showLogin('No se pudo iniciar sesión ('+(e.code||'error')+').'));
onAuthStateChanged(auth,u=>{if(u)enter(u);else{me=null;H=null;showLogin()}});
if('serviceWorker' in navigator){
  const hadCtrl=!!navigator.serviceWorker.controller;let reloading=false;
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>{
    const chk=()=>r.update().catch(()=>{});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')chk()});
    setInterval(chk,30*60000);
  }).catch(()=>{});
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!hadCtrl||reloading)return;
    if(!$('#sheetRoot').innerHTML){reloading=true;location.reload();return}
    const b=document.createElement('div');b.className='toast';b.innerHTML='Hay una versión nueva. <button class="mini" style="margin-left:8px">Actualizar</button>';
    b.querySelector('button').onclick=()=>location.reload();document.body.appendChild(b);
  });
}
