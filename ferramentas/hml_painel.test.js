// Testes do HML da repaginação (hml/ns/painel.js): contas e textos, sem DOM. Números inventados.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const PN = require('../hml/ns/painel.js');

const p = (ini, fim, n, esperado, v, t, a, extra = {}) => Object.assign({ ini, fim, n, esperado, completo: n === esperado, val: { v, t, a }, ns: t ? a / t : null, meta: 0.8 }, extra);
const dia = (iso, v, t, a) => p(iso, iso, 1, 1, v, t, a);

test('janela: 7 colunas que acompanham a seleção, sem trava de 7 dias', () => {
  assert.deepEqual(PN.janela(49, null, null), { sel: 48, fim: 48, ini: 42, k: 7 });
  assert.deepEqual(PN.janela(49, 10, 48), { sel: 10, fim: 16, ini: 10, k: 7 });          // selecionou um dia antigo: a janela vai junto
  assert.deepEqual(PN.janela(49, 0, 48), { sel: 0, fim: 6, ini: 0, k: 7 });              // começo do arquivo
  assert.deepEqual(PN.janela(5, 2, 4), { sel: 2, fim: 4, ini: 0, k: 5 });                // série menor que 7
  assert.deepEqual(PN.janela(49, 30, 34), { sel: 30, fim: 34, ini: 28, k: 7 });          // seleção já dentro da janela: não mexe
  assert.deepEqual(PN.janela(0, null, null), { sel: 0, fim: 0, ini: 0, k: 0 });
});
test('indiceDaData: o período que contém a data; antes do início da série, o primeiro', () => {
  const P = [p('2026-11-16', '2026-11-22', 7, 7, 1, 1, 1), p('2026-11-23', '2026-11-29', 7, 7, 1, 1, 1), p('2026-11-30', '2026-12-06', 7, 7, 1, 1, 1)];
  assert.equal(PN.indiceDaData(P, '2026-11-25'), 1);
  assert.equal(PN.indiceDaData(P, '2026-12-06'), 2);
  assert.equal(PN.indiceDaData(P, '2026-10-01'), 0);                                      // TEL começa em 16/11: dia antigo cai no primeiro período
  assert.equal(PN.indiceDaData(P, '2027-01-01'), 2);
});
test('situação pelo NS exibido, meta vinda dos dados', () => {
  assert.equal(PN.sta(0.8996, 0.9), 'ok');            // 89,96% aparece 90,0%
  assert.equal(PN.sta(0.80, 0.8), 'ok');
  assert.equal(PN.sta(0.75, 0.8), 'warn');
  assert.equal(PN.sta(0.6999, 0.8), 'warn');          // 69,99% aparece 70,0%
  assert.equal(PN.sta(0.69, 0.8), 'bad');
  assert.equal(PN.staTxt(0.85, 0.8), 'Meta atingida');
});
test('formatação em pt-BR', () => {
  assert.equal(PN.pct(0.8267), '82,7%');
  assert.equal(PN.fmt(45408), '45.408');
  assert.equal(PN.n1(0.892), '89,2');
  assert.equal(PN.pp(0.8267, 0.7857), '4,1 p.p.');
  assert.equal(PN.pct0(0.8), '80%');
});
test('rótulos de dia, semana e mês', () => {
  const d = dia('2026-11-30', 1, 1, 1), s = p('2026-11-30', '2026-12-06', 1, 7, 1, 1, 1), m = p('2026-11-01', '2026-11-30', 30, 30, 1, 1, 1);
  assert.equal(PN.rotulo(d, 'DIA'), 'seg, 30/nov');
  assert.equal(PN.rotulo(s, 'SEMANA'), '30/11 a 06/12');
  assert.equal(PN.rotulo(m, 'MES'), 'Novembro/26');
  assert.equal(PN.subRotulo(d, 'DIA', true), 'último dia com dados');
  assert.equal(PN.subRotulo(d, 'DIA', false), 'segunda-feira');
  assert.equal(PN.subRotulo(s, 'SEMANA'), 'parcial · 1 de 7 dias');
  assert.equal(PN.subRotulo(p('2026-11-01', '2026-11-30', 15, 30, 1, 1, 1), 'MES'), 'parcial · 15 de 30 dias');
  assert.equal(PN.porUnid('DIA', 1), 'só segundas');
  assert.equal(PN.porUnid('SEMANA', 1), 'por semana');
});
test('variações: receber mais = vermelho, só entre períodos completos; NS em p.p.', () => {
  assert.match(PN.varVol(110, 100, true), /class="dn">▲ 10,0%/);
  assert.match(PN.varVol(90, 100, true), /class="up">▼ 10,0%/);
  assert.match(PN.varVol(110, 100, false), /período parcial/);
  assert.match(PN.varQtd(110, 100, true), /class="up">▲ 10,0%/);
  assert.match(PN.varPP(0.89, 0.82), /class="up">▲ 7,0 p\.p\./);
  assert.match(PN.varPP(0.80, 0.82), /class="dn">▼ 2,0 p\.p\./);
  assert.equal(PN.vMiniVol(1, null, true), '');
  assert.equal(PN.vMiniPP(null, 0.8), '');
});
test('curva monótona: passa pelos pontos sem pico nem vale inventado', () => {
  const c = PN.curva([[0, 10], [10, 20], [20, 20], [30, 5]]);
  assert.ok(c.startsWith('M0,10 C'));
  assert.equal((c.match(/C/g) || []).length, 3);
  assert.equal(PN.curva([[0, 1]]), '');
});

const CTX = (per = 'DIA', wd = -1) => {
  const P = [dia('2026-12-05', 1843, 1500, 1206), dia('2026-12-06', 1891, 1600, 1368), dia('2026-12-07', 7716, 6986, 6018)];
  P[2].temMan = true;
  return { P, ini: 0, k: 3, sel: 2, per, wd, M: 0.8, C: 5, pil: x => [[x.val.v, '#642A90']] };
};
test('escala do NS: piso de 60%, mais baixo quando o NS (ou a meta) chega perto dele', () => {
  assert.equal(PN.baixoNs([0.8, 0.9], 0.8), 0.6);                  // normal: 60%
  assert.equal(PN.baixoNs([0.547, 0.9], 0.9), 0.4);                // 54,7% não pode virar uma barra de altura zero
  assert.equal(PN.baixoNs([0.62], 0.9), 0.5);                      // a menos de 5 pontos do piso: desce
  assert.equal(PN.baixoNs([0.30], 0.9), 0.2);
  assert.equal(PN.baixoNs([null, 0.7], null), 0.6);
  assert.deepEqual(PN.marcas(0.6), [0.6, 0.7, 0.8, 0.9, 1]);
  assert.deepEqual(PN.marcas(0.4), [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
  const c = { P: [dia('2026-12-06', 100, 100, 54), dia('2026-12-07', 100, 100, 93)], ini: 0, k: 2, sel: 0, per: 'DIA', wd: -1, M: 0.9, C: 5, pil: x => [[x.val.v, '#642A90']] };
  assert.match(PN.chartVol(c), />40%</); assert.match(PN.chartNS(c), />40%</);                  // eixo começa em 40%
  c.P = [dia('2026-12-06', 100, 100, 85), dia('2026-12-07', 100, 100, 93)];
  assert.doesNotMatch(PN.chartNS(c), />40%</);                                                  // sem NS baixo, continua 60%
});
test('gráficos: SVG com números completos (milhar), linha laranja e hachura só no parcial', () => {
  const c = CTX('SEMANA');
  c.P = [p('2026-11-23', '2026-11-29', 7, 7, 45408, 40169, 33214), p('2026-11-30', '2026-12-06', 1, 7, 9284, 8000, 7137)];
  c.ini = 0; c.k = 2; c.sel = 1;
  const v = PN.chartVol(c), n = PN.chartNS(c);
  assert.match(v, /45\.408/); assert.doesNotMatch(v, /45k|45,4k/);
  assert.match(v, /stroke="#FF9901"/);
  assert.equal((v.match(/class="hach"/g) || []).length, 1);                              // só a semana em aberto
  assert.match(n, /stroke-dasharray="4 4"/);                                              // linha da meta
  assert.match(v, /30\/11\*/);                                                            // * no rótulo do parcial
  assert.match(v, /viewBox="0 0 338 252"/); assert.match(n, /viewBox="0 0 338 228"/);
});
test('corte vem dos dados: nenhum "5 min" fixo no desenho nem nas mensagens', () => {
  const c = CTX(); c.C = 1;
  const x = { P: c.P, ini: 0, k: 3, sel: 2, per: 'DIA', wd: -1, C: 1, vol: 'Chamadas recebidas', nomePg: 'COE', tagTitulo: '', temManSel: false, lvR: 'Recebidas', lvT: 'Atendidas' };
  const w = PN.textoWhats(PN.conteudoMsg(x));
  assert.match(w, /\(1 min\)/); assert.match(w, /NS 1 min/); assert.match(w, /Em 1 min/); assert.doesNotMatch(w, /5 min/);
  assert.doesNotMatch(PN.chartNS(c) + PN.chartVol(c), /5 min/);
  const img = PN.svgImagem({ c, cur: c.P[2], prev: c.P[1], nomePg: 'COE', filtroTxt: '', fimISO: '2026-12-07', kv: [['Recebidas', '1'], ['Atendidas', '1'], ['Em 1 min', '1']], tituloNs: 'NS 1 MIN', legV: '', volRot: 'RECEBIDAS', ultimo: true, parcial: false }).svg;
  assert.match(img, /NS 1 MIN POR DIA/); assert.doesNotMatch(img, /NS 5 MIN/);
});
test('WhatsApp "o que está na tela": período selecionado, ▶️, var. e concordância', () => {
  const P = [p('2026-11-09', '2026-11-15', 7, 7, 40000, 36000, 28000), p('2026-11-16', '2026-11-22', 7, 7, 43000, 38000, 31000), p('2026-11-23', '2026-11-29', 7, 7, 45408, 40169, 33214), p('2026-11-30', '2026-12-06', 1, 7, 9284, 8000, 7137)];
  P[2].temMan = true;
  const x = { P, ini: 0, k: 4, sel: 2, per: 'SEMANA', wd: -1, C: 5, vol: 'Chamadas recebidas', nomePg: 'B2C (CO + TEL)', tagTitulo: '', temManSel: true, lvR: 'Recebidas', lvT: 'Atend. + manobras' };
  const c = PN.conteudoMsg(x), w = PN.textoWhats(c);
  assert.match(w, /^📊 \*Chamadas recebidas x NS \(5 min · com manobra\) · B2C \(CO \+ TEL\)\*/);
  assert.match(w, /📅 \*23\/11 a 29\/11 \(semana completa\)\*/);
  assert.match(w, /vs semana anterior \(16\/11 a 22\/11\)/);
  assert.match(w, /▶️ 23\/11 a 29\/11 +\(7\/7\)/);
  assert.match(w, /▫️ 30\/11 a 06\/12\* \(1\/7\)/);
  assert.match(w, /\*Semanal – últimas 4 semanas\*/);
  assert.match(w, /\* _parcial_/);
  assert.match(w, /Fonte: https:\/\/wro1984\.github\.io\/CO_Painel\//);
  const dias = { P: [dia('2026-12-01', 1, 1, 1), dia('2026-12-02', 1, 1, 1)], ini: 0, k: 2, sel: 1, per: 'DIA', wd: 1, C: 5, vol: 'Manobras', nomePg: 'Manobra', tagTitulo: '', temManSel: false, lvR: 'Manobras', lvT: '' };
  assert.match(PN.conteudoMsg(dias).bloco.titulo, /só segundas – últimas 2 segundas/);
  assert.match(PN.conteudoMsg(dias).titulo, /^Manobras x NS \(5 min\) · Manobra/);
  const t = PN.htmlTeams(c);
  assert.match(t, /background:#F6F1FA/);                                                  // linha selecionada
  assert.equal((t.match(/<table/g) || []).length, 1);
});
test('Resumo completo: Dia + Semana + Mês numa mensagem; Teams com 3 tabelas', () => {
  const dias = Array.from({ length: 10 }, (_, i) => dia('2026-11-' + String(20 + i).padStart(2, '0'), 1000 + i, 900, 700 + i));
  const sem = [p('2026-11-23', '2026-11-29', 7, 7, 1, 1, 1), p('2026-11-30', '2026-12-06', 1, 7, 1, 1, 1)];
  const mes = [p('2026-10-01', '2026-10-31', 31, 31, 1, 1, 1), p('2026-11-01', '2026-11-30', 30, 30, 1, 1, 1)];
  const r = PN.resumoMsg({ C: 5, vol: 'Chamadas recebidas', nomePg: 'CO', tagTitulo: '', temMan: false, blocos: [{ per: 'DIA', P: dias }, { per: 'SEMANA', P: sem }, { per: 'MES', P: mes }] });
  const w = PN.textoResumo(r);
  assert.match(w, /\*Diário – últimos 7 dias\*/); assert.match(w, /\*Semanal – últimas 2 semanas\*/); assert.match(w, /\*Mensal – últimos 2 meses\*/);
  assert.equal(r.blocos[0].linhas.length, 7);
  assert.equal(r.blocos[0].linhas[0].lab, '29/nov dom');                                  // do mais recente para o mais antigo
  assert.equal((PN.htmlResumo(r).match(/<table/g) || []).length, 3);
});
test('imagem do compartilhar: SVG com o período selecionado e os dois gráficos', () => {
  const c = CTX();
  const im = PN.svgImagem({ c, cur: c.P[2], prev: c.P[1], nomePg: 'B2C (CO + TEL)', filtroTxt: ' · só segundas', fimISO: '2026-12-07', kv: [['Recebidas', '7.716'], ['Atend. + manobras', '6.986'], ['Em 5 min', '6.018']],
    tituloNs: 'NS 5 MIN · COM MANOBRA · SÓ CO', legV: 'CO + TEL', volRot: 'RECEBIDAS', ultimo: true, parcial: true });
  assert.equal(im.w, 390);
  assert.match(im.svg, /Nível de Serviço · B2C \(CO \+ TEL\)/); assert.match(im.svg, /Dia · só segundas · dados até 07\/12\/26/);
  assert.match(im.svg, /\* período parcial \(hachurado\)/); assert.doesNotMatch(im.svg, /class="col"/);
});
test('tema claro/escuro escolhido no HUB: sem @media solto, só html[data-tema], mesma chave co-tema do HUB', () => {
  const dir = path.join(__dirname, '..', 'hml', 'ns');
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), css = fs.readFileSync(path.join(dir, 'painel.css'), 'utf8');
  assert.doesNotMatch(css, /@media \(prefers-color-scheme/); assert.doesNotMatch(html, /@media \(prefers-color-scheme/);
  assert.match(html, /localStorage\.getItem\('co-tema'\)/);                              // a mesma chave do HUB (wro1984.github.io, tema.js)
  assert.match(html, /<meta name="color-scheme" content="light dark">/);
  assert.match(css, /html\[data-tema=escuro\] body\.pnv\{/);
  assert.ok(html.indexOf("localStorage.getItem('co-tema')") < html.indexOf('<style>'), 'o tema é resolvido antes do CSS (sem piscar)');
});
test('versão 3.18.0 nos 7 lugares do HML', () => {
  const dir = path.join(__dirname, '..', 'hml', 'ns');
  const ler = f => fs.readFileSync(path.join(dir, f), 'utf8');
  assert.match(ler('app.js'), /const APP_VERSION = '3\.18\.0'/);
  assert.match(ler('sw.js'), /const VERSION = '3\.18\.0'/);
  for (const f of ['sistemas.js', 'frentes.js', 'consolidado.js', 'canais.js', 'manobra_ns.js']) assert.match(ler(f), /VERSAO = '3\.18\.0'/, f);
  assert.equal(PN.VERSAO, '3.18.0');                                                      // 8º lugar: o módulo novo
});
test('o HML não muda a conta dos módulos: iguais aos de produção, fora o número da versão', () => {
  const norm = t => t.replace(/3\.1\d\.\d/g, 'V');
  for (const f of ['parser.js', 'sistemas.js', 'frentes.js', 'consolidado.js', 'canais.js', 'manobra_ns.js'])
    assert.equal(norm(fs.readFileSync(path.join(__dirname, '..', 'hml', 'ns', f), 'utf8')), norm(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')), f);
});
test('armazenamento do HML separado do de produção (mesma origem do GitHub Pages)', () => {
  const ler = f => fs.readFileSync(path.join(__dirname, '..', 'hml', 'ns', f), 'utf8');
  const app = ler('app.js');
  assert.match(app, /DB_NAME = 'ns-painel-hml'/); assert.match(app, /'ns-segmento-hml'/); assert.match(ler('cripto.js'), /const DB = 'co-painel-acesso-hml'/);
  assert.doesNotMatch(app, /'ns-segmento'|DB_NAME = 'ns-painel'[^-]/);
  assert.match(ler('sw.js'), /'ns-painel-hml-v'/);
  assert.match(app, /fetch\('\.\.\/\.\.\/dados\.json'/);                                  // lê o dados.json de produção, só leitura
});

test('quem compartilhou: só foto em base64 (nunca endereço), nome escapado, iniciais sem símbolos', () => {
  const FOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  assert.deepEqual(PN.perfilOk({ nome: ' Maria Souza ', foto: FOTO }), { nome: 'Maria Souza', foto: FOTO });
  assert.deepEqual(PN.perfilOk({ nome: 'M', foto: 'https://evil/x.png' }), { nome: 'M', foto: null });
  assert.deepEqual(PN.perfilOk({ foto: 'javascript:alert(1)' }), null);
  assert.equal(PN.perfilOk(null), null);
  assert.equal(PN.iniciais('Maria de Souza Lima'), 'ML'); assert.equal(PN.iniciais('  ana '), 'A'); assert.equal(PN.iniciais('<b>'), 'B');
  const c = CTX();
  const base = { c, cur: c.P[2], prev: c.P[1], nomePg: 'CO', filtroTxt: '', fimISO: '2026-12-07', kv: [['Recebidas', '1'], ['Atendidas', '1'], ['Em 5 min', '1']], tituloNs: 'NS 5 MIN', legV: '', volRot: 'RECEBIDAS', ultimo: true, parcial: false };
  const sem = PN.svgImagem(base), com = PN.svgImagem(Object.assign({}, base, { perfil: { nome: 'Maria <Souza>', foto: FOTO } }));
  assert.doesNotMatch(sem.svg, /Compartilhado por/); assert.equal(com.h, sem.h + 50);
  assert.match(com.svg, /Compartilhado por/); assert.match(com.svg, /Maria &lt;Souza&gt;/); assert.match(com.svg, /<image href="data:image\/jpeg;base64,/);
  const soNome = PN.svgImagem(Object.assign({}, base, { perfil: { nome: 'Maria Souza' } }));
  assert.doesNotMatch(soNome.svg, /<image/); assert.match(soNome.svg, />MS</);
});
