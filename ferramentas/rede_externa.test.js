// Rede externa dentro do NS (botão "Rede externa"). Dados inventados.  node --test ferramentas/rede_externa.test.js
// A conta é a do app; o campo é feito pelo MAPI (ns_rede_externa.calcular, tests/test_ns_rede_externa.py): o formato tem que ser o mesmo nos dois.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const R = require('../rede_externa.js');
const M = require('../manobra_ns.js');
const C = require('../consolidado.js');

const campo = {
  v: 1, inicio: '2026-11-01', ate: '2026-11-18', corte_min: 5,
  dias: [{ d: '2026-11-16', co: [10, 8], tel: [40, 30] }, { d: '2026-11-17', co: [5, 1], tel: [20, 20] }, { d: '2026-11-18', co: [0, 0], tel: [4, 4] }],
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
const por = (l, seg, tipo, d) => l.find(r => r.segmento === seg && r.tipo === tipo && (!d || r.inicio === `2026-11-${d}`));

test('ler: formato válido e recusa de formato desconhecido', () => {
  assert.deepStrictEqual(R.ler(JSON.stringify(campo)), campo);
  for (const ruim of ['', 'não é json', '{}', JSON.stringify({ ...campo, v: 2 }), JSON.stringify({ ...campo, inicio: '2026-12-01' }),
    JSON.stringify({ ...campo, dias: [{ d: '2026-11-16', co: [1, 2], tel: [0, 0] }] }),                              // no corte maior que as atendidas
    JSON.stringify({ ...campo, dias: [campo.dias[0], campo.dias[0]] }),                                             // dia repetido
    JSON.stringify({ ...campo, dias: [{ d: '2026-11-16', co: [1, 1] }] }),                                           // falta a TEL
    JSON.stringify({ ...campo, dias: [{ d: '2026-11-16', co: [-1, 0], tel: [0, 0] }] })]) assert.strictEqual(R.ler(ruim), null, ruim);
});

test('somar: por quem, só com o período inteiro na janela; dia sem registro dentro da janela = zero', () => {
  assert.deepStrictEqual(R.somar(campo, '2026-11-16', '2026-11-18', 'co'), { atend: 15, ate5: 9 });
  assert.deepStrictEqual(R.somar(campo, '2026-11-16', '2026-11-18', 'tel'), { atend: 64, ate5: 54 });
  assert.deepStrictEqual(R.somar(campo, '2026-11-01', '2026-11-15', 'co'), { atend: 0, ate5: 0 });
  assert.strictEqual(R.somar(campo, '2026-10-31', '2026-11-05', 'co'), null);
  assert.strictEqual(R.somar(campo, '2026-11-16', '2026-11-19', 'tel'), null);
  assert.strictEqual(R.somar(null, '2026-11-16', '2026-11-16', 'co'), null);
});

test('aplicar: tira a rede externa do C.O. e da TEL; volume, COE e o resto não mudam; as linhas originais ficam intactas', () => {
  const orig = rows(), antes = JSON.stringify(orig);
  const l = R.aplicar(orig, campo);
  assert.strictEqual(JSON.stringify(orig), antes);
  const co16 = por(l, 'B2C', 'DIA', '16'), tel17 = por(l, 'B2C_TEL', 'DIA', '17');
  assert.deepStrictEqual([co16.total, co16.ate, co16.volume], [170, 82, 200]);                  // 180−10, 90−8; o volume NÃO muda
  assert.deepStrictEqual([co16.redeExt, co16.comRE], [{ atend: 10, ate5: 8 }, { total: 180, ate: 90 }]);
  assert.deepStrictEqual([tel17.total, tel17.ate, tel17.volume], [80, 40, 100]);
  assert.strictEqual(co16.ns, Math.round(82 / 170 * 10000) / 10000);
  assert.deepStrictEqual(por(l, 'COE', 'DIA'), orig[8]);                                         // outros segmentos intactos
  const s = por(l, 'B2C', 'SEMANA');                                                             // semana: soma dos três dias
  assert.deepStrictEqual([s.total, s.ate], [450 - 15, 235 - 9]);
  assert.strictEqual(por(l, 'B2C_TEL', 'SEMANA').total, 210 - 64);
});

test('aplicar: período que o campo não cobre fica igual e marcado; sem campo devolve as mesmas linhas', () => {
  const curto = { ...campo, ate: '2026-11-17', dias: campo.dias.slice(0, 2) };
  const l = R.aplicar(rows().map(r => r.tipo === 'DIA' ? r : { ...r, fim: '2026-11-22' }), curto);
  assert.strictEqual(por(l, 'B2C', 'DIA', '18').reSem, true);                                  // 18/11 é depois do último dia do campo
  assert.strictEqual(por(l, 'B2C', 'DIA', '18').total, 90);
  assert.strictEqual(por(l, 'B2C', 'DIA', '16').reSem, undefined);
  const r = rows();
  assert.strictEqual(R.aplicar(r, null), r);
});

test('aplicar: se a conta não fecha (tiraria mais do que há) a linha fica como veio, marcada', () => {
  const absurdo = { ...campo, dias: [{ d: '2026-11-16', co: [500, 400], tel: [0, 0] }] };
  const l = R.aplicar(rows(), absurdo);
  const co16 = por(l, 'B2C', 'DIA', '16');
  assert.strictEqual(co16.reSem, true);
  assert.deepStrictEqual([co16.total, co16.ate], [180, 90]);
});

test('aplicar: dia sem dados e TEL antes de existir não são tocados', () => {
  const l = R.aplicar([dia('B2C_TEL', 10, 0, 0, 0), dia('B2C', 10, 100, 90, 50)], { ...campo, inicio: '2026-11-01' });
  assert.deepStrictEqual(l[0], dia('B2C_TEL', 10, 0, 0, 0));
  assert.strictEqual(l[1].redeExt.atend, 0);                                                   // dentro da janela sem registro = zero
});

test('o consolidado soma o C.O. e a TEL já sem a rede externa; a manobra soma depois (são somas, a ordem não muda o resultado)', () => {
  const info = { v: 1, inicio: '2026-11-01', ate: '2026-11-18', corte_min: 5, dias: [{ d: '2026-11-16', h: [1, 1], r: [0, 0] }] };
  const a = M.aplicar(R.aplicar(rows(), campo), info), b = R.aplicar(M.aplicar(rows(), info), campo);
  const c1 = C.consolidar(a), c2 = C.consolidar(b);
  const d16 = l => l.find(r => r.tipo === 'DIA' && r.inicio === '2026-11-16');
  assert.deepStrictEqual([d16(c1).total, d16(c1).ate], [d16(c2).total, d16(c2).ate]);
  assert.deepStrictEqual([d16(c1).total, d16(c1).ate], [(180 - 10 + 1) + (100 - 40), (90 - 8 + 1) + (50 - 30)]);
  assert.strictEqual(d16(c1).volume, 200 + 100);                                               // o volume do consolidado continua com a rede externa
});

test('comparar: NS com e sem a rede externa, nos dois estados do botão', () => {
  const sem_ = R.aplicar(rows(), campo), l0 = rows();
  const ref = R.refDe(l0);
  const desligado = R.comparar(por(sem_, 'B2C', 'DIA', '16'), campo, 'B2C', true, ref);          // botão desligado: a linha mostrada já está sem
  const ligado = R.comparar(por(l0, 'B2C', 'DIA', '16'), campo, 'B2C', false, ref);              // botão ligado: a linha mostrada é a de antes
  for (const c of [desligado, ligado]) {
    assert.deepStrictEqual([c.atend, c.ate5], [10, 8]);
    assert.ok(Math.abs(c.nsCom - 90 / 180) < 1e-12);
    assert.ok(Math.abs(c.nsSem - 82 / 170) < 1e-12);
    assert.ok(Math.abs(c.pesoAtend - 10 / 180) < 1e-12);
  }
  const cons = { segmento: 'CONSOLIDADO', tipo: 'DIA', inicio: '2026-11-16', fim: '2026-11-16', volume: 300, total: 280, ate: 140, semDados: false };
  const c = R.comparar(cons, campo, 'CONSOLIDADO', false, ref);                                  // consolidado: C.O. + TEL
  assert.deepStrictEqual([c.atend, c.ate5], [50, 38]);
  assert.ok(Math.abs(c.nsSem - (140 - 38) / (280 - 50)) < 1e-12);
  assert.strictEqual(R.comparar(por(l0, 'COE', 'DIA'), campo, 'COE', false, ref), null);          // COE e Manobra não têm rede externa
  assert.strictEqual(R.comparar(por(l0, 'B2C', 'DIA', '16'), null, 'B2C', false, ref), null);
  assert.strictEqual(R.comparar({ ...por(l0, 'B2C', 'DIA', '16'), inicio: '2026-10-01', fim: '2026-10-31' }, { ...campo, inicio: '2026-11-01' }, 'B2C', false, ref), null);
});

test('versão igual à do app (senão o módulo não liga)', () => {
  const v = re => (fs.readFileSync(__dirname + '/../' + re, 'utf8').match(/(?:APP_VERSION|VERSION|VERSAO) = '([^']+)'/) || [])[1];
  for (const f of ['app.js', 'sw.js', 'sistemas.js', 'frentes.js', 'consolidado.js', 'rede_externa.js']) assert.strictEqual(v(f), R.VERSAO, f);
});
