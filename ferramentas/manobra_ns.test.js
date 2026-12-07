// Manobra dentro do NS do C.O. (regra do analista, 01/12/2026). Dados inventados.  node --test ferramentas/manobra_ns.test.js
// Os números deste arquivo são os MESMOS de tests/test_ns_manobra_ns.py no MAPI (a conta do e-mail): mudou aqui, mude lá.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const M = require('../manobra_ns.js');
const C = require('../consolidado.js');

const campo = {
  v: 1, inicio: '2026-11-01', ate: '2026-11-18', corte_min: 5,
  dias: [{ d: '2026-11-16', h: [10, 8], r: [20, 20] }, { d: '2026-11-17', h: [5, 1], r: [15, 15] }, { d: '2026-11-18', h: [0, 0], r: [4, 4] }],
};
const dia = (seg, d, volume, total, ate, extra = {}) => Object.assign({ segmento: seg, tipo: 'DIA', ordem: '3202611' + String(d).padStart(2, '0'), periodo: String(d).padStart(2, '0') + '/NOV',
  inicio: `2026-11-${String(d).padStart(2, '0')}`, fim: `2026-11-${String(d).padStart(2, '0')}`, dias: 1, diasPeriodo: 1, completo: true, volume, total, ate, corte: 5, base: 'ATENDIDAS', meta: 0.9, semDados: volume === 0, extras: {} }, extra);
const sem = (seg, volume, total, ate) => ({ segmento: seg, tipo: 'SEMANA', ordem: '220261116', periodo: '16/11 a 22/11*', inicio: '2026-11-16', fim: '2026-11-22', dias: 3, diasPeriodo: 7, completo: false,
  volume, total, ate, corte: 5, base: 'ATENDIDAS', meta: 0.9, semDados: false, extras: {} });
const rows = () => [
  dia('B2C', 16, 200, 180, 90), dia('B2C', 17, 200, 180, 100), dia('B2C', 18, 100, 90, 45), sem('B2C', 500, 450, 235),
  dia('B2C_TEL', 16, 100, 100, 50), dia('B2C_TEL', 17, 100, 100, 60), dia('B2C_TEL', 18, 10, 10, 5), sem('B2C_TEL', 210, 210, 115),
  dia('COE', 16, 50, 50, 40),
];

test('ler: formato válido e recusa de formato desconhecido', () => {
  assert.deepStrictEqual(M.ler(JSON.stringify(campo)), campo);
  for (const ruim of ['', 'não é json', '{}', JSON.stringify({ ...campo, v: 2 }), JSON.stringify({ ...campo, inicio: '2026-12-01' }),
    JSON.stringify({ ...campo, dias: [{ d: '2026-11-16', h: [1, 2], r: [0, 0] }] }),                              // até 5 min maior que o total
    JSON.stringify({ ...campo, dias: [campo.dias[0], campo.dias[0]] }),                                          // dia repetido
    JSON.stringify({ ...campo, dias: [{ d: '2026-11-16', h: [1, 1] }] }),
    JSON.stringify({ ...campo, dias: [{ d: '2026-11-16', h: [-1, 0], r: [0, 0] }] })]) assert.strictEqual(M.ler(ruim), null, ruim);
});

test('somar: só com o período inteiro dentro da janela do campo; dia sem registro dentro da janela = zero', () => {
  const s = M.somar(campo, '2026-11-16', '2026-11-18');
  assert.deepStrictEqual([s.qtd, s.ate5, s.hum, s.rob], [54, 48, 15, 39]);
  assert.deepStrictEqual([M.somar(campo, '2026-11-01', '2026-11-15').qtd, M.somar(campo, '2026-11-01', '2026-11-15').ate5], [0, 0]);   // sem registro = zero
  assert.strictEqual(M.somar(campo, '2026-10-31', '2026-11-05'), null);     // começa antes da janela do campo
  assert.strictEqual(M.somar(campo, '2026-11-16', '2026-11-19'), null);     // termina depois do último dia do campo
  assert.strictEqual(M.somar(null, '2026-11-16', '2026-11-16'), null);
});

test('aplicar: o NS GERAL do C.O. leva a manobra; o volume e as outras linhas não mudam; o original não é alterado', () => {
  const orig = rows(), antes = JSON.stringify(orig);
  const r = M.aplicar(orig, campo);
  assert.strictEqual(JSON.stringify(orig), antes);                                   // não altera a entrada
  const d16 = r.find(x => x.segmento === 'B2C' && x.inicio === '2026-11-16' && x.tipo === 'DIA');
  assert.deepStrictEqual([d16.volume, d16.total, d16.ate, d16.ns], [200, 210, 118, 0.5619]);   // (90 + 28) ÷ (180 + 30)
  assert.deepStrictEqual(d16.man, { qtd: 30, ate5: 28, hum: 10, rob: 20 });
  assert.deepStrictEqual(d16.sem, { total: 180, ate: 90 });
  assert.strictEqual(M.nsSem(d16), 0.5);
  assert.strictEqual(M.nsManobra(d16), 28 / 30);
  assert.strictEqual(M.nsGeral(d16), 118 / 210);
  const d17 = r.find(x => x.segmento === 'B2C' && x.inicio === '2026-11-17');
  assert.deepStrictEqual([d17.total, d17.ate, d17.ns], [200, 116, 0.58]);
  const d18 = r.find(x => x.segmento === 'B2C' && x.inicio === '2026-11-18');
  assert.deepStrictEqual([d18.total, d18.ate, d18.ns], [94, 49, 0.5213]);
  // semana em aberto (16 a 22, arquivo até 18): só precisa de manobra até o último dia do arquivo
  const w = r.find(x => x.segmento === 'B2C' && x.tipo === 'SEMANA');
  assert.deepStrictEqual([w.total, w.ate, w.ns, w.man.qtd], [504, 283, 0.5615, 54]);
  // TEL e COE ficam como vieram (mesmo objeto)
  const o = rows();
  for (const i of [4, 5, 6, 7, 8]) assert.deepStrictEqual(r[i], o[i]);
});

test('aplicar: período que o campo não cobre fica com o NS de antes e é marcado; sem o campo devolve as mesmas linhas', () => {
  const curto = { ...campo, ate: '2026-11-17' };                                      // a manobra do dia 18 ainda não chegou
  const r = M.aplicar(rows(), curto);
  const d17 = r.find(x => x.segmento === 'B2C' && x.inicio === '2026-11-17');
  assert.ok(d17.man && !d17.manSem);
  const d18 = r.find(x => x.segmento === 'B2C' && x.inicio === '2026-11-18');
  assert.deepStrictEqual([d18.total, d18.ate, d18.man, d18.manSem], [90, 45, undefined, true]);
  const w = r.find(x => x.segmento === 'B2C' && x.tipo === 'SEMANA');                 // a semana vai até o dia 18: não cobre
  assert.deepStrictEqual([w.total, w.ate, w.man, w.manSem], [450, 235, undefined, true]);
  const o = rows();
  assert.strictEqual(M.aplicar(o, null), o);
});

test('consolidado: soma o C.O. ajustado + a TEL; sem manobra = C.O. sem manobra + TEL; dia sem manobra marca manSem', () => {
  const c = C.consolidar(M.aplicar(rows(), campo));
  const d16 = c.find(x => x.tipo === 'DIA' && x.inicio === '2026-11-16');
  assert.deepStrictEqual([d16.volume, d16.total, d16.ate], [300, 310, 168]);                          // (118 + 50) ÷ (210 + 100)
  assert.strictEqual(d16.ns, Math.round(168 / 310 * 10000) / 10000);
  assert.deepStrictEqual(d16.man, { qtd: 30, ate5: 28, hum: 10, rob: 20 });
  assert.deepStrictEqual(d16.sem, { total: 280, ate: 140 });                                          // 180 + 100, 90 + 50
  assert.strictEqual(M.nsSem(d16), 0.5);
  const w = c.find(x => x.tipo === 'SEMANA');
  assert.deepStrictEqual([w.man.qtd, w.man.ate5, w.sem.total, w.sem.ate], [54, 48, 180 + 180 + 90 + 210, 90 + 100 + 45 + 115 - 0]);
  const parcial = C.consolidar(M.aplicar(rows(), { ...campo, ate: '2026-11-17' }));
  const p18 = parcial.find(x => x.tipo === 'DIA' && x.inicio === '2026-11-18');
  assert.ok(p18.manSem && !p18.man);
  const pw = parcial.find(x => x.tipo === 'SEMANA');
  assert.ok(pw.manSem && !pw.man);                                                                    // semana com um dia sem manobra: não mistura
  // sem o campo nada muda no consolidado (nem marcas)
  const sem0 = C.consolidar(rows()).find(x => x.tipo === 'DIA' && x.inicio === '2026-11-16');
  assert.deepStrictEqual([sem0.total, sem0.ate, sem0.man, sem0.manSem], [280, 140, undefined, undefined]);
});

test('app.js liga o campo: cripto, tela, persistência e limpeza na saída', () => {
  const app = fs.readFileSync(__dirname + '/../app.js', 'utf8'), cripto = fs.readFileSync(__dirname + '/../cripto.js', 'utf8');
  assert.ok(cripto.includes("'manobra_ns'") && cripto.includes('abrirManobraNs'));
  for (const t of ['manobraNsDoPacote(', 'manobraNsDoMapi(d.manobra_ns)', 'MNS.aplicar(', 'cardNsManobra(cur, prev)', "dbPut({ id: MNS_ID", 'await apagarManobraNs()',
    "s.id !== SIS_ID && s.id !== MNS_ID", 'carregarManobraNsSalva()']) assert.ok(app.includes(t), t);
});
