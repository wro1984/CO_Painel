// Segmento virtual CONSOLIDADO (C.O. + TEL somados). Dados inventados.  node --test ferramentas/consolidado.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const C = require('../consolidado.js');

const dia = (seg, d, volume, total, ate, extra = {}) => Object.assign({ segmento: seg, tipo: 'DIA', ordem: '3202611' + String(d).padStart(2, '0'), periodo: String(d).padStart(2, '0') + '/NOV',
  inicio: `2026-11-${String(d).padStart(2, '0')}`, fim: `2026-11-${String(d).padStart(2, '0')}`, dias: 1, diasPeriodo: 1, completo: true, volume, total, ate, corte: 5, base: 'ATENDIDAS', meta: 0.9, semDados: volume === 0 }, extra);
const mes = (seg, dias, volume, total, ate) => ({ segmento: seg, tipo: 'MES', ordem: '120261101', periodo: 'NOV*', inicio: '2026-11-01', fim: '2026-11-30', dias, diasPeriodo: 30, completo: false, volume, total, ate, corte: 5, base: 'ATENDIDAS', meta: 0.9, semDados: false });
const sem = (seg, ini, volume, total, ate, dias = 7) => ({ segmento: seg, tipo: 'SEMANA', ordem: '220261' + ini, periodo: 'x', inicio: `2026-11-${ini.slice(2)}`, fim: `2026-11-${String(+ini.slice(2) + 6).padStart(2, '0')}`, dias, diasPeriodo: 7, completo: dias === 7, volume, total, ate, corte: 5, base: 'ATENDIDAS', meta: 0.9, semDados: false });

// dias 14 e 15: só C.O. (a TEL tem linha, mas sem chamadas: começa no 16); 16 a 18: os dois
const rows = [
  dia('B2C', 14, 100, 90, 80), dia('B2C', 15, 100, 90, 70), dia('B2C', 16, 200, 180, 90), dia('B2C', 17, 200, 180, 100), dia('B2C', 18, 0, 0, 0),
  dia('B2C_TEL', 14, 0, 0, 0), dia('B2C_TEL', 15, 0, 0, 0),             // a consulta traz a TEL com volume 0 (SEM DADOS) antes de começar
  dia('B2C_TEL', 16, 100, 100, 50), dia('B2C_TEL', 17, 100, 100, 60), dia('B2C_TEL', 18, 10, 10, 5),
  mes('B2C', 5, 600, 540, 340), mes('B2C_TEL', 3, 210, 210, 115),
  sem('B2C', '1116', 400, 360, 190, 3), sem('B2C_TEL', '1116', 210, 210, 115, 3),
];

test('dia: soma as duas linhas; antes da TEL o dia vale só o C.O. (histórico) e é marcado', () => {
  const r = C.consolidar(rows);
  const d = Object.fromEntries(r.filter(x => x.tipo === 'DIA').map(x => [x.inicio, x]));
  assert.deepStrictEqual(Object.keys(d).sort(), ['2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18']);
  assert.strictEqual(d['2026-11-16'].volume, 300);
  assert.strictEqual(d['2026-11-16'].total, 280);
  assert.strictEqual(d['2026-11-16'].ate, 140);
  assert.strictEqual(d['2026-11-16'].ns, 0.5);                                  // 140 ÷ 280
  assert.strictEqual(d['2026-11-18'].total, 10);                                 // C.O. zerado + TEL
  // antes da TEL (14 e 15): só o C.O., marcado; sem as partes CO × TEL
  assert.deepStrictEqual([d['2026-11-14'].volume, d['2026-11-14'].total, d['2026-11-14'].ate, d['2026-11-14'].soCo, d['2026-11-14'].pre], [100, 90, 80, true, 1]);
  assert.strictEqual(d['2026-11-15'].ns, 0.7778);                               // 70 ÷ 90, só o C.O.
  assert.deepStrictEqual(d['2026-11-14'].tel, { volume: 0, total: 0, ate: 0 });
  assert.ok(!d['2026-11-16'].soCo && d['2026-11-16'].pre === 0);
  assert.ok(r.every(x => x.segmento === 'CONSOLIDADO' && x.corte === 5 && x.base === 'ATENDIDAS' && x.consolidado && x.desde === '2026-11-16'));
});

test('mês e semana: o mês leva o histórico (C.O. antes da TEL); as partes CO × TEL só os dias da TEL', () => {
  const r = C.consolidar(rows);
  const m = r.find(x => x.tipo === 'MES');
  assert.strictEqual(m.dias, 5);                                                 // os 5 dias do C.O. (14 e 15 só C.O.; 16 a 18 com TEL)
  assert.strictEqual(m.diasPeriodo, 30);
  assert.strictEqual(m.completo, false);                                         // mês em aberto, como o C.O.
  assert.strictEqual(m.volume, 600 + 210);
  assert.strictEqual(m.total, 540 + 210);
  assert.strictEqual(m.ate, 340 + 115);
  assert.strictEqual(m.periodo, 'NOV*');
  // as partes e os cards da TEL: só nos 3 dias da TEL (o C.O. nos mesmos dias)
  assert.deepStrictEqual(m.co, { volume: 200 + 200 + 0, total: 180 + 180 + 0, ate: 90 + 100 + 0 });
  assert.deepStrictEqual(m.tel, { volume: 210, total: 210, ate: 115 });
  assert.deepStrictEqual([m.diasTel, m.pre, m.soCo], [3, 2, false]);              // mês que atravessa o início da TEL: 2 dias só C.O.
  const s = r.find(x => x.tipo === 'SEMANA');
  assert.strictEqual(s.dias, 3);
  assert.strictEqual(s.completo, false);
  assert.deepStrictEqual([s.pre, s.soCo], [0, false]);
});

test('período inteiro antes da TEL: só o C.O., marcado (o histórico de semanas e meses não some)', () => {
  const rs = [...[1, 2, 3, 4, 5, 6, 7].map(d => dia('B2C', d, 100, 90, 80)), ...[1, 2, 3, 4, 5, 6, 7].map(d => dia('B2C_TEL', d, 0, 0, 0)),
    sem('B2C', '1101', 700, 630, 560), sem('B2C_TEL', '1101', 0, 0, 0),
    ...[16, 17].map(d => dia('B2C', d, 100, 90, 80)), ...[16, 17].map(d => dia('B2C_TEL', d, 50, 50, 40))];
  rs.filter(x => x.tipo === 'SEMANA').forEach(x => { x.completo = true; x.dias = 7; });
  const w = C.consolidar(rs).find(x => x.tipo === 'SEMANA');
  assert.deepStrictEqual([w.total, w.ate, w.ns, w.dias, w.completo, w.soCo, w.pre, w.diasTel], [630, 560, 0.8889, 7, true, true, 7, 0]);
  assert.deepStrictEqual(w.tel, { volume: 0, total: 0, ate: 0 });
});

test('período completo dos dois: sem asterisco e igual à soma das linhas do período', () => {
  const dias = [1, 2, 3, 4, 5, 6, 7];
  const rs = [...dias.map(d => dia('B2C', d, 100, 90, 80)), ...dias.map(d => dia('B2C_TEL', d, 50, 50, 40)),
    sem('B2C', '1101', 700, 630, 560), sem('B2C_TEL', '1101', 350, 350, 280)];
  rs.filter(x => x.tipo === 'SEMANA').forEach(x => { x.completo = true; x.dias = 7; });
  const s = C.consolidar(rs).find(x => x.tipo === 'SEMANA');
  assert.strictEqual(s.completo, true);
  assert.strictEqual(s.dias, 7);
  assert.strictEqual(s.total, 630 + 350);
  assert.strictEqual(s.ate, 560 + 280);
  assert.ok(!/\*$/.test(s.periodo));
});

test('sem a TEL, só a TEL, corte ou base diferentes: nada de consolidado', () => {
  assert.deepStrictEqual(C.consolidar(rows.filter(r => r.segmento === 'B2C')), []);
  assert.deepStrictEqual(C.consolidar(rows.filter(r => r.segmento === 'B2C_TEL')), []);
  assert.deepStrictEqual(C.consolidar(rows.map(r => r.segmento === 'B2C_TEL' ? { ...r, corte: 3 } : r)), []);
  assert.deepStrictEqual(C.consolidar(rows.map(r => r.segmento === 'B2C_TEL' ? { ...r, base: 'RECEBIDAS' } : r)), []);
  assert.deepStrictEqual(C.consolidar(null), []);
  assert.deepStrictEqual(C.consolidar([]), []);
});

test('não mexe nas linhas de entrada', () => {
  const antes = JSON.stringify(rows);
  C.consolidar(rows);
  assert.strictEqual(JSON.stringify(rows), antes);
});

test('mesma versão do app, do service worker e dos outros módulos; arquivo no CORE e no index.html', () => {
  const ler = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
  const app = ler('app.js').match(/APP_VERSION = '([^']+)'/)[1];
  assert.deepStrictEqual([C.VERSAO, ler('sw.js').match(/VERSION = '([^']+)'/)[1], ler('sistemas.js').match(/VERSAO = '([^']+)'/)[1], ler('frentes.js').match(/VERSAO = '([^']+)'/)[1],
    ler('canais.js').match(/VERSAO = '([^']+)'/)[1], ler('manobra_ns.js').match(/VERSAO = '([^']+)'/)[1]], [app, app, app, app, app, app]);
  assert.ok(ler('sw.js').includes("'manobra_ns.js'"));
  assert.ok(ler('index.html').includes('<script src="manobra_ns.js"></script>'));
  assert.ok(ler('sw.js').includes("'consolidado.js'"));
  assert.ok(ler('index.html').includes('<script src="consolidado.js"></script>'));
});

test('TEL com linhas zeradas antes de começar vale zero (dia só C.O.); dia zerado DEPOIS do início conta como dia da TEL', () => {
  const r = C.consolidar(rows);
  assert.ok(r.filter(x => x.tipo === 'DIA' && x.inicio < '2026-11-16').every(x => x.soCo));
  const rs = rows.map(x => x.segmento === 'B2C_TEL' && x.inicio === '2026-11-17' && x.tipo === 'DIA' ? { ...x, volume: 0, total: 0, ate: 0, semDados: true } : x);
  const d17 = C.consolidar(rs).find(x => x.tipo === 'DIA' && x.inicio === '2026-11-17');
  assert.strictEqual(d17.total, 180);                                            // só o C.O., mas o dia entra
  assert.ok(!d17.soCo);                                                          // e conta como dia da TEL (a TEL já existia)
  assert.deepStrictEqual(C.consolidar(rows.map(x => x.segmento === 'B2C_TEL' ? { ...x, volume: 0, total: 0, ate: 0 } : x)), []);   // TEL sem nenhuma chamada
});

test('v3.15.0: cada linha do consolidado traz "desde" (primeiro dia da TEL com chamadas)', () => {
  for (const x of C.consolidar(rows)) assert.strictEqual(x.desde, '2026-11-16');
});

test('período antigo, sem as linhas de dia no arquivo (só 49 dias): o mês e a semana inteiros antes da TEL vêm da linha do C.O.', () => {
  const mesAnt = { ...mes('B2C', 31, 150000, 90000, 72000), ordem: '120260901', periodo: 'Set', inicio: '2026-09-01', fim: '2026-09-30', dias: 30, diasPeriodo: 30, completo: true };
  const semAnt = { ...sem('B2C', '0907', 7000, 6300, 5600), ordem: '220260907', periodo: '07/09 a 13/09', inicio: '2026-09-07', fim: '2026-09-13', dias: 7, completo: true };
  const man = { qtd: 40, ate5: 30, hum: 15, rob: 25 }, ant = { ...mesAnt, man, sem: { total: 90000 - 40, ate: 72000 - 30 } };
  const r = C.consolidar([...rows, ant, semAnt]);
  const m = r.find(x => x.tipo === 'MES' && x.inicio === '2026-09-01'), w = r.find(x => x.tipo === 'SEMANA' && x.inicio === '2026-09-07');
  assert.deepStrictEqual([m.volume, m.total, m.ate, m.ns, m.dias, m.completo, m.soCo, m.periodo], [150000, 90000, 72000, 0.8, 30, true, true, 'Set']);
  assert.deepStrictEqual([m.co, m.tel], [{ volume: 0, total: 0, ate: 0 }, { volume: 0, total: 0, ate: 0 }]);   // sem cards CO × TEL
  assert.deepStrictEqual(m.man, man);
  assert.deepStrictEqual(m.sem, { total: 89960, ate: 71970 });                                              // sem manobra = o C.O. sem manobra (a TEL não existia)
  assert.deepStrictEqual([w.total, w.ate, w.soCo, w.completo], [6300, 5600, true, true]);
  assert.strictEqual(r.filter(x => x.tipo === 'MES').length, 2);                                            // Set (histórico) e Nov (a TEL começou nele)
});
