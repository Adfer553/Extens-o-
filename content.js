// CRM Pro v5 — Content Script
const STAGES=[
  {id:'novo_lead',    label:'Novo Lead',          color:'#6b7280'},
  {id:'contato',      label:'Contato Realizado',  color:'#a78bfa'},
  {id:'reuniao',      label:'Reunião Realizada',  color:'#06b6d4'},
  {id:'negociacao',   label:'Em Negociação',      color:'#f97316'},
  {id:'proposta',     label:'Proposta Enviada',   color:'#3b82f6'},
  {id:'fechado',      label:'Contrato Fechado',   color:'#22c55e'},
  {id:'perdido',      label:'Contrato Perdido',   color:'#ef4444'},
];

let leads=[],currentContact=null,lastName=null;

const db={
  load:()=>new Promise(r=>chrome.storage.local.get(['leads'],d=>{leads=d.leads||[];r(leads);})),
  save:()=>new Promise(r=>chrome.storage.local.set({leads},r)),
};

function tryGet(fns){for(const fn of fns){try{const v=fn();if(v?.trim?.().length>0)return v.trim();}catch(_){}}return null;}
function extractName(){return tryGet([
  ()=>document.querySelector('[data-testid="conversation-info-header-chat-title"] span')?.textContent,
  ()=>{const h=document.querySelector('#main header');const sp=[...(h?.querySelectorAll('span[dir="auto"]')||[])].find(s=>s.textContent.trim().length>1&&!s.querySelector('svg'));return sp?.textContent;},
  ()=>document.querySelector('#main header span[title]')?.getAttribute('title'),
  ()=>document.querySelector('[aria-selected="true"] span[title]')?.getAttribute('title'),
]);}
function extractPhone(){return tryGet([
  ()=>{for(const sp of document.querySelectorAll('span[dir="ltr"],span[dir="auto"]')){const t=sp.textContent?.trim();if(t&&/^\+?[\d][\d\s\-\(\)]{7,18}$/.test(t))return t;}},
  ()=>document.querySelector('[data-testid="section-contact-info-number"] span')?.textContent,
]);}
function extractAvatar(){for(const sel of['#main header img','[data-testid="conversation-info-header"] img']){const i=document.querySelector(sel);if(i?.src?.match(/^(blob:|https?:)/))return i.src;}return null;}
function getSnapshot(){const name=extractName();return name?{name,phone:extractPhone(),avatar:extractAvatar()}:null;}

const initials=n=>(n||'?').split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase();
const fmtBRL=v=>'R$'+Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2});
const leadTotal=l=>{const p=l.products||[];return{fixo:p.reduce((s,x)=>s+(x.priceFixed||0)*(x.qty||1),0),rec:p.reduce((s,x)=>s+(x.priceRecurring||0)*(x.qty||1),0)};};

function showToast(msg,type='s'){document.querySelectorAll('.wcrm-toast').forEach(t=>t.remove());const el=document.createElement('div');el.className=`wcrm-toast ${type}`;el.textContent=msg;document.body.appendChild(el);setTimeout(()=>{el.classList.add('h');setTimeout(()=>el.remove(),350);},3000);}

function buildSidebar(){
  const root=document.createElement('div');root.id='wcrm-root';
  root.innerHTML=`
    <button id="wcrm-toggle"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
    <div id="wcrm-header">
      <div class="wcrm-brand">
        <div class="wcrm-brand-icon"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#0d0d14" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></div>
        <span>CRM Pro</span>
      </div>
      <button id="wcrm-open-btn">Abrir CRM ↗</button>
    </div>
    <div id="wcrm-contact-card">
      <div class="wcrm-av" id="wcrm-cc-av">?</div>
      <div class="wcrm-ci"><div class="wcrm-ci-name" id="wcrm-cc-name">–</div><div class="wcrm-ci-sub" id="wcrm-cc-phone">–</div></div>
      <button id="wcrm-save-btn">+ Lead</button>
    </div>
    <div id="wcrm-stats">
      <div class="wcrm-stat"><div class="wcrm-stat-v" id="ws-total">0</div><div class="wcrm-stat-l">Total</div></div>
      <div class="wcrm-stat"><div class="wcrm-stat-v" id="ws-fechado" style="color:#22c55e">0</div><div class="wcrm-stat-l">Fechados</div></div>
      <div class="wcrm-stat"><div class="wcrm-stat-v" id="ws-mrr" style="color:#f97316;font-size:11px">R$0</div><div class="wcrm-stat-l">MRR</div></div>
    </div>
    <div id="wcrm-recents"><div class="wcrm-rec-title">Leads recentes</div><div id="wcrm-rec-list"></div></div>`;
  return root;
}

function renderSidebar(){
  const mrr=leads.reduce((s,l)=>s+leadTotal(l).rec,0);
  document.getElementById('ws-total').textContent=leads.length;
  document.getElementById('ws-fechado').textContent=leads.filter(l=>l.stage==='fechado').length;
  document.getElementById('ws-mrr').textContent=mrr>=1000?'R$'+(mrr/1000).toFixed(1)+'k':fmtBRL(mrr);
  const recent=[...leads].sort((a,b)=>new Date(b.capturedAt)-new Date(a.capturedAt)).slice(0,8);
  const list=document.getElementById('wcrm-rec-list');
  list.innerHTML=recent.length===0?'<div style="color:#8a8fa8;font-size:11px;text-align:center;padding:20px 0">Nenhum lead ainda</div>':
    recent.map(l=>{const stage=STAGES.find(s=>s.id===l.stage);const tot=leadTotal(l);
      return`<div class="wcrm-rec-item"><div class="wcrm-rec-av">${l.avatar?`<img src="${l.avatar}" onerror="this.parentElement.textContent='${initials(l.name)}'">`:initials(l.name)}</div>
        <div class="wcrm-rec-info"><div class="wcrm-rec-name">${l.name}</div><div class="wcrm-rec-stage" style="color:${stage?.color}">${stage?.label||l.stage}</div></div>
        ${tot.fixo+tot.rec>0?`<div class="wcrm-rec-val">${fmtBRL(tot.fixo+tot.rec)}</div>`:''}</div>`;
    }).join('');
  list.querySelectorAll('.wcrm-rec-item').forEach(el=>el.addEventListener('click',()=>chrome.runtime.sendMessage({type:'OPEN_CRM'})));
}

function updateContactCard(c){
  const card=document.getElementById('wcrm-contact-card');
  if(!c){card.classList.remove('visible');return;}
  card.classList.add('visible');
  document.getElementById('wcrm-cc-name').textContent=c.name;
  document.getElementById('wcrm-cc-phone').textContent=c.phone||'sem telefone';
  const av=document.getElementById('wcrm-cc-av');
  av.innerHTML=c.avatar?`<img src="${c.avatar}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`:initials(c.name);
  const btn=document.getElementById('wcrm-save-btn');
  const exists=leads.find(l=>l.name===c.name);
  btn.textContent=exists?'✓ Salvo':'+ Lead';
  btn.className=exists?'saved':'';
}

async function captureLead(contact){
  if(!contact)return;
  const exists=leads.find(l=>l.name===contact.name);
  if(exists){chrome.runtime.sendMessage({type:'LEAD_SAVED',lead:exists}).catch(()=>{});return;}
  const lead={id:Date.now().toString(),name:contact.name,phone:contact.phone,avatar:contact.avatar,company:'',origin:'whatsapp',stage:'novo_lead',responsible:'',notes:'',products:[],events:[],capturedAt:new Date().toISOString()};
  leads.unshift(lead);
  await db.save();
  chrome.runtime.sendMessage({type:'LEAD_SAVED',lead}).catch(()=>{});
  renderSidebar();updateContactCard(contact);
  showToast(`✓ ${contact.name} capturado!`,'s');
}

async function init(){
  await new Promise(r=>{if(document.querySelector('#app'))return r();const obs=new MutationObserver(()=>{if(document.querySelector('#app')){obs.disconnect();r();}});obs.observe(document.body,{childList:true,subtree:true});});
  await db.load();
  const sidebar=buildSidebar();document.body.appendChild(sidebar);document.body.classList.add('wcrm-active');
  renderSidebar();
  document.getElementById('wcrm-toggle').addEventListener('click',()=>{sidebar.classList.toggle('collapsed');document.body.classList.toggle('wcrm-hidden');});
  document.getElementById('wcrm-open-btn').addEventListener('click',()=>chrome.runtime.sendMessage({type:'OPEN_CRM'}));
  document.getElementById('wcrm-save-btn').addEventListener('click',()=>{if(currentContact)captureLead(currentContact);});
  let d=null;
  new MutationObserver(()=>{clearTimeout(d);d=setTimeout(()=>{const c=getSnapshot();if(c?.name===lastName)return;lastName=c?.name||null;currentContact=c;updateContactCard(c);if(c)captureLead(c);},500);}).observe(document.body,{childList:true,subtree:true});
  chrome.runtime.onMessage.addListener(async msg=>{if(msg.type==='REFRESH'){await db.load();renderSidebar();}});
}
init();
