/* NS Painel — Rede externa dentro do NS (botão "Rede externa").
 * Puro JS (navegador e Node). Lê o campo opcional "rede_externa" do dados.json (JSON feito pelo MAPI, ns_rede_externa.json_publicavel, cifrado com a mesma
 * chave): o que a REDE EXTERNA (skills *_REDE_EXTERNA) tem DENTRO do NS de cada dia: as atendidas e as atendidas no corte (5 min), separadas em C.O. e TEL.
 * Com o botão DESLIGADO (o padrão), o app tira isso das linhas do NS: C.O. (segmento B2C do TXT) e TEL (B2C_TEL); o consolidado (B2C) soma as duas já sem a rede externa.
 *
 *   NS sem rede externa = (no corte − rede externa no corte) ÷ (atendidas − rede externa atendidas)
 *
 * VALE SÓ PARA O NS E AS ATENDIDAS. O VOLUME (chamadas recebidas) NÃO muda e continua com a rede externa: o volume vem de uma view que não separa a skill.
 * Nada é gravado: as linhas do TXT ficam como vieram e o ajuste é refeito na memória (rowsAtual() em app.js), antes da manobra (manobra_ns.js): são somas.
 * Período que o campo não cobre inteiro fica com o NS de antes e é marcado (reSem = true); nunca se subtrai meia rede externa. Dia DENTRO da janela do campo
 * sem registro = zero rede externa. Sem o campo (o MAPI não publica enquanto o interruptor NS_PAINEL_REDE_EXTERNA está desligado) o botão nem aparece.
 * A MESMA conta existe no MAPI (ns_rede_externa.calcular produz o campo): mudou o formato aqui? Mude lá.
 *
 * Formato (v1): {v:1, inicio:'AAAA-MM-DD', ate:'AAAA-MM-DD', corte_min:5, dias:[{d:'AAAA-MM-DD', co:[atendidas, até5], tel:[atendidas, até5]}]}
 */
(function (root) {
  'use strict';
  const VERSAO = '3.17.3';
  const CO = 'B2C', TEL = 'B2C_TEL', CONS = 'CONSOLIDADO';
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const nat = n => Number.isInteger(n) && n >= 0;
  const ns4 = (a, b) => b > 0 ? Math.round(a / b * 10000) / 10000 : null;
  const par = p => Array.isArray(p) && p.length === 2 && nat(p[0]) && nat(p[1]) && p[1] <= p[0];
  const QUEM = { [CO]: ['co'], [TEL]: ['tel'], [CONS]: ['co', 'tel'] };

  // texto do campo -> dados válidos, ou null (formato desconhecido, dia repetido, número sem sentido)
  function ler(texto) {
    let d;
    try { d = JSON.parse(String(texto)); } catch (e) { return null; }
    if (!d || d.v !== 1 || !Array.isArray(d.dias) || !ISO.test(d.inicio || '') || !ISO.test(d.ate || '') || d.inicio > d.ate) return null;
    const vistos = new Set();
    for (const x of d.dias) {
      if (!x || !ISO.test(x.d || '') || vistos.has(x.d) || !par(x.co) || !par(x.tel)) return null;
      vistos.add(x.d);
    }
    return d;
  }

  // último dia (DIA) do arquivo: um período em aberto só precisa de rede externa até ele
  const refDe = rows => { const l = rows.filter(r => r.tipo === 'DIA').map(r => r.inicio); return l.length ? l.reduce((a, b) => a > b ? a : b) : null; };
  const fimEfetivo = (r, ref) => (ref && ref < r.fim) ? (ref > r.inicio ? ref : r.inicio) : r.fim;

  // Soma dos dias de [ini, fim] para quem ('co' | 'tel'). null se o campo não cobre o período inteiro.
  function somar(info, ini, fim, quem) {
    if (!info || ini < info.inicio || fim > info.ate) return null;
    let atend = 0, ate5 = 0;
    for (const x of info.dias) {
      if (x.d < ini || x.d > fim) continue;
      atend += x[quem][0]; ate5 += x[quem][1];
    }
    return { atend, ate5 };
  }

  // Linhas do TXT -> cópias com a rede externa TIRADA do C.O. (B2C) e da TEL (B2C_TEL). Cada linha ajustada ganha:
  //   redeExt = {atend, ate5} (o que saiu)   e   comRE = {total, ate} (as atendidas e o corte COM a rede externa, os números de antes)
  // Linha que o campo não cobre, ou cuja conta não fecha (tiraria mais do que há), fica igual com reSem = true. Sem o campo devolve as mesmas linhas.
  function aplicar(rows, info) {
    if (!info) return rows;
    const ref = refDe(rows);
    return rows.map(r => {
      const sg = r.segmento || CO;
      if ((sg !== CO && sg !== TEL) || r.semDados || !(r.volume > 0)) return r;
      const s = somar(info, r.inicio, fimEfetivo(r, ref), QUEM[sg][0]);
      if (!s) return Object.assign({}, r, { reSem: true });
      const total = r.total - s.atend, ate = r.ate - s.ate5;
      if (total < 0 || ate < 0 || ate > total) return Object.assign({}, r, { reSem: true });
      return Object.assign({}, r, { total, ate, ns: ns4(ate, total), redeExt: { atend: s.atend, ate5: s.ate5 }, comRE: { total: r.total, ate: r.ate } });
    });
  }

  // Para o cartão do app: com a linha mostrada (`cur`, já ajustada se `aplicada`), o NS com e sem a rede externa e quanto ela pesa.
  // null se o campo não cobre o período (ou o segmento não tem rede externa).
  function comparar(cur, info, segmento, aplicada, ref) {
    const quem = QUEM[segmento];
    if (!info || !cur || !quem || cur.semDados || !(cur.volume > 0)) return null;
    const ini = cur.inicio, fim = fimEfetivo(cur, ref);
    let atend = 0, ate5 = 0;
    for (const q of quem) {
      const s = somar(info, ini, fim, q);
      if (!s) return null;
      atend += s.atend; ate5 += s.ate5;
    }
    const com = aplicada ? { total: cur.total + atend, ate: cur.ate + ate5 } : { total: cur.total, ate: cur.ate };
    const sem = aplicada ? { total: cur.total, ate: cur.ate } : { total: cur.total - atend, ate: cur.ate - ate5 };
    if (sem.total < 0 || sem.ate < 0 || sem.ate > sem.total) return null;
    return { atend, ate5, nsCom: com.total > 0 ? com.ate / com.total : null, nsSem: sem.total > 0 ? sem.ate / sem.total : null,
      pesoAtend: com.total > 0 ? atend / com.total : null };
  }

  const api = { VERSAO, CO, TEL, CONS, ler, somar, aplicar, comparar, refDe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NSRedeExterna = api;
})(typeof self !== 'undefined' ? self : this);
