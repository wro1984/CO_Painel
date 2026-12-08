/* NS Painel — Manobra dentro do NS (regra do analista, 01/12/2026: "NS GERAL com manobra").
 * Puro JS (navegador e Node). Lê o campo opcional "manobra_ns" do dados.json (JSON feito pelo MAPI, ns_manobra_ns.geral_json, cifrado com a mesma
 * chave) e acrescenta as manobras (humano + robô) às ATENDIDAS e às ATENDIDAS NO CORTE do C.O. (segmento B2C do TXT), como no PBI:
 *
 *   NS GERAL       = (voz/chat até 5 min + manobras até 5 min) ÷ (voz/chat atendidas + manobras)    -> meta, cor, situação
 *   NS SEM MANOBRA = voz/chat até 5 min ÷ voz/chat atendidas (o NS de antes)                         -> informativo
 *   NS MANOBRA     = manobras até 5 min ÷ manobras (humano + robô)                                   -> informativo
 *
 * O VOLUME (chamadas recebidas) NÃO muda. O B2C consolidado (C.O. + TEL) herda, porque soma o C.O. (consolidado.js); a TEL não tem manobra, como no PBI.
 * Nada é gravado: as linhas do TXT ficam como vieram e o ajuste é refeito na memória (rowsAtual() em app.js).
 * Período que o campo não cobre inteiro (a manobra do último dia ainda não chegou) fica com o NS de antes e é marcado (manSem = true); nunca se soma
 * meia manobra. Dia DENTRO da janela do campo sem registro = zero manobra (como no PBI).
 * A MESMA conta existe no MAPI para o e-mail (ns_manobra_ns.ajustar_linhas): mudou aqui? Mude lá.
 *
 * Formato (v1): {v:1, inicio:'AAAA-MM-DD', ate:'AAAA-MM-DD', corte_min:5, dias:[{d:'AAAA-MM-DD', h:[qtd, até5], r:[qtd, até5]}]}   h = humano, r = robô
 */
(function (root) {
  'use strict';
  const VERSAO = '3.18.0';
  const SEGMENTO = 'B2C';
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const nat = n => Number.isInteger(n) && n >= 0;
  const ns4 = (a, b) => b > 0 ? Math.round(a / b * 10000) / 10000 : null;
  const par = p => Array.isArray(p) && p.length === 2 && nat(p[0]) && nat(p[1]) && p[1] <= p[0];

  // texto do campo -> dados válidos, ou null (formato desconhecido, dia repetido, número sem sentido)
  function ler(texto) {
    let d;
    try { d = JSON.parse(String(texto)); } catch (e) { return null; }
    if (!d || d.v !== 1 || !Array.isArray(d.dias) || !ISO.test(d.inicio || '') || !ISO.test(d.ate || '') || d.inicio > d.ate) return null;
    const vistos = new Set();
    for (const x of d.dias) {
      if (!x || !ISO.test(x.d || '') || vistos.has(x.d) || !par(x.h) || !par(x.r)) return null;
      vistos.add(x.d);
    }
    return d;
  }

  // Soma da manobra nos dias de [ini, fim]. null se o campo não cobre o período inteiro (começa depois de ini ou termina antes de fim).
  function somar(info, ini, fim) {
    if (!info || ini < info.inicio || fim > info.ate) return null;
    const s = { hum: 0, hum5: 0, rob: 0, rob5: 0 };
    for (const x of info.dias) {
      if (x.d < ini || x.d > fim) continue;
      s.hum += x.h[0]; s.hum5 += x.h[1]; s.rob += x.r[0]; s.rob5 += x.r[1];
    }
    s.qtd = s.hum + s.rob; s.ate5 = s.hum5 + s.rob5;
    return s;
  }

  // Linhas do TXT -> linhas com a manobra dentro do C.O. (copias; as originais não mudam). Cada linha ajustada ganha:
  //   man = {qtd, ate5, hum, rob}   e   sem = {total, ate} (o C.O. sem manobra, o NS de antes)
  // Linha que o campo não cobre fica igual, com manSem = true (o app avisa). Sem o campo, devolve as mesmas linhas.
  function aplicar(rows, info) {
    if (!info) return rows;
    const refs = rows.filter(r => r.tipo === 'DIA').map(r => r.inicio);
    const ref = refs.length ? refs.reduce((a, b) => a > b ? a : b) : null;       // último dia do arquivo
    return rows.map(r => {
      if ((r.segmento || SEGMENTO) !== SEGMENTO || r.semDados || !(r.volume > 0)) return r;
      let fim = r.fim;
      if (ref && ref < fim) fim = ref > r.inicio ? ref : r.inicio;                // período em aberto só precisa de manobra até o último dia do arquivo
      const s = somar(info, r.inicio, fim);
      if (!s) return Object.assign({}, r, { manSem: true });
      const total = r.total + s.qtd, ate = r.ate + s.ate5;
      return Object.assign({}, r, { total, ate, ns: ns4(ate, total), man: { qtd: s.qtd, ate5: s.ate5, hum: s.hum, rob: s.rob }, sem: { total: r.total, ate: r.ate } });
    });
  }

  // NS de cada visão de uma linha ajustada (ou consolidada): geral (o da linha), sem manobra e só da manobra. null quando não há base.
  const nsGeral = r => r && r.total > 0 ? r.ate / r.total : null;
  const nsSem = r => r && r.sem && r.sem.total > 0 ? r.sem.ate / r.sem.total : null;
  const nsManobra = r => r && r.man && r.man.qtd > 0 ? r.man.ate5 / r.man.qtd : null;

  const api = { VERSAO, SEGMENTO, ler, somar, aplicar, nsGeral, nsSem, nsManobra };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NSManobraNs = api;
})(typeof self !== 'undefined' ? self : this);
