// CRM Pro v5 — crm.js

const STAGES = [
  { id:'novo_lead',  label:'Novo Lead',         color:'#6b7280' },
  { id:'contato',    label:'Contato Realizado',  color:'#a78bfa' },
  { id:'reuniao',    label:'Reunião Realizada',  color:'#06b6d4' },
  { id:'negociacao', label:'Em Negociação',      color:'#f97316' },
  { id:'proposta',   label:'Proposta Enviada',   color:'#3b82f6' },
  { id:'fechado',    label:'Contrato Fechado',   color:'#22c55e' },
  { id:'perdido',    label:'Contrato Perdido',   color:'#ef4444' },
];
const ORIGINS = {whatsapp:'WhatsApp',linkedin:'LinkedIn',instagram:'Instagram',google:'Google',ligacao:'Ligação',receptivo:'Receptivo',outro:'Outro'};

let leads = [], settings = {}, activeLead = null, activePanel = 'dash';
let searchQ = '', stageFilter = 'all', dragId = null, editingId = null, meetingLeadId = null;
let lineChart = null, barChart = null;

// ── Storage ───────────────────────────────────────────────────────────────────
const db = {
  load: () => new Promise(r => chrome.storage.local.get(['leads','settings'], d => {
    leads = d.leads || [];
    settings = d.settings || { sheetsWebhook:'', sheetsLink:'', syncEnabled:false, rateUsd:5.00, rateEur:5.50 };
    r();
  })),
  save: () => new Promise(r => chrome.storage.local.set({ leads, settings }, r)),
  saveLead: async lead => {
    await db.save();
    chrome.runtime.sendMessage({ type:'LEAD_SAVED', lead }).catch(() => {});
  },
};

// ── Helpers ───────────────────────────────────────────────────────────────────
const initials  = n => (n||'?').split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase();
const fmtBRL    = v => 'R$ ' + Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const fmtUSD    = v => '$ '  + Number(v||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const fmtEUR    = v => Number(v||0).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' €';
const fmtDate   = iso => { if(!iso) return ''; const d=new Date(iso); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}); };
const fmtDT     = iso => { if(!iso) return ''; const d=new Date(iso); return d.toLocaleDateString('pt-BR',{day:'2-digit',month:'short'}) + ' ' + d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}); };

function leadTotals(lead) {
  const p = lead.products || [];
  const fixo = p.reduce((s,x) => s+(parseFloat(x.priceFixed)||0)*(parseInt(x.qty)||1), 0);
  const rec  = p.reduce((s,x) => s+(parseFloat(x.priceRecurring)||0)*(parseInt(x.qty)||1), 0);
  return { fixo, rec, total: fixo + rec };
}

function addEvent(lead, text, extra = {}) {
  if (!lead.events) lead.events = [];
  lead.events.push({ id: Date.now().toString(), text, time: new Date().toISOString(), ...extra });
}

function showToast(msg, type = 'success') {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

// ── Navigation ────────────────────────────────────────────────────────────────
function switchPanel(id) {
  activePanel = id;
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn[data-panel]').forEach(b => b.classList.remove('active'));
  document.getElementById(`panel-${id}`)?.classList.add('active');
  document.querySelector(`.nav-btn[data-panel="${id}"]`)?.classList.add('active');
  const titles = { dash:'Dashboard', kanban:'Pipeline Kanban', lead:'Leads', agenda:'Google Agenda', settings:'Configurações' };
  document.getElementById('topbar-title').textContent = titles[id] || 'CRM';
  if (id === 'dash')   renderDash();
  if (id === 'kanban') renderKanban();
  if (id === 'lead')   renderLeadList();
  if (id === 'agenda') renderAgenda();
}

// ── Dashboard ─────────────────────────────────────────────────────────────────
function renderDash() {
  const el = document.getElementById('panel-dash');
  const total = leads.length;
  const byStage = {};
  STAGES.forEach(s => byStage[s.id] = leads.filter(l => l.stage === s.id).length);

  // Totais financeiros por grupo
  const negLeads  = leads.filter(l => ['negociacao','proposta'].includes(l.stage));
  const fechLeads = leads.filter(l => l.stage === 'fechado');
  const perdLeads = leads.filter(l => l.stage === 'perdido');

  const negFixo  = negLeads.reduce((s,l) => s+leadTotals(l).fixo, 0);
  const negRec   = negLeads.reduce((s,l) => s+leadTotals(l).rec,  0);
  const fechFixo = fechLeads.reduce((s,l) => s+leadTotals(l).fixo, 0);
  const fechRec  = fechLeads.reduce((s,l) => s+leadTotals(l).rec,  0);
  const perdFixo = perdLeads.reduce((s,l) => s+leadTotals(l).fixo, 0);
  const perdRec  = perdLeads.reduce((s,l) => s+leadTotals(l).rec,  0);

  const totalFixo = fechFixo;
  const totalRec  = fechRec;
  const rateUsd   = parseFloat(settings.rateUsd) || 5.00;
  const rateEur   = parseFloat(settings.rateEur) || 5.50;
  const receitaBRL = totalFixo + totalRec;

  el.innerHTML = `
    <p class="dash-header-text">Acompanhe o desempenho das suas vendas</p>

    <div class="kpi-grid">
      <div class="kpi" style="--kpi-color:#7c9ef7">
        <div class="kpi-val">${total}</div><div class="kpi-lbl">Total de Leads</div>
      </div>
      <div class="kpi" style="--kpi-color:#22c55e">
        <div class="kpi-val">${byStage.fechado||0}</div><div class="kpi-lbl">Contratos Fechados</div>
      </div>
      <div class="kpi" style="--kpi-color:#f97316">
        <div class="kpi-val">${(byStage.negociacao||0)+(byStage.proposta||0)}</div><div class="kpi-lbl">Em Negociação</div>
      </div>
      <div class="kpi" style="--kpi-color:#ef4444">
        <div class="kpi-val">${byStage.perdido||0}</div><div class="kpi-lbl">Perdidos</div>
      </div>
    </div>

    <p style="font-size:10px;text-transform:uppercase;letter-spacing:.07em;color:var(--text2);margin-bottom:8px;font-weight:600">Previsão de Receita</p>
    <div class="forecast-grid">
      <div class="forecast-card">
        <div class="fc-title" style="color:#f97316">Em Negociação</div>
        <div class="fc-row"><span class="fc-lbl">Valor único</span><span class="fc-val" style="color:#7c9ef7">${fmtBRL(negFixo)}</span></div>
        <div class="fc-row"><span class="fc-lbl">Recorrente/mês</span><span class="fc-val" style="color:#22c55e">${fmtBRL(negRec)}</span></div>
      </div>
      <div class="forecast-card">
        <div class="fc-title" style="color:#22c55e">Contratos Fechados</div>
        <div class="fc-row"><span class="fc-lbl">Valor único</span><span class="fc-val" style="color:#7c9ef7">${fmtBRL(fechFixo)}</span></div>
        <div class="fc-row"><span class="fc-lbl">Recorrente/mês</span><span class="fc-val" style="color:#22c55e">${fmtBRL(fechRec)}</span></div>
      </div>
      <div class="forecast-card">
        <div class="fc-title" style="color:#ef4444">Contratos Perdidos</div>
        <div class="fc-row"><span class="fc-lbl">Valor único</span><span class="fc-val" style="color:#7c9ef7">${fmtBRL(perdFixo)}</span></div>
        <div class="fc-row"><span class="fc-lbl">Recorrente/mês</span><span class="fc-val" style="color:#ef4444">${fmtBRL(perdRec)}</span></div>
      </div>
    </div>

    <p style="font-size:10px;text-transform:uppercase;letter-spacing:.07em;color:var(--text2);margin:14px 0 8px;font-weight:600">Receita (contratos fechados)</p>
    <div class="currency-grid">
      <div class="currency-card">
        <div class="currency-flag">🇧🇷</div>
        <div class="currency-val" style="color:#22c55e">${fmtBRL(receitaBRL)}</div>
        <div class="currency-lbl">Receita (BRL)</div>
      </div>
      <div class="currency-card">
        <div class="currency-flag">🇺🇸</div>
        <div class="currency-val" style="color:#7c9ef7">${fmtUSD(receitaBRL/rateUsd)}</div>
        <div class="currency-lbl">Receita (USD)</div>
      </div>
      <div class="currency-card">
        <div class="currency-flag">🇪🇺</div>
        <div class="currency-val" style="color:#a78bfa">${fmtEUR(receitaBRL/rateEur)}</div>
        <div class="currency-lbl">Receita (EUR)</div>
      </div>
    </div>

    <div class="charts-grid" style="margin-top:14px">
      <div class="chart-card">
        <div class="chart-title">Evolução de leads e vendas — mês a mês</div>
        <div class="chart-wrap"><canvas id="line-chart"></canvas></div>
      </div>
      <div class="chart-card">
        <div class="chart-title">Número de leads por estágio</div>
        <div class="chart-wrap"><canvas id="bar-chart"></canvas></div>
      </div>
    </div>
  `;

  setTimeout(() => {
    renderLineChart();
    renderBarChart(byStage);
  }, 50);
}

function renderLineChart() {
  const canvas = document.getElementById('line-chart');
  if (!canvas) return;
  if (lineChart) { lineChart.destroy(); lineChart = null; }

  // Agrupa leads por mês
  const months = {};
  leads.forEach(l => {
    const d = new Date(l.capturedAt);
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
    if (!months[key]) months[key] = { leads:0, fechados:0 };
    months[key].leads++;
    if (l.stage === 'fechado') months[key].fechados++;
  });

  const sorted = Object.keys(months).sort().slice(-8);
  const labels = sorted.map(k => { const [y,m]=k.split('-'); return new Date(y,m-1).toLocaleDateString('pt-BR',{month:'short',year:'2-digit'}); });

  lineChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label:'Leads', data: sorted.map(k=>months[k].leads), borderColor:'#7c9ef7', backgroundColor:'rgba(124,158,247,.1)', fill:true, tension:.4, pointRadius:4, pointBackgroundColor:'#7c9ef7' },
        { label:'Fechados', data: sorted.map(k=>months[k].fechados), borderColor:'#22c55e', backgroundColor:'rgba(34,197,94,.1)', fill:true, tension:.4, pointRadius:4, pointBackgroundColor:'#22c55e' },
      ],
    },
    options: { responsive:true, maintainAspectRatio:false, plugins:{legend:{labels:{color:'#8b8fa8',font:{size:11}}}}, scales:{x:{ticks:{color:'#8b8fa8',font:{size:10}},grid:{color:'rgba(255,255,255,.04)'}},y:{ticks:{color:'#8b8fa8',font:{size:10}},grid:{color:'rgba(255,255,255,.04)'}}}}
  });
}

function renderBarChart(byStage) {
  const canvas = document.getElementById('bar-chart');
  if (!canvas) return;
  if (barChart) { barChart.destroy(); barChart = null; }
  barChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: STAGES.map(s=>s.label),
      datasets: [{ data: STAGES.map(s=>byStage[s.id]||0), backgroundColor: STAGES.map(s=>s.color+'cc'), borderRadius:6, borderSkipped:false }],
    },
    options: { responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}}, scales:{x:{ticks:{color:'#8b8fa8',font:{size:9}},grid:{display:false}},y:{ticks:{color:'#8b8fa8',font:{size:10}},grid:{color:'rgba(255,255,255,.04)'}}}}
  });
}

// ── Kanban ────────────────────────────────────────────────────────────────────
function renderKanban() {
  const board = document.getElementById('kanban-board');
  board.innerHTML = STAGES.map(stage => {
    const cards = leads.filter(l => l.stage === stage.id);
    const colTot = cards.reduce((s,l) => s+leadTotals(l).total, 0);
    return `
    <div class="kb-col" data-stage="${stage.id}">
      <div class="kb-col-head">
        <div class="kb-dot" style="background:${stage.color}"></div>
        <div class="kb-col-name" style="color:${stage.color}">${stage.label}</div>
        <div class="kb-count">${cards.length}</div>
      </div>
      ${colTot > 0 ? `<div class="kb-col-total">${fmtBRL(colTot)}</div>` : ''}
      <div class="kb-cards" data-stage="${stage.id}">
        ${cards.map(l => {
          const tot = leadTotals(l);
          return `<div class="kb-card" draggable="true" data-id="${l.id}">
            ${l.company ? `<div class="kb-card-company">${l.company}</div>` : ''}
            <div class="kb-card-name">${l.name}</div>
            <div class="kb-card-origin">${ORIGINS[l.origin]||l.origin||''} ${l.responsible?'· '+l.responsible:''}</div>
            ${tot.fixo>0||tot.rec>0 ? `<div class="kb-card-vals">
              ${tot.fixo>0?`<span class="kb-val kb-val-fixo">${fmtBRL(tot.fixo)}</span>`:''}
              ${tot.rec>0?`<span class="kb-val kb-val-rec">/mês ${fmtBRL(tot.rec)}</span>`:''}
            </div>`:''}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }).join('');

  board.querySelectorAll('.kb-card').forEach(card => {
    card.addEventListener('dragstart', e => { dragId = e.currentTarget.dataset.id; setTimeout(()=>e.currentTarget.classList.add('dragging'),0); e.stopPropagation(); });
    card.addEventListener('dragend', e => { e.currentTarget.classList.remove('dragging'); dragId = null; });
    card.addEventListener('click', e => { e.stopPropagation(); openLead(card.dataset.id); });
  });
  board.querySelectorAll('.kb-cards').forEach(col => {
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drag-over'); });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', async e => {
      e.preventDefault(); col.classList.remove('drag-over');
      if (!dragId) return;
      const lead = leads.find(l => l.id === dragId);
      if (!lead || lead.stage === col.dataset.stage) return;
      const oldLabel = STAGES.find(s=>s.id===lead.stage)?.label;
      const newLabel = STAGES.find(s=>s.id===col.dataset.stage)?.label;
      lead.stage = col.dataset.stage;
      addEvent(lead, `Movido: ${oldLabel} → ${newLabel}`);
      await db.saveLead(lead);
      renderKanban(); renderDash();
      showToast(`${lead.name} → ${newLabel}`);
    });
  });
}

// ── Lead list ─────────────────────────────────────────────────────────────────
function renderFilterBar() {
  const bar = document.getElementById('filter-bar');
  bar.innerHTML = `<button class="filter-chip ${stageFilter==='all'?'active':''}" data-stage="all">Todos</button>` +
    STAGES.map(s=>`<button class="filter-chip ${stageFilter===s.id?'active':''}" data-stage="${s.id}" style="${stageFilter===s.id?`color:${s.color};border-color:${s.color}44;background:${s.color}11`:''}">${s.label}</button>`).join('');
  bar.querySelectorAll('.filter-chip').forEach(btn => {
    btn.addEventListener('click', () => { stageFilter = btn.dataset.stage; renderFilterBar(); renderLeadList(); });
  });
}

function renderLeadList() {
  renderFilterBar();
  const el = document.getElementById('lead-list');
  const q  = searchQ.toLowerCase();
  let filtered = stageFilter === 'all' ? [...leads] : leads.filter(l => l.stage === stageFilter);
  if (q) filtered = filtered.filter(l => l.name?.toLowerCase().includes(q) || l.company?.toLowerCase().includes(q) || l.phone?.includes(q));
  filtered.sort((a,b) => new Date(b.capturedAt) - new Date(a.capturedAt));

  el.innerHTML = filtered.length === 0
    ? `<div style="padding:30px;text-align:center;color:var(--text2);font-size:12px">${q||stageFilter!=='all'?'Nenhum resultado':'Nenhum lead'}</div>`
    : filtered.map(l => {
        const stage = STAGES.find(s=>s.id===l.stage);
        return `<div class="lead-item${activeLead?.id===l.id?' active':''}" data-id="${l.id}">
          <div class="li-av">${l.avatar?`<img src="${l.avatar}" onerror="this.parentElement.textContent='${initials(l.name)}'">`:initials(l.name)}</div>
          <div class="li-info">
            <div class="li-name">${l.name}</div>
            <div class="li-sub" style="color:${stage?.color}">${l.company||''} ${l.company&&stage?.label?'·':''} ${stage?.label||''}</div>
          </div>
        </div>`;
      }).join('');

  el.querySelectorAll('.lead-item').forEach(item => {
    item.addEventListener('click', () => { const l=leads.find(x=>x.id===item.dataset.id); if(l) renderLeadDetail(l); });
  });
}

function openLead(id) {
  switchPanel('lead');
  const lead = leads.find(l=>l.id===id);
  if (lead) { renderLeadList(); renderLeadDetail(lead); }
}

// ── Lead detail ───────────────────────────────────────────────────────────────
function renderLeadDetail(lead) {
  activeLead = lead;
  document.querySelectorAll('.lead-item').forEach(el => el.classList.toggle('active', el.dataset.id === lead.id));
  const tot = leadTotals(lead);
  const stage = STAGES.find(s=>s.id===lead.stage);
  const detail = document.getElementById('lead-detail');

  detail.innerHTML = `
    <div class="detail-header">
      <div class="detail-av">${lead.avatar?`<img src="${lead.avatar}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.parentElement.textContent='${initials(lead.name)}'">`:initials(lead.name)}</div>
      <div class="detail-meta">
        <div class="detail-name">${lead.name}</div>
        ${lead.company?`<div class="detail-company">${lead.company}</div>`:''}
        <div class="detail-badges">
          <span class="badge" style="background:${stage?.color}22;color:${stage?.color}">${stage?.label||lead.stage}</span>
          ${lead.origin?`<span class="badge" style="background:var(--s3);color:var(--text2)">${ORIGINS[lead.origin]||lead.origin}</span>`:''}
          ${lead.responsible?`<span class="badge" style="background:var(--s3);color:var(--text2)">👤 ${lead.responsible}</span>`:''}
        </div>
      </div>
      <button class="tb-btn" id="d-schedule-btn" style="flex-shrink:0;font-size:11px">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Agendar
      </button>
    </div>

    <div class="section">
      <div class="section-title">Informações</div>
      <div class="field-row">
        <div class="field"><label>Nome</label><input type="text" id="d-name" value="${lead.name}"></div>
        <div class="field"><label>Empresa</label><input type="text" id="d-company" value="${lead.company||''}"></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Telefone</label><input type="text" id="d-phone" value="${lead.phone||''}"></div>
        <div class="field"><label>Origem</label>
          <select id="d-origin">
            ${Object.entries(ORIGINS).map(([v,l2])=>`<option value="${v}"${lead.origin===v?' selected':''}>${l2}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field"><label>Estágio</label>
          <select id="d-stage">
            ${STAGES.map(s=>`<option value="${s.id}"${lead.stage===s.id?' selected':''}>${s.label}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Responsável</label><input type="text" id="d-responsible" value="${lead.responsible||''}"></div>
      </div>
      <div class="field"><label>Observação</label><textarea id="d-notes">${lead.notes||''}</textarea></div>
    </div>

    <div class="section">
      <div class="section-title">Produtos / Serviços</div>
      <table class="prod-table">
        <thead><tr><th>Produto</th><th style="width:50px">Qtd</th><th style="width:120px">Único (R$)</th><th style="width:120px">Recorrente/mês</th><th style="width:28px"></th></tr></thead>
        <tbody id="d-products">
          ${(lead.products||[]).map((p,i)=>`
            <tr class="prod-row" data-i="${i}">
              <td><input type="text" class="p-name" value="${p.name||''}" placeholder="Nome do produto"></td>
              <td><input type="number" class="p-qty" value="${p.qty||1}" min="1" style="text-align:center"></td>
              <td><input type="number" class="p-fix" value="${p.priceFixed||''}" placeholder="0,00" step="0.01"></td>
              <td><input type="number" class="p-rec" value="${p.priceRecurring||''}" placeholder="0,00" step="0.01"></td>
              <td><button class="del-btn" data-i="${i}"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button></td>
            </tr>`).join('')}
        </tbody>
      </table>
      <button class="add-prod-btn" id="d-add-prod">+ Adicionar produto</button>
    </div>

    <div class="section">
      <div class="section-title">Resumo Financeiro</div>
      <div class="fin-row"><span class="fin-lbl">Receita única (venda)</span><span class="fin-val" id="fin-fixo" style="color:var(--accent)">${fmtBRL(tot.fixo)}</span></div>
      <div class="fin-row"><span class="fin-lbl">Recorrente mensal</span><span class="fin-val" id="fin-rec" style="color:var(--green)">${fmtBRL(tot.rec)}</span></div>
      <div class="fin-row"><span class="fin-lbl">Recorrente anual</span><span class="fin-val" id="fin-arr" style="color:var(--green)">${fmtBRL(tot.rec*12)}</span></div>
      <div class="fin-total-row"><span class="fin-total-lbl">Total do negócio</span><span class="fin-total-val" id="fin-total">${fmtBRL(tot.total)}</span></div>
    </div>

    <div class="section">
      <div class="section-title">Timeline</div>
      <div id="d-timeline">${buildTimeline(lead)}</div>
    </div>

    <div style="display:flex;gap:8px;margin-top:4px;padding-bottom:20px">
      <button class="tb-btn primary" id="d-save-btn">Salvar alterações</button>
      <button class="tb-btn danger" id="d-delete-btn">Excluir lead</button>
    </div>
  `;

  document.getElementById('d-save-btn').addEventListener('click', () => saveLeadDetail(lead));
  document.getElementById('d-delete-btn').addEventListener('click', async () => {
    if (!confirm(`Excluir ${lead.name}?`)) return;
    leads = leads.filter(l => l.id !== lead.id);
    await db.save();
    activeLead = null;
    detail.innerHTML = '<div class="detail-empty"><span style="color:var(--text2)">Lead excluído</span></div>';
    renderLeadList(); renderDash(); renderKanban();
    showToast('Lead excluído', 'warning');
  });
  document.getElementById('d-add-prod').addEventListener('click', () => {
    if (!lead.products) lead.products = [];
    lead.products.push({ name:'', qty:1, priceFixed:0, priceRecurring:0 });
    renderLeadDetail(lead);
  });
  document.querySelectorAll('.del-btn').forEach(btn => {
    btn.addEventListener('click', () => { lead.products.splice(parseInt(btn.dataset.i),1); renderLeadDetail(lead); });
  });
  document.getElementById('d-products').addEventListener('input', () => updateFinSummary());
  document.getElementById('d-schedule-btn').addEventListener('click', () => openMeetingModal(lead));
}

function buildTimeline(lead) {
  const events = [{ text:`Lead criado via ${ORIGINS[lead.origin]||lead.origin||'WhatsApp'}`, time: lead.capturedAt }, ...(lead.events||[])].reverse();
  return events.map(ev => `
    <div class="tl-event">
      <div class="tl-text">${ev.text}</div>
      ${ev.meetingLink?`<a class="tl-meeting" href="${ev.meetingLink}" target="_blank"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Abrir no Google Agenda</a>`:''}
      <div class="tl-time">${fmtDate(ev.time)}</div>
    </div>`).join('');
}

function readProducts() {
  return [...document.querySelectorAll('#d-products .prod-row')].map(row => ({
    name: row.querySelector('.p-name')?.value||'',
    qty:  parseInt(row.querySelector('.p-qty')?.value)||1,
    priceFixed:     parseFloat(row.querySelector('.p-fix')?.value)||0,
    priceRecurring: parseFloat(row.querySelector('.p-rec')?.value)||0,
  }));
}

function updateFinSummary() {
  const prods = readProducts();
  const fixo = prods.reduce((s,p)=>s+(p.priceFixed||0)*(p.qty||1),0);
  const rec  = prods.reduce((s,p)=>s+(p.priceRecurring||0)*(p.qty||1),0);
  document.getElementById('fin-fixo').textContent  = fmtBRL(fixo);
  document.getElementById('fin-rec').textContent   = fmtBRL(rec);
  document.getElementById('fin-arr').textContent   = fmtBRL(rec*12);
  document.getElementById('fin-total').textContent = fmtBRL(fixo+rec);
}

async function saveLeadDetail(lead) {
  lead.name        = document.getElementById('d-name')?.value        || lead.name;
  lead.company     = document.getElementById('d-company')?.value     || '';
  lead.phone       = document.getElementById('d-phone')?.value       || '';
  lead.origin      = document.getElementById('d-origin')?.value      || lead.origin;
  lead.stage       = document.getElementById('d-stage')?.value       || lead.stage;
  lead.responsible = document.getElementById('d-responsible')?.value || '';
  lead.notes       = document.getElementById('d-notes')?.value       || '';
  lead.products    = readProducts();
  addEvent(lead, 'Lead atualizado');
  const idx = leads.findIndex(l => l.id === lead.id);
  if (idx > -1) leads[idx] = lead;
  await db.saveLead(lead);
  renderLeadList(); renderKanban(); renderDash(); renderLeadDetail(lead);
  showToast('Salvo!' + (settings.syncEnabled ? ' Backup enviado ✓' : ''));
}

// ── Meeting modal ─────────────────────────────────────────────────────────────
function openMeetingModal(lead) {
  meetingLeadId = lead.id;
  const overlay = document.getElementById('meeting-overlay');
  overlay.style.display = 'flex';
  // Default: 1h a partir de agora
  const now  = new Date(); now.setMinutes(0,0,0);
  const end  = new Date(now.getTime() + 60*60*1000);
  const fmt  = d => d.toISOString().slice(0,16);
  document.getElementById('mt-title').value = `Reunião com ${lead.name}`;
  document.getElementById('mt-start').value = fmt(now);
  document.getElementById('mt-end').value   = fmt(end);
  document.getElementById('mt-email').value = '';
  document.getElementById('mt-desc').value  = lead.company ? `Empresa: ${lead.company}\n` : '';
}

async function saveMeeting() {
  const lead = leads.find(l => l.id === meetingLeadId);
  if (!lead) return;
  const title = document.getElementById('mt-title').value.trim();
  const start = document.getElementById('mt-start').value;
  const end   = document.getElementById('mt-end').value;
  if (!title || !start || !end) { showToast('Preencha título e horários', 'warning'); return; }

  const btn = document.getElementById('meeting-save');
  btn.textContent = 'Criando...'; btn.disabled = true;

  chrome.runtime.sendMessage({
    type: 'CREATE_CALENDAR_EVENT',
    event: { title, startTime: start, endTime: end, description: document.getElementById('mt-desc').value, attendeeEmail: document.getElementById('mt-email').value },
  }, res => {
    btn.textContent = 'Criar no Google Agenda'; btn.disabled = false;
    if (res.ok) {
      addEvent(lead, `Reunião agendada: ${title}`, { meetingTime: start, meetingLink: res.link });
      const idx = leads.findIndex(l=>l.id===lead.id);
      if (idx>-1) leads[idx]=lead;
      db.saveLead(lead);
      closeMeetingModal();
      if (activeLead?.id === lead.id) renderLeadDetail(lead);
      showToast('Reunião criada no Google Agenda ✓');
    } else {
      showToast(res.error||'Erro ao criar evento. Configure o OAuth no manifest.json', 'error');
    }
  });
}

function closeMeetingModal() {
  document.getElementById('meeting-overlay').style.display = 'none';
  meetingLeadId = null;
}

// ── Agenda ────────────────────────────────────────────────────────────────────
function renderAgenda() {
  const el = document.getElementById('panel-agenda');
  el.innerHTML = `
    <p style="font-size:12px;color:var(--text2);margin-bottom:12px">Próximos 7 dias — Google Agenda</p>
    <div class="agenda-auth-banner" id="agenda-banner">
      <p>Conecte sua conta Google para ver e criar eventos direto do CRM.</p>
      <button class="tb-btn primary" id="connect-google-btn">Conectar Google</button>
    </div>
    <div class="events-list" id="events-list">
      <div style="color:var(--text2);font-size:12px;text-align:center;padding:30px 0">Carregando eventos...</div>
    </div>`;

  document.getElementById('connect-google-btn').addEventListener('click', loadCalendarEvents);
  loadCalendarEvents();
}

function loadCalendarEvents() {
  chrome.runtime.sendMessage({ type:'LIST_CALENDAR_EVENTS' }, res => {
    const banner = document.getElementById('agenda-banner');
    const list   = document.getElementById('events-list');
    if (!banner || !list) return;

    if (!res || !res.ok) {
      banner.style.display = 'block';
      list.innerHTML = '';
      return;
    }
    banner.style.display = 'none';
    if (!res.events.length) { list.innerHTML = '<div style="color:var(--text2);font-size:12px;text-align:center;padding:30px 0">Nenhum evento nos próximos 7 dias</div>'; return; }

    list.innerHTML = res.events.map(ev => {
      const d = new Date(ev.start);
      return `<div class="event-card">
        <div class="event-time-col">
          <div class="event-day">${d.getDate()}</div>
          <div class="event-month">${d.toLocaleDateString('pt-BR',{month:'short'})}</div>
        </div>
        <div class="event-info">
          <div class="event-title">${ev.title||'Sem título'}</div>
          <div class="event-time">${fmtDT(ev.start)} – ${fmtDT(ev.end)}</div>
          ${ev.desc?`<div class="event-desc">${ev.desc.slice(0,80)}</div>`:''}
          ${ev.link?`<a class="event-link" href="${ev.link}" target="_blank">Abrir no Google Agenda ↗</a>`:''}
        </div>
      </div>`;
    }).join('');
  });
}

// ── Settings UI ───────────────────────────────────────────────────────────────
function loadSettingsUI() {
  if (document.getElementById('sheets-webhook'))
    document.getElementById('sheets-webhook').value = settings.sheetsWebhook||'';
  if (document.getElementById('sheets-link'))
    document.getElementById('sheets-link').value = settings.sheetsLink||'';
  if (document.getElementById('rate-usd'))
    document.getElementById('rate-usd').value = settings.rateUsd||5.00;
  if (document.getElementById('rate-eur'))
    document.getElementById('rate-eur').value = settings.rateEur||5.50;
  if (settings.syncEnabled)
    document.getElementById('sync-toggle')?.classList.add('on');
  document.getElementById('sync-badge').style.display = settings.syncEnabled ? 'inline' : 'none';
}

// ── Modal novo lead ───────────────────────────────────────────────────────────
function openModal(lead = null) {
  editingId = lead?.id || null;
  document.getElementById('modal-title').textContent = lead ? 'Editar lead' : 'Novo Lead';
  document.getElementById('m-name').value        = lead?.name||'';
  document.getElementById('m-company').value     = lead?.company||'';
  document.getElementById('m-phone').value       = lead?.phone||'';
  document.getElementById('m-origin').value      = lead?.origin||'whatsapp';
  document.getElementById('m-stage').value       = lead?.stage||'novo_lead';
  document.getElementById('m-responsible').value = lead?.responsible||'';
  document.getElementById('modal-overlay').classList.add('open');
  document.getElementById('m-name').focus();
}

async function saveModal() {
  const name = document.getElementById('m-name').value.trim();
  if (!name) { showToast('Nome é obrigatório', 'warning'); return; }
  if (editingId) {
    const lead = leads.find(l=>l.id===editingId);
    if (lead) { Object.assign(lead, { name, company:document.getElementById('m-company').value.trim(), phone:document.getElementById('m-phone').value.trim(), origin:document.getElementById('m-origin').value, stage:document.getElementById('m-stage').value, responsible:document.getElementById('m-responsible').value.trim() }); await db.saveLead(lead); }
  } else {
    const lead = { id:Date.now().toString(), name, company:document.getElementById('m-company').value.trim(), phone:document.getElementById('m-phone').value.trim(), origin:document.getElementById('m-origin').value, stage:document.getElementById('m-stage').value, responsible:document.getElementById('m-responsible').value.trim(), notes:'', products:[], events:[], capturedAt:new Date().toISOString(), source:'manual' };
    leads.unshift(lead);
    await db.saveLead(lead);
  }
  closeModal(); renderAll();
  showToast('Lead salvo!');
}

function closeModal() { document.getElementById('modal-overlay').classList.remove('open'); editingId = null; }

// ── Export ────────────────────────────────────────────────────────────────────
function exportCSV() {
  const hdr = ['Nome','Empresa','Telefone','Origem','Estágio','Status','Responsável','Observação','Valor único (R$)','Recorrente/mês (R$)','Criado em'];
  const rows = leads.map(l => {
    const t = leadTotals(l);
    return [l.name,l.company||'',l.phone||'',ORIGINS[l.origin]||l.origin||'',STAGES.find(s=>s.id===l.stage)?.label||l.stage,l.status||'',l.responsible||'',l.notes||'',t.fixo.toFixed(2),t.rec.toFixed(2),l.capturedAt].map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',');
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF'+[hdr.join(','),...rows].join('\n')],{type:'text/csv;charset=utf-8'}));
  a.download = `crm-leads-${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
}

// ── Render all ────────────────────────────────────────────────────────────────
function renderAll() {
  if (activePanel==='dash')   renderDash();
  if (activePanel==='kanban') renderKanban();
  if (activePanel==='lead')   renderLeadList();
}

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  await db.load();
  renderDash();
  loadSettingsUI();

  document.querySelectorAll('.nav-btn[data-panel]').forEach(btn => btn.addEventListener('click', () => switchPanel(btn.dataset.panel)));
  document.getElementById('new-lead-btn').addEventListener('click', () => openModal());
  document.getElementById('modal-cancel').addEventListener('click', closeModal);
  document.getElementById('modal-save').addEventListener('click', saveModal);
  document.getElementById('modal-overlay').addEventListener('click', e => { if(e.target===e.currentTarget) closeModal(); });
  document.addEventListener('keydown', e => { if(e.key==='Escape'){ closeModal(); closeMeetingModal(); } });
  document.getElementById('export-btn').addEventListener('click', exportCSV);
  document.getElementById('lead-search').addEventListener('input', e => { searchQ=e.target.value; renderLeadList(); });

  // Meeting modal
  document.getElementById('meeting-cancel').addEventListener('click', closeMeetingModal);
  document.getElementById('meeting-save').addEventListener('click', saveMeeting);
  document.getElementById('meeting-overlay').addEventListener('click', e => { if(e.target===e.currentTarget) closeMeetingModal(); });

  // Settings
  document.getElementById('sync-toggle').addEventListener('click', function(){ this.classList.toggle('on'); });
  document.getElementById('save-settings-btn').addEventListener('click', async () => {
    settings.sheetsWebhook = document.getElementById('sheets-webhook').value.trim();
    settings.sheetsLink    = document.getElementById('sheets-link').value.trim();
    settings.syncEnabled   = document.getElementById('sync-toggle').classList.contains('on');
    settings.rateUsd       = parseFloat(document.getElementById('rate-usd').value)||5.00;
    settings.rateEur       = parseFloat(document.getElementById('rate-eur').value)||5.50;
    await db.save();
    document.getElementById('sync-badge').style.display = settings.syncEnabled ? 'inline' : 'none';
    showToast('Configurações salvas ✓');
  });
  document.getElementById('sync-all-btn').addEventListener('click', () => {
    chrome.runtime.sendMessage({type:'SYNC_ALL'}, r => { showToast(r?.ok?`${r.count} leads sincronizados ✓`:r?.error||'Erro','success'); });
  });
  document.getElementById('open-sheets-btn').addEventListener('click', () => {
    const link = settings.sheetsLink || document.getElementById('sheets-link').value.trim();
    if (link) window.open(link,'_blank'); else showToast('Cole o link da planilha primeiro','warning');
  });
  document.getElementById('test-auth-btn').addEventListener('click', () => {
    chrome.runtime.sendMessage({type:'CHECK_AUTH'}, r => {
      document.getElementById('auth-status').textContent = r?.ok ? '✓ Autenticado' : '✗ Não autenticado — configure o OAuth no manifest.json';
      document.getElementById('auth-status').style.color = r?.ok ? '#22c55e' : '#ef4444';
    });
  });
  document.getElementById('clear-all-btn').addEventListener('click', async () => {
    if (!confirm('Apagar TODOS os leads?')) return;
    leads=[]; await db.save(); activeLead=null; renderAll();
    showToast('Todos os leads apagados','warning');
  });

  chrome.runtime.onMessage.addListener(async msg => {
    if (msg.type==='REFRESH') { await db.load(); renderAll(); }
  });
}

window.openLead = openLead;
init();
