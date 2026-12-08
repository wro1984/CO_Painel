/* NS Painel — tela Painel (v3.18.0, repaginação): contas e desenho SEM DOM.
 * Puro JS (navegador e Node). Recebe os períodos já prontos (`vista` do app.js) e devolve texto/SVG. Nada aqui lê o dados.json, o IndexedDB
 * ou a tela: o app.js liga os dados e os eventos; este arquivo só decide NÚMEROS, ROTULOS e DESENHO (testável em ferramentas/hml_painel.test.js).
 *
 * Período (`p`): { ini, fim (AAAA-MM-DD), n (dias com dados), esperado (dias do período), completo, val:{v,t,a} (recebidas, atendidas, no corte),
 *                  ns, wd (0=dom…6=sáb, só no Dia), temMan, manSem, soCo, pre }
 * Contexto (`c`): { P (todos os períodos da série), ini, k (janela de colunas), sel, per ('DIA'|'SEMANA'|'MES'), wd (filtro; -1 = todos), M (meta), C (corte, min),
 *                   pil(p) -> [[volume, cor], ...] (pilha de barras) }
 * Nenhum texto fixa "5 min" nem "80%": o corte e a meta vêm dos dados (COE = 1 min). */
(function (root) {
  'use strict';
  const VERSAO = '3.18.0';

  const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const WDL = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const WDP = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const NOME_PER = { DIA: 'Dia', SEMANA: 'Semana', MES: 'Mês' };
  const dd = s => +s.slice(8, 10), mm = s => +s.slice(5, 7) - 1, aa = s => +s.slice(0, 4);
  const wdDe = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
  const fmt = n => Math.round(n).toLocaleString('pt-BR');
  const pct = (x, c = 1) => (Math.round(x * 10 ** (c + 2) + 1e-9) / 10 ** c).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }) + '%';
  const nsP = x => Math.round(x * 1000 + 1e-9) / 10;                       // NS como aparece na tela (1 casa): as diferenças em p.p. usam este valor
  const difPP = (a, b) => Math.round((nsP(a) - nsP(b)) * 10) / 10;
  const ppTxt = d => Math.abs(d).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' p.p.';
  const pp = (a, b) => ppTxt(difPP(a, b));
  const n1 = x => nsP(x).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const pct0 = x => (Math.round(x * 1000 + 1e-9) / 10).toLocaleString('pt-BR') + '%';
  // situação pelo NS exibido (89,96% aparece 90,0% → meta atingida): mesma regra do app (meta ≥ meta · atenção ≥ 70% · crítico)
  const sta = (ns, m) => { const v = nsP(ns), mt = Math.round(m * 1000 + 1e-9) / 10; return v >= mt ? 'ok' : v >= 70 ? 'warn' : 'bad'; };
  const staTxt = (ns, m) => ({ ok: 'Meta atingida', warn: 'Em atenção', bad: 'Crítico' })[sta(ns, m)];
  const COR = { ok: '#99CC33', warn: '#FF9901', bad: '#EC357D' };
  const COR_FORTE = { ok: '#3f6b00', warn: '#a34a00', bad: '#a3003f' };
  const COR_FUNDO = { ok: '#eef7dc', warn: '#fff1dc', bad: '#fde6ef' };      // etiqueta do número da linha (mesmos tons das pílulas)
  const COR_TEAMS = { ok: '#5F8A12', warn: '#B36800', bad: '#C41A60' };
  const ROXO = '#642A90', ROXO_CLARO = '#b48fd3', LARANJA = '#FF9901';
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const diaCurto = s => `${WD[wdDe(s)]}, ${dd(s)}/${MES[mm(s)]}`;
  const ddmm = s => `${String(dd(s)).padStart(2, '0')}/${String(mm(s) + 1).padStart(2, '0')}`;
  const ddmmaa = s => `${ddmm(s)}/${String(aa(s)).slice(2)}`;
  const IC = {
    l: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
    r: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    dd: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    ck: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
  };

  // ---------------- períodos: rótulos ----------------
  const rotulo = (p, per) => per === 'DIA' ? diaCurto(p.ini) : per === 'SEMANA' ? `${ddmm(p.ini)} a ${ddmm(p.fim)}` : `${MESL[mm(p.ini)][0].toUpperCase() + MESL[mm(p.ini)].slice(1)}/${String(aa(p.ini)).slice(2)}`;
  const rotuloCurto = (p, per) => per === 'DIA' ? `${dd(p.ini)}/${MES[mm(p.ini)]}` : per === 'SEMANA' ? `${ddmm(p.ini)}–${ddmm(p.fim)}` : `${MES[mm(p.ini)]}/${String(aa(p.ini)).slice(2)}`;
  function subRotulo(p, per, ultimo) {
    if (per === 'DIA') return ultimo ? 'último dia com dados' : WDL[wdDe(p.ini)];
    if (per === 'SEMANA') return p.completo ? 'semana completa' : `parcial · ${p.n} de ${p.esperado} dias`;
    return p.completo ? 'mês completo' : `parcial · ${p.n} de ${p.esperado} dias`;
  }
  const vsRotulo = (p, per) => per === 'DIA' ? diaCurto(p.ini) : per === 'SEMANA' ? 'semana anterior' : MESL[mm(p.ini)];
  const unid = per => per === 'DIA' ? 'dia' : per === 'SEMANA' ? 'semana' : 'mês';
  const porUnid = (per, wd) => wd >= 0 && per === 'DIA' ? `só ${WDP[wd]}` : `por ${unid(per)}`;

  // ---------------- janela de 7 colunas que acompanha a seleção ----------------
  // sel/fim = índices na série (fim = último da janela). Sem trava de 7 dias: a série inteira do arquivo é navegável; 7 é só o tamanho da janela.
  function janela(len, sel, fim, tam = 7) {
    const k = Math.min(tam, len);
    if (!len) return { sel: 0, fim: 0, ini: 0, k: 0 };
    if (sel == null || sel < 0 || sel >= len) sel = len - 1;
    if (fim == null || fim >= len) fim = len - 1;
    if (sel > fim) fim = sel;
    if (sel < fim - k + 1) fim = sel + k - 1;
    fim = Math.max(k - 1, Math.min(len - 1, fim));
    return { sel, fim, ini: fim - k + 1, k };
  }
  // trocar de aba ou de frente mantém a DATA: o período que a contém; antes do início da série, o primeiro
  function indiceDaData(P, iso) {
    let i = -1;
    for (let j = 0; j < P.length; j++) if (P[j].ini <= iso) i = j;
    return Math.max(0, i);
  }

  // ---------------- variações (HTML pequeno) ----------------
  const spn = (cls, t) => `<span class="${cls}">${t}</span>`;
  function varVol(a, b, completos) {              // volume: receber mais = vermelho
    if (!completos || !b) return spn('neu', '— período parcial');
    const x = (a - b) / b;
    return spn(x > 0 ? 'dn' : 'up', `${x > 0 ? '▲' : '▼'} ${pct(Math.abs(x))}`);
  }
  function varQtd(a, b, completos) {              // atendidas e no corte: mais = verde
    if (!completos || !b) return spn('neu', '—');
    const x = (a - b) / b;
    return spn(x >= 0 ? 'up' : 'dn', `${x >= 0 ? '▲' : '▼'} ${pct(Math.abs(x))}`);
  }
  function varVolC(a, b, completos) {             // tabela: só seta e %, sem texto
    if (!completos || !b) return spn('neu', '—');
    const x = (a - b) / b;
    return spn(x > 0 ? 'dn' : 'up', `${x > 0 ? '▲' : '▼'}${(Math.abs(x) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`);
  }
  const varPP = (a, b) => a == null || b == null || !isFinite(a) || !isFinite(b) ? spn('neu', '—') : spn(nsP(a) >= nsP(b) ? 'up' : 'dn', `${nsP(a) >= nsP(b) ? '▲' : '▼'} ${pp(a, b)}`);
  const vMiniVol = (a, b, ok) => b == null ? '' : varVolC(a, b, ok);
  const vMiniPP = (a, b) => (a == null || b == null || !isFinite(a) || !isFinite(b)) ? '' : varPP(a, b);

  // ---------------- gráficos ----------------
  const W = 338, PW = 310;   // PW = largura das colunas; à direita fica a faixa do eixo (%)
  const LINHA = '#FF9901', LINHA_TXT = '#c46f00';
  // curva suave que passa por todos os pontos sem inventar pico nem vale (monótona, Fritsch–Carlson)
  function curva(p) {
    if (p.length < 2) return '';
    const n = p.length, d = [], m = [];
    for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
      if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    let c = `M${p[0][0]},${p[0][1]}`;
    for (let i = 0; i < n - 1; i++) {
      const dx = (p[i + 1][0] - p[i][0]) / 3;
      c += ` C${p[i][0] + dx},${p[i][1] + m[i] * dx} ${p[i + 1][0] - dx},${p[i + 1][1] - m[i + 1] * dx} ${p[i + 1][0]},${p[i + 1][1]}`;
    }
    return c;
  }
  // Piso do eixo do NS: 60%, ou mais baixo (de 10 em 10 pontos) quando algum NS da janela, ou a meta, fica a menos de 5 pontos dele (senão a barra some no chão)
  function baixoNs(vals, meta) {
    const v = vals.filter(x => x != null && isFinite(x));
    if (meta != null) v.push(meta);
    if (!v.length) return .6;
    return Math.max(0, Math.min(.6, Math.floor((Math.min(...v) - .05) * 10 + 1e-9) / 10));
  }
  const loDe = c => baixoNs(c.P.slice(c.ini, c.ini + c.k).map(p => p.ns), c.M);
  const marcas = lo => { const passo = (1 - lo) > .6 + 1e-9 ? .2 : .1, out = []; for (let v = lo; v < 1 - 1e-9; v += passo) out.push(Math.round(v * 100) / 100); out.push(1); return out; };
  function geo(k) { const cw = PW / 7, larg = cw * k, x0 = (PW - larg) / 2; return { cw, x0, bw: Math.min(30, cw * .52), cx: j => x0 + j * cw + cw / 2 }; }
  function eixoX(c, g, H) {
    let s = '';
    for (let j = 0; j < c.k; j++) {
      const p = c.P[c.ini + j], x = g.cx(j), sel = c.ini + j === c.sel, ast = p.completo ? '' : '*';
      let a, b, dom = false;
      if (c.per === 'DIA') { a = dd(p.ini); b = WD[p.wd != null ? p.wd : wdDe(p.ini)].toUpperCase(); dom = (p.wd != null ? p.wd : wdDe(p.ini)) === 0; }
      else if (c.per === 'SEMANA') { a = ddmm(p.ini) + ast; b = 'a ' + ddmm(p.fim); }
      else { a = MES[mm(p.ini)] + ast; b = String(aa(p.ini)); }
      s += `<text x="${x}" y="${H - 16}" text-anchor="middle" font-size="12" font-weight="${sel ? 800 : 650}" fill="${sel ? ROXO : '#1f1530'}">${a}</text>`;
      s += `<text x="${x}" y="${H - 4}" text-anchor="middle" font-size="9" fill="${dom ? '#c41a60' : '#9a90a8'}" font-weight="600" letter-spacing=".3">${b}</text>`;
    }
    return s;
  }
  function colunas(c, g, H) {                      // destaque do período selecionado (nos dois gráficos)
    let s = '';
    for (let j = 0; j < c.k; j++) if (c.ini + j === c.sel) s += `<rect x="${g.cx(j) - g.cw / 2 + 2}" y="1" width="${g.cw - 4}" height="${H - 2}" rx="10" fill="#f6f1fa" stroke="#d5bfe7"/>`;
    return s;
  }
  function toques(c, g, H) {
    let s = '';
    for (let j = 0; j < c.k; j++) s += `<rect class="col" data-i="${c.ini + j}" x="${g.cx(j) - g.cw / 2}" y="0" width="${g.cw}" height="${H}" fill="transparent"><title>${esc(rotulo(c.P[c.ini + j], c.per))}</title></rect>`;
    return s;
  }
  const halo = 'stroke="#fff" stroke-width="3" paint-order="stroke" stroke-linejoin="round"';
  // semana ou mês em aberto: faixas diagonais brancas por cima da barra
  const hachDef = id => `<defs><pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.6" height="6" fill="#fff" opacity=".6"/></pattern></defs>`;

  // NS por período: barras na cor da situação, linha tracejada na meta, eixo à direita
  function chartNS(c) {
    const H = 228, top = 22, nsH = 170, lo = loDe(c), hi = 1, base = top + nsH, g = geo(c.k), M = c.M;
    const y = v => base - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * nsH;
    let s = colunas(c, g, H);
    for (const v of marcas(lo)) s += `<line x1="0" x2="${PW}" y1="${y(v)}" y2="${y(v)}" stroke="#f0ebf5"/>`;
    s += `<line x1="0" x2="${PW}" y1="${base}" y2="${base}" stroke="#e6e0ee"/>`;
    const ticks = [...new Set([...marcas(lo), M])].filter(v => Math.abs(v - M) < 1e-9 || Math.abs(v - M) >= .04);
    s += `<line x1="0" x2="${PW}" y1="${y(M)}" y2="${y(M)}" stroke="#1f1530" stroke-width="1.2" stroke-dasharray="4 4" opacity=".55"/>`;
    for (const v of ticks) { const eM = Math.abs(v - M) < 1e-9; s += `<text x="${W}" y="${y(v) + 3.5}" text-anchor="end" font-size="9.5" fill="${eM ? '#1f1530' : '#9a90a8'}" font-weight="${eM ? 700 : 500}">${pct0(v)}</text>`; }
    for (let j = 0; j < c.k; j++) {
      const p = c.P[c.ini + j], x = g.cx(j), sel = c.ini + j === c.sel;
      if (p.ns == null) continue;
      const alt = base - y(p.ns), bx = `x="${x - g.bw / 2}" y="${y(p.ns)}" width="${g.bw}" height="${alt}" rx="${Math.min(5, alt / 2)}"`;
      s += `<g class="bar" style="animation-delay:${j * 35}ms"><rect ${bx} fill="${COR[sta(p.ns, p.meta != null ? p.meta : M)]}" opacity="${sel ? 1 : .9}"/>${p.completo ? '' : `<rect class="hach" ${bx} fill="url(#hachN)"/>`}</g>`;
      s += `<text x="${x}" y="${y(p.ns) - 6}" text-anchor="middle" font-size="11.5" font-weight="${sel ? 800 : 650}" fill="#1f1530" ${halo}>${n1(p.ns)}</text>`;
    }
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="NS ${porUnid(c.per, c.wd)}">${hachDef('hachN')}${s}${eixoX(c, g, H)}${toques(c, g, H)}</svg>`;
  }
  // Recebidas (ou manobras) por período, em pilha, + a linha do NS cruzando as barras (eixo % à direita)
  function chartVol(c) {
    const H = 252, top = 24, aH = 172, base = top + aH, g = geo(c.k), lo = loDe(c), hi = 1;
    const yNs = v => base - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * aH;
    const pil = Array.from({ length: c.k }, (_, j) => c.pil(c.P[c.ini + j]));
    const tots = pil.map(ps => ps.reduce((s, q) => s + q[0], 0)), vMax = Math.max(1, ...tots), vH = aH * .78;
    let s = colunas(c, g, H);
    s += `<line x1="0" x2="${PW}" y1="${base}" y2="${base}" stroke="#e6e0ee"/>`;
    for (const v of marcas(lo)) s += `<text x="${W}" y="${yNs(v) + 3.5}" text-anchor="end" font-size="9.5" fill="${LINHA_TXT}" opacity=".85" font-weight="500">${Math.round(v * 100)}%</text>`;
    for (let j = 0; j < c.k; j++) {
      const p = c.P[c.ini + j], x = g.cx(j), sel = c.ini + j === c.sel;
      // pilha com cantos arredondados só nas pontas (topo e base): as partes se encontram retas, contínuas
      let yy = base, seg = '';
      for (const [v, cor] of pil[j]) { const h = v / vMax * vH; yy -= h; seg += `<rect x="${x - g.bw / 2}" y="${yy}" width="${g.bw}" height="${h + .6}" fill="${cor}"/>`; }
      const id = `pv${c.ini + j}`, alt = base - yy;
      s += `<clipPath id="${id}"><rect x="${x - g.bw / 2}" y="${yy}" width="${g.bw}" height="${alt}" rx="${Math.min(5, alt / 2)}"/></clipPath>`;
      s += `<g class="bar" opacity="${sel ? 1 : .78}" style="animation-delay:${j * 35}ms"><g clip-path="url(#${id})">${seg}${p.completo ? '' : `<rect class="hach" x="${x - g.bw / 2}" y="${yy}" width="${g.bw}" height="${alt}" fill="url(#hachV)"/>`}</g></g>`;
    }
    const pts = [];
    for (let j = 0; j < c.k; j++) { const p = c.P[c.ini + j]; if (p.ns != null) pts.push([g.cx(j), yNs(p.ns), j, p]); }
    if (pts.length > 1) { const cv = curva(pts); s += `<path d="${cv}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".9"/><path class="linha" d="${cv}" fill="none" stroke="${LINHA}" stroke-width="2.6" stroke-linecap="round"/>`; }
    // volume completo, com ponto de milhar, numa faixa própria abaixo da base (nunca briga com a linha); NS: acima do ponto, numa etiqueta na cor da situação
    for (let j = 0; j < c.k; j++) {
      const x = g.cx(j), sel = c.ini + j === c.sel;
      s += `<text class="vol" x="${x}" y="${base + 13}" text-anchor="middle" font-size="${tots[j] >= 100000 ? 9 : 10}" fill="#1f1530" font-weight="${sel ? 800 : 600}">${fmt(tots[j])}</text>`;
    }
    for (const [x, yy, j, p] of pts) {
      const sel = c.ini + j === c.sel, st = sta(p.ns, p.meta != null ? p.meta : c.M), yl = yy - 20 < top - 18 ? yy + 8 : yy - 20;
      s += `<circle cx="${x}" cy="${yy}" r="${sel ? 5 : 4}" fill="#fff" stroke="${LINHA}" stroke-width="2.2"/>`;
      s += `<rect class="etq" x="${x - 17}" y="${yl}" width="34" height="15" rx="7.5" fill="${COR_FUNDO[st]}"/>`;
      s += `<text x="${x}" y="${yl + 11.2}" text-anchor="middle" font-size="11" font-weight="800" fill="${COR_FORTE[st]}">${n1(p.ns)}</text>`;
    }
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Volume e NS ${porUnid(c.per, c.wd)}">${hachDef('hachV')}${s}${eixoX(c, g, H)}${toques(c, g, H)}</svg>`;
  }

  // ---------------- compartilhar: textos (WhatsApp, Teams) ----------------
  const APP_URL = 'https://wro1984.github.io/CO_Painel/';
  function rotuloMsg(p, per) {
    const ast = p.completo ? '' : '*';
    if (per === 'MES') return MES[mm(p.ini)][0].toUpperCase() + MES[mm(p.ini)].slice(1) + '/' + String(aa(p.ini)).slice(2) + ast;
    if (per === 'DIA') return `${String(dd(p.ini)).padStart(2, '0')}/${MES[mm(p.ini)]} ${WD[wdDe(p.ini)]}`;
    return `${ddmm(p.ini)} a ${ddmm(p.fim)}${ast}`;
  }
  const linhaDe = (p, q, per) => ({ lab: rotuloMsg(p, per), dias: per === 'DIA' ? '' : `${p.n}/${p.esperado}`, num: fmt(p.val.v), ns: pct(p.ns), status: sta(p.ns, p.meta),
    vns: q ? `${nsP(p.ns) >= nsP(q.ns) ? '▲' : '▼'}${(Math.abs(difPP(p.ns, q.ns))).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}` : '—' });
  // o que está na tela: aba/frente, Dia/Semana/Mês, filtro, período selecionado e as colunas visíveis. Comparações sempre no mesmo tipo.
  // x = { P, ini, k, sel, per, wd, C, M, vol ('Chamadas recebidas'|'Manobras'), nomePg, tagTitulo (' · só CO'), lvR, lvT, temManSel }
  function conteudoMsg(x) {
    const { P, ini, k, sel, per, wd } = x, cur = P[sel], prev = P[sel - 1];
    const plural = { DIA: wd >= 0 ? WDP[wd] : 'dias', SEMANA: 'semanas', MES: 'meses' }[per];
    const tipo = { DIA: wd >= 0 ? `só ${WDP[wd]}` : 'dia', SEMANA: 'semana', MES: 'mês' }[per];
    const vsTxt = !prev ? '' : per === 'DIA' ? (wd >= 0 ? `vs ${WD[wdDe(prev.ini)]} anterior (${rotuloMsg(prev, 'DIA')})` : `vs dia anterior (${rotuloMsg(prev, 'DIA')})`) : per === 'SEMANA' ? `vs semana anterior (${rotuloMsg(prev, 'SEMANA')})` : `vs mês anterior (${rotuloMsg(prev, 'MES')})`;
    const linhas = [];
    for (let i = ini + k - 1; i >= ini; i--) linhas.push(Object.assign({ sel: i === sel }, linhaDe(P[i], P[i - 1], per)));
    const man = x.temManSel ? ' · com manobra' : '';
    return {
      titulo: `${x.vol} x NS (${x.C} min${man}) · ${x.nomePg}${x.tagTitulo || ''}`, tipo, plural, vol: x.vol, C: x.C,
      sel: { rot: rotulo(cur, per) + (per === 'DIA' ? '' : ` (${subRotulo(cur, per, false)})`), ns: pct(cur.ns), status: sta(cur.ns, cur.meta), statusTxt: staTxt(cur.ns, cur.meta),
        vs: prev ? `${nsP(cur.ns) >= nsP(prev.ns) ? '▲' : '▼'} ${pp(cur.ns, prev.ns)} ${vsTxt}` : '', meta: pct0(cur.meta), v: fmt(cur.val.v), t: fmt(cur.val.t), a: fmt(cur.val.a), lv: x.lvR, lt: x.lvT },
      bloco: { titulo: `${{ DIA: 'Diário', SEMANA: 'Semanal', MES: 'Mensal' }[per]}${wd >= 0 && per === 'DIA' ? ' · só ' + WDP[wd] : ''} – ${/^(semanas|segundas|terças|quartas|quintas|sextas)$/.test(plural) ? 'últimas' : 'últimos'} ${k} ${plural}`, col: NOME_PER[per], linhas },
      parcial: P.slice(ini, ini + k).some(p => !p.completo),
    };
  }
  function textoWhats(c) {
    const s = c.sel, L = [`📊 *${c.titulo}*`, '', `📅 *${s.rot}*`, `NS ${c.C} min: *${s.ns}* · ${s.statusTxt} (meta ${s.meta})`];
    if (s.vs) L.push(s.vs);
    L.push(`${s.lv} ${s.v}${s.lt ? ` · ${s.lt} ${s.t}` : ''} · Em ${c.C} min ${s.a}`);
    const b = c.bloco, lw = Math.max(...b.linhas.map(l => l.lab.length)), nw = Math.max(...b.linhas.map(l => l.num.length));
    L.push('', `*${b.titulo}*`, ...b.linhas.map(l => `${l.sel ? '▶️' : '▫️'} ${l.lab.padEnd(lw)}${l.dias ? ' (' + l.dias + ')' : ''} → ${l.num.padStart(nw)} | *${l.ns}* ${l.vns}`));
    L.push('', `_Var. do NS em p.p. contra ${c.tipo === 'semana' ? 'a semana anterior' : c.tipo === 'mês' ? 'o mês anterior' : c.tipo === 'dia' ? 'o dia anterior' : 'o mesmo dia da semana anterior'}._`);
    if (c.parcial) L.push('* _parcial_');
    L.push('', 'Fonte: ' + APP_URL);
    return L.join('\n');
  }
  const simples = t => t.replace(/\*(?!_)/g, '').replace(/_/g, '');
  const TH = 'style="text-align:left;padding:4px 12px 4px 0;border-bottom:1px solid #D5BFE7;color:#642A90"', THR = TH.replace('text-align:left', 'text-align:right');
  const TD = 'style="padding:3px 12px 3px 0"', TDR = 'style="text-align:right;padding:3px 12px 3px 0"';
  function htmlTeams(c) {
    const s = c.sel, b = c.bloco;
    let h = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px"><p>📊 <b>${esc(c.titulo)}</b></p>`;
    h += `<p>📅 <b>${esc(s.rot)}</b><br>NS ${c.C} min: <b style="color:${COR_TEAMS[s.status]}">${esc(s.ns)}</b> · ${esc(s.statusTxt)} (meta ${esc(s.meta)})${s.vs ? '<br>' + esc(s.vs) : ''}<br>${esc(s.lv)} ${esc(s.v)}${s.lt ? ` · ${esc(s.lt)} ${esc(s.t)}` : ''} · Em ${c.C} min ${esc(s.a)}</p>`;
    h += `<p><b>${esc(b.titulo)}</b></p><table style="border-collapse:collapse"><thead><tr><th ${TH}>${b.col}</th>${b.linhas[0].dias ? `<th ${THR}>Dias</th>` : ''}<th ${THR}>${esc(c.vol)}</th><th ${THR}>NS ${c.C} min</th><th ${THR}>Var. NS (p.p.)</th></tr></thead><tbody>`;
    for (const l of b.linhas) {
      const w = l.sel ? 'font-weight:700;background:#F6F1FA;' : '', st = v => v.replace('style="', `style="${w}`);
      h += `<tr><td ${st(TD)}>${l.sel ? '▶ ' : ''}${esc(l.lab)}</td>${l.dias ? `<td ${st(TDR)}>${l.dias}</td>` : ''}<td ${st(TDR)}>${esc(l.num)}</td><td ${st(TDR)}><b style="color:${COR_TEAMS[l.status]}">${esc(l.ns)}</b></td><td ${st(TDR)}>${esc(l.vns)}</td></tr>`;
    }
    h += '</tbody></table>';
    if (c.parcial) h += '<p>* <i>parcial</i></p>';
    return h + `<p>Fonte: <a href="${APP_URL}">${APP_URL}</a></p></div>`;
  }
  // "Resumo completo": Dia + Semana + Mês da visão aberta, sem filtro, numa mensagem só.
  // r = { C, vol, nomePg, temMan, blocos:[{per, P (todos os períodos do tipo, sem filtro)}] }
  function resumoMsg(r) {
    const lim = { DIA: 7, SEMANA: 12, MES: 12 };
    const bloco = (per, nome, plural, fem, P) => {
      const vis = P.slice(-lim[per]).reverse();
      return { titulo: `${nome} – ${fem ? 'últimas' : 'últimos'} ${vis.length} ${plural}`, col: NOME_PER[per],
        linhas: vis.map(p => ({ lab: rotuloMsg(p, per), dias: per === 'DIA' ? '' : `${p.n}/${p.esperado}`, num: fmt(p.val.v), ns: pct(p.ns), status: sta(p.ns, p.meta) })) };
    };
    const blocos = [];
    const def = { DIA: ['Diário', 'dias', false], SEMANA: ['Semanal', 'semanas', true], MES: ['Mensal', 'meses', false] };
    for (const b of r.blocos) if (b.P.length) blocos.push(bloco(b.per, def[b.per][0], def[b.per][1], def[b.per][2], b.P));
    return { titulo: `${r.vol} x NS (${r.C} min${r.temMan ? ' · com manobra' : ''}) · ${r.nomePg}${r.tagTitulo || ''}`, vol: r.vol, C: r.C, blocos,
      parcial: blocos.some(b => b.linhas.some(l => /\*$/.test(l.lab) || (l.dias && l.dias.split('/')[0] !== l.dias.split('/')[1]))) };
  }
  function textoResumo(c) {
    const L = [`📊 *${c.titulo}*`];
    for (const b of c.blocos) {
      const lw = Math.max(...b.linhas.map(l => l.lab.length)), nw = Math.max(...b.linhas.map(l => l.num.length));
      L.push('', `*${b.titulo}*`, ...b.linhas.map(l => `▫️ ${l.lab.padEnd(lw)}${l.dias ? ' (' + l.dias + ')' : ''} → ${l.num.padStart(nw)} | *${l.ns}*`));
    }
    if (c.parcial) L.push('', '* _parcial_');
    L.push('', 'Fonte: ' + APP_URL);
    return L.join('\n');
  }
  function htmlResumo(c) {
    let h = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px"><p>📊 <b>${esc(c.titulo)}</b></p>`;
    for (const b of c.blocos) {
      h += `<p><b>${esc(b.titulo)}</b></p><table style="border-collapse:collapse"><thead><tr><th ${TH}>${b.col}</th>${b.linhas[0] && b.linhas[0].dias ? `<th ${THR}>Dias</th>` : ''}<th ${THR}>${esc(c.vol)}</th><th ${THR}>NS ${c.C} min</th></tr></thead><tbody>`;
      for (const l of b.linhas) h += `<tr><td ${TD}>${esc(l.lab)}</td>${l.dias ? `<td ${TDR}>${l.dias}</td>` : ''}<td ${TDR}>${esc(l.num)}</td><td ${TDR}><b style="color:${COR_TEAMS[l.status]}">${esc(l.ns)}</b></td></tr>`;
      h += '</tbody></table>';
    }
    if (c.parcial) h += '<p>* <i>parcial</i></p>';
    return h + `<p>Fonte: <a href="${APP_URL}">${APP_URL}</a></p></div>`;
  }

  // ---------------- compartilhar: imagem (SVG → PNG 2x, sempre clara) ----------------
  // quem compartilhou: foto (base64, escolhida no avatar do HUB) e nome. Só entra foto que é imagem em base64: nunca endereço, nunca outro formato.
  const FOTO_OK = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  function perfilOk(p) {
    if (!p) return null;
    const nome = String(p.nome || '').trim().slice(0, 60), foto = FOTO_OK.test(p.foto || '') ? p.foto : null;
    return nome || foto ? { nome, foto } : null;
  }
  const letra = w => (String(w).match(/[\p{L}\p{N}]/u) || [''])[0];
  const iniciais = nome => { const t = String(nome || '').trim().split(/\s+/).filter(w => letra(w)); return t.length ? (letra(t[0]) + (t.length > 1 ? letra(t[t.length - 1]) : '')).toUpperCase() : ''; };
  function blocoPerfil(pf, y) {
    const cx = 42, cy = y + 24, r = 16, nome = pf.nome.length > 34 ? pf.nome.slice(0, 33) + '…' : pf.nome;
    const rosto = pf.foto
      ? `<clipPath id="av"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath><image href="${pf.foto}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#av)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#d5bfe7" stroke-width="1.5"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#642A90"/><text x="${cx}" y="${cy + 4.5}" text-anchor="middle" fill="#fff" font-size="12.5" font-weight="700">${esc(iniciais(pf.nome))}</text>`;
    return `<line x1="26" x2="364" y1="${y}" y2="${y}" stroke="#e6e0ee"/>${rosto}
  <text x="${cx + r + 10}" y="${cy - 3}" fill="#9a90a8" font-size="10">Compartilhado por</text>
  <text x="${cx + r + 10}" y="${cy + 12}" fill="#1f1530" font-size="13" font-weight="700">${esc(nome)}</text>`;
  }
  // x = { c (contexto dos gráficos), cur, prev, nomePg, filtroTxt, fimISO, kv:[[rótulo, valor]], tituloNs (ex.: 'NS 5 MIN · COM MANOBRA · SÓ CO'),
  //       legV (ex.: 'CO + TEL'), volRot ('RECEBIDAS'|'MANOBRAS'), ultimo (bool), parcial }
  function svgImagem(x) {
    const c = x.c, cur = x.cur, prev = x.prev, C = c.C, M = cur.meta != null ? cur.meta : c.M;
    const solto = sv => sv.replace(/<rect class="col"[^>]*>.*?<\/rect>/g, '');
    const gv = solto(chartVol(c)), gn = solto(chartNS(c)), st = sta(cur.ns, M);
    const Wd = 390, y1 = 214, y2 = y1 + 22 + 252 + 16, pf = perfilOk(x.perfil), yP = y2 + 22 + 228 + 10, H = y2 + 22 + 228 + 62 + (pf ? 50 : 0);
    const encaixa = (sv, y) => sv.replace(/<svg class="chart" viewBox="0 0 (\d+) (\d+)"[^>]*>/, (m0, w, h) => `<svg x="26" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`);
    const unidade = porUnid(c.per, c.wd).toUpperCase();
    const vs = prev ? `${nsP(cur.ns) >= nsP(prev.ns) ? '▲' : '▼'} ${pp(cur.ns, prev.ns)} vs ${vsRotulo(prev, c.per)}` : '';
    return { w: Wd, h: H, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${Wd}" height="${H}" viewBox="0 0 ${Wd} ${H}" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
  <defs><linearGradient id="gh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#52227a"/><stop offset=".6" stop-color="#642A90"/><stop offset="1" stop-color="#8549b5"/></linearGradient></defs>
  <rect width="${Wd}" height="${H}" fill="#f5f3f8"/><rect width="${Wd}" height="58" fill="url(#gh)"/>
  <text x="16" y="25" fill="#fff" font-size="16" font-weight="700">Nível de Serviço · ${esc(x.nomePg)}</text>
  <text x="16" y="44" fill="#fff" opacity=".85" font-size="12">${NOME_PER[c.per]}${esc(x.filtroTxt || '')} · dados até ${ddmmaa(x.fimISO)}</text>
  <rect x="12" y="70" width="${Wd - 24}" height="${H - 82}" rx="16" fill="#fff"/>
  <text x="26" y="94" fill="#1f1530" font-size="14" font-weight="700">${esc(rotulo(cur, c.per))}<tspan fill="#9a90a8" font-size="11.5" font-weight="500">  ${esc(subRotulo(cur, c.per, x.ultimo))}</tspan></text>
  <text x="26" y="114" fill="#9a90a8" font-size="11" font-weight="700" letter-spacing=".4">${esc(x.tituloNs)}</text>
  <text x="26" y="152" fill="#1f1530" font-size="38" font-weight="750" letter-spacing="-1">${pct(cur.ns)}</text>
  <text x="${Wd - 26}" y="130" text-anchor="end" fill="${COR_TEAMS[st]}" font-size="13" font-weight="700">${staTxt(cur.ns, M)} · meta ${pct0(M)}</text>
  <text x="${Wd - 26}" y="150" text-anchor="end" fill="#5b5068" font-size="11.5">${esc(vs)}</text>
  ${x.kv.map(([kk, v], j) => `<text x="${26 + j * 113}" y="176" fill="#9a90a8" font-size="10.5" font-weight="600">${esc(kk)}</text><text x="${26 + j * 113}" y="195" fill="#1f1530" font-size="15" font-weight="720">${esc(v)}</text>`).join('')}
  <line x1="26" x2="${Wd - 26}" y1="${y1 - 4}" y2="${y1 - 4}" stroke="#e6e0ee"/>
  <text x="26" y="${y1 + 12}" fill="#9a90a8" font-size="10.5" font-weight="700" letter-spacing=".4">${esc(x.volRot)} ${esc(unidade)}${x.legV ? ` (${esc(x.legV)})` : ''} E NS (LINHA)</text>
  ${encaixa(gv, y1 + 22)}
  <line x1="26" x2="${Wd - 26}" y1="${y2 - 4}" y2="${y2 - 4}" stroke="#e6e0ee"/>
  <text x="26" y="${y2 + 12}" fill="#9a90a8" font-size="10.5" font-weight="700" letter-spacing=".4">NS ${C} MIN ${esc(unidade)} · META ${pct0(M)}</text>
  ${encaixa(gn, y2 + 22)}
  ${pf ? blocoPerfil(pf, yP) : ''}
  <text x="${Wd / 2}" y="${H - 30}" text-anchor="middle" fill="#9a90a8" font-size="10.5">${x.parcial ? '* período parcial (hachurado) · ' : ''}${esc(APP_URL.replace('https://', ''))}</text>
  </svg>` };
  }

  const api = {
    VERSAO, WD, WDL, WDP, MES, MESL, NOME_PER, COR, COR_FORTE, COR_FUNDO, COR_TEAMS, ROXO, ROXO_CLARO, LARANJA, APP_URL, IC,
    dd, mm, aa, wdDe, fmt, pct, pct0, n1, nsP, difPP, pp, ppTxt, sta, staTxt, esc, diaCurto, ddmm, ddmmaa,
    rotulo, rotuloCurto, subRotulo, vsRotulo, unid, porUnid, janela, indiceDaData,
    varVol, varQtd, varVolC, varPP, vMiniVol, vMiniPP, curva, chartNS, chartVol,
    baixoNs, loDe, marcas, perfilOk, iniciais, rotuloMsg, conteudoMsg, textoWhats, htmlTeams, simples, resumoMsg, textoResumo, htmlResumo, svgImagem,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NSPainel = api;
})(typeof self !== 'undefined' ? self : this);
