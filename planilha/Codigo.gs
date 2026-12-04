/**
 * T. A Barbearia — Planilha de produção e comissões (Google Apps Script)
 * ======================================================================
 * Este código fica DENTRO da planilha Google (Extensões → Apps Script).
 * Uma vez por dia (e quando você clicar em "Atualizar agora") ele:
 *   1. busca no Supabase a produção dos últimos ~4 meses (função planilha_dados);
 *   2. reescreve as abas:
 *        • uma aba por barbeiro .... cada dia: atendimentos, quantidade por serviço e valor;
 *                                    no fim de cada semana/quinzena/mês: total, % e "A receber"
 *        • "Fechamentos" ........... um resumo por período e barbeiro (o que pagar)
 *        • "Barbearia (total)" ..... cada dia: valor de cada barbeiro e o total da casa
 *
 * IMPORTANTE: essas abas são APAGADAS e refeitas a cada atualização.
 * Anotações à mão (vale, gasto, gorjeta...) devem ficar em OUTRA aba, com outro nome.
 *
 * Segurança: o endereço, a chave pública e a chave da planilha ficam nas
 * "Propriedades do script" (não aparecem nas células). A chave da planilha só lê
 * a produção; não altera nada no sistema. Para cortar o acesso, gere uma chave nova no app.
 */

// ---------- cores da marca ----------
var PRETO = '#0A0A0A';
var DOURADO = '#D4AF37';
var CINZA = '#E6E6E6';
var DOURADO_CLARO = '#F6EBC3';

var ABA_FECHAMENTOS = 'Fechamentos';
var ABA_TOTAL = 'Barbearia (total)';
var DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

// ---------- menu ----------
/** Cria o menu "Barbearia" toda vez que a planilha abre. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Barbearia')
    .addItem('Atualizar agora', 'atualizar')
    .addItem('Configurar (colar as chaves)', 'configurar')
    .addSeparator()
    .addItem('Ligar atualização automática diária', 'ligarAtualizacaoDiaria')
    .addToUi();
}

/** Pergunta os 3 dados que aparecem no app (Comissões → Planilha Google) e guarda com segurança. */
function configurar() {
  var ui = SpreadsheetApp.getUi();
  var props = PropertiesService.getScriptProperties();
  var campos = [
    ['SUPABASE_URL', '1/3 — Endereço do Supabase (ex.: https://xxxx.supabase.co)'],
    ['SUPABASE_ANON', '2/3 — Chave pública (anon / sb_publishable_...)'],
    ['CHAVE_PLANILHA', '3/3 — Chave da planilha (gerada no app)'],
  ];
  for (var i = 0; i < campos.length; i++) {
    var r = ui.prompt('Configurar planilha', campos[i][1], ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return;
    var valor = r.getResponseText().trim().replace(/\/+$/, ''); // tira espaços e "/" do fim do endereço
    if (!valor) { ui.alert('Campo vazio. Comece de novo pelo menu Barbearia → Configurar.'); return; }
    props.setProperty(campos[i][0], valor);
  }
  atualizar();
  ligarAtualizacaoDiaria();
}

/** Cria (uma vez só) o gatilho que roda atualizar() todo dia entre 23h e 0h. */
function ligarAtualizacaoDiaria() {
  var existe = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'atualizar'; });
  if (!existe) ScriptApp.newTrigger('atualizar').timeBased().everyDays(1).atHour(23).create();
  avisar_('Atualização automática ligada: todo dia por volta das 23h.');
}

// ---------- atualização ----------
/** Busca os dados e refaz as abas. */
function atualizar() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('SUPABASE_URL');
  var anon = props.getProperty('SUPABASE_ANON');
  var chave = props.getProperty('CHAVE_PLANILHA');
  if (!url || !anon || !chave) { avisar_('Falta configurar: menu Barbearia → Configurar.'); return; }

  // Uma única chamada: o banco devolve tudo pronto (produção, fechamentos e períodos)
  var resp = UrlFetchApp.fetch(url + '/rest/v1/rpc/planilha_dados', {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: anon, Authorization: 'Bearer ' + anon },
    payload: JSON.stringify({ p_chave: chave }),
    muteHttpExceptions: true, // para mostrar a mensagem de erro do banco em vez de travar
  });
  if (resp.getResponseCode() !== 200) {
    var msg = resp.getContentText();
    try { msg = JSON.parse(msg).message || msg; } catch (e) {}
    avisar_('Não foi possível atualizar: ' + msg);
    return;
  }
  var d = JSON.parse(resp.getContentText());

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var carimbo = 'Atualizado em ' + Utilities.formatDate(new Date(), 'America/Fortaleza', 'dd/MM/yyyy HH:mm');

  // serviços na ordem do app; só entram como coluna os que já apareceram na produção
  var usados = {};
  d.diario.forEach(function (p) { usados[p.servico] = true; });
  var servicos = d.servicos.map(function (s) { return s.nome; }).filter(function (n) { return usados[n]; });

  d.barbeiros.forEach(function (b) { abaDoBarbeiro_(ss, b, d, servicos, carimbo); });
  abaFechamentos_(ss, d, carimbo);
  abaTotal_(ss, d, carimbo);
}

// ---------- abas ----------
/** Uma aba por barbeiro: um dia por linha + linha de total no fim de cada período. */
function abaDoBarbeiro_(ss, barbeiro, d, servicos, carimbo) {
  var aba = abaLimpa_(ss, nomeAba_(barbeiro.nome));
  var cab = ['Data', 'Atendimentos'].concat(servicos, ['Valor (R$)', 'Percentual', 'A receber (R$)']);
  titulo_(aba, barbeiro.nome + ' — produção diária · ' + carimbo, cab.length);
  aba.getRange(2, 1, 1, cab.length).setValues([cab]);

  // índice rápido: "dia|serviço" -> {qtd, valor}
  var idx = {};
  d.diario.forEach(function (p) {
    if (p.barbeiro_id === barbeiro.id) idx[p.dia + '|' + p.servico] = p;
  });

  var linhas = [], totais = []; // totais = número das linhas de total (para pintar)
  var pct = Number(barbeiro.pct) || 0;
  d.periodos.forEach(function (per) {
    var soma = servicos.map(function () { return 0; }), somaQtd = 0, somaValor = 0;
    // dias do período, sem passar de hoje (d.ate)
    for (var dia = per.inicio; dia <= per.fim && dia <= d.ate; dia = somarDia_(dia)) {
      var qtd = 0, valor = 0, porServico = [];
      servicos.forEach(function (s, i) {
        var p = idx[dia + '|' + s];
        var q = p ? p.qtd : 0;
        porServico.push(q || '');
        soma[i] += q; qtd += q; valor += p ? Number(p.valor) : 0;
      });
      somaQtd += qtd; somaValor += valor;
      linhas.push([dataBonita_(dia), qtd || ''].concat(porServico, [valor || '', '', '']));
    }
    linhas.push(['Total ' + curta_(per.inicio) + ' a ' + curta_(per.fim), somaQtd].concat(soma, [
      somaValor, pct ? pct / 100 : '', pct ? Math.round(somaValor * pct) / 100 : '',
    ]));
    totais.push(linhas.length + 2); // +2 = título e cabeçalho
  });

  if (linhas.length) aba.getRange(3, 1, linhas.length, cab.length).setValues(linhas);
  formatar_(aba, cab.length, linhas.length);
  var colValor = cab.length - 2;
  aba.getRange(3, colValor, linhas.length || 1, 1).setNumberFormat('R$ #,##0.00');
  aba.getRange(3, colValor + 1, linhas.length || 1, 1).setNumberFormat('0%');
  aba.getRange(3, colValor + 2, linhas.length || 1, 1).setNumberFormat('R$ #,##0.00');
  totais.forEach(function (l) {
    aba.getRange(l, 1, 1, cab.length).setBackground(CINZA).setFontWeight('bold');
    aba.getRange(l, colValor + 2).setBackground(DOURADO_CLARO);
  });
}

/** Resumo para pagar: um bloco por período, mais recente primeiro. */
function abaFechamentos_(ss, d, carimbo) {
  var aba = abaLimpa_(ss, ABA_FECHAMENTOS);
  var cab = ['Período', 'Barbeiro', 'Atendimentos', 'Produziu (R$)', 'Percentual', 'A receber (R$)'];
  titulo_(aba, 'Fechamentos (' + d.periodo + ') · ' + carimbo, cab.length);
  aba.getRange(2, 1, 1, cab.length).setValues([cab]);
  var linhas = d.fechamentos.map(function (f) {
    return [curta_(f.periodo_inicio) + ' a ' + curta_(f.periodo_fim), f.barbeiro, f.atendimentos,
            Number(f.valor), Number(f.pct) / 100, Number(f.comissao)];
  });
  if (linhas.length) aba.getRange(3, 1, linhas.length, cab.length).setValues(linhas);
  formatar_(aba, cab.length, linhas.length);
  aba.getRange(3, 4, linhas.length || 1, 1).setNumberFormat('R$ #,##0.00');
  aba.getRange(3, 5, linhas.length || 1, 1).setNumberFormat('0%');
  aba.getRange(3, 6, linhas.length || 1, 1).setNumberFormat('R$ #,##0.00').setBackground(DOURADO_CLARO).setFontWeight('bold');
}

/** Visão da casa: por dia, quanto cada barbeiro fez e o total. */
function abaTotal_(ss, d, carimbo) {
  var aba = abaLimpa_(ss, ABA_TOTAL);
  var nomes = d.barbeiros.map(function (b) { return b.nome; });
  var cab = ['Data', 'Atendimentos'].concat(nomes.map(function (n) { return n + ' (R$)'; }), ['Total (R$)']);
  titulo_(aba, 'Barbearia — total por dia · ' + carimbo, cab.length);
  aba.getRange(2, 1, 1, cab.length).setValues([cab]);

  var porDia = {}; // dia -> {qtd, barbeiro_id -> valor}
  d.diario.forEach(function (p) {
    var x = porDia[p.dia] || (porDia[p.dia] = { qtd: 0 });
    x.qtd += p.qtd;
    x[p.barbeiro_id] = (x[p.barbeiro_id] || 0) + Number(p.valor);
  });
  var linhas = [];
  for (var dia = d.periodos.length ? d.periodos[0].inicio : d.de; dia <= d.ate; dia = somarDia_(dia)) {
    var x = porDia[dia] || { qtd: 0 }, total = 0;
    var valores = d.barbeiros.map(function (b) { total += x[b.id] || 0; return x[b.id] || ''; });
    linhas.push([dataBonita_(dia), x.qtd || ''].concat(valores, [total || '']));
  }
  if (linhas.length) aba.getRange(3, 1, linhas.length, cab.length).setValues(linhas);
  formatar_(aba, cab.length, linhas.length);
  aba.getRange(3, 3, linhas.length || 1, cab.length - 2).setNumberFormat('R$ #,##0.00');
}

// ---------- ajudantes ----------
function abaLimpa_(ss, nome) {
  var aba = ss.getSheetByName(nome) || ss.insertSheet(nome);
  aba.clear();
  aba.setFrozenRows(2);
  return aba;
}

function titulo_(aba, texto, colunas) {
  aba.getRange(1, 1, 1, colunas).merge().setValue(texto)
    .setBackground(PRETO).setFontColor(DOURADO).setFontWeight('bold').setFontSize(12);
}

function formatar_(aba, colunas, linhas) {
  aba.getRange(2, 1, 1, colunas).setBackground(DOURADO).setFontColor(PRETO).setFontWeight('bold').setHorizontalAlignment('center');
  if (linhas) aba.getRange(3, 2, linhas, colunas - 1).setHorizontalAlignment('center');
  aba.setColumnWidth(1, 150);
  for (var c = 2; c <= colunas; c++) aba.setColumnWidth(c, 110);
}

/** Nome de aba válido (o Google não aceita alguns símbolos). */
function nomeAba_(nome) { return String(nome).replace(/[\[\]\*\?\/\\:]/g, ' ').slice(0, 90); }

/** "2026-12-02" -> "ter 02/12/2026" */
function dataBonita_(ymd) {
  var p = ymd.split('-');
  var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12));
  return DIAS[dt.getUTCDay()] + ' ' + p[2] + '/' + p[1] + '/' + p[0];
}

/** "2026-12-02" -> "02/12" */
function curta_(ymd) { return ymd.slice(8, 10) + '/' + ymd.slice(5, 7); }

/** próximo dia em "AAAA-MM-DD" (sem problema de fuso/horário de verão) */
function somarDia_(ymd) {
  var p = ymd.split('-');
  var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + 1, 12));
  return dt.toISOString().slice(0, 10);
}

/** Mostra aviso quando alguém está com a planilha aberta; no gatilho automático só registra no log. */
function avisar_(msg) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Barbearia', 8); } catch (e) {}
  console.log(msg);
}
