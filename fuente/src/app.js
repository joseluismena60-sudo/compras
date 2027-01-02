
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
import {initializeFirestore,persistentLocalCache,persistentMultipleTabManager,doc,collection,setDoc,updateDoc,deleteDoc,getDoc,onSnapshot,writeBatch,arrayUnion,deleteField} from 'firebase/firestore';
import {firebaseConfig} from './firebase-config.js';

const S={extras:{},lv:'week',products:{},stores:{},config:{shopDay:6},hogar:null,view:'lista',filter:'all',mode:'loading'};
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
  S[col][id]=data;render();
  const body=clone(data);delete body.id;
  setDoc(doc(fs,'hogares',H,col,id),body).catch(fail);
}
function remove(col,id){delete S[col][id];render();deleteDoc(doc(fs,'hogares',H,col,id)).catch(fail)}
const upd=(p,ch)=>save('products',p.id,Object.assign(clone(p),ch));
const updStore=(s,ch)=>save('stores',s.id,Object.assign(clone(s),ch));

function startDb(){
  try{S.lv=localStorage.getItem('compras-lv')||'week';S.sortBy=localStorage.getItem('compras-sort')||'tienda';S.pview=localStorage.getItem('compras-pview')||'casa';S.pstore=localStorage.getItem('compras-pstore')}catch(e){}
  unsubs.forEach(u=>u());unsubs=[];
  const got={p:0,s:0};
  const timer=setTimeout(()=>{if(S.mode==='loading'){S.mode='slow';render()}},10000);
  const done=()=>{if(got.p&&got.s&&S.mode!=='ready'){S.mode='ready';clearTimeout(timer);render();maybeMigrate()}};
  const err=e=>{console.error(e);clearTimeout(timer);S.mode='error';render()};
  const take=(key,flag)=>snap=>{const o={};snap.docs.forEach(d=>{o[d.id]=Object.assign({},d.data(),{id:d.id})});if(key==='products'){if(!firstProducts){const nw=Object.values(o).filter(p=>{const old=S.products[p.id];return isNewFromOther(p)&&(!old||old.addedAt!==p.addedAt)});notifyNew(nw)}firstProducts=false}S[key]=o;if(!snap.metadata.fromCache)got[flag]=1;else if(S.mode==='loading'&&snap.size)S.mode='cache';done();render()};
  unsubs.push(onSnapshot(collection(fs,'hogares',H,'products'),{includeMetadataChanges:true},take('products','p'),err));
  unsubs.push(onSnapshot(collection(fs,'hogares',H,'extras'),snap=>{const o={};snap.docs.forEach(d=>{o[d.id]=Object.assign({},d.data(),{id:d.id})});S.extras=o;S.xLoaded=true;render()},e=>console.error(e)));
  unsubs.push(onSnapshot(collection(fs,'hogares',H,'stores'),{includeMetadataChanges:true},take('stores','s'),err));
  unsubs.push(onSnapshot(doc(fs,'hogares',H),s=>{if(s.exists()){const d=s.data();S.hogar=d;S.config={shopDay:d.shopDay==null?6:d.shopDay};render();maybeMigrate()}},err));
}

const rnd=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>'abcdefghjkmnpqrstuvwxyz23456789'[b%31]).join('');
const DEFAULT_CATS=['Fruta y verdura','Panadería','Carne y pescado','Lácteos y huevos','Despensa','Bebidas','Limpieza y hogar','Higiene','Congelados'];
const DEFAULT_STORES=[
  ['mercadona','Mercadona','#1a8a4a',['Fruta y verdura','Panadería','Carne y pescado','Lácteos y huevos','Despensa','Bebidas','Limpieza y hogar','Higiene','Congelados']],
  ['consum','Consum','#f28c00',['Fruta y verdura','Lácteos y huevos','Despensa','Limpieza y hogar']],
  ['lidl','Lidl','#0050aa',['Fruta y verdura','Panadería','Despensa','Limpieza y hogar']]];
async function createHogar(u){
  const hid=rnd(12);
  const b=writeBatch(fs);
  b.set(doc(fs,'hogares',hid),{owner:u.uid,members:[u.uid],names:{[u.uid]:u.displayName||u.email||'Yo'},code:rnd(10),shopDay:6,created:iso(today()),v2:true,v3:true,v4:true,v5:true,v6:true,cats:[]});
  DEFAULT_STORES.forEach(([id,name,color],i)=>b.set(doc(fs,'hogares',hid,'stores',id),{name,color,order:i,v:2,maps:[{id:'m1',name:'Principal',cols:8,rows:10,shelves:[],door:null}],activeMap:'m1'}));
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
function rawShop(){const t=today();const sd=S.config.shopDay==null?6:+S.config.shopDay;return add(t,(sd-t.getDay()+7)%7)}
/* la compra que se está haciendo: hasta 3 días después del sábado anterior (si no se cerró) cuenta como ese sábado */
function shopNow(){const cur=shopDate(),prev=add(cur,-7),dn=S.hogar&&S.hogar.doneFor;const d=diff(today(),prev);return(d>=0&&d<=3&&(!dn||iso(prev)>dn))?prev:cur}
function shopDate(){let d=rawShop();const dn=S.hogar&&S.hogar.doneFor;if(dn)while(iso(d)<=dn)d=add(d,7);return d}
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
function heads(pl,st,cn,sid){let h='';if(pl.cat!==st.c){st.c=pl.cat;st.sh=null;const b=cn&&cn[pl.cat]?`<span class="cnt" aria-label="${cn[pl.cat]} por coger">${cn[pl.cat]}</span>`:'';
    h+=sid&&pl.id?`<button class="cat cathead" data-act="mappick" data-id="${esc(sid)}" data-shelf="${esc(pl.id)}">${esc(pl.cat)}${b}<span class="maplink">ver en el mapa</span></button>`:`<div class="cat">${esc(pl.cat)}${b}</div>`}
  if(pl.shelf&&pl.shelf!==st.sh){st.sh=pl.shelf;h+=`<div class="subcat">${esc(pl.shelf)}</div>`}else if(!pl.shelf)st.sh=null;return h}
const key=n=>norm(n).replace(/[^a-z0-9ñ ]/g,' ').split(/\s+/).filter(Boolean).map(w=>w.length>3?w.replace(/(es|s)$/,''):w).join(' ');
const dupOf=(name,exceptId)=>{const k=key(name);return k?Object.values(S.products).find(p=>p.id!==exceptId&&key(p.name)===k):null};
function season(p){const a=Array.isArray(p.season)?p.season.filter(x=>x>=1&&x<=12):[];return a.length&&a.length<12?a:null}
const MN=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const storeList=()=>Object.values(S.stores).sort((a,b)=>(a.order||0)-(b.order||0)||String(a.name).localeCompare(b.name));
const storeOf=p=>S.stores[p.store]?p.store:'none';
/* Modelo v2: las categorías (hogar.cats) son tuyas y no tienen nada que ver con el sitio.
   Cada súper tiene tiendas (maps); cada tienda, sus estantes numerados {id,n,name,x,y,w,h} dibujados en el mapa.
   p.cat = id de categoría; p.spot['súper:tienda'] = id del estante del producto en esa tienda. */
const catList=()=>((S.hogar&&Array.isArray(S.hogar.cats))?S.hogar.cats:[]).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es',{sensitivity:'base'}));
const catOf=p=>catList().find(c=>c.id===p.cat)||null;
const catIdx=p=>{const i=catList().findIndex(c=>c.id===p.cat);return i<0?999:i};
function tiendas(s){return (s&&Array.isArray(s.maps)&&s.maps.length)?s.maps:[{id:'m1',name:'Principal',cols:8,rows:10,shelves:[],door:null}]}
function tienda(s){const ts=tiendas(s);return ts.find(t=>t.id===s.activeMap)||ts[0]}
const spotKey=(sid,t)=>sid+':'+t.id;
function shelfOf(p,sid,t){const s=S.stores[sid];if(!s||!p)return null;t=t||tienda(s);const id=p.spot&&p.spot[spotKey(sid,t)];return id?(t.shelves||[]).find(x=>x.id===id)||null:null}
const shelfName=x=>x?'Estante '+x.n+(x.name?' · '+x.name:''):'';
const shelfShort=x=>x?x.n+(x.name?' · '+x.name:''):'';
const sortedShelves=t=>(t.shelves||[]).slice().sort((a,b)=>a.n-b.n);
const nextN=t=>{const u=new Set((t.shelves||[]).map(x=>x.n));let n=1;while(u.has(n))n++;return n};
function place(p,sid){const x=shelfOf(p,sid);return{ci:x?x.n:99999,si:0,cat:x?shelfName(x):'Sin estante',shelf:'',id:x?x.id:null}}
function placeBy(p,sid){if(S.sortBy==='casa'){const c=catOf(p);return{ci:c?catIdx(p):99999,si:0,cat:c?c.name:'Sin categoría de casa',shelf:'',id:null}}return place(p,sid)}
function renderSortBar(){$('#sortBar').innerHTML=`<span class="note">Ordenar por</span><div class="seg" role="group" aria-label="Ordenar la lista"><button data-act="sortby" data-id="tienda" aria-pressed="${S.sortBy!=='casa'}">Tienda</button><button data-act="sortby" data-id="casa" aria-pressed="${S.sortBy==='casa'}">Casa</button></div>`}
function updTienda(sid,t){const s=S.stores[sid];const ts=clone(tiendas(s));const i=ts.findIndex(x=>x.id===t.id);if(i<0)ts.push(t);else ts[i]=t;updStore(s,{maps:ts,activeMap:t.id})}
function saveCats(cats){S.hogar=Object.assign({},S.hogar,{cats});render();updateDoc(doc(fs,'hogares',H),{cats}).catch(fail)}
function catOptions(sel){return '<option value="">Sin categoría</option>'+catList().map(c=>`<option value="${esc(c.id)}" ${c.id===sel?'selected':''}>${esc(c.name)}</option>`).join('')+'<option value="__new">+ Nueva categoría de casa…</option>'}
function shelfOptions(t,sel){return '<option value="">Sin estante</option>'+sortedShelves(t).map(x=>`<option value="${esc(x.id)}" ${x.id===sel?'selected':''}>${esc(shelfName(x))}</option>`).join('')}
function newCatId(name){const k=key(name)||norm(name);return 'k-'+(k.replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||uid())}

/* ---- paso de los datos antiguos (categorías y estantes mezclados) al modelo v2 ---- */
function v1Store(st){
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
function v1Resolve(p,s,sid){
  const l=p.loc&&p.loc[sid];let cat=(s.cats||[]).find(c=>c.id===l),aisle=null;
  if(!cat&&l){const a=(s.aisles||[]).find(a=>a.id===l);if(a)aisle=a;const lc=(s.legacy||{})[l]||(a&&a.fromCat);if(lc)cat=(s.cats||[]).find(c=>c.id===lc)}
  const ov=p.aisle&&p.aisle[sid];const oa=ov&&(s.aisles||[]).find(a=>a.id===ov);
  if(oa)aisle=oa;
  if(!aisle&&cat)aisle=(s.aisles||[]).find(a=>a.id===cat.aisle);
  return{cat:cat||null,aisle:aisle||null};
}
function migrate(products,stores,baseCats){
  const cats=clone(baseCats||[]),ck={};cats.forEach(c=>{ck[key(c.name)||norm(c.name)]=c.id});
  const addCat=n=>{const k=key(n)||norm(n);if(!ck[k]){const id=newCatId(n);ck[k]=id;cats.push({id,name:n})}return ck[k]};
  const ns={},old={};
  Object.values(stores).sort((a,b)=>(a.order||0)-(b.order||0)).forEach(st=>{
    if(st.v===2){ns[st.id]=st;return}
    const s=v1Store(st);old[st.id]=s;(s.cats||[]).forEach(c=>addCat(c.name));
    const ms=(Array.isArray(s.maps)&&s.maps.length)?s.maps:[{id:'m1',name:'Principal',cols:(s.map||{}).cols||8,rows:(s.map||{}).rows||10,blocks:(s.map||{}).blocks||{}}];
    const maps=ms.map(m=>{const b=m.blocks||{};
      const shelves=(s.aisles||[]).map((a,i)=>{const o={id:a.id,n:i+1,name:a.name||''};if(b[a.id])Object.assign(o,{x:b[a.id].x,y:b[a.id].y,w:b[a.id].w,h:b[a.id].h});return o});
      return{id:m.id,name:m.name||'Principal',cols:m.cols||8,rows:m.rows||10,shelves,door:b._door||null,maxN:shelves.length}});
    const o=Object.assign({},st);delete o.aisles;delete o.cats;delete o.legacy;delete o.map;
    o.maps=maps;o.activeMap=maps.some(m=>m.id===s.activeMap)?s.activeMap:maps[0].id;o.v=2;ns[st.id]=o;
  });
  const np={};
  Object.values(products).forEach(p=>{
    const o=Object.assign({},p);delete o.loc;delete o.aisle;o.spot=Object.assign({},p.spot||{});
    let cat=p.cat||null;
    [p.store].concat(Object.keys(old).filter(x=>x!==p.store)).forEach(sid=>{const s=old[sid];if(!s)return;const r=v1Resolve(p,s,sid);
      if(!cat&&r.cat)cat=ck[key(r.cat.name)||norm(r.cat.name)];
      if(r.aisle)ns[sid].maps.forEach(m=>{if(!o.spot[sid+':'+m.id])o.spot[sid+':'+m.id]=r.aisle.id})});
    o.cat=cat;np[p.id]=o;
  });
  return{cats,stores:ns,products:np};
}
/* v3: los estantes solo existen en el mapa, numerados y sin nombre heredado de categorías */
function cleanShelves(stores,products){
  const ns={},np={};
  Object.values(stores).forEach(st=>{const o=clone(st);delete o.id;o.maps=tiendas(st).map(t=>{const tt=clone(t);
    const keep=(t.shelves||[]).filter(x=>x.x!=null).sort((a,b)=>a.n-b.n);
    tt.shelves=keep.map((x,i)=>Object.assign({},x,{n:i+1,name:''}));tt.maxN=0;return tt});
    ns[st.id]=o});
  Object.values(products).forEach(p=>{const o=clone(p);delete o.id;const sp={};
    Object.entries(p.spot||{}).forEach(([k,v])=>{const [sid,tid]=k.split(':');const st=ns[sid];const t=st&&st.maps.find(m=>m.id===tid);if(t&&t.shelves.some(x=>x.id===v))sp[k]=v});
    o.spot=sp;np[p.id]=o});
  return{stores:ns,products:np};
}
let migrating=false;
/* 29-dic: lo comprado cuenta desde el sábado de esa compra. Corrige una vez lo que se cerró con fecha real posterior (se guarda en lastReal) */
let fixed6=false;
function maybeFix6(){
  if(fixed6||!S.hogar||S.hogar.v6||S.mode!=='ready'||!H||!S.hogar.v5)return;fixed6=true;
  const dn=S.hogar.doneFor;
  if(dn)Object.values(S.products).filter(p=>p.gotFor===dn&&p.last&&p.last>dn).forEach(p=>upd(p,{last:dn,lastReal:p.last}));
  S.hogar=Object.assign({},S.hogar,{v6:true});updateDoc(doc(fs,'hogares',H),{v6:true}).catch(fail);
}
async function maybeMigrate(){
  maybeFix6();
  if(migrating||!S.hogar||S.hogar.v5||S.mode!=='ready'||!H)return;
  migrating=true;S.migrating=true;render();
  try{
    let stores=S.stores,products=S.products,ch={v5:true,v4:true,v3:true,v2:true,cats:[]};const old3=!S.hogar.v3;
    if(!S.hogar.v2){const r=migrate(S.products,S.stores,S.hogar.cats);ch.cats=r.cats;
      stores={};Object.entries(r.stores).forEach(([id,x])=>stores[id]=Object.assign({},x,{id}));products={};Object.entries(r.products).forEach(([id,x])=>products[id]=Object.assign({},x,{id}))}
    const r=old3?cleanShelves(stores,products):{stores:{},products:{}};
    if(!old3)Object.values(products).forEach(p=>{const o=clone(p);delete o.id;r.products[p.id]=o});
    /* v4 (27-dic): las categorías de casa empiezan de cero */
    Object.values(r.products).forEach(o=>{o.cat=null});
    /* v5 (27-dic): estantes y asignaciones también de cero; las tiendas se quedan */
    Object.values(r.products).forEach(o=>{o.spot={}});
    Object.values(stores).forEach(st=>{const o=r.stores[st.id]||(()=>{const x=clone(st);delete x.id;return x})();o.maps=tiendas(o).map(t=>Object.assign({},t,{shelves:[],door:null,maxN:0}));r.stores[st.id]=o});
    let b=writeBatch(fs),n=0;const flush=async()=>{if(n){await b.commit();b=writeBatch(fs);n=0}};
    for(const [id,st] of Object.entries(r.stores)){b.set(doc(fs,'hogares',H,'stores',id),st);if(++n>=400)await flush()}
    for(const [id,p] of Object.entries(r.products)){b.set(doc(fs,'hogares',H,'products',id),p);if(++n>=400)await flush()}
    b.update(doc(fs,'hogares',H),ch);n++;await flush();
    S.hogar=Object.assign({},S.hogar,ch);Object.values(S.products).forEach(p=>{p.cat=null;p.spot={}});
  }catch(e){console.error(e);toast('No se pudieron actualizar los datos. Se reintentará.');migrating=false}
  S.migrating=false;render();
}
function suggestWeeks(p){const d=+p.days||0;return Math.min(4,Math.max(1,Math.round(d/14)))}

/* ---------- render ---------- */
function render(){renderSortBar();if(S.xLoaded&&S.lv!=='week'&&!S.extras[S.lv])S.lv='week';renderLv();renderTop();renderChips();renderList();renderProds();renderSuper();renderCfg()}

function renderTop(){
  const X=S.extras[S.lv];
  if(X){const its=Object.values(X.items||{}),got=its.filter(i=>i.got).length;
    $('#top').innerHTML=`<h1>${esc(X.name||'Lista extraordinaria')}</h1><div class="sub">Lista extraordinaria, aparte de la semanal</div><div class="bar"><i style="width:${its.length?Math.round(got/its.length*100):0}%"></i></div><div class="prog">${got} de ${its.length} en el carro</div>`;return}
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

function renderLv(){
  const xs=Object.values(S.extras).sort((a,b)=>String(a.created||'').localeCompare(String(b.created||''))||String(a.name).localeCompare(b.name));
  const pend=x=>Object.values(x.items||{}).filter(i=>!i.got).length;
  $('#listChips').innerHTML=`<button class="chip" data-act="lv" data-id="week" aria-pressed="${S.lv==='week'}">Semanal</button>`+xs.map(x=>`<button class="chip xchip" data-act="lv" data-id="${esc(x.id)}" aria-pressed="${S.lv===x.id}">${esc(x.name)} · ${pend(x)}</button>`).join('')+`<button class="chip" data-act="xnew">+ Extraordinaria</button>`;
  $('#addq').placeholder=S.lv==='week'?'Añadir a la lista…':'Añadir a «'+(S.extras[S.lv]||{}).name+'»…';
}
function renderChips(){
  $('#storeChips').style.display=S.lv==='week'?'':'none';if(S.lv!=='week')return;
  const items=Object.values(S.products).filter(p=>status(p).in);
  const cnt={};items.forEach(p=>{const s=storeOf(p);cnt[s]=(cnt[s]||0)+1});
  if(S.filter!=='all'&&!S.stores[S.filter]&&S.filter!=='none')S.filter='all';
  let h=`<button class="chip" data-act="filter" data-id="all" aria-pressed="${S.filter==='all'}">Todos · ${items.length}</button>`;
  storeList().forEach(s=>{h+=`<button class="chip" data-act="filter" data-id="${esc(s.id)}" aria-pressed="${S.filter===s.id}"><span class="dot" style="background:${esc(s.color||'#888')}"></span>${esc(s.name)} · ${cnt[s.id]||0}</button>`});
  if(cnt.none)h+=`<button class="chip" data-act="filter" data-id="none" aria-pressed="${S.filter==='none'}">Sin súper · ${cnt.none}</button>`;
  $('#storeChips').innerHTML=h;
}

function rowHtml(p,st,sid,here){
  const x=!here&&sid&&S.stores[sid]?shelfOf(p,sid):null;
  const where=x?shelfName(x):'';
  return `<div class="row ${st.got?'got':''} ${st.kind||''}">
    <button class="tick" data-act="tick" data-id="${esc(p.id)}" aria-label="${st.got?'Desmarcar':'Marcar comprado'} ${esc(p.name)}"><span>${st.got?'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>':''}</span></button>
    ${thumb(p)}<button class="main" data-act="item" data-id="${esc(p.id)}"><b>${esc(p.name)}${st.kind==='early'?'<span class="pill">adelantado</span>':st.kind==='season'?'<span class="pill">temporada</span>':st.kind==='fresh'?'<span class="pill new">nuevo</span>':''}</b><small><span class="why">${esc(st.why)}</span>${where?' · '+esc(where):''}${p.note?' · '+esc(p.note):''}</small></button>
    ${st.got?'':(()=>{const w=suggestWeeks(p);return `<div class="side"><button class="snzb" data-act="qsnooze" data-id="${esc(p.id)}" aria-label="Posponer ${esc(p.name)} ${w===4?'1 mes':w+(w>1?' semanas':' semana')}"><span>Posponer</span><b>${w===4?'1 mes':w+' sem'}</b></button></div>`})()}
  </div>`;
}

function xItemInfo(it){const p=it.pid&&S.products[it.pid];const sid=p?storeOf(p):(S.stores[it.store]?it.store:'none');return{p,sid,name:p?p.name:it.name}}
function renderExtra(X){
  document.querySelector('#v-lista .search').hidden=false;
  const its=Object.entries(X.items||{}).map(([iid,it])=>Object.assign({iid},it,xItemInfo(it)));
  let h=`<div class="btns" style="margin-top:0"><button class="btn small ghost" data-act="xpick" data-id="${esc(X.id)}">Ver todos mis productos</button></div>`;
  if(!its.length)h+=`<div class="empty">Lista vacía. Escribe arriba lo que necesitas: si ya lo tienes en tus productos sale para añadirlo con un toque, y si no, lo puedes guardar.</div>`;
  const groups={};its.forEach(i=>{(groups[i.sid]=groups[i.sid]||[]).push(i)});
  storeList().map(s=>s.id).concat('none').forEach(sid=>{const g=groups[sid];if(!g)return;const s=S.stores[sid];
    const pl=i=>i.p?placeBy(i.p,sid):{ci:99999,si:99999,cat:S.sortBy==='casa'?'Sin categoría de casa':'Sin estante',shelf:''};
    g.sort((a,b)=>{const pa=pl(a),pb=pl(b);return pa.ci-pb.ci||pa.si-pb.si||String(a.name).localeCompare(b.name)});
    const pend=g.filter(i=>!i.got),cart=g.filter(i=>i.got),cn={};pend.forEach(i=>{const k=pl(i).cat;cn[k]=(cn[k]||0)+1});
    h+=`<div class="store"><h2><span class="dot" style="background:${esc(s?s.color:'#888')}"></span>${esc(s?s.name:'Otras cosas')}<small>${pend.length?pend.length+' por coger':'todo cogido'}</small></h2>`;
    const hs={},row=i=>`<div class="row ${i.got?'got':''}"><button class="tick" data-act="xtick" data-id="${esc(X.id)}" data-i="${esc(i.iid)}" aria-label="${i.got?'Desmarcar':'Marcar comprado'} ${esc(i.name)}"><span>${i.got?'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>':''}</span></button>${i.p?thumb(i.p):''}<div class="main"><b>${esc(i.name)}</b>${(i.p?i.p.note:i.note)?`<small>${esc(i.p?i.p.note:i.note)}</small>`:''}</div><div class="side"><button class="mini" data-act="xrm" data-id="${esc(X.id)}" data-i="${esc(i.iid)}" aria-label="Quitar ${esc(i.name)}">✕</button></div></div>`;
    pend.forEach(i=>{h+=(i.p||S.sortBy==='casa'?heads(pl(i),hs,cn,null):'')+row(i)});
    if(cart.length){h+=`<div class="cat">En el carro · ${cart.length}</div>`;cart.forEach(i=>{h+=row(i)})}
    h+='</div>'});
  h+=`<div class="btns"><button class="btn ghost" data-act="xren" data-id="${esc(X.id)}">Renombrar</button><button class="btn ${its.length&&its.every(i=>i.got)?'':'ghost'}" data-act="xdrop" data-id="${esc(X.id)}">${its.length&&its.every(i=>i.got)?'Terminar y borrar la lista':'Borrar la lista'}</button></div>
    <p class="note">Esta lista es independiente de la semanal: lo que marques aquí no cambia la semanal ni la cuenta de días de los productos.</p>`;
  $('#listBody').innerHTML=h;
}
/* Lista por casa (2-ene): por categorías; en cada una, primero lo propuesto y después el resto de esa categoría (otros y pospuestos juntos). Versión anterior: commit a512196 */
function renderListCasa(rows,inl){
  const closed=S.hogar&&S.hogar.closedFor===iso(shopDate());
  document.querySelector('#v-lista .search').hidden=!!closed&&!S.addOpen;
  const flt=x=>S.filter==='all'||storeOf(x[0])===S.filter;
  const rest=closed?[]:rows.filter(x=>!x[1].in&&!x[1].sleep&&flt(x));
  const gk=p=>{const c=catOf(p);return c?c.id:'_'};
  const cats=catList().map(c=>({id:c.id,name:c.name})).concat([{id:'_',name:'Sin categoría de casa'}]);
  const byName=(a,b)=>String(a[0].name).localeCompare(String(b[0].name),'es',{sensitivity:'base'});
  const orow=(p,why)=>{const s=S.stores[storeOf(p)];return `<div class="row other">${thumb(p)}<button class="main" style="padding-left:14px" data-act="item" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc(why)}${s?' · '+esc(s.name):''}</small></button><div class="side"><button class="addbtn" data-act="want" data-id="${esc(p.id)}" aria-label="Añadir ${esc(p.name)} a la lista">+</button></div></div>`};
  let h='';
  cats.forEach(c=>{
    const mine=inl.filter(x=>gk(x[0])===c.id),pend=mine.filter(x=>!x[1].got).sort(byName),got=mine.filter(x=>x[1].got).sort(byName),oth=rest.filter(x=>gk(x[0])===c.id).sort(byName);
    if(!pend.length&&!got.length&&!oth.length)return;
    h+=`<div class="cat">${esc(c.name)}${pend.length?`<span class="cnt" aria-label="${pend.length} por coger">${pend.length}</span>`:''}</div>`;
    pend.concat(got).forEach(x=>{h+=rowHtml(x[0],x[1],storeOf(x[0]))});
    oth.forEach(x=>{const st=x[1];h+=orow(x[0],st.snoozed?'Pospuesto hasta el '+fmt(st.eff):st.next?st.why:st.eff?'Le quedan ~'+diff(st.eff,today())+' días':'Solo a mano')});
  });
  if(!inl.length)h+=`<div class="empty">Nada que comprar${S.filter==='all'?' esta semana':' en este súper'}.</div>`;
  if(closed)h+=`<div class="closedbar"><span>Lista finalizada: solo ves lo que hay que comprar.</span><button class="mini" data-act="addopen">+ Añadir</button><button class="mini" data-act="reopen">Reabrir</button></div>`;
  else if(inl.length)h+=`<div class="btns"><button class="btn" style="flex:1" data-act="close">Finalizar lista</button></div>`;
  h+=doneHtml();
  if(S.newBanner)h=`<div class="newbanner" role="status"><span>${esc(S.newBanner)}</span><button class="mini" data-act="bannerx">Vale</button></div>`+h;
  $('#listBody').innerHTML=h;
}
function doneHtml(){
  const H_=S.hogar||{},back=H_.doneFor&&(H_.undoDone?iso(rawShop())<=iso(add(parse(H_.doneFor),7)):iso(rawShop())<=H_.doneFor);
  return `<div class="btns"><button class="btn donebtn" style="flex:1" data-act="shopdone">✓ Compra finalizada</button></div><p class="note" style="text-align:center;margin-top:2px">Pasa a la lista de la próxima compra. Lo que no hayas cogido seguirá en ella.${back?` <button class="linkbtn" data-act="shopundo">Volver a la compra anterior</button>`:''}</p>`}
function renderList(){
  const X=S.extras[S.lv];if(X){renderExtra(X);return}
  if(S.lv!=='week'){$('#listBody').innerHTML='<div class="empty">Cargando…</div>';return}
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
  if(S.sortBy==='casa'){renderListCasa(rows,inl);return}
  order.forEach(sid=>{
    const g=groups[sid];if(!g)return;
    const s=S.stores[sid];
    g.sort((a,b)=>{const pa=placeBy(a[0],sid),pb=placeBy(b[0],sid);return pa.ci-pb.ci||pa.si-pb.si||String(a[0].name).localeCompare(b[0].name)});
    const left=g.filter(x=>!x[1].got).length;
    h+=`<div class="store"><h2><span class="dot" style="background:${esc(s?s.color:'#888')}"></span>${esc(s?s.name:'Sin súper')}<small>${left?left+' por coger':'todo cogido'}</small>${s?`<button class="mini mapb" data-act="map" data-id="${esc(s.id)}">${tiendas(s).length>1?esc(tienda(s).name):'Mapa'}</button>`:''}</h2>`;
    const hs={},pend=g.filter(x=>!x[1].got),cn={};pend.forEach(x=>{const k=placeBy(x[0],sid).cat;cn[k]=(cn[k]||0)+1});
    pend.forEach(x=>{h+=heads(placeBy(x[0],sid),hs,cn,sid)+rowHtml(x[0],x[1],sid,S.sortBy!=='casa')});
    const inCart=g.filter(x=>x[1].got);
    if(inCart.length){h+=`<div class="cat">En el carro · ${inCart.length}</div>`;inCart.forEach(x=>{h+=rowHtml(x[0],x[1],sid)})}
    h+='</div>';
  });
  if(!inl.length)h+=`<div class="empty">Nada que comprar${S.filter==='all'?' esta semana':' en este súper'}.</div>`;
  const closed=S.hogar&&S.hogar.closedFor===iso(shopDate());
  document.querySelector('#v-lista .search').hidden=!!closed&&!S.addOpen;
  if(closed){
    h+=`<div class="closedbar"><span>Lista finalizada: solo ves lo que hay que comprar.</span><button class="mini" data-act="addopen">+ Añadir</button><button class="mini" data-act="reopen">Reabrir</button></div>`+doneHtml();
  }else{
    const all_=rows.filter(x=>!x[1].in&&!x[1].sleep&&(S.filter==='all'||storeOf(x[0])===S.filter));
    const post=all_.filter(x=>x[1].snoozed),rest=all_.filter(x=>!x[1].snoozed);
    const sOrd=sid=>{const x=S.stores[sid];return x?(x.order||0):1e9};
    rest.sort((a,b)=>{const sa=storeOf(a[0]),sb=storeOf(b[0]);return sOrd(sa)-sOrd(sb)||String(sa).localeCompare(sb)||catIdx(a[0])-catIdx(b[0])||String(a[0].name).localeCompare(b[0].name)});
    post.sort((a,b)=>(a[1].eff-b[1].eff)||String(a[0].name).localeCompare(b[0].name));
    const orow=(p,why,xs)=>`<div class="row other">${thumb(p)}<button class="main" style="padding-left:14px" data-act="item" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc(why)}${xs?' · '+esc(shelfName(xs)):''}</small></button><div class="side"><button class="addbtn" data-act="want" data-id="${esc(p.id)}" aria-label="Añadir ${esc(p.name)} a la lista">+</button></div></div>`;
    let lastS=null,lastC=null;
    if(inl.length)h+=`<div class="btns"><button class="btn" style="flex:1" data-act="close">Finalizar lista</button></div>`;
    h+=doneHtml();
    if(rest.length){
      h+=`<div class="divider"><span>Otros productos · ${rest.length}</span></div><p class="note">No tocan esta semana. Toca + para añadirlos.</p>`;
      rest.forEach(x=>{const p=x[0];const s=S.stores[storeOf(p)];const st=x[1];const c=catOf(p),xs=shelfOf(p,storeOf(p)),pl={cat:c?c.name:'Sin categoría de casa',shelf:''};
        if(storeOf(p)!==lastS){lastS=storeOf(p);lastC={};h+=`<div class="store"><h2><span class="dot" style="background:${esc(s?s.color:'#888')}"></span>${esc(s?s.name:'Sin súper')}</h2></div>`}
        h+=heads(pl,lastC);
        const why=st.next?st.why:st.eff?'Le quedan ~'+diff(st.eff,today())+' días':'Solo a mano';
        h+=orow(p,why,xs)});
    }
    if(post.length){
      h+=`<section class="postbox" aria-label="Pospuestos"><h2 class="posth">Pospuestos · ${post.length}</h2><p class="note">Los has pospuesto. Vuelven solos a la lista en la fecha indicada, o toca + para añadirlos ya.</p>`;
      post.forEach(x=>{const p=x[0],s=S.stores[storeOf(p)];h+=orow(p,'Vuelve el '+fmt(x[1].eff)+(s?' · '+s.name:''),null)});
      h+='</section>';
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
  const isSleep=p=>{const st=status(p);return !st.in&&!!st.sleep};
  const awake=list.filter(p=>!isSleep(p)),asleep=list.filter(isSleep);
  const groupsD={};Object.values(S.products).forEach(p=>{const k=key(p.name);(groupsD[k]=groupsD[k]||[]).push(p)});
  const dups=Object.values(groupsD).filter(g=>g.length>1);
  const dupHtml=dups.length&&!q?`<div class="banner"><b>Productos repetidos:</b> ${dups.map(g=>esc(g.map(p=>p.name).join(' / '))).join(' · ')}. Elimina el que sobre desde su ficha.</div>`:'';
  const sleepHtml=asleep.length?`<div class="divider"><span>Fuera de temporada · ${asleep.length}</span></div><p class="note">No salen en la lista hasta que vuelva su temporada.</p>`+asleep.map(p=>{const st=status(p);const s=S.stores[storeOf(p)];
    return `<div class="row other">${thumb(p)}<button class="main" style="padding-left:14px" data-act="edit" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc(st.sleep?st.why:'Pospuesto hasta el '+fmt(st.eff))}${s?' · '+esc(s.name):''}</small></button><div class="side"><button class="mini" data-act="wake" data-id="${esc(p.id)}">Despertar</button></div></div>`}).join(''):'';
  const sOrd=sid=>{const x=S.stores[sid];return x?(x.order||0):1e9};
  const ss=storeList();if(S.pview==='shelf'&&!S.stores[S.pstore])S.pstore=(ss[0]||{}).id;
  const vs=S.pview==='shelf'&&S.stores[S.pstore]?S.stores[S.pstore]:null,vt=vs?tienda(vs):null;
  $('#pview').innerHTML=`<span class="note">Ver por</span><div class="seg" role="group" aria-label="Ver productos por"><button data-act="pview" data-id="casa" aria-pressed="${!vs}">Casa</button><button data-act="pview" data-id="shelf" aria-pressed="${!!vs}">Estanterías</button></div>`+(vs?`<div class="chips" style="width:100%;padding:6px 0 0">${ss.map(x=>`<button class="chip" data-act="pstore" data-id="${esc(x.id)}" aria-pressed="${x.id===vs.id}"><span class="dot" style="background:${esc(x.color)}"></span>${esc(x.name)}${tiendas(x).length>1&&x.id===vs.id?' · '+esc(vt.name):''}</button>`).join('')}</div>`:'');
  const gOf=p=>{if(vs){const x=shelfOf(p,vs.id);return x?{k:x.n,name:shelfName(x)}:{k:1e6,name:'Sin estante en '+vs.name+(tiendas(vs).length>1?' · '+vt.name:'')}}const c=catOf(p);return{k:c?catIdx(p):1e6,name:c?c.name:'Sin categoría de casa'}};
  const shown=vs?awake.filter(p=>shelfOf(p,vs.id)||storeOf(p)===vs.id):awake;
  shown.sort((a,b)=>gOf(a).k-gOf(b).k||String(a.name).localeCompare(String(b.name),'es',{sensitivity:'base'}));
  let lastS=null,lastC=null;
  $('#prodBody').innerHTML=dupHtml+shown.map(p=>{
    const st=status(p),s=S.stores[storeOf(p)],c=catOf(p),xs=shelfOf(p,storeOf(p));
    let head='';const cname=gOf(p).name;
    if(cname!==lastS){lastS=cname;head+=`<div class="cat">${esc(cname)}</div>`}
    let info;
    if(st.in)info=st.got?'Comprado esta semana':'En la lista';
    else if(st.snoozed)info='Pospuesto hasta el '+fmt(st.eff);
    else if(st.eff){const d=diff(st.eff,t);info='Quedan ~'+d+(d===1?' día':' días')}
    else info=+p.days?'Sin fecha de compra':'Solo cuando lo añadas';
    const loc=vs?(c?' · '+c.name:''):xs?' · E'+xs.n:'';
    return head+`<div class="row">${thumb(p)}<button class="main" style="padding-left:14px" data-act="edit" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${s?`<span class="dot" style="background:${esc(s.color)}"></span> ${esc(s.name)}`:'Sin súper'}${esc(loc)} · ${esc(info)}</small></button>
      <div class="side"><button class="step" data-act="dminus" data-id="${esc(p.id)}" aria-label="Menos días">−</button><button class="days" data-act="edit" data-id="${esc(p.id)}">${+p.days?esc(p.days)+' d':'—'}</button><button class="step" data-act="dplus" data-id="${esc(p.id)}" aria-label="Más días">+</button></div></div>`;
  }).join('')+sleepHtml;
}

function renderSuper(){
  const ss=storeList();
  if(!ss.length){$('#superBody').innerHTML='<div class="empty">Añade tu primer supermercado.</div>';return}
  $('#superBody').innerHTML=ss.map((s,i)=>{
    const n=Object.values(S.products).filter(p=>p.store===s.id).length,act=tienda(s);
    return `<div class="scard"><h3><span class="dot" style="background:${esc(s.color)}"></span>${esc(s.name)} <span class="note" style="font:400 14px Inter">${n} productos por defecto</span></h3>
      <div class="tools"><button class="mini" data-act="srename" data-id="${esc(s.id)}">Renombrar</button><button class="mini" data-act="scolor" data-id="${esc(s.id)}">Color</button>${i?`<button class="mini" data-act="sup" data-id="${esc(s.id)}" aria-label="Subir">↑</button>`:''}${i<ss.length-1?`<button class="mini" data-act="sdown" data-id="${esc(s.id)}" aria-label="Bajar">↓</button>`:''}<button class="mini" data-act="sdel" data-id="${esc(s.id)}">Eliminar</button></div>
      ${tiendas(s).map(t=>{const shs=t.shelves||[],und=shs.filter(x=>x.x==null).length,k=spotKey(s.id,t),asg=Object.values(S.products).filter(p=>p.spot&&p.spot[k]).length;
        return `<div class="catrow"><div class="ch"><b>${esc(t.name)}${t.id===act.id&&tiendas(s).length>1?' <span class="pill">en uso</span>':''}</b><button class="mini" data-act="mapt" data-id="${esc(s.id)}" data-t="${esc(t.id)}">Mapa</button></div>
          <p class="note" style="margin:4px 0 0">${shs.length?shs.length+' estante'+(shs.length>1?'s':''):'Sin estantes todavía'} · ${asg} producto${asg===1?'':'s'} colocado${asg===1?'':'s'}</p></div>`}).join('')}
      <div class="btns"><button class="btn small ghost" data-act="tadd" data-id="${esc(s.id)}">+ Otra tienda</button></div></div>`;
  }).join('');
}
function catsSheet(){
  const draw=()=>{
    const cs=catList(),cnt={};Object.values(S.products).forEach(p=>{if(p.cat)cnt[p.cat]=(cnt[p.cat]||0)+1});
    const sh=openSheet(`<h2>Categorías de casa</h2><p class="note">Para agrupar tus productos según dónde los tienes en casa, o como quieras llamarlas. No tienen nada que ver con el súper: allí cada producto va por el número de su estante.</p>
      ${cs.map((c,i)=>`<div class="catrow"><div class="ch"><button class="aname" data-cr="${i}">${esc(c.name)} <span class="note">${cnt[c.id]||0}</span></button><button class="mini" data-cx="${i}" aria-label="Eliminar ${esc(c.name)}">✕</button></div></div>`).join('')||'<p class="note">Aún no tienes categorías.</p>'}
      <form class="invrow" style="margin-top:12px"><input id="ncat" placeholder="Nueva categoría" aria-label="Nueva categoría"><button class="btn small" type="submit">Añadir</button></form>
      <div class="btns"><button class="btn ghost" data-x>Cerrar</button></div>`);
    sh.querySelector('[data-x]').onclick=closeSheet;
    sh.querySelector('form').onsubmit=e=>{e.preventDefault();const n=sh.querySelector('#ncat').value.trim();if(!n)return;if(cs.some(c=>key(c.name)===key(n))){toast('Ya tienes «'+n+'»');return}
      let id=newCatId(n);if(cs.some(c=>c.id===id))id='k-'+uid();saveCats(cs.concat([{id,name:n}]));draw();const i=sh.ownerDocument.querySelector('#ncat');i&&i.focus()};
    sh.querySelectorAll('[data-cr]').forEach(b=>b.onclick=async()=>{const c=cs[+b.dataset.cr];const n=await askText('Renombrar categoría',c.name);if(n&&!cs.some(x=>x.id!==c.id&&key(x.name)===key(n))){const nc=clone(cs);nc[+b.dataset.cr].name=n;saveCats(nc)}draw()});
    sh.querySelectorAll('[data-cx]').forEach(b=>b.onclick=async()=>{const c=cs[+b.dataset.cx];const n=cnt[c.id]||0;if(await askConfirm('Eliminar «'+c.name+'»',n?n+' productos se quedarán sin categoría. No se borra ningún producto.':'No tiene productos.'))saveCats(catList().filter(x=>x.id!==c.id));draw()});
  };
  draw();
}
function placeStart(){const ss=storeList();if(!ss.length){toast('Primero añade un súper');return}if(ss.length===1){mapSheet(ss[0].id,{place:true});return}
  const sh=openSheet(`<h2>Colocar por estantes</h2><p class="note">¿En qué súper?</p><div class="btns" style="flex-direction:column">${ss.map(s=>`<button class="btn ghost" data-ps="${esc(s.id)}"><span class="dot" style="background:${esc(s.color)}"></span> ${esc(s.name)}</button>`).join('')}</div><div class="btns"><button class="btn ghost" data-x>Cancelar</button></div>`);
  sh.querySelectorAll('[data-ps]').forEach(b=>b.onclick=()=>mapSheet(b.dataset.ps,{place:true}));sh.querySelector('[data-x]').onclick=closeSheet}
function assignSheet(sid,tid,shelfId,ao){
  ao=ao||{};const s=S.stores[sid];if(!s)return;const t=tiendas(s).find(x=>x.id===tid);if(!t)return;const x=(t.shelves||[]).find(y=>y.id===shelfId);if(!x)return;
  const k=spotKey(sid,t);let q='';
  const sh=openSheet(`<div class="ashead"><h2>${esc(shelfName(x))}</h2><button class="btn small" data-back>Volver al mapa</button></div><p class="note">${esc(s.name)} · ${esc(t.name)}. Marca los productos que van en este estante.</p><p class="note" id="asleft"></p>
    <div class="search"><input id="asq" type="search" placeholder="Buscar producto…" autocomplete="off" aria-label="Buscar producto"></div><div id="asl"></div>`);
  const row=(p,on,other)=>{const ps=S.stores[storeOf(p)];return `<label class="check asrow"><input type="checkbox" data-as="${esc(p.id)}" ${on?'checked':''}> <span><b>${esc(p.name)}</b> <span class="note">${ps?esc(ps.name):'sin súper'}${other?' · ahora en el '+esc(shelfShort(other)):''}</span></span></label>`};
  const list=()=>{
    const all=Object.values(S.products).sort((a,b)=>String(a.name).localeCompare(String(b.name),'es',{sensitivity:'base'}));
    const cur=p=>p.spot&&p.spot[k],shelfX=id=>(t.shelves||[]).find(y=>y.id===id);
    const here=all.filter(p=>cur(p)===x.id),free=all.filter(p=>!shelfX(cur(p))),else_=all.filter(p=>cur(p)!==x.id&&shelfX(cur(p)));
    const m=p=>!q||norm(p.name).includes(norm(q));
    sh.querySelector('#asleft').textContent=free.length?'Quedan '+free.length+' producto'+(free.length>1?'s':'')+' sin estante en esta tienda.':'Todos tus productos tienen estante en esta tienda.';
    let h='';const H=here.filter(m),F=free.filter(m),E=q?else_.filter(m):[];
    if(H.length)h+=`<div class="cat">En este estante · ${H.length}</div>`+H.map(p=>row(p,true)).join('');
    if(F.length)h+=`<div class="cat">Sin estante · ${F.length}</div>`+F.map(p=>row(p,false)).join('');
    if(E.length)h+=`<div class="cat">En otros estantes</div>`+E.map(p=>row(p,false,shelfX(cur(p)))).join('');
    if(!q&&else_.length)h+=`<p class="note">${else_.length} producto${else_.length>1?'s están':' está'} en otros estantes. Búscalo para moverlo aquí.</p>`;
    const raw=q.trim();if(raw&&!dupOf(raw))h+=`<div class="btns"><button class="btn small" data-ascreate>Crear «${esc(raw)}» y ponerlo en este estante</button></div>`;
    sh.querySelector('#asl').innerHTML=h||'<p class="note">No hay productos así.</p>';
    const cb=sh.querySelector('[data-ascreate]');if(cb)cb.onclick=()=>productSheet(null,{name:raw,store:sid,spot:{[k]:x.id},onSaved:p=>{const sp=Object.assign({},p.spot||{});if(!sp[k]){sp[k]=x.id;upd(p,{spot:sp})}assignSheet(sid,tid,shelfId,ao)}});
  };
  sh.querySelector('#asq').oninput=e=>{q=e.target.value;list()};
  sh.addEventListener('change',e=>{const c=e.target.closest('[data-as]');if(!c)return;const p=S.products[c.dataset.as];const sp=Object.assign({},p.spot||{});if(c.checked)sp[k]=x.id;else if(sp[k]===x.id)delete sp[k];upd(p,{spot:sp});list()});
  sh.querySelector('[data-back]').onclick=()=>mapSheet(sid,ao.place?{place:true}:{pick:x.id});
  list();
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

function productSheet(p,preset){
  const isNew=!p;
  p=p?clone(p):{id:uid(),name:preset&&preset.name||'',days:7,last:iso(today()),store:preset&&preset.store||(storeList()[0]||{}).id||'',spot:Object.assign({},preset&&preset.spot||{}),note:''};
  const ss=storeList();
  const sh=openSheet(`<h2>${isNew?'Nuevo producto':'Editar producto'}</h2><form>
    <div class="field"><label for="pn">Nombre</label><input id="pn" value="${esc(p.name)}" required ${isNew?'autofocus':''}></div>
    <div class="field"><span class="lbl">¿Cuánto te dura?</span><div class="daysbox"><button type="button" class="step" data-d="-1" aria-label="Menos">−</button><input id="pd" type="number" inputmode="numeric" min="0" value="${esc(p.days||0)}" aria-label="Días"><button type="button" class="step" data-d="1" aria-label="Más">+</button><span>días</span></div>
      <div class="chips">${[3,7,14,21,30,60,90].map(d=>`<button type="button" class="chip" data-pre="${d}">${d<30?d+' días':d===30?'1 mes':(d/30)+' meses'}</button>`).join('')}<button type="button" class="chip" data-pre="0">Solo a mano</button></div></div>
    <div class="field"><span class="lbl">Temporada</span><p class="note" style="margin:0 0 4px">Marca los meses en que lo compras. Sin marcar = todo el año.</p><div class="months">${'EFMAMJJASOND'.split('').map((l,i)=>`<button type="button" class="chip mon" data-m="${i+1}" aria-pressed="${(p.season||[]).includes(i+1)}" aria-label="${MN[i]}">${l}</button>`).join('')}</div></div>
    <div class="field"><label for="pc">Categoría de casa</label><select id="pc">${catOptions(p.cat)}</select><input id="pcn" placeholder="Nombre de la categoría de casa nueva" aria-label="Nombre de la categoría de casa nueva" hidden style="margin-top:8px"></div>
    <div class="field"><label for="ps">Súper donde lo compras</label><select id="ps">${storeOptions(p.store,true)}</select></div>
    <div id="spots"></div>
    <div class="field"><label for="pb">Última vez que lo compraste</label><input id="pb" type="date" value="${esc(p.last||'')}"></div>
    <div class="field"><span class="lbl">Foto (opcional)</span><div class="photo"><img id="pimg" alt="" ${okImg(p.img)?`src="${p.img}"`:'hidden'}><label class="btn small ghost" style="display:inline-flex;align-items:center">${okImg(p.img)?'Cambiar foto':'Hacer foto o elegir'}<input type="file" id="pfile" accept="image/*" hidden></label><button type="button" class="btn small ghost" id="pdel" ${okImg(p.img)?'':'hidden'}>Quitar</button></div></div>
    <div class="field"><label for="po">Nota (marca, cantidad…)</label><input id="po" value="${esc(p.note||'')}"></div>
    ${isNew?`<label class="check"><input type="checkbox" id="pw" ${preset&&preset.want?'checked':''}> Ponerlo en la lista de esta semana</label>`:''}
    <div class="btns"><button class="btn" type="submit">Guardar</button><button class="btn ghost" type="button" data-x>Cancelar</button>${isNew?'':'<button class="btn danger" type="button" data-del>Eliminar</button>'}</div></form>`);
  const pd=sh.querySelector('#pd');
  sh.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{pd.value=stepDays(pd.value,+b.dataset.d)});
  sh.querySelectorAll('[data-pre]').forEach(b=>b.onclick=()=>{pd.value=b.dataset.pre});
  const pc=sh.querySelector('#pc'),pcn=sh.querySelector('#pcn');pc.onchange=()=>{pcn.hidden=pc.value!=='__new';if(!pcn.hidden)pcn.focus()};
  const spots=Object.assign({},p.spot||{});
  const keepSpots=()=>sh.querySelectorAll('[data-spot]').forEach(x=>{spots[x.dataset.spot]=x.value});
  const spotField=(s,t,many)=>{const k=spotKey(s.id,t),v=spots[k]||'';return `<div class="field"><label for="sp-${esc(k)}">Estante en ${esc(s.name)}${many?' · '+esc(t.name):''}</label><select id="sp-${esc(k)}" data-spot="${esc(k)}">${shelfOptions(t,v)}</select>${(t.shelves||[]).length?'':'<p class="note" style="margin:4px 0 0">Esta tienda aún no tiene estantes. Se dibujan en su mapa.</p>'}</div>`};
  const drawSpots=()=>{keepSpots();const main=sh.querySelector('#ps').value;const box=sh.querySelector('#spots');
    const fields=s=>tiendas(s).map(t=>spotField(s,t,tiendas(s).length>1)).join('');
    const ms=S.stores[main],others=storeList().filter(s=>s.id!==main);
    box.innerHTML=(ms?fields(ms):'')+(others.length?`<details class="more"><summary>Estante en otros súper</summary>${others.map(fields).join('')}</details>`:'');};
  sh.querySelector('#ps').onchange=drawSpots;drawSpots();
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
      d2.querySelector('[data-dx]').onclick=()=>productSheet(isNew?null:S.products[p.id],isNew?Object.assign({},preset,{name,want:wantIt}):undefined);
      return;
    }
    p.name=name;p.days=Math.max(0,parseInt(pd.value,10)||0);p.store=sh.querySelector('#ps').value;
    p.last=sh.querySelector('#pb').value||null;p.note=sh.querySelector('#po').value.trim();
    p.img=img;
    p.season=[...sh.querySelectorAll('[data-m][aria-pressed=true]')].map(b=>+b.dataset.m);
    let cat=pc.value;
    if(cat==='__new'){const n=pcn.value.trim();if(!n){pcn.focus();return}const ex=catList().find(c=>key(c.name)===key(n));if(ex)cat=ex.id;else{cat=newCatId(n);if(catList().some(c=>c.id===cat))cat='k-'+uid();saveCats(catList().concat([{id:cat,name:n}]))}}
    p.cat=cat||null;
    keepSpots();p.spot={};
    Object.entries(spots).forEach(([k,v])=>{if(v&&S.stores[k.split(':')[0]])p.spot[k]=v});
    if(isNew){p.want=!!(sh.querySelector('#pw')&&sh.querySelector('#pw').checked);if(p.want)Object.assign(p,wantCh());p.created=iso(today())}
    else if(S.products[p.id]&&S.products[p.id].last!==p.last)p.snooze=null;
    closeSheet();save('products',p.id,p);toast(isNew?'Producto creado':'Guardado');if(isNew&&preset&&preset.onSaved)preset.onSaved(S.products[p.id]);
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
    ${(()=>{const sid=storeOf(p),st=S.stores[sid];if(!st)return'';const t=tienda(st),x=shelfOf(p,sid);
      return `<div class="field"><label for="ia">Estante en ${esc(st.name)}${tiendas(st).length>1?' · '+esc(t.name):''}</label><select id="ia">${shelfOptions(t,x&&x.id)}</select>
        <p class="note" style="margin:4px 0 0">${(t.shelves||[]).length?'Si lo han cambiado de sitio, elige el estante nuevo.':'Esta tienda aún no tiene estantes. Se dibujan en su mapa.'}</p></div>`})()}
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
  const ia=sh.querySelector('#ia');if(ia){const sid=storeOf(p),k=spotKey(sid,tienda(S.stores[sid]));
    const setSpot=v=>{const cur=S.products[p.id];const sp=Object.assign({},cur.spot||{});if(v)sp[k]=v;else delete sp[k];upd(cur,{spot:sp})};
    ia.onchange=e=>{const v=e.target.value;setSpot(v);const x=(tienda(S.stores[sid]).shelves||[]).find(y=>y.id===v);toast(x?p.name+' ahora está en el '+shelfName(x).toLowerCase():'Sin estante')};
  }
  sh.querySelector('#is').onchange=e=>{upd(p,{store:e.target.value});const s=S.stores[e.target.value];toast(s?'Desde ahora lo comprarás en '+s.name:'Sin súper asignado')};
  const uw=sh.querySelector('[data-unwant]');if(uw)uw.onclick=()=>{closeSheet();upd(p,{want:false})};
  sh.querySelector('[data-edit]').onclick=()=>productSheet(S.products[p.id]);
  const mb=sh.querySelector('[data-map]');if(mb)mb.onclick=()=>mapSheet(storeOf(p),{find:p.id,inv:false});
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
/* ---------- minimapa: estantes numerados por tienda ---------- */
function blockFor(p,sid){const x=shelfOf(p,sid);return x&&x.x!=null?x.id:null}
const hits=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
function clash(t,r,except){const cols=t.cols||8,rows=t.rows||10;
  if(r.x<1||r.y<1||r.x+r.w-1>cols||r.y+r.h-1>rows)return 'No cabe ahí: se sale del plano.';
  const o=(t.shelves||[]).find(x=>x.id!==except&&x.x!=null&&hits(r,x));if(o)return 'Ahí ya está el estante '+o.n+'. Los estantes no se pueden pisar.';
  if(except!=='door'&&t.door&&hits(r,t.door))return 'Ahí está la entrada.';
  if(except==='door'&&(t.shelves||[]).some(x=>x.x!=null&&hits(r,x)))return 'La entrada no puede pisar un estante.';
  return null}
function mapZoom(){let z=56;try{z=+localStorage.getItem('compras-zoom')||56}catch(e){}return Math.max(32,Math.min(110,z))}
function mapSheet(sid,o){
  o=o||{};if(!S.stores[sid])return;
  if(o.tienda&&o.tienda!==tienda(S.stores[sid]).id)updStore(S.stores[sid],{activeMap:o.tienda});
  if(o.inv!=null)S.mapInv=!!o.inv;const inv=!!S.mapInv&&!o.place;
  let placing=!!o.place,edit=!!o.edit,mode=null,sel=null,corner=null,q='',pick=o.pick||(o.find?(shelfOf(S.products[o.find],sid)||{}).id||null:null);
  const sh=openSheet(`<div class="maphead"><h2></h2><button class="mini" data-x aria-label="Cerrar">✕</button></div><div id="brs"></div><div id="mapctl"></div><div class="zoombar"><span class="note">Tamaño</span><button class="mini" data-zoom="-1" aria-label="Más pequeño">−</button><span class="note" id="zl"></span><button class="mini" data-zoom="1" aria-label="Más grande">+</button></div><div class="mapwrap"><div class="map" id="map"></div></div><div id="mapinfo"></div><div id="pop" class="pop" hidden></div>`);
  sh.classList.add('wide');
  const T=()=>tienda(S.stores[sid]);
  const draw=()=>{
    const s=S.stores[sid];if(!s){closeSheet();return}
    const t=T(),shs=t.shelves||[],byId=id=>shs.find(x=>x.id===id);
    if(sel&&!byId(sel))sel=null;if(pick&&!byId(pick))pick=null;
    sh.querySelector('h2').textContent=(edit?'Editar mapa · ':placing?'Colocar productos · ':inv?'Estanterías · ':'Mapa de la compra · ')+s.name;
    const ts=tiendas(s);
    let bh=`<div class="branches">${ts.map(b=>`<button class="chip" data-br="${esc(b.id)}" aria-pressed="${b.id===t.id}">${esc(b.name)}</button>`).join('')}<button class="chip" data-bradd>+ Otra tienda</button></div>`;
    if(edit)bh+=`<div class="btns" style="margin-top:4px"><button class="mini" data-brren>Renombrar «${esc(t.name)}»</button>${ts.length>1?'<button class="mini" data-brdel>Eliminar esta tienda</button>':''}</div>`;
    sh.querySelector('#brs').innerHTML=bh;
    const items=Object.values(S.products).filter(p=>storeOf(p)===sid&&status(p).in);
    const cnt={};if(placing||inv)Object.values(S.products).forEach(p=>{const x=shelfOf(p,sid,t);if(x)cnt[x.id]=(cnt[x.id]||0)+1});else items.forEach(p=>{const x=shelfOf(p,sid,t);if(x&&!status(p).got)cnt[x.id]=(cnt[x.id]||0)+1});
    const found=q?Object.values(S.products).filter(p=>norm(p.name).includes(norm(q))).map(p=>(shelfOf(p,sid,t)||{}).id).filter(Boolean):[];
    const c=sh.querySelector('#mapctl');
    if(edit){
      const cur=sel&&byId(sel);
      let msg='Toca un estante del mapa para ponerle nombre, moverlo o eliminarlo.';
      if(mode&&mode.startsWith('move:'))msg='Toca la casilla donde quieres la esquina de arriba a la izquierda del estante '+((byId(mode.slice(5))||{}).n||'')+'. Mantiene su tamaño.';
      else if(mode){const what=mode==='new'?'del estante '+nextN(t):mode==='door'?'de la entrada':'del estante '+((byId(mode.slice(5))||{}).n||'');msg=corner?'Ahora toca la esquina de abajo a la derecha '+what+'.':'Toca la esquina de arriba a la izquierda '+what+'.'}
      c.innerHTML=`<div class="btns" style="margin-top:0"><button class="btn small" data-mnew>+ Estante ${nextN(t)}</button><button class="btn small ghost" data-mdoor>${t.door?'Mover la entrada':'Poner la entrada'}</button>${mode?'<button class="btn small ghost" data-mcancel>Cancelar</button>':''}<button class="btn small ghost" data-done>Listo</button></div>
        <p class="note" id="mstep"><b>${esc(msg)}</b></p>
        ${cur&&!mode?`<div class="scard" style="margin:6px 0"><h3>Estante ${cur.n}</h3><p class="note" style="margin:2px 0 0">El número ${cur.n} es su referencia y no cambia.</p><div class="field"><label for="shn">Nombre (opcional)</label><input id="shn" value="${esc(cur.name||'')}" placeholder="Ej. Neveras, Pasillo de la leche"></div><div class="btns"><button class="btn small" data-shsave>Guardar nombre</button><button class="btn small ghost" data-shmv>Mover</button><button class="btn small ghost" data-shmove>Cambiar tamaño</button><button class="btn small danger" data-shdel>Eliminar</button></div><div class="btns" style="margin-top:6px"><span class="note" style="align-self:center">Mover un paso</span><button class="mini" data-nudge="-1,0" aria-label="Izquierda">←</button><button class="mini" data-nudge="0,-1" aria-label="Arriba">↑</button><button class="mini" data-nudge="0,1" aria-label="Abajo">↓</button><button class="mini" data-nudge="1,0" aria-label="Derecha">→</button></div></div>`:''}
        <div class="btns" style="margin-top:4px"><span class="note" style="align-self:center">Tamaño del plano</span><button class="mini" data-gs="c-">− ancho</button><button class="mini" data-gs="c+">+ ancho</button><button class="mini" data-gs="r-">− largo</button><button class="mini" data-gs="r+">+ largo</button></div>`;
    }else if(!c.querySelector('#mq'))c.innerHTML=`<div class="search"><input id="mq" type="search" placeholder="¿Dónde está…?" value="${esc(q)}" autocomplete="off" aria-label="Buscar producto en el mapa"></div>`;
    const map=sh.querySelector('#map'),cols=t.cols||8,rows=t.rows||10;
    const Z=mapZoom();map.style.gridTemplateColumns=`repeat(${cols},${Z}px)`;map.style.gridTemplateRows=`repeat(${rows},${Math.round(Z*.8)}px)`;map.style.width='max-content';map.style.aspectRatio='';sh.querySelector('#zl').textContent=Math.round(Z/56*100)+'%';
    let g='';
    if(edit)for(let y=1;y<=rows;y++)for(let x=1;x<=cols;x++)g+=`<button class="cell ${corner&&corner.x===x&&corner.y===y?'on':''}" data-cx="${x}" data-cy="${y}" style="grid-column:${x};grid-row:${y}" aria-label="Casilla ${x},${y}"></button>`;
    if(t.door)g+=`<div class="blk door ${t.door.h>t.door.w?'vt':''}" style="grid-column:${t.door.x}/span ${t.door.w};grid-row:${t.door.y}/span ${t.door.h}"><span>Entrada</span></div>`;
    shs.filter(x=>x.x!=null).forEach(x=>{const n=cnt[x.id]||0,isH=found.includes(x.id)||x.id===pick;
      g+=`<button class="blk ${x.w*x.h<2?(x.name?'tiny named':'tiny'):x.w>x.h?'hz':x.h>x.w?'vt':''} ${n&&!edit?'has':''} ${isH&&!edit?'hl':''} ${edit&&x.id===sel?'sel':''}" data-blk="${esc(x.id)}" style="grid-column:${x.x}/span ${x.w};grid-row:${x.y}/span ${x.h}" aria-label="${esc(shelfName(x))}"><span class="bn">${x.n}</span>${x.name?`<span>${esc(x.name)}</span>`:''}${n&&!edit?`<b>${n}</b>`:''}</button>`});
    map.innerHTML=g;
    let inf='',pop='';
    if(!edit){
      if(!shs.length)inf=`<div class="empty">Esta tienda aún no tiene estantes.<div class="btns" style="justify-content:center"><button class="btn" data-medit>Dibujar el mapa</button></div></div>`;
      else if(placing){const left=Object.values(S.products).filter(p=>!shelfOf(p,sid,t)).length;
        inf+=`<p class="note">Toca un estante para elegir qué productos van en él. El número de cada estante es cuántos productos tiene.</p><p class="note"><b>${left?'Quedan '+left+' producto'+(left>1?'s':'')+' sin estante en esta tienda.':'Todos tus productos tienen estante en esta tienda.'}</b></p><div class="btns"><button class="btn small ghost" data-medit>Editar mapa</button><button class="btn small" data-pdone>Terminar</button></div>`}
      else{
        if(pick)inf+=`<p class="note">Toca otro estante, o cierra la ventana para volver al mapa.</p>`;
        if(pick&&inv){const x=byId(pick);
          const here=Object.values(S.products).filter(p=>(shelfOf(p,sid,t)||{}).id===pick).sort((a,b)=>String(a.name).localeCompare(String(b.name),'es',{sensitivity:'base'}));
          pop=`<div class="pophead"><h3 class="mh">${esc(shelfName(x))}</h3><button class="popx" data-popx aria-label="Cerrar">✕</button></div><p class="note" style="margin:0">${here.length?here.length+(here.length>1?' productos':' producto')+' en este estante.':'Este estante aún no tiene productos.'}</p>`+here.map(p=>{const ps=S.stores[storeOf(p)],c=catOf(p);return `<div class="row"><button class="main" style="padding-left:14px" data-act="edit" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${ps?esc(ps.name):'Sin súper'}${c?' · '+esc(c.name):''}</small></button></div>`}).join('')+`<div class="btns"><button class="btn small" data-assign="${esc(pick)}">Asignar productos a este estante</button></div>`;
        }else if(pick){const x=byId(pick);
          const here=Object.values(S.products).filter(p=>storeOf(p)===sid&&status(p).in&&(shelfOf(p,sid,t)||{}).id===pick).sort((a,b)=>(status(a).got?1:0)-(status(b).got?1:0)||catIdx(a)-catIdx(b)||String(a.name).localeCompare(b.name));
          const pn=here.filter(p=>!status(p).got).length;
          pop=`<div class="pophead"><h3 class="mh">${esc(shelfName(x))}</h3><button class="popx" data-popx aria-label="Cerrar">✕</button></div>`;pop+=`<p class="note" style="margin:0">${here.length?(pn?'Tienes que coger '+pn+(pn>1?' productos':' producto')+' aquí.':'Ya lo tienes todo de este estante.'):''}</p>`+(here.length?here.map(p=>rowHtml(p,status(p),sid,true)).join(''):'<p class="note">Nada de tu lista en este estante.</p>')+`<div class="btns"><button class="btn small" data-assign="${esc(pick)}">Asignar productos a este estante</button></div>`;
        }else if(q){
          const ps=Object.values(S.products).filter(p=>norm(p.name).includes(norm(q)));
          inf+=ps.length?ps.slice(0,8).map(p=>{const x=shelfOf(p,sid,t);return `<p class="note">${esc(p.name)}: ${x?'<b>'+esc(shelfName(x))+'</b>':'sin estante en esta tienda'}</p>`}).join(''):'<p class="note">No hay ningún producto así.</p>';
        }else if(inv)inf+=`<p class="note">Ves <b>todos tus productos</b>, estén o no en la lista: el número de cada estante es cuántos productos tiene. Toca uno para verlos.</p>`;
        else inf+=`<p class="note">Ves <b>la lista de la compra</b>: en naranja, los estantes con cosas de tu lista y cuántas te faltan. Toca un estante para ver qué hay o para asignarle productos.</p>`;
        if(inv){const lostA=Object.values(S.products).filter(p=>storeOf(p)===sid&&!shelfOf(p,sid,t)).length;if(lostA)inf+=`<p class="note">${lostA} producto${lostA>1?'s':''} de este súper sin estante en esta tienda.</p>`}
        else{const lost=items.filter(p=>!shelfOf(p,sid,t)&&!status(p).got).length;
        if(lost)inf+=`<p class="note">${lost} producto${lost>1?'s':''} de la lista sin estante en esta tienda.</p>`}
        inf+=`<div class="btns"><button class="btn small ghost" data-medit>Editar mapa</button></div>`;
      }
    }
    sh.querySelector('#mapinfo').innerHTML=inf;
    const pe=sh.querySelector('#pop');pe.innerHTML=pop?`<div class="popbg" data-popx></div><div class="popcard" role="dialog" aria-modal="true">${pop}</div>`:'';pe.hidden=!pop;
    bind(t);
  };
  const bind=t=>{
    const g1=x=>sh.querySelector(x);
    sh.querySelectorAll('[data-br]').forEach(b=>b.onclick=()=>{if(b.dataset.br===t.id)return;sel=null;mode=null;corner=null;pick=null;updStore(S.stores[sid],{activeMap:b.dataset.br});setTimeout(draw,0);toast('Usando el mapa de '+b.textContent)});
    const ba=g1('[data-bradd]');if(ba)ba.onclick=async()=>{const n=await askText('Nueva tienda de '+S.stores[sid].name,'','Ej. Mercadona del centro');if(n)updTienda(sid,{id:'m'+uid(),name:n,cols:8,rows:10,shelves:[],door:null});mapSheet(sid,{edit:!!n||edit})};
    const br=g1('[data-brren]');if(br)br.onclick=async()=>{const n=await askText('Nombre de esta tienda',t.name);if(n)updTienda(sid,Object.assign(clone(t),{name:n}));mapSheet(sid,{edit:true})};
    const bd=g1('[data-brdel]');if(bd)bd.onclick=async()=>{const ok=await askConfirm('Eliminar «'+t.name+'»','Se borran el mapa y los estantes de esta tienda. Los productos y sus categorías de casa no cambian.');const s=S.stores[sid];if(ok){const ts=tiendas(s).filter(x=>x.id!==t.id);updStore(s,{maps:ts,activeMap:ts[0].id})}mapSheet(sid,{edit:true})};
    const mn=g1('[data-mnew]');if(mn)mn.onclick=()=>{mode='new';sel=null;corner=null;draw()};
    const md=g1('[data-mdoor]');if(md)md.onclick=()=>{mode='door';sel=null;corner=null;draw()};
    const mc=g1('[data-mcancel]');if(mc)mc.onclick=()=>{mode=null;corner=null;draw()};
    const dn=g1('[data-done]');if(dn)dn.onclick=()=>{edit=false;sel=null;mode=null;corner=null;draw()};
    const ss=g1('[data-shsave]');if(ss)ss.onclick=()=>{const tt=clone(t);tt.shelves.find(x=>x.id===sel).name=g1('#shn').value.trim();updTienda(sid,tt);toast('Guardado');draw()};
    const mv=g1('[data-shmv]');if(mv)mv.onclick=()=>{mode='move:'+sel;corner=null;draw()};
    sh.querySelectorAll('[data-nudge]').forEach(b=>b.onclick=()=>{const [dx,dy]=b.dataset.nudge.split(',').map(Number);const tt=clone(t),sx=tt.shelves.find(z=>z.id===sel);if(!sx)return;
      const r={x:sx.x+dx,y:sx.y+dy,w:sx.w,h:sx.h},err=clash(tt,r,sx.id);if(err){toast(err);return}Object.assign(sx,r);updTienda(sid,tt);draw()});
    const sm=g1('[data-shmove]');if(sm)sm.onclick=()=>{mode='draw:'+sel;corner=null;draw()};
    const sd=g1('[data-shdel]');if(sd)sd.onclick=async()=>{const x=t.shelves.find(y=>y.id===sel);const k=spotKey(sid,t);const n=Object.values(S.products).filter(p=>p.spot&&p.spot[k]===x.id).length;
      if(await askConfirm('Eliminar el estante '+x.n,(n?n+' productos se quedarán sin estante en esta tienda. ':'')+'El número '+x.n+' quedará libre para el próximo estante que dibujes.')){const tt=clone(tienda(S.stores[sid]));tt.maxN=0;tt.shelves=tt.shelves.filter(y=>y.id!==x.id);updTienda(sid,tt);Object.values(S.products).filter(p=>p.spot&&p.spot[k]===x.id).forEach(p=>{const sp=Object.assign({},p.spot);delete sp[k];upd(p,{spot:sp})})}
      mapSheet(sid,{edit:true})};
    sh.querySelectorAll('[data-gs]').forEach(b=>b.onclick=()=>{const tt=clone(t),k=b.dataset.gs;tt.cols=tt.cols||8;tt.rows=tt.rows||10;
      if(k==='c+')tt.cols=Math.min(16,tt.cols+1);if(k==='c-')tt.cols=Math.max(3,tt.cols-1);if(k==='r+')tt.rows=Math.min(24,tt.rows+1);if(k==='r-')tt.rows=Math.max(3,tt.rows-1);
      const out=(tt.shelves||[]).filter(x=>x.x!=null).concat(tt.door?[tt.door]:[]).some(x=>x.x+x.w-1>tt.cols||x.y+x.h-1>tt.rows);
      if(out){toast('No se puede hacer más pequeño: hay estantes en el borde. Muévelos antes.');return}
      updTienda(sid,tt);draw()});
    sh.querySelectorAll('[data-medit]').forEach(b=>b.onclick=()=>{edit=true;pick=null;draw()});
    const pd=g1('[data-pdone]');if(pd)pd.onclick=closeSheet;
    const as=g1('[data-assign]');if(as)as.onclick=()=>assignSheet(sid,t.id,as.dataset.assign);
    const mq=g1('#mq');if(mq)mq.oninput=e=>{q=e.target.value;pick=null;draw()};
  };
  sh.addEventListener('click',e=>{
    if(e.target.closest('[data-popx]')){pick=null;draw();return}
    const cell=e.target.closest('[data-cx]'),blk=e.target.closest('[data-blk]');
    if(edit&&mode&&(cell||blk)){
      const t=T(),map=sh.querySelector('#map').getBoundingClientRect(),cols=t.cols||8,rows=t.rows||10;
      const x=cell?+cell.dataset.cx:Math.max(1,Math.min(cols,Math.floor((e.clientX-map.left)/map.width*cols)+1)),y=cell?+cell.dataset.cy:Math.max(1,Math.min(rows,Math.floor((e.clientY-map.top)/map.height*rows)+1));
      const except=mode==='door'?'door':mode.startsWith('draw:')||mode.startsWith('move:')?mode.slice(5):null;
      if(mode.startsWith('move:')){const tt=clone(t),sx=(tt.shelves||[]).find(z=>z.id===except);if(!sx){mode=null;draw();return}
        const r={x,y,w:sx.w,h:sx.h},err=clash(tt,r,except);if(err){toast(err);return}
        Object.assign(sx,r);sel=sx.id;mode=null;updTienda(sid,tt);draw();return}
      if(!corner){const err=clash(t,{x,y,w:1,h:1},except);if(err){toast(err);return}corner={x,y};draw();return}
      const r={x:Math.min(x,corner.x),y:Math.min(y,corner.y),w:Math.abs(x-corner.x)+1,h:Math.abs(y-corner.y)+1};
      const err=clash(t,r,except);if(err){toast(err);corner=null;draw();return}
      const tt=clone(t);tt.shelves=tt.shelves||[];
      if(mode==='new'){const id='e'+uid();tt.shelves.push(Object.assign({id,n:nextN(tt),name:''},r));sel=id;toast('Estante '+nextN(t)+' creado')}
      else if(mode==='door')tt.door=r;
      else{const sx=tt.shelves.find(z=>z.id===mode.slice(5));if(sx){Object.assign(sx,r);sel=sx.id}}
      corner=null;mode=null;updTienda(sid,tt);draw();return;
    }
    if(edit&&blk){sel=blk.dataset.blk;draw();return}
    if(!edit&&blk&&placing){assignSheet(sid,T().id,blk.dataset.blk,{place:true});return}
    if(!edit&&blk){pick=blk.dataset.blk===pick?null:blk.dataset.blk;draw();return}
    if(e.target.closest('[data-act=tick]'))setTimeout(draw,0);
  });
  sh.querySelectorAll('[data-zoom]').forEach(b=>b.onclick=()=>{const z=Math.max(32,Math.min(110,mapZoom()+12*+b.dataset.zoom));try{localStorage.setItem('compras-zoom',z)}catch(e){}draw()});
  sh.querySelector('[data-x]').onclick=closeSheet;
  draw();
  if(o.find||o.pick){const b=sh.querySelector('.blk.hl');b&&b.scrollIntoView({block:'center'})}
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
  upd(p,{gotFor:shopI,prevLast:p.last||null,prevWant:!!p.want,prevSnooze:p.snooze||null,last:iso(shopNow()),want:false,snooze:null});
}

function xSet(X,iid,val){const items=Object.assign({},X.items||{});if(val)items[iid]=val;else delete items[iid];S.extras[X.id]=Object.assign({},X,{items});render();
  updateDoc(doc(fs,'hogares',H,'extras',X.id),{['items.'+iid]:val||deleteField()}).catch(fail)}
function xAddPid(xid,p){const X=S.extras[xid];if(X&&p&&!Object.values(X.items||{}).some(i=>i.pid===p.id))xSet(X,'i'+uid(),{pid:p.id,name:p.name,got:false})}
function xCreateProduct(xid,name){productSheet(null,{name,onSaved:p=>{xAddPid(xid,p);toast(p.name+' guardado en tus productos y añadido a la lista')}})}
function xPickSheet(xid){let q='';
  const sh=openSheet(`<h2>Elegir de mis productos</h2><p class="note">Marca lo que quieres en esta lista. No cambia la lista semanal.</p>
    <div class="search"><input id="xpq" type="search" placeholder="Buscar producto…" autocomplete="off" aria-label="Buscar producto"></div><div id="xpl"></div>
    <div class="btns"><button class="btn" data-x>Listo</button></div>`);
  const draw=()=>{const X=S.extras[xid];if(!X){closeSheet();return}const inX={};Object.entries(X.items||{}).forEach(([iid,i])=>{if(i.pid)inX[i.pid]=iid});
    const ps=Object.values(S.products).filter(p=>!q||norm(p.name).includes(norm(q))).sort((a,b)=>catIdx(a)-catIdx(b)||String(a.name).localeCompare(b.name));
    let h='',lc=null;ps.forEach(p=>{const c=catOf(p),cn=c?c.name:'Sin categoría de casa';if(cn!==lc){lc=cn;h+=`<div class="cat">${esc(cn)}</div>`}const s=S.stores[storeOf(p)];
      h+=`<label class="check asrow"><input type="checkbox" data-xp="${esc(p.id)}" ${inX[p.id]?'checked':''}> <span><b>${esc(p.name)}</b>${s?` <span class="note">${esc(s.name)}</span>`:''}</span></label>`});
    const raw=q.trim();if(raw&&!dupOf(raw))h+=`<div class="btns"><button class="btn small" data-xcreate>Guardar «${esc(raw)}» en mis productos y añadirlo</button></div>`;
    sh.querySelector('#xpl').innerHTML=h||'<p class="note">No hay productos así.</p>';
    const xc=sh.querySelector('[data-xcreate]');if(xc)xc.onclick=()=>xCreateProduct(xid,raw)};
  sh.querySelector('#xpq').oninput=e=>{q=e.target.value;draw()};
  sh.addEventListener('change',e=>{const c=e.target.closest('[data-xp]');if(!c)return;const X=S.extras[xid];if(!X)return;const p=S.products[c.dataset.xp];
    const cur=Object.entries(X.items||{}).find(([,i])=>i.pid===p.id);
    if(c.checked&&!cur)xSet(X,'i'+uid(),{pid:p.id,name:p.name,got:false});else if(!c.checked&&cur)xSet(X,cur[0],null)});
  sh.querySelector('[data-x]').onclick=closeSheet;draw()}
function xFreeSheet(xid){
  const sh=openSheet(`<h2>Producto nuevo</h2><p class="note">Solo para esta lista: no se guarda en tus productos ni afecta a nada más.</p><form>
    <div class="field"><label for="xfn">Nombre</label><input id="xfn" required autofocus></div>
    <div class="field"><label for="xfs">Súper (opcional)</label><select id="xfs">${storeOptions('',true)}</select></div>
    <div class="field"><label for="xfo">Nota (cantidad, marca…)</label><input id="xfo"></div>
    <label class="check"><input type="checkbox" id="xfsave"> Guardarlo también en mis productos</label>
    <div class="btns"><button class="btn" type="submit">Añadir</button><button class="btn ghost" type="button" data-x>Cancelar</button></div></form>`);
  sh.querySelector('[data-x]').onclick=closeSheet;
  sh.querySelector('form').onsubmit=e=>{e.preventDefault();const X=S.extras[xid];const n=sh.querySelector('#xfn').value.trim().replace(/\s+/g,' ');if(!X||!n)return;
    if(sh.querySelector('#xfsave').checked){const d=dupOf(n);if(d){closeSheet();xAddPid(xid,d);toast('Ya tenías «'+d.name+'» en tus productos: añadido a la lista');return}xCreateProduct(xid,n);return}
    xSet(X,'i'+uid(),{name:n,got:false,store:sh.querySelector('#xfs').value||null,note:sh.querySelector('#xfo').value.trim()});closeSheet();toast(n+' añadido')}}
async function act(el){
  const a=el.dataset.act,id=el.dataset.id,p=S.products[id],s=S.stores[id];
  const ci=+el.dataset.c,si=+el.dataset.s;
  switch(a){
    case 'shopdone':{
      /* la compra que se cierra: si estás hasta 3 días después del día de compra anterior y no estaba cerrada, cuenta como esa (compra con retraso) */
      const cur=shopDate(),dn=S.hogar&&S.hogar.doneFor;
      const closed=shopNow(),nx=add(closed,7);
      const left=Object.values(S.products).filter(p=>{const st=status(p);return st.in&&!st.got}).length;
      if(!await askConfirm('Compra finalizada','Se cierra la compra del '+fmt(closed)+' y pasas a la del '+fmt(nx)+'.'+(left?' '+left+(left>1?' productos sin coger seguirán':' producto sin coger seguirá')+' en la lista.':''),'Finalizar'))break;
      if(iso(closed)!==iso(cur))Object.values(S.products).filter(p=>p.gotFor===iso(cur)).forEach(p=>upd(p,Object.assign({gotFor:iso(closed)},p.last&&p.last>iso(closed)?{last:iso(closed),lastReal:p.last}:{})));
      const ch={doneFor:iso(closed),closedFor:null,undoDone:{prev:dn||null,from:iso(cur)}};S.hogar=Object.assign({},S.hogar,ch);render();window.scrollTo(0,0);updateDoc(doc(fs,'hogares',H),ch).catch(fail);toast('Ya ves la lista del '+fmt(nx));break}
    case 'shopundo':{const u=S.hogar.undoDone,dn=S.hogar.doneFor;let ch;
      if(u){if(u.from!==dn)Object.values(S.products).filter(p=>p.gotFor===dn).forEach(p=>upd(p,{gotFor:u.from}));ch={doneFor:u.prev,undoDone:null}}
      else ch={doneFor:null,undoDone:null};
      S.hogar=Object.assign({},S.hogar,ch);render();window.scrollTo(0,0);updateDoc(doc(fs,'hogares',H),ch).catch(fail);toast('Vuelves a la compra del '+fmt(shopDate()));break}
    case 'close':updateDoc(doc(fs,'hogares',H),{closedFor:iso(shopDate())}).catch(fail);S.hogar=Object.assign({},S.hogar,{closedFor:iso(shopDate())});render();window.scrollTo(0,0);toast('Lista finalizada');break;
    case 'reopen':updateDoc(doc(fs,'hogares',H),{closedFor:null}).catch(fail);S.hogar=Object.assign({},S.hogar,{closedFor:null});render();break;
    case 'placeby':placeStart();break;
    case 'qsnooze':{if(!p)break;const w=suggestWeeks(p),tg=add(shopDate(),7*w);upd(p,{snooze:iso(tg),want:false});toast(p.name+' pospuesto hasta el '+fmt(tg)+'. Lo tienes abajo, en Pospuestos.');break}
    case 'pview':S.pview=id;try{localStorage.setItem('compras-pview',id)}catch(e){}renderProds();break;
    case 'pstore':S.pstore=id;try{localStorage.setItem('compras-pstore',id)}catch(e){}renderProds();break;
    case 'sortby':S.sortBy=id;try{localStorage.setItem('compras-sort',id)}catch(e){}render();break;
    case 'lv':S.lv=id;try{localStorage.setItem('compras-lv',id)}catch(e){}window.scrollTo(0,0);render();break;
    case 'xnew':{const n=await askText('Nueva lista extraordinaria','','Ej. Cena de Nochevieja');if(n){const xid='x'+uid();const body={name:n,created:new Date().toISOString(),items:{}};S.extras[xid]=Object.assign({id:xid},body);S.lv=xid;render();setDoc(doc(fs,'hogares',H,'extras',xid),body).catch(fail);setTimeout(()=>$('#addq').focus(),50)}break}
    case 'xpick':xPickSheet(id);break;
    case 'xfree':xFreeSheet(id);break;
    case 'xtick':{const X=S.extras[id],it=X&&(X.items||{})[el.dataset.i];if(it)xSet(X,el.dataset.i,Object.assign({},it,{got:!it.got}));break}
    case 'xrm':{const X=S.extras[id];if(X)xSet(X,el.dataset.i,null);break}
    case 'xren':{const X=S.extras[id];if(!X)break;const n=await askText('Nombre de la lista',X.name);if(n){S.extras[id]=Object.assign({},X,{name:n});render();updateDoc(doc(fs,'hogares',H,'extras',id),{name:n}).catch(fail)}break}
    case 'xdrop':{const X=S.extras[id];if(!X)break;if(await askConfirm('Borrar «'+X.name+'»','Se borra esta lista extraordinaria. Tus productos y la lista semanal no cambian.','Borrar')){delete S.extras[id];S.lv='week';render();deleteDoc(doc(fs,'hogares',H,'extras',id)).catch(fail)}break}
    case 'filter':S.filter=id;renderChips();renderList();break;
    case 'tick':p&&tick(p);break;
    case 'item':p&&itemSheet(p);break;
    case 'edit':p&&productSheet(p);break;
    case 'photo':if(p&&okImg(p.img))photoSheet(p);break;
    case 'addopen':S.addOpen=true;renderList();$('#addq').focus();break;
    case 'bannerx':S.newBanner=null;renderList();break;
    case 'notif':if('Notification' in window){Notification.requestPermission().then(()=>renderCfg())}break;
    case 'map':mapSheet(id,{inv:false});break;
    case 'wake':if(p){const st=status(p);if(st.sleep){upd(p,Object.assign(wantCh(),{snooze:null}));toast(p.name+' añadido a la lista')}else{upd(p,{snooze:null});toast(p.name+' despierto')}}break;
    case 'want':p&&upd(p,wantCh());toast('Añadido a la lista');break;
    case 'newprod':productSheet(null,{name:el.dataset.name||''});break;
    case 'dminus':case 'dplus':p&&upd(p,{days:stepDays(p.days,a==='dplus'?1:-1)});break;
    case 'newstore':{const n=await askText('Nuevo supermercado','','Ej. Mercadona');if(n){const ss=storeList();const nid=uid();save('stores',nid,{id:nid,name:n,color:COLORS[ss.length%COLORS.length],order:ss.length?Math.max(...ss.map(x=>x.order||0))+1:0,v:2,maps:[{id:'m1',name:'Principal',cols:8,rows:10,shelves:[],door:null}],activeMap:'m1'})}break}
    case 'srename':{const n=await askText('Renombrar súper',s.name);if(n)updStore(s,{name:n});break}
    case 'scolor':colorSheet(s);break;
    case 'sup':case 'sdown':{const ss=storeList();const i=ss.findIndex(x=>x.id===id);const j=a==='sup'?i-1:i+1;if(ss[j]){ss.splice(j,0,ss.splice(i,1)[0]);ss.forEach((x,k)=>{if((x.order||0)!==k)updStore(x,{order:k})})}break}
    case 'sdel':{if(await askConfirm('Eliminar '+s.name,'Sus productos se quedarán sin súper asignado, pero no se borran.'))remove('stores',id);break}
    case 'cats':catsSheet();break;
    case 'mapt':mapSheet(id,{tienda:el.dataset.t,inv:true});break;
    case 'mappick':mapSheet(id,{pick:el.dataset.shelf,inv:false});break;
    case 'tadd':{const n=await askText('Nueva tienda de '+s.name,'','Ej. Mercadona del centro');if(n){updTienda(id,{id:'m'+uid(),name:n,cols:8,rows:10,shelves:[],door:null});mapSheet(id,{edit:true})}break}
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
  const X=S.extras[S.lv];
  if(X){const its=Object.values(X.items||{}),inX=pid=>its.some(i=>i.pid===pid);
    const m2=Object.values(S.products).filter(p=>norm(p.name).includes(q)).sort((a,b)=>(norm(a.name).startsWith(q)?0:1)-(norm(b.name).startsWith(q)?0:1)||String(a.name).localeCompare(b.name)).slice(0,10);
    const freeHere=its.filter(i=>!i.pid&&norm(i.name).includes(q));
    const exact=m2.some(p=>key(p.name)===key(raw))||freeHere.some(i=>key(i.name)===key(raw));
    drop.innerHTML=(m2.length?'<div class="dh">Tus productos</div>':'')+m2.map(p=>{const s=S.stores[storeOf(p)];return inX(p.id)?`<button data-inlist="1" class="dim"><span>${esc(p.name)}</span><small>✓ ya está en esta lista</small></button>`:`<button data-add="${esc(p.id)}"><span>${esc(p.name)}</span><small>${s?esc(s.name):''} · añadir</small></button>`}).join('')
      +freeHere.map(i=>`<button data-inlist="1" class="dim"><span>${esc(i.name)}</span><small>✓ ya está en esta lista</small></button>`).join('')
      +(exact?'':`${m2.length?'':'<div class="dh">No lo tienes en tus productos</div>'}<button data-xsave="1"><span>Guardar «${esc(raw)}» en mis productos</span><small>y añadirlo</small></button><button data-create="1"><span>Añadir «${esc(raw)}» solo a esta lista</span></button>`);
    drop.hidden=false;return}
  drop.innerHTML=m.map(p=>{const st=status(p);const s=S.stores[storeOf(p)];return `<button data-add="${esc(p.id)}"><span>${esc(p.name)}</span><small>${st.in?'ya en la lista':(s?esc(s.name):'')}</small></button>`}).join('')+(dupOf(raw)?'':`<button data-create="1"><span>Crear «${esc(raw)}»</span></button>`);
  drop.hidden=false;
}
addq.addEventListener('input',renderDrop);addq.addEventListener('keydown',e=>{if(e.key!=='Enter')return;e.preventDefault();renderDrop();const b=drop.querySelector('button[data-add],button[data-inlist],button[data-xsave]');if(b)b.click()});addq.addEventListener('focus',renderDrop);
drop.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const X=S.extras[S.lv];
  if(X){const raw=addq.value.trim().replace(/\s+/g,' ');
    if(b.dataset.inlist){toast('Ya está en esta lista');addq.value='';drop.hidden=true;return}
    if(b.dataset.xsave){xCreateProduct(X.id,raw);addq.value='';drop.hidden=true;return}
    if(b.dataset.add){const p=S.products[b.dataset.add];if(p&&!Object.values(X.items||{}).some(i=>i.pid===p.id))xSet(X,'i'+uid(),{pid:p.id,name:p.name,got:false});}
    else if(raw){const dupe=Object.values(X.items||{}).some(i=>!i.pid&&key(i.name)===key(raw));if(!dupe)xSet(X,'i'+uid(),{name:raw,got:false,store:null})}
    addq.value='';drop.hidden=true;addq.focus();return}
  if(b.dataset.add){const p=S.products[b.dataset.add];if(p&&!status(p).in){upd(p,wantCh());toast(p.name+' añadido')}}
  else productSheet(null,{name:addq.value.trim(),want:true});
  addq.value='';drop.hidden=true;S.addOpen=false;
});
$('#pq').addEventListener('input',renderProds);
$('#shopday').addEventListener('change',e=>save('config','main',Object.assign(clone(S.config),{shopDay:+e.target.value})));

/* copia */
function backupJson(){return JSON.stringify({app:'compras',version:3,fecha:iso(today()),cats:catList(),products:S.products,stores:S.stores,config:S.config},null,1)}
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
  const ps={},ss={};Object.entries(d.products||{}).forEach(([k,v])=>ps[k]=Object.assign({},v,{id:k}));Object.entries(d.stores||{}).forEach(([k,v])=>ss[k]=Object.assign({},v,{id:k}));
  const base=catList().slice();(d.cats||[]).forEach(c=>{if(!base.some(x=>x.id===c.id||key(x.name)===key(c.name)))base.push(c)});
  const r=migrate(ps,ss,base);saveCats(r.cats);
  const withId=o=>{const x={};Object.entries(o).forEach(([k,v])=>x[k]=Object.assign({},v,{id:k}));return x};
  const fin=(+d.version||0)>=3?{stores:withId(r.stores),products:withId(r.products)}:cleanShelves(withId(r.stores),withId(r.products));
  Object.entries(fin.stores).forEach(([k,v])=>save('stores',k,Object.assign({},v,{id:k})));Object.entries(fin.products).forEach(([k,v])=>save('products',k,Object.assign({},v,{id:k})));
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
    const b=document.createElement('div');b.className='toast';b.innerHTML='Hay una versión nueva. <button class="mini" style="margin-left:8px;background:var(--acc);color:#1b0d00;font-weight:700;border:0">Actualizar</button>';
    b.querySelector('button').onclick=()=>location.reload();document.body.appendChild(b);
  });
}
