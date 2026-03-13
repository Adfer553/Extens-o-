// WhatsApp CRM Pro v5 — Google Apps Script
// 1. Acesse script.google.com → Novo projeto
// 2. Cole este código e salve
// 3. Implantar → Nova implantação → App da Web → Qualquer pessoa
// 4. Copie a URL e cole em Configurações no CRM

const SHEET_NAME = 'CRM Leads';

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    upsertLead(data);
    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
  } catch(err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message })).setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, message: 'CRM Pro Webhook ativo ✓' })).setMimeType(ContentService.MimeType.JSON);
}

function upsertLead(data) {
  const ss    = SpreadsheetApp.getActiveSpreadsheet();
  let sheet   = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    const headers = ['ID','Nome','Empresa','Telefone','Origem','Estágio','Responsável','Observação','Produtos','Valor Único (R$)','Recorrente/mês (R$)','Recorrente/ano (R$)','Total (R$)','Criado em','Atualizado em'];
    sheet.getRange(1,1,1,headers.length).setValues([headers]);
    const hr = sheet.getRange(1,1,1,headers.length);
    hr.setBackground('#111118').setFontColor('#7c9ef7').setFontWeight('bold').setFontSize(11);
    sheet.setFrozenRows(1);
    [1,2,3,4].forEach(i => sheet.setColumnWidth(i, 160));
    sheet.setColumnWidth(8, 220); sheet.setColumnWidth(9, 200);
  }

  const totalAnual = (parseFloat(data.totalRecorrente)||0) * 12;
  const totalGeral = (parseFloat(data.totalFixo)||0) + (parseFloat(data.totalRecorrente)||0);

  const stageLabels = {novo_lead:'Novo Lead',contato:'Contato Realizado',reuniao:'Reunião Realizada',negociacao:'Em Negociação',proposta:'Proposta Enviada',fechado:'Contrato Fechado',perdido:'Contrato Perdido'};
  const originLabels = {whatsapp:'WhatsApp',linkedin:'LinkedIn',instagram:'Instagram',google:'Google',ligacao:'Ligação',receptivo:'Receptivo',outro:'Outro'};

  const row = [
    data.id, data.name, data.company||'', data.phone||'',
    originLabels[data.origin]||data.origin||'',
    stageLabels[data.stage]||data.stage,
    data.responsible||'', data.notes||'', data.produtos||'',
    parseFloat(data.totalFixo)||0, parseFloat(data.totalRecorrente)||0, totalAnual, totalGeral,
    data.capturedAt ? formatDate(data.capturedAt) : '',
    data.updatedAt  ? formatDate(data.updatedAt)  : '',
  ];

  const lastRow  = sheet.getLastRow();
  const idCol    = lastRow > 1 ? sheet.getRange(2,1,lastRow-1,1).getValues() : [];
  const existIdx = idCol.findIndex(r => r[0] === data.id);

  if (existIdx >= 0) {
    sheet.getRange(existIdx+2, 1, 1, row.length).setValues([row]);
  } else {
    sheet.appendRow(row);
    const newRow = sheet.getLastRow();
    sheet.getRange(newRow, 10, 1, 4).setNumberFormat('R$ #,##0.00');
  }

  const stageColors = {novo_lead:'#f1f5f9',contato:'#f5f3ff',reuniao:'#ecfeff',negociacao:'#fff7ed',proposta:'#eff6ff',fechado:'#f0fdf4',perdido:'#fef2f2'};
  const rowNum = existIdx >= 0 ? existIdx+2 : sheet.getLastRow();
  sheet.getRange(rowNum, 1, 1, row.length).setBackground(stageColors[data.stage]||'#ffffff');
}

function formatDate(iso) {
  return Utilities.formatDate(new Date(iso), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm');
}
