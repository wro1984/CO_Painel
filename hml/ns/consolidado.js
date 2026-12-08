/* NS Painel — Consolidado: C.O. + TEL somados.
 * Puro JS (navegador e Node). Constrói, SÓ NA MEMÓRIA, o segmento virtual CONSOLIDADO a partir das linhas do B2C (o C.O.) e do
 * B2C_TEL (a TEL/parceira) do TXT do NS. Nada é gravado e nenhum número do TXT muda: o MAPI continua publicando só B2C e B2C_TEL.
 *
 * Regra (a mesma do cardCoTel desde a v3.13.0): NS = (no corte do C.O. + no corte da TEL) ÷ (atendidas do C.O. + atendidas da TEL).
 * Histórico (v3.17.1): o B2C volta a ter TODO o histórico do C.O. Antes do primeiro dia da TEL com chamadas (16/11/2026) a TEL não atendia: o dia vale só o C.O.
 * (TEL = zero) e é marcado (`soCo` no dia, semana ou mês inteiramente antes da TEL; `pre` = quantos dias do período são só C.O.). A v3.14.1 tinha cortado o B2C em 16/11 e a
 * aba perdeu os 6 meses de Semana e Mês. As partes `co` e `tel` (cards CO × TEL, Acionamentos, canais) continuam só dos dias DA TEL (`desde`, `diasTel`).
 * Semana e mês: soma dos dias consolidados do período (os do histórico incluídos).
 * Manobra no NS (v3.17.0, manobra_ns.js): o C.O. chega com a manobra dentro (total/ate já somados, r.man e r.sem); a TEL não tem manobra. O consolidado soma
 * o C.O. ajustado + a TEL e guarda `man` (manobras do período) e `sem` (o C.O. sem manobra + a TEL, o NS de antes) só quando TODOS os dias do período têm
 * manobra; se faltar a manobra de algum dia, o período leva manSem = true (NS misto, o app avisa).
 * Qualquer dúvida (corte ou base do NS diferentes entre os dois, só um dos segmentos) = devolve [] e a aba Consolidado não aparece.
 */
(function (root) {
  'use strict';
  const VERSAO = '3.18.0';
  const SEGMENTO = 'CONSOLIDADO', CO = 'B2C', TEL = 'B2C_TEL';
  const segDe = r => r.segmento || CO;
  const ns4 = (a, b) => b > 0 ? Math.round(a / b * 10000) / 10000 : null;

  // a parte de cada um nos MESMOS dias do consolidado (a TEL pode cobrir só parte do período): o card do C.O. e o da TEL no consolidado usam isto
  const parte = r => ({ volume: r.volume, total: r.total, ate: r.ate });
  const somaParte = l => l.reduce((a, r) => ({ volume: a.volume + r.volume, total: a.total + r.total, ate: a.ate + r.ate }), { volume: 0, total: 0, ate: 0 });

  function consolidar(rows) {
    rows = Array.isArray(rows) ? rows : [];
    const co = rows.filter(r => segDe(r) === CO), tel = rows.filter(r => segDe(r) === TEL);
    if (!co.length || !tel.length) return [];
    const unico = (l, c) => { const s = new Set(l.map(r => r[c])); return s.size === 1 ? [...s][0] : undefined; };
    const corte = unico(co, 'corte'), corteT = unico(tel, 'corte');
    if (corte === undefined || corte !== corteT) return [];
    const base = unico(co, 'base'), baseT = unico(tel, 'base');
    if (base !== 'ATENDIDAS' || baseT !== 'ATENDIDAS') return [];

    // A consulta do MAPI traz uma linha por dia para CADA segmento, com volume 0 ("SEM DADOS") nos dias em que o segmento não existia:
    // a TEL tem linha desde o começo da janela, mas só tem dado a partir de 16/11/2026. `inicioTel` = o PRIMEIRO dia da TEL com chamadas; dali em diante,
    // dia da TEL sem chamadas conta como zero. ANTES dele o dia vale só o C.O. (a TEL não atendia) e é marcado (`pre`/`soCo`), para o histórico não sumir.
    const telDia = tel.filter(r => r.tipo === 'DIA');
    const inicioTel = telDia.filter(r => r.volume > 0).map(r => r.inicio).sort()[0];
    if (!inicioTel) return [];
    const telPor = new Map(telDia.map(r => [r.ordem, r]));
    const dias = [];     // todos os dias do C.O.; antes do início da TEL, a TEL vale zero (o dia é só C.O., marcado em `pre`)
    for (const c of co) {
      if (c.tipo !== 'DIA') continue;
      const pre = c.inicio < inicioTel;
      const t = pre ? { volume: 0, total: 0, ate: 0 } : telPor.get(c.ordem);
      if (!t) continue;
      dias.push({ c, t, pre, inicio: c.inicio, volume: c.volume + t.volume, total: c.total + t.total, ate: c.ate + t.ate,
        man: c.man || null, manSem: !!c.manSem });
    }
    if (!dias.length) return [];

    const base0 = (c, extra) => Object.assign({
      ordem: c.ordem, tipo: c.tipo, periodo: c.periodo, inicio: c.inicio, fim: c.fim, meta: c.meta, status: null, extras: {},
      segmento: SEGMENTO, corte, base: 'ATENDIDAS', conferidoSoma: true, consolidado: true, desde: inicioTel,
    }, extra);
    // manobra de um conjunto de dias: tudo ou nada (não mistura dias com e sem manobra)
    const manDe = ds => {
      if (ds.length && ds.every(d => d.man)) {
        const soma = f => ds.reduce((a, d) => a + f(d), 0);
        return { man: { qtd: soma(d => d.man.qtd), ate5: soma(d => d.man.ate5), hum: soma(d => d.man.hum), rob: soma(d => d.man.rob) },
          sem: { total: soma(d => d.c.sem.total + d.t.total), ate: soma(d => d.c.sem.ate + d.t.ate) } };
      }
      return ds.some(d => d.man || d.manSem) ? { manSem: true } : {};
    };
    const out = [];
    for (const d of dias) {
      out.push(base0(d.c, Object.assign({ dias: 1, diasPeriodo: 1, completo: true, volume: d.volume, total: d.total, ate: d.ate, ns: ns4(d.ate, d.total), semDados: d.volume === 0,
        co: d.pre ? somaParte([]) : parte(d.c), tel: d.pre ? somaParte([]) : parte(d.t), soCo: d.pre, pre: d.pre ? 1 : 0 }, manDe([d]))));
    }
    for (const c of co) {
      if (c.tipo === 'DIA') continue;
      // Período inteiro ANTES da TEL: é o próprio C.O. (a TEL não atendia). Usa a linha do período, sem depender dos dias: o arquivo só traz 49 dias, mas 7 meses e 7 semanas.
      if (c.fim < inicioTel) {
        const manP = c.man ? { man: Object.assign({}, c.man), sem: { total: c.sem.total, ate: c.sem.ate } } : c.manSem ? { manSem: true } : {};
        out.push(base0(c, Object.assign({ periodo: c.periodo, dias: c.dias, diasPeriodo: c.diasPeriodo, completo: c.completo, volume: c.volume, total: c.total, ate: c.ate,
          ns: ns4(c.ate, c.total), semDados: c.volume === 0, co: somaParte([]), tel: somaParte([]), diasTel: 0, soCo: true, pre: c.dias }, manP)));
        continue;
      }
      const ds = dias.filter(d => d.inicio >= c.inicio && d.inicio <= c.fim);
      if (!ds.length) continue;
      const soma = k => ds.reduce((a, d) => a + d[k], 0);
      const completo = ds.length === c.diasPeriodo;
      const rot = String(c.periodo || '').replace(/\s*\*\s*$/, '') + (completo ? '' : '*');
      const dt = ds.filter(d => !d.pre);                  // os dias DA TEL: as partes CO × TEL, Acionamentos e canais só contam estes
      out.push(base0(c, Object.assign({ periodo: rot, dias: ds.length, diasPeriodo: c.diasPeriodo, completo, volume: soma('volume'), total: soma('total'), ate: soma('ate'),
        ns: ns4(soma('ate'), soma('total')), semDados: soma('volume') === 0,
        co: somaParte(dt.map(d => d.c)), tel: somaParte(dt.map(d => d.t)), diasTel: dt.length, soCo: dt.length === 0, pre: ds.length - dt.length }, manDe(ds))));
    }
    return out;
  }

  const api = { VERSAO, SEGMENTO, consolidar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NSConsolidado = api;
})(typeof self !== 'undefined' ? self : globalThis);
