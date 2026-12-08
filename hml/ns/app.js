/* NS Painel — app (v3.2: dados criptografados publicados pelo MAPI, com acesso aprovado) */
(function () {
  'use strict';
  const APP_VERSION = '3.18.0';
  const P = window.NSData;
  const K = window.NSCripto;
  // Problemas sistêmicos (sistemas.js): só com a mesma versão do app (evita misturar arquivos de versões diferentes)
  const SIS = window.NSSistemas && window.NSSistemas.versao === APP_VERSION ? window.NSSistemas : null;
  const FRT = window.NSFrentes && window.NSFrentes.VERSAO === APP_VERSION ? window.NSFrentes : null;   // Manobra: humano × robô
  const CAN = window.NSCanais && window.NSCanais.VERSAO === APP_VERSION ? window.NSCanais : null;   // abertura do CO: voz, Vivo+ e chat
  const MNS = window.NSManobraNs && window.NSManobraNs.VERSAO === APP_VERSION ? window.NSManobraNs : null;   // manobra dentro do NS do C.O. (regra de 01/12/2026)
  const CONS = window.NSConsolidado && window.NSConsolidado.VERSAO === APP_VERSION ? window.NSConsolidado : null;   // aba Consolidado (C.O. + TEL)
  const $ = s => document.querySelector(s);
  const main = $('#main');
  $('#ver').textContent = 'v' + APP_VERSION;

  // ---------------- Banco (IndexedDB) ----------------
  const DB_NAME = 'ns-painel-hml', STORE = 'snapshots';
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open(DB_NAME, 1);
      rq.onupgradeneeded = () => { const d = rq.result; if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' }); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error || new Error('Falha ao abrir o banco'));
      rq.onblocked = () => rej(new Error('Banco bloqueado por outra aba do app. Feche as outras abas.'));
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(STORE, mode), st = t.objectStore(STORE);
      let out; const r = fn(st);
      if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error || new Error('Erro na transação'));
      t.onabort = () => rej(t.error || new Error('Transação abortada (espaço cheio?)'));
    });
  }
  const dbAll = () => tx('readonly', st => st.getAll());
  const dbGet = id => tx('readonly', st => st.get(id));
  const dbPut = obj => tx('readwrite', st => st.put(obj));
  const dbDel = id => tx('readwrite', st => st.delete(id));

  // grava e confere lendo de volta — erro de gravação nunca passa em silêncio
  async function salvarSnapshot(snap) {
    await dbPut(snap);
    const back = await dbGet(snap.id);
    if (!back || JSON.stringify(back.rows) !== JSON.stringify(snap.rows)) throw new Error('A conferência depois de gravar não bateu.');
  }

  // ---------------- Estado ----------------
  let snaps = [];          // mais recente (pelos dados) primeiro
  let view = 'painel';
  let preview = null;      // importação aguardando confirmação
  let pubStatus = null;    // situação do dados.json publicado
  let cred = null;         // acesso guardado neste aparelho (ver cripto.js)
  let pacoteLogin = null;  // dados.json baixado para a tela de entrada
  // Visão do MAPI: o app aberto dentro do MAPI (iframe com ?mapi). Quem está logado no MAPI já pode ver os
  // dados, então não há login: o MAPI abre o dados.json do lado dele e manda o TXT por postMessage.
  // Nada é gravado no aparelho (sem IndexedDB, sem chave, sem service worker) e só se aceita mensagem
  // da janela que contém o app.
  const MODO_MAPI = window.parent !== window && new URLSearchParams(location.search).has('mapi');
  let mapiInfo = null;     // {origem, erro} do último envio do MAPI

  async function reload() {
    snaps = (await dbAll()).filter(s => s.id !== SIS_ID && s.id !== MNS_ID).sort((a, b) => (b.dataRef || '').localeCompare(a.dataRef || '') || b.id - a.id);
  }
  // O painel mostra SOMENTE o TXT mais recente (snaps[0]), exatamente como ele está:
  // nada de completar com períodos de arquivos anteriores (eles ficam só no Histórico).
  // Meta: vem da coluna META_NS de cada linha (cada segmento/período pode ter a sua; mudou no select,
  // muda no app). Só se o arquivo não trouxer META_NS vale 90%. Situação recalculada pela meta da linha:
  // Meta atingida ≥ meta · Em atenção ≥ 70% · Crítico < 70%
  const META_PADRAO = 0.9;
  const metaDe = r => r && r.meta > 0 && r.meta <= 1 ? r.meta : META_PADRAO;
  const fmtMeta = m => (Math.round(m * 1000 + 1e-9) / 10).toFixed(1).replace('.', ',').replace(/,0$/, '') + '%';
  // situação pelo NS exibido (89,96% aparece 90,0% → Meta atingida, distância 0,0)
  const situacao = (ns, meta = META_PADRAO) => { if (ns == null) return null; const v = Math.round(ns * 1000 + 1e-9) / 10, m = Math.round(meta * 1000 + 1e-9) / 10; return v >= m ? 'VERDE' : v >= 70 ? 'AMARELO' : 'VERMELHO'; };
  // Segmentos (B2C, COE…): cada um com o seu tempo de corte e a sua base do NS, lidos do TXT.
  // Arquivo antigo (sem SEGMENTO) = B2C, 5 min, NS ÷ atendidas.
  const segDe = r => r.segmento || 'B2C';
  // nome na tela: B2C é o CO; B2C_TEL é a parceira (filas VQ_COE_TEL_*) e B2C_MANOBRA a Manobra offline
  // com a aba Consolidado (C.O. + TEL) ela é exibida como "B2C" (o B2C inteiro) e o B2C do arquivo (só o C.O.) passa a se chamar C.O.: o Consolidado é só do app (consolidado.js), o MAPI publica B2C e B2C_TEL
  const NOME_SEG = { B2C_TEL: 'TEL', B2C_MANOBRA: 'Manobra offline', CONSOLIDADO: 'B2C' };
  const nomeSeg = sg => sg === 'B2C' && temConsolidado() ? 'C.O.' : (NOME_SEG[sg] || sg);
  const corteDe = r => r.corte || 5;
  // NS exato para exibir e comparar (evita arredondar duas vezes: 1.802 ÷ 2.414 = 74,648% → 74,6%;
  // pelo NS de 4 casas 0,7465 sairia 74,7%). B2C: no corte ÷ atendidas · COE: no corte ÷ recebidas.
  const nsDe = r => { const den = r.base === 'RECEBIDAS' ? r.volume : r.total; return den > 0 ? r.ate / den : null; };
  let segmento = (() => { try { return localStorage.getItem('ns-segmento-hml') || 'CONSOLIDADO'; } catch (e) { return 'CONSOLIDADO'; } })();
  // linhas do arquivo atual + as do segmento virtual CONSOLIDADO (só na memória, nunca gravadas); refeito quando o arquivo muda
  // Manobra dentro do NS (manobra_ns.js): as linhas do C.O. (B2C) chegam com a manobra somada às atendidas e às atendidas no corte; o consolidado soma
  // o C.O. já ajustado. O TXT e o que está gravado no aparelho NÃO mudam: o ajuste é refeito aqui, na memória, quando o arquivo ou o campo muda.
  let consDe = null, consInfo = null, consRows = [], baseRows = [];
  function rowsAtual() {
    const atual = snaps[0]; if (!atual) return [];
    if (consDe !== atual || consInfo !== manobraNsInfo) {
      consDe = atual; consInfo = manobraNsInfo;
      baseRows = MNS && manobraNsInfo ? MNS.aplicar(atual.rows, manobraNsInfo) : atual.rows;
      consRows = CONS ? CONS.consolidar(baseRows) : [];
    }
    return consRows.length ? baseRows.concat(consRows) : baseRows;
  }
  const temConsolidado = () => { rowsAtual(); return consRows.length > 0; };
  // segmentos do arquivo atual: Consolidado, depois B2C (C.O.), depois os outros
  const ORDEM_SEG = { CONSOLIDADO: 0, B2C: 1 };
  function segmentosDisp() {
    const l = [...new Set(rowsAtual().map(segDe))];
    return l.sort((a, b) => (ORDEM_SEG[a] ?? 2) - (ORDEM_SEG[b] ?? 2));
  }
  function segAtual() { const l = segmentosDisp(); return l.includes(segmento) ? segmento : (l[0] || 'B2C'); }
  function corteAtual() { const sg = segAtual(), r = rowsAtual().find(x => segDe(x) === sg); return r ? corteDe(r) : 5; }
  function periodos() {
    const map = new Map();
    const atual = snaps[0];
    if (!atual) return map;
    const sg = segAtual();
    for (const r of rowsAtual()) {
      if (segDe(r) !== sg || r.semDados || r.volume === 0) continue;   // período sem chamadas não aparece
      const ns = nsDe(r), meta = metaDe(r); map.set(r.ordem, { ...r, ns, meta, status: situacao(ns, meta) });
    }
    return map;
  }
  // todos os segmentos (para conferir mudanças em períodos fechados ao importar)
  function todosPeriodos() {
    const map = new Map(); const atual = snaps[0]; if (!atual) return map;
    for (const r of atual.rows) map.set(P.chave(r), r);
    return map;
  }

  // ---------------- Utilidades ----------------
  const fmtInt = v => v == null ? '—' : Math.round(v).toLocaleString('pt-BR');
  const fmtNs = v => v == null ? '—' : String(+v.toFixed(4)).replace('.', ',');
  // percentual com 1 casa, arredondamento correto (sem erro de ponto flutuante)
  const p1 = v => (Math.round(v * 1000 + 1e-9) / 10).toFixed(1).replace('.', ',');
  // NS como aparece na tela (1 casa); diferenças em p.p. usam este valor para bater com a conta de quem lê (90 − 74,6 = 15,4)
  const nsP = v => Math.round(v * 1000 + 1e-9) / 10;
  const difPP = (a, b) => Math.round((nsP(a) - nsP(b)) * 10) / 10;
  const fmtPct = v => v == null ? '—' : p1(v) + '%';
  const fmtDT = ts => new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  const fmtData = isoD => isoD ? isoD.slice(8, 10) + '/' + isoD.slice(5, 7) + '/' + isoD.slice(2, 4) : '—';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NOME = { DIA: 'Dia', SEMANA: 'Semana', MES: 'Mês' };
  const STATUS = { VERDE: 'Meta atingida', AMARELO: 'Em atenção', VERMELHO: 'Crítico' };
  const stNome = s => STATUS[s] || s || '';
  function toast(msg, ms = 2600) {
    const t = document.createElement('div'); t.className = 'toast on'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  // ---------------- Navegação ----------------
  const aoNavegar = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (preview && b.dataset.v !== 'dados') {
      if (!window.confirm('Há uma importação não salva. Sair e descartar?')) return;
      preview = null;
    }
    go(b.dataset.v);
  };
  $('#nav').addEventListener('click', aoNavegar); $('#nav2').addEventListener('click', aoNavegar);
  function go(v) {
    view = v;
    document.querySelectorAll('#nav button, #nav2 button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    render(); window.scrollTo(0, 0);
  }
  function render() {
    const painel = () => { $('#bShare').hidden = MODO_MAPI; renderPainel(false); };
    if (MODO_MAPI) {
      $('#nav').hidden = true; $('#nav2').hidden = true;
      if (!snaps.length) {
        $('#bShare').hidden = true; document.body.classList.remove('pnv');
        main.classList.remove('modo-painel');
        main.innerHTML = mapiInfo && mapiInfo.erro
          ? `<div class="card"><div class="banner bad">${esc(mapiInfo.erro)}</div></div>`
          : '<div class="card empty"><p>Carregando os dados pelo MAPI…</p></div>';
        return;
      }
      view = 'painel'; main.classList.add('modo-painel');
      painel(); return;
    }
    $('#nav').hidden = !cred || view === 'painel'; $('#nav2').hidden = !cred || view !== 'painel';
    if (!cred) { $('#bShare').hidden = true; document.body.classList.remove('pnv'); main.classList.remove('modo-painel'); renderLogin(); return; }
    main.classList.toggle('modo-painel', view === 'painel');
    $('#bShare').hidden = !(view === 'painel' && snaps.length);
    if (view === 'painel' && snaps.length) painel();
    else if (view === 'painel') { document.body.classList.remove('pnv'); main.innerHTML = '<div class="card empty"><div style="font-size:40px">📊</div><p>Nenhum dado ainda.</p><button class="btn" id="bGo">Importar o TXT</button></div>'; $('#bGo').onclick = () => go('dados'); }
    else { document.body.classList.remove('pnv'); if (view === 'dados') preview ? renderPreview() : renderDados(); else renderHist(); }
  }

  // ---------------- dados.json publicado pelo MAPI (GitHub Pages) ----------------
  async function baixarPacote() {
    const res = await fetch('../../dados.json', { cache: 'no-store' });
    if (res.status === 404) return { estado: 'ausente' };
    if (!res.ok) return { estado: 'erro', msg: 'HTTP ' + res.status };
    const lm = res.headers.get('Last-Modified');
    return { estado: 'ok', pacote: await res.json(), lm: lm ? Date.parse(lm) : null };
  }
  async function buscarPublicado(manual) {
    if (location.protocol === 'file:' || !cred) return;
    try { await buscarPublicado2(manual); }
    finally { if (cred && view === 'dados' && !preview) renderDados(); }
  }
  async function buscarPublicado2(manual) {
    let b;
    try { b = await baixarPacote(); }
    catch (e) { pubStatus = { estado: 'offline', em: Date.now() }; if (manual) toast('Sem conexão — usando os dados já salvos.'); return; }
    if (b.estado === 'ausente') { pubStatus = { estado: 'ausente', em: Date.now() }; if (manual) toast('Ainda não há dados publicados.'); return; }
    if (b.estado !== 'ok') { pubStatus = { estado: 'erro', msg: b.msg, em: Date.now() }; return; }
    let bytes;
    try { bytes = await K.abrir(b.pacote, cred); }
    catch (e) {
      if (e.code === 'sem_acesso' || e.code === 'codigo') { await encerrarAcesso(e.message); return; }
      pubStatus = { estado: 'erro', msg: e.message, em: Date.now() }; return;
    }
    await sistemasDoPacote(b.pacote).catch(() => {});
    await basesDoPacote(b.pacote).catch(() => {});
    await frentesDoPacote(b.pacote).catch(() => {});
    await canaisDoPacote(b.pacote).catch(() => {});
    await manobraNsDoPacote(b.pacote).catch(() => {});
    const { text } = P.decode(bytes);
    const pr = P.parse(text);
    const lm = b.lm || (b.pacote.gerado_em ? Date.parse(b.pacote.gerado_em) : null);
    if (pr.erros.length) { pubStatus = { estado: 'invalido', erros: pr.erros, em: Date.now() }; if (view === 'painel') renderPainel(); return; }
    const h = P.hash(text);
    pubStatus = { estado: 'ok', hash: h, publicadoEm: lm, dataRef: pr.dataRef, em: Date.now() };
    if (snaps.some(s => s.hash === h)) { if (manual) toast('Os dados publicados já estão em dia.'); return; }
    const snap = montarSnap(pr, h, 'publicado', 'dados.json', lm);
    try {
      await salvarSnapshot(snap);
      await reload();
      toast('Dados atualizados: até ' + fmtData(pr.dataRef));
      if (!preview) { if (view === 'dados' && snaps.length === 1) go('painel'); else if (view !== 'dados') render(); }
    } catch (e) {
      alert('ERRO AO GRAVAR os dados publicados — nada foi alterado.\n\n' + e.message);
    }
  }

  // ---------------- Acesso ----------------
  // Acesso removido no MAPI (ou refeito com código novo): apaga a chave e os dados deste aparelho.
  async function encerrarAcesso(motivo) {
    try { await K.apagarCred(); } catch (e) {}
    try { for (const s of snaps) await dbDel(s.id); } catch (e) {}
    await apagarSistemas();
    basesInfo = null; frentesInfo = null; canaisInfo = null; manobraNsInfo = null;
    cred = null; snaps = []; preview = null; pubStatus = null;
    loginMsg = motivo || '';
    render();
  }
  let loginMsg = '';
  function renderLogin() {
    main.innerHTML = `
      <div class="card login"><h2>Entrar</h2>
        <div class="small muted" style="margin-bottom:12px">Os números deste painel só abrem para quem tem acesso aprovado no MAPI.</div>
        ${loginMsg ? `<div class="banner warn">${esc(loginMsg)}</div>` : ''}
        <div class="small muted" style="margin-bottom:12px">Já usa o HUB dos apps? <a href="/" style="color:var(--p700,#642A90);font-weight:650">Entrar pelo HUB</a></div>
        <form id="fLogin" autocomplete="off">
          <div class="field"><label for="lMat">Matrícula</label><input id="lMat" name="matricula" autocapitalize="characters" spellcheck="false" required></div>
          <div class="field"><label for="lCod">Chave de acesso</label><input id="lCod" name="codigo" placeholder="a chave que você recebeu" autocapitalize="none" spellcheck="false" required></div>
          <div class="banner bad" id="lErro" hidden></div>
          <button class="btn" id="bEntrar" type="submit">Entrar</button>
        </form>
      </div>
      <div class="card"><h2>Ainda não tem acesso?</h2>
        <ol class="tips">
          <li>Entre no <b>MAPI</b> pela rede da empresa (Portal de Aplicações).</li>
          <li>Em <b>Comunicação → Nível de Serviço</b>, toque em <b>Pedir acesso</b>.</li>
          <li>Quando o pedido for aprovado, o MAPI mostra a sua chave. Digite aqui com a sua matrícula.</li>
        </ol>
        <div class="small muted" style="margin-top:8px">Também pode receber a chave direto do administrador. Ela é pessoal; maiúsculas, acentos e traços não fazem diferença. Depois de entrar, este aparelho lembra o acesso e a chave não fica salva.</div>
      </div>`;
    const erro = m => { const e = $('#lErro'); e.textContent = m; e.hidden = false; };
    $('#fLogin').onsubmit = async ev => {
      ev.preventDefault();
      const mat = $('#lMat').value, cod = $('#lCod').value;
      if (!K.normMatricula(mat)) return erro('Informe a matrícula.');
      if (!K.codigoValido(cod)) return erro('Digite a chave de acesso que você recebeu (pelo menos 4 letras ou números).');
      const btn = $('#bEntrar'); btn.disabled = true; btn.textContent = 'Conferindo…';
      try {
        if (!pacoteLogin) {
          const b = await baixarPacote();
          if (b.estado === 'ausente') throw new Error('Ainda não há dados publicados. Tente mais tarde.');
          if (b.estado !== 'ok') throw new Error('Não consegui baixar os dados (' + b.msg + ').');
          pacoteLogin = b;
        }
        const r = await K.entrar(pacoteLogin.pacote, mat, cod);
        await K.salvarCred(r.cred);
        cred = r.cred; loginMsg = '';
        const pr = P.parse(P.decode(r.bytes).text);
        if (!pr.erros.length) {
          const text = P.decode(r.bytes).text;
          await salvarSnapshot(montarSnap(pr, P.hash(text), 'publicado', 'dados.json',
            pacoteLogin.lm || (pacoteLogin.pacote.gerado_em ? Date.parse(pacoteLogin.pacote.gerado_em) : null)));
          await reload();
        }
        await sistemasDoPacote(pacoteLogin.pacote).catch(() => {});
        await basesDoPacote(pacoteLogin.pacote).catch(() => {});
        await frentesDoPacote(pacoteLogin.pacote).catch(() => {});
        await canaisDoPacote(pacoteLogin.pacote).catch(() => {});
        await manobraNsDoPacote(pacoteLogin.pacote).catch(() => {});
        pacoteLogin = null;
        toast('Acesso liberado neste aparelho ✓');
        go(snaps.length ? 'painel' : 'dados');
        buscarPublicado(false);
      } catch (e) {
        pacoteLogin = e.code ? pacoteLogin : null;   // erro de rede: baixa de novo na próxima tentativa
        btn.disabled = false; btn.textContent = 'Entrar';
        erro(e instanceof TypeError ? 'Sem conexão. Para o primeiro acesso o aparelho precisa de internet.' : e.message);
      }
    };
  }
  function montarSnap(pr, h, origem, arquivo, publicadoEm) {
    return {
      id: Date.now(), origem, arquivo, hash: h, formato: pr.formato, dataRef: pr.dataRef,
      publicadoEm: publicadoEm || null, colunasExtras: pr.colunasExtras, avisos: pr.avisos.length, app: APP_VERSION,
      rows: pr.rows.map(r => ({
        ordem: r.ordem, tipo: r.tipo, periodo: r.periodo, inicio: r.inicio, fim: r.fim, dias: r.dias, diasPeriodo: r.diasPeriodo,
        completo: r.completo, volume: r.volume, total: r.total, ate: r.ate, ns: r.ns, meta: r.meta, status: r.status, extras: r.extras,
        segmento: r.segmento, corte: r.corte, base: r.base, semDados: !!r.semDados,
      })),
      segmentos: pr.segmentos,
    };
  }

  // ---------------- Problemas sistêmicos (campo "sistemas" do dados.json) ----------------
  // O TXT de sistemas fica guardado no aparelho (registro "sistemas" do banco) para abrir sem internet,
  // e é apagado na saída ou quando o acesso é removido. Sem o campo no dados.json: o card some.
  // TXT com erro em todas as linhas: fica o último válido, com aviso.
  const SIS_ID = 'sistemas';
  let sisDados = null;     // resultado de NSSistemas.ler
  let sisHash = null, sisAviso = '';
  async function carregarSistemasSalvos() {
    if (!SIS) return;
    try { const r = await dbGet(SIS_ID); if (r && r.texto) { const d = SIS.ler(r.texto); if (d.itens.length) { sisDados = d; sisHash = r.hash; } } } catch (e) {}
  }
  // texto = conteúdo novo; null = não há arquivo publicado (apaga o guardado)
  async function aplicarSistemas(texto) {
    if (!SIS) return false;
    if (texto == null) {
      const tinha = !!(sisDados || sisAviso);
      sisDados = null; sisHash = null; sisAviso = '';
      try { await dbDel(SIS_ID); } catch (e) {}
      return tinha;
    }
    const h = P.hash(texto);
    if (h === sisHash) return false;
    const d = SIS.ler(texto);
    if (!d.itens.length) { const a = 'O arquivo de sistemas publicado tem erros e foi ignorado' + (sisDados ? ' — mostrando o último válido' : '') + ': ' + d.erros.slice(0, 3).join(' · '); const mudou = a !== sisAviso; sisAviso = a; return mudou; }
    try {
      await dbPut({ id: SIS_ID, texto, hash: h, em: Date.now() });
      const back = await dbGet(SIS_ID);
      if (!back || back.texto !== texto) throw new Error('conferência');
    } catch (e) { /* não gravou: mostra assim mesmo; na próxima abertura busca de novo */ }
    sisDados = d; sisHash = h; sisAviso = '';
    return true;
  }
  // Na versão da empresa os sistemas vêm no próprio dados.json (campo opcional "sistemas", cifrado com a
  // mesma chave dos dados). Sem o campo, o card não aparece. Falha só nos sistemas nunca bloqueia o NS.
  async function sistemasDoPacote(pacote) {
    if (!SIS || !cred) return;
    let bytes, mudou;
    try { bytes = await K.abrirSistemas(pacote, cred); }
    catch (e) {
      if (e.code === 'sem_acesso' || e.code === 'codigo') return;   // tratado na abertura dos dados
      const a = 'Os dados de sistemas publicados estão corrompidos e foram ignorados' + (sisDados ? ' — mostrando os últimos válidos.' : '.');
      mudou = a !== sisAviso; sisAviso = a;
      if (mudou) redesenharPainel();
      return;
    }
    mudou = await aplicarSistemas(bytes ? P.decode(bytes).text : null);
    if (mudou) redesenharPainel();
  }
  // Visão do MAPI: o texto de sistemas chega na mensagem; só fica na memória (nada vai para o IndexedDB)
  function sistemasDoMapi(texto) {
    sisDados = null; sisHash = null; sisAviso = '';
    if (!SIS || texto == null || String(texto).trim() === '') return;
    const d = SIS.ler(String(texto));
    if (d.itens.length) { sisDados = d; sisHash = P.hash(String(texto)); }
    else sisAviso = 'O arquivo de sistemas tem erros e foi ignorado: ' + d.erros.slice(0, 3).join(' · ');
  }
  // saída / acesso removido: os sistemas guardados no aparelho são apagados junto com o resto
  async function apagarSistemas() {
    sisDados = null; sisHash = null; sisAviso = '';
    try { await dbDel(SIS_ID); } catch (e) {}
    await apagarManobraNs();
  }
  // ---------- Atualização das bases ----------
  // Campo opcional "bases" do dados.json (cifrado com a mesma chave): até quando cada base que compõe o NS tem dado.
  // Só informa: não muda nenhum número. Fica na memória (nada é guardado no aparelho: hora velha enganaria).
  // Erro aqui nunca bloqueia o NS: o bloco simplesmente não aparece.
  let basesInfo = null;
  function lerBases(texto) {
    try {
      const d = JSON.parse(String(texto));
      return d && d.v === 1 && d.segmentos && typeof d.segmentos === 'object' ? d : null;
    } catch (e) { return null; }
  }
  async function basesDoPacote(pacote) {
    if (!cred) return;
    let bytes;
    try { bytes = await K.abrirBases(pacote, cred); }
    catch (e) { return; }                                   // acesso perdido é tratado na abertura dos dados
    const novo = bytes ? lerBases(P.decode(bytes).text) : null;
    const mudou = JSON.stringify(novo) !== JSON.stringify(basesInfo);
    basesInfo = novo;
    if (mudou) redesenharPainel();
  }
  function basesDoMapi(texto) { basesInfo = texto == null || String(texto).trim() === '' ? null : lerBases(texto); }
  const quandoBase = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}`;
  function haQuanto(iso, ate) {
    const m = Math.round((Date.parse(ate) - Date.parse(iso)) / 60000);
    if (!isFinite(m) || m < 0) return '';
    if (m < 60) return `há ${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    if (h >= 24) { const d = Math.floor(h / 24), hh = h % 24; return `há ${d} d${hh ? ' ' + hh + ' h' : ''}`; }
    return `há ${h} h${r ? ' ' + String(r).padStart(2, '0') + ' min' : ''}`;
  }
  // ---------- Manobra: humano × robô ----------
  // Campo opcional "manobra" do dados.json (cifrado com a mesma chave): por dia, o que o humano e o robô fizeram na Manobra (frentes.js).
  // Só informa: não muda nenhum número do NS. Fica na memória. Só aparece na aba da Manobra e quando o humano daqui bate com a linha da
  // Manobra do NS (volume, atendidas, no corte); qualquer diferença esconde o bloco. Erro aqui nunca bloqueia o NS.
  let frentesInfo = null;
  async function frentesDoPacote(pacote) {
    if (!cred || !FRT) return;
    let bytes;
    try { bytes = await K.abrirManobra(pacote, cred); }
    catch (e) { return; }                                   // acesso perdido é tratado na abertura dos dados
    const novo = bytes ? FRT.ler(P.decode(bytes).text) : null;
    const mudou = JSON.stringify(novo) !== JSON.stringify(frentesInfo);
    frentesInfo = novo;
    if (mudou) redesenharPainel();
  }
  // ---------- Manobra dentro do NS do C.O. (manobra_ns.js) ----------
  // Campo opcional "manobra_ns" do dados.json (mesma chave): as manobras (humano + robô) entram no NS do C.O., como no PBI desde 01/12/2026. Sem o
  // campo (ou com formato desconhecido), o app mostra o NS de antes (sem manobra) e não desenha o cartão do NS com manobra. Erro aqui nunca bloqueia o NS.
  // Como é o NS (o número principal), o campo fica guardado no aparelho (registro 'manobra_ns') para o NS aberto sem internet ser o MESMO do online;
  // apagado na saída ou quando o acesso é removido (junto com o resto).
  const MNS_ID = 'manobra_ns';
  let manobraNsInfo = null;
  async function carregarManobraNsSalva() {
    if (!MNS) return;
    try { const r = await dbGet(MNS_ID); if (r && r.texto) manobraNsInfo = MNS.ler(r.texto); } catch (e) {}
  }
  async function apagarManobraNs() {
    manobraNsInfo = null;
    try { await dbDel(MNS_ID); } catch (e) {}
  }
  async function manobraNsDoPacote(pacote) {
    if (!cred || !MNS) return;
    let bytes;
    try { bytes = await K.abrirManobraNs(pacote, cred); }
    catch (e) { return; }                                   // acesso perdido é tratado na abertura dos dados
    const texto = bytes ? P.decode(bytes).text : null;
    const novo = texto ? MNS.ler(texto) : null;
    if (novo) { try { await dbPut({ id: MNS_ID, texto, em: Date.now() }); } catch (e) { /* não gravou: vale só nesta sessão */ } }
    else { try { await dbDel(MNS_ID); } catch (e) {} }      // o MAPI parou de publicar (ou formato desconhecido): volta ao NS de antes, sem misturar
    const mudou = JSON.stringify(novo) !== JSON.stringify(manobraNsInfo);
    manobraNsInfo = novo;
    if (mudou) redesenharPainel();
  }
  function manobraNsDoMapi(texto) { manobraNsInfo = MNS && texto != null && String(texto).trim() !== '' ? MNS.ler(texto) : null; }
  // ---------- Canais do CO: voz, Vivo+ e chat (canais.js) ----------
  // Campo opcional "canais" do dados.json (mesma chave): abre as chamadas recebidas do CO como o PBI. Só informa; some se não bater com o volume do C.O.
  let canaisInfo = null;
  async function canaisDoPacote(pacote) {
    if (!cred || !CAN) return;
    let bytes;
    try { bytes = await K.abrirCanais(pacote, cred); }
    catch (e) { return; }                                   // acesso perdido é tratado na abertura dos dados
    const novo = bytes ? CAN.ler(P.decode(bytes).text) : null;
    const mudou = JSON.stringify(novo) !== JSON.stringify(canaisInfo);
    canaisInfo = novo;
    if (mudou) redesenharPainel();
  }
  function canaisDoMapi(texto) { canaisInfo = CAN && texto != null && String(texto).trim() !== '' ? CAN.ler(texto) : null; }
  function frentesDoMapi(texto) { frentesInfo = FRT && texto != null && String(texto).trim() !== '' ? FRT.ler(texto) : null; }


  function redesenharPainel() {
    if (view !== 'painel' || preview || !snaps.length) return;
    redesenhar(false);
  }

  // ---------------- Dados (importação) ----------------
  function renderDados() {
    const ps = pubStatus;
    const pubTxt = !ps ? 'Verificando…'
      : ps.estado === 'ok' ? `Publicado: dados até <b>${fmtData(ps.dataRef)}</b>${ps.publicadoEm ? ` · enviado em ${fmtDT(ps.publicadoEm)}` : ''} ✓`
      : ps.estado === 'ausente' ? 'Ainda não há dados publicados no site.'
      : ps.estado === 'offline' ? 'Sem conexão agora — usando os dados salvos no aparelho.'
      : ps.estado === 'invalido' ? `<span style="color:var(--bad)">Os dados publicados têm ${ps.erros.length} erro(s) e foram ignorados.</span>`
      : 'Não consegui verificar (' + esc(ps.msg) + ').';
    main.innerHTML = `
      <div class="card"><h2>Importar TXT</h2>
        <div class="small muted" style="margin-bottom:10px">Arquivo exportado do SQL Developer (colunas separadas por tabulação, com o cabeçalho na 1ª linha). Nada é salvo antes de você conferir.</div>
        <div class="row" style="flex-direction:column;gap:10px">
          <button class="btn" id="bArq">Escolher arquivo .txt</button>
          <button class="btn sec" id="bColar">Colar o conteúdo</button>
        </div>
        <div id="colarBox" hidden style="margin-top:10px">
          <textarea id="txtColar" placeholder="Cole aqui (com a linha do cabeçalho)" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
          <button class="btn" id="bConferir" style="margin-top:8px">Conferir</button>
        </div>
      </div>
      <div class="card"><h2>Dados publicados no site</h2>
        <div class="small" id="pubTxt">${pubTxt}</div>
        ${ps && ps.estado === 'invalido' ? `<ul class="list-msg err">${ps.erros.slice(0, 6).map(msgLi).join('')}</ul>` : ''}
        <button class="btn sec" id="bPub" style="margin-top:10px">Verificar agora</button>
        <div class="small muted" style="margin-top:10px">Os dados são publicados pelo MAPI, criptografados. Quem abrir o app recebe os dados novos na hora; eles são conferidos do mesmo jeito que na importação.</div>
      </div>`;
    $('#bArq').onclick = () => $('#fileTxt').click();
    $('#bColar').onclick = () => { $('#colarBox').hidden = false; $('#txtColar').focus(); };
    $('#bConferir').onclick = () => { const t = $('#txtColar').value; if (!t.trim()) { toast('Cole o conteúdo primeiro.'); return; } abrirPrevia(t, 'texto colado', 'UTF-8'); };
    $('#bPub').onclick = async () => { $('#pubTxt').textContent = 'Verificando…'; await buscarPublicado(true); renderDados(); };
  }
  $('#fileTxt').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      if (f.size > 5 * 1024 * 1024) throw new Error('Arquivo grande demais (máx. 5 MB).');
      const { text, encoding } = P.decode(new Uint8Array(await f.arrayBuffer()));
      abrirPrevia(text, f.name, encoding);
    } catch (err) { alert('Não consegui abrir o arquivo: ' + err.message); }
  });

  function abrirPrevia(text, arquivo, encoding) {
    const pr = P.parse(text);
    const h = P.hash(text);
    preview = { pr, hash: h, arquivo, encoding, mudancas: P.compara(pr.rows, todosPeriodos()), dup: snaps.find(s => s.hash === h) || null, aceito: false };
    view = 'dados'; renderPreview(); window.scrollTo(0, 0);
  }
  const msgLi = m => `<li>${m.linha ? `<b>Linha ${m.linha}</b> · ` : ''}${m.col ? `<b>${esc(m.col)}</b>: ` : ''}${esc(m.msg)}</li>`;

  function renderPreview() {
    const { pr, mudancas, dup } = preview;
    const bloqueia = pr.erros.length > 0 || !!dup || (mudancas.length > 0 && !preview.aceito);
    const segs = pr.segmentos || [];
    const multi = segs.length > 1;
    const tabelaTipo = (t, sg) => {
      const rs = pr.rows.filter(r => r.tipo === t && (!sg || r.segmento === sg) && !r.semDados); if (!rs.length) return '';
      return `<h3 class="sub">${multi ? esc(sg) + ' · ' : ''}${NOME[t]} (${rs.length})</h3><div style="overflow-x:auto"><table class="conf" style="cursor:default">
        <thead><tr><th>PERÍODO</th><th>DIAS</th><th>RECEBIDAS</th><th>NS</th></tr></thead><tbody>
        ${rs.map(r => `<tr style="cursor:default"><td>${esc(P.rotulo(r))}</td><td class="${r.completo ? '' : 'dias-aberto'}">${r.tipo === 'DIA' ? '1' : r.completo ? r.dias : r.dias + '/' + r.diasPeriodo}</td>
          <td>${fmtInt(r.volume)}</td><td><span class="pill ${situacao(nsDe(r), metaDe(r))}">${fmtPct(nsDe(r))}</span></td></tr>`).join('')}
        </tbody></table></div>`;
    };
    main.innerHTML = `
      <div class="card"><h2>Conferir importação</h2>
        <div class="small muted">${esc(preview.arquivo)} · ${esc(pr.formato || '?')}${preview.encoding ? ' · ' + preview.encoding : ''}</div>
        ${pr.rows.length && !multi ? `<div class="chips"><span class="chip">${pr.resumo.MES} meses</span><span class="chip">${pr.resumo.SEMANA} semanas</span><span class="chip">${pr.resumo.DIA} dias</span><span class="chip">dados até ${fmtData(pr.dataRef)}</span></div>` : ''}
        ${pr.rows.length && multi ? segs.map(g => `<div class="chips"><span class="chip"><b>${esc(g.nome)}</b> · ${g.corte} min</span><span class="chip">${g.resumo.MES} meses</span><span class="chip">${g.resumo.SEMANA} semanas</span><span class="chip">${g.resumo.DIA} dias</span>${g.semDados ? `<span class="chip">${g.semDados} sem dados (não aparece${g.semDados > 1 ? 'm' : ''})</span>` : ''}</div>`).join('') + `<div class="chips"><span class="chip">dados até ${fmtData(pr.dataRef)}</span></div>` : ''}
        ${pr.erros.length ? `<div class="banner bad" style="margin-top:8px"><b>${pr.erros.length} erro(s) — corrija o arquivo e importe de novo.</b> Nada foi salvo.</div><ul class="list-msg err">${pr.erros.map(msgLi).join('')}</ul>` : ''}
        ${dup ? `<div class="banner info" style="margin-top:8px">Este arquivo já foi importado em ${fmtDT(dup.id)} — não há nada novo para salvar.</div>` : ''}
        ${!pr.erros.length && !dup ? `<div class="banner ok" style="margin-top:8px"><b>Arquivo conferido.</b> ${pr.rows.length} linhas válidas, NS conferido em todas${pr.info.length ? ' · ' + esc(pr.info.join(' ')) : '.'}</div>` : ''}
        ${pr.colunasExtras.length ? `<div class="banner info small">Colunas novas encontradas: <b>${pr.colunasExtras.map(esc).join(', ')}</b>. Ficam guardadas e aparecem no detalhe de cada período.</div>` : ''}
        ${pr.avisos.length ? `<h3 class="sub">Avisos (não impedem salvar)</h3><ul class="list-msg warn">${pr.avisos.map(msgLi).join('')}</ul>` : ''}
        ${mudancas.length ? `<h3 class="sub">Mudou em período fechado</h3><ul class="list-msg warn">${mudancas.map(m => `<li><b>${multi ? esc(m.segmento) + ' · ' : ''}${esc(m.periodo)}</b> · ${m.col}: salvo ${m.antes} → arquivo ${m.agora}</li>`).join('')}</ul>
          <label class="chk"><input type="checkbox" id="chkMud" ${preview.aceito ? 'checked' : ''}> Confirmo que esses valores mudaram na origem e o arquivo novo está certo.</label>` : ''}
        ${(multi ? segs.map(g => g.nome) : [null]).map(sg => tabelaTipo('MES', sg) + tabelaTipo('SEMANA', sg) + tabelaTipo('DIA', sg)).join('')}
      </div>
      <div class="row">
        <button class="btn sec" id="bDesc">${pr.erros.length || dup ? 'Voltar' : 'Descartar'}</button>
        <button class="btn" id="bSalvar" ${bloqueia ? 'disabled' : ''}>Salvar ${pr.rows.length} linhas</button>
      </div>`;
    $('#bDesc').onclick = () => { preview = null; renderDados(); };
    if ($('#chkMud')) $('#chkMud').onchange = e => { preview.aceito = e.target.checked; renderPreview(); };
    $('#bSalvar').onclick = salvarPrevia;
  }

  async function salvarPrevia() {
    const { pr, mudancas, dup } = preview;
    if (pr.erros.length || dup || (mudancas.length && !preview.aceito)) return;
    const btn = $('#bSalvar'); btn.disabled = true; btn.textContent = 'Salvando…';
    const snap = montarSnap(pr, preview.hash, 'importado', preview.arquivo, null);
    snap.mudancasAceitas = mudancas;
    try {
      await salvarSnapshot(snap);
      preview = null;
      await reload();
      toast(`Salvo ✓ ${snap.rows.length} linhas (até ${fmtData(snap.dataRef)})`);
      go('painel');
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Tentar salvar de novo';
      alert('ERRO AO SALVAR — os dados NÃO foram gravados.\n\n' + (e.message || e) + '\n\nA importação continua na tela; tente de novo. Se persistir, exporte um backup no Histórico.');
    }
  }

  // ---------------- Painel (v3.18.0 · repaginação) ----------------
  // Tela única para as abas B2C (Todos · CO · TEL), Manobra e COE: mesma estrutura, só variam os dados. Contas e desenho em painel.js (puro);
  // aqui ficam os dados (rowsAtual + módulos), o estado, o HTML dos cards e os eventos. Os números vêm das mesmas linhas de antes: nada é recalculado.
  const PN = window.NSPainel && window.NSPainel.VERSAO === APP_VERSION ? window.NSPainel : null;
  const { fmt, pct, pct0, esc: escP, sta, staTxt, rotulo, rotuloCurto, subRotulo, vsRotulo, ddmm, ddmmaa, WDP, WD, IC, varVol, varQtd, varVolC, varPP, vMiniVol, vMiniPP, COR, ROXO, ROXO_CLARO, LARANJA } = PN || {};
  const S = { tab: 'B2C', fr: 'TOTAL', per: 'DIA', wd: -1, sel: null, fim: null, todos: false, menu: false, basesAberto: false, alvo: null, shModo: 'tela', cal: null };
  let SER = [];                       // série atual (períodos do segmento, tipo e filtro abertos): vistas de painel.js
  let jan = { sel: 0, fim: 0, ini: 0, k: 0 };

  // ---- o que existe no arquivo ----
  const temSeg = sg => rowsAtual().some(r => segDe(r) === sg && !r.semDados && r.volume > 0);
  const dispo = () => ({ CO: temSeg('B2C'), TEL: temSeg('B2C_TEL'), MAN: temSeg('B2C_MANOBRA'), COE: temSeg('COE') });
  const pagina = () => S.tab === 'B2C' ? S.fr : S.tab;                         // TOTAL | CO | TEL | MAN | COE
  const segDaPag = pg => pg === 'TOTAL' ? (temConsolidado() ? 'CONSOLIDADO' : 'B2C') : pg === 'CO' ? 'B2C' : pg === 'TEL' ? 'B2C_TEL' : pg === 'MAN' ? 'B2C_MANOBRA' : 'COE';
  const segGuardado = pg => pg === 'TOTAL' ? 'CONSOLIDADO' : segDaPag(pg);      // o que fica na chave ns-segmento-hml
  const abaDoSeg = sg => sg === 'B2C_MANOBRA' ? { tab: 'MAN', fr: 'TOTAL' } : sg === 'COE' ? { tab: 'COE', fr: 'TOTAL' } : sg === 'B2C' ? { tab: 'B2C', fr: 'CO' } : sg === 'B2C_TEL' ? { tab: 'B2C', fr: 'TEL' } : { tab: 'B2C', fr: 'TOTAL' };
  const NOME_PG = pg => ({ TOTAL: temConsolidado() ? 'B2C (CO + TEL)' : 'B2C', CO: 'CO', TEL: 'TEL', MAN: 'Manobra', COE: 'COE' })[pg];
  function normalizaAba() {                                                    // aba ou frente que não existe mais no arquivo: volta ao B2C Todos
    const d = dispo();
    if ((S.tab === 'MAN' && !d.MAN) || (S.tab === 'COE' && !d.COE)) { S.tab = 'B2C'; S.fr = 'TOTAL'; }
    if (S.tab === 'B2C' && !d.CO && !d.TEL) S.tab = d.MAN ? 'MAN' : d.COE ? 'COE' : 'B2C';
    if (S.fr === 'TEL' && !d.TEL) S.fr = 'TOTAL';
    if (S.fr === 'CO' && !d.CO) S.fr = 'TOTAL';
    segmento = segDaPag(pagina());
  }
  const manRegra2 = () => frentesInfo ? frentesInfo.regra === 2 : rowsAtual().filter(r => segDe(r) === 'B2C_MANOBRA' && !r.semDados).every(r => r.volume === r.total);
  const corteSeg = pg => { const sg = segDaPag(pg), r = rowsAtual().find(x => segDe(x) === sg); return r ? corteDe(r) : 5; };
  const linhaB2c = r => r ? rowsAtual().find(x => x.segmento === 'CONSOLIDADO' && x.ordem === r.ordem && !x.semDados) : null;   // a linha do B2C (CO + TEL) do mesmo período

  Object.assign(S, abaDoSeg(segmento));   // lembra a última aba e frente (ns-segmento-hml); segmento que sumiu do arquivo: normalizaAba() abre o B2C Todos
  // ---- séries ----
  function vista(r, soCoForcado) {
    return { row: r, ini: r.inicio, fim: r.fim, n: r.dias, esperado: r.diasPeriodo, completo: !!r.completo, val: { v: r.volume, t: r.total, a: r.ate }, ns: nsDe(r), meta: metaDe(r),
      wd: r.tipo === 'DIA' ? PN.wdDe(r.inicio) : null, temMan: !!r.man, manSem: !!r.manSem, soCo: soCoForcado || !!r.soCo, pre: soCoForcado ? r.dias : (r.pre || 0) };
  }
  function serieDe(pg, per, wd) {
    const sg = segDaPag(pg), forcaSoCo = pg === 'TOTAL' && !temConsolidado();
    let rs = rowsAtual().filter(r => segDe(r) === sg && r.tipo === per && !r.semDados && r.volume > 0).sort((a, b) => a.ordem.localeCompare(b.ordem));
    if (per === 'DIA' && wd >= 0) rs = rs.filter(r => PN.wdDe(r.inicio) === wd);
    return rs.map(r => vista(r, forcaSoCo));
  }
  // o dia da semana tem dados no arquivo? (o menu do filtro desativa os outros)
  const diasComDados = () => new Set(serieDe(pagina(), 'DIA', -1).map(p => p.wd));
  // a data aberta é a mais recente? (compara com o último período do tipo atual, SEM o filtro de dia da semana)
  function naMaisRecente() {
    const todos = serieDe(pagina(), S.per, -1), ult = todos[todos.length - 1], cur = SER[S.sel];
    return !!cur && !!ult && cur.ini === ult.ini;
  }
  const reinicia = () => { S.sel = null; S.fim = null; S.todos = false; };
  const ultimoDoArquivo = () => snaps[0] ? snaps[0].dataRef : '';

  // ---- Manobra (campo "manobra"): humano × robô do período, só se conferir com a linha ----
  function frentesPeriodo(r) {
    if (!FRT || !frentesInfo || !r || segDe(r) !== FRT.SEGMENTO) return null;
    const s = FRT.somar(frentesInfo, r.inicio, r.fim);
    return FRT.confere(s, r) ? s : null;
  }
  // pilha de barras do gráfico de volume (cantos arredondados só nas pontas: painel.js)
  function pilha(p) {
    const pg = pagina();
    if (pg === 'TOTAL') { const tel = p.row.tel ? p.row.tel.volume : 0; return [[p.val.v - tel, ROXO], [tel, ROXO_CLARO]]; }
    if (pg === 'MAN') { const s = frentesPeriodo(p.row); return s && s.regra === 2 ? [[s.h.vol, ROXO], [s.r.vol, LARANJA]] : [[p.val.v, ROXO]]; }
    return [[p.val.v, pg === 'CO' ? ROXO : ROXO_CLARO]];                      // COE e TEL: roxo claro; CO: roxo escuro
  }
  const ctxG = () => ({ P: SER, ini: jan.ini, k: jan.k, sel: S.sel, per: S.per, wd: S.wd, M: SER[S.sel] ? SER[S.sel].meta : 0.9, C: corteSeg(pagina()), pil: pilha });

  // ---- topo, faixa de bases, frente ----
  function atualizaCabecalho() {
    const d = dispo(), tabs = [['B2C', true], ['MAN', d.MAN], ['COE', d.COE]];
    document.querySelectorAll('.pnh .tabs [data-tab]').forEach(b => { const t = tabs.find(x => x[0] === b.dataset.tab); b.hidden = !(t && t[1]); b.classList.toggle('on', b.dataset.tab === S.tab); b.setAttribute('aria-selected', String(b.dataset.tab === S.tab)); });
    document.querySelectorAll('[data-per]').forEach(b => { b.classList.toggle('on', b.dataset.per === S.per); b.setAttribute('aria-selected', String(b.dataset.per === S.per)); });
    const sub = $('.pnsub'); if (sub) sub.style.top = $('.pnh').offsetHeight + 'px';
    const bl = $('#bLimpar'); if (bl) { bl.disabled = naMaisRecente(); bl.setAttribute('aria-disabled', String(bl.disabled)); }
    const nomes = { TOTAL: 'B2C', CO: 'CO', TEL: 'TEL', MAN: 'Manobra', COE: 'COE' };
    document.title = 'Nível de Serviço · ' + (nomes[pagina()] || '') + ' (HML)';
  }
  function seletorFrente() {
    if (S.tab !== 'B2C') return '';
    const d = dispo();
    return `<div class="seg frsel" id="segFr" role="tablist" aria-label="Frente do B2C">${[['TOTAL', 'Todos', true], ['CO', 'CO', d.CO], ['TEL', 'TEL', d.TEL]].filter(x => x[2]).map(([id, t]) => `<button data-fr="${id}" role="tab" aria-selected="${S.fr === id}" class="${S.fr === id ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  }
  // Atualização das bases: faixa fina, igual em todas as páginas. Recolhida: "Bases atualizadas" (verde) ou "Bases desatualizadas" + n/total (laranja); tocar abre o detalhe.
  const basesSeg = () => (basesInfo && basesInfo.segmentos && basesInfo.segmentos[pagina() === 'COE' ? 'COE' : 'B2C']) || null;
  function faixaBases() {
    const seg = basesSeg();
    if (!seg || !Array.isArray(seg.bases) || !seg.bases.length) return '';
    const s0 = snaps[0], ate = basesInfo.coletado_em || '';
    const atr = seg.bases.filter(x => x.atrasada).length, warn = atr > 0;
    const linhas = seg.bases.map(x => {
      const q = !x.ultimo ? 'sem registro' : x.precisao === 'dia' ? `dados até ${x.ultimo.slice(8, 10)}/${x.ultimo.slice(5, 7)}` : quandoBase(x.ultimo);
      const r = x.ultimo && x.precisao !== 'dia' && ate ? haQuanto(x.ultimo, ate) : '';
      return `<div class="base${x.atrasada ? ' atr' : ''}"><i class="pt"></i><span class="n">${escP(x.nome)}</span><span class="h">${escP(q)}${r ? `<small>${escP(r)}</small>` : ''}</span></div>`;
    }).join('');
    const ic = warn
      ? '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#FF9901"/><path d="M8 4v5" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="11.8" r="1.1" fill="#fff"/></svg>'
      : '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#99CC33"/><path d="M4.6 8.3l2.2 2.2 4.6-4.8" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const pub = s0 ? `Dados até <b>${ddmmaa(s0.dataRef)}</b> · publicado ${fmtDT(s0.publicadoEm || s0.id)}` : '';
    return `<div class="bstrip${warn ? ' warn' : ''}" role="group" aria-label="Atualização das bases">
      <button data-act="bases" aria-expanded="${S.basesAberto}">${ic}<span class="tx">${warn ? 'Bases desatualizadas' : 'Bases atualizadas'}</span><span class="ate">dados até ${s0 ? ddmm(s0.dataRef) : '—'}</span>${warn ? `<span class="cnt" aria-label="${atr} de ${seg.bases.length} bases desatualizadas">${atr}/${seg.bases.length}</span>` : ''}<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>
      ${S.basesAberto ? `<div class="det"><div class="pub">${pub}</div>${linhas}${ate ? `<div class="nota">Hora do último registro de cada base, na coleta de ${escP(quandoBase(ate))}. O NS é do dia anterior: poucas horas de diferença entre as bases é normal.</div>` : ''}</div>` : ''}
    </div>`;
  }

  // ---- calendário do seletor de datas: só os dias (ou semanas, ou meses) que têm dados ficam clicáveis ----
  function mapaCal() {                                   // 'AAAA-MM-DD' (dia, semana) ou 'AAAA-MM' (mês) -> índice na série
    const mapa = new Map(), lim = ultimoDoArquivo();
    SER.forEach((p, i) => {
      if (S.per === 'DIA') mapa.set(p.ini, i);
      else if (S.per === 'SEMANA') { for (let t = Date.parse(p.ini + 'T00:00:00Z'); t <= Date.parse(p.fim + 'T00:00:00Z'); t += 864e5) { const d = new Date(t).toISOString().slice(0, 10); if (!lim || d <= lim) mapa.set(d, i); } }
      else mapa.set(p.ini.slice(0, 7), i);
    });
    return mapa;
  }
  function abrirCal() { const i = SER[S.sel].ini; return { a: +i.slice(0, 4), m: +i.slice(5, 7) - 1 }; }
  function calendario() {
    if (!S.cal) return '';
    const mapa = mapaCal(), ch = [...mapa.keys()].sort();
    if (!ch.length) return '';
    const a0 = +ch[0].slice(0, 4), m0 = +ch[0].slice(5, 7) - 1, a1 = +ch[ch.length - 1].slice(0, 4), m1 = +ch[ch.length - 1].slice(5, 7) - 1;
    const { a, m } = S.cal, fim = ch[ch.length - 1], ini = ch[0];
    const cab = (txt, antes, depois) => `<div class="cal-cab"><button type="button" data-calnav="-1" aria-label="${S.per === 'MES' ? 'ano' : 'mês'} anterior" ${antes ? '' : 'disabled'}>${IC.l}</button><b>${txt}</b><button type="button" data-calnav="1" aria-label="${S.per === 'MES' ? 'próximo ano' : 'próximo mês'}" ${depois ? '' : 'disabled'}>${IC.r}</button></div>`;
    let corpo;
    if (S.per === 'MES') {
      corpo = cab(String(a), a > a0, a < a1) + `<div class="cal-meses">${PN.MES.map((nm, k) => { const key = `${a}-${String(k + 1).padStart(2, '0')}`, i = mapa.get(key); return `<button type="button" ${i != null ? `data-cal="${i}"` : 'disabled'} class="${i === S.sel ? 'sel' : ''}" aria-pressed="${i === S.sel}">${nm}</button>`; }).join('')}</div>`;
    } else {
      const ate = (new Date(Date.UTC(a, m + 1, 0))).getUTCDate(), dow = (new Date(Date.UTC(a, m, 1)).getUTCDay() + 6) % 7, cel = [];
      for (let k = 0; k < dow; k++) cel.push('<span></span>');
      for (let dia = 1; dia <= ate; dia++) {
        const iso = `${a}-${String(m + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`, i = mapa.get(iso), sel = i === S.sel;
        cel.push(`<button type="button" ${i != null ? `data-cal="${i}"` : 'disabled'} class="${sel ? 'sel' : ''}${sel && S.per === 'SEMANA' ? ' sem' : ''}${PN.wdDe(iso) === 0 ? ' dom' : ''}" aria-pressed="${sel}" aria-label="${dia} de ${PN.MESL[m]}">${dia}</button>`);
      }
      corpo = cab(`${PN.MESL[m][0].toUpperCase() + PN.MESL[m].slice(1)} ${a}`, a * 12 + m > a0 * 12 + m0, a * 12 + m < a1 * 12 + m1) +
        `<div class="cal-sem">${['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map(x => `<span>${x}</span>`).join('')}</div><div class="cal-dias">${cel.join('')}</div>`;
    }
    const ddmmaaL = iso => S.per === 'MES' ? iso.slice(5, 7) + '/' + iso.slice(2, 4) : ddmmaa(iso);
    return `<div class="cal" role="dialog" aria-label="Escolher ${PN.unid(S.per)}">${corpo}<div class="cal-nota">${S.per === 'SEMANA' ? 'Toque num dia para abrir a semana dele. ' : ''}Só ${S.per === 'MES' ? 'os meses' : S.per === 'SEMANA' ? 'as semanas' : 'os dias'} com dados (de ${ddmmaaL(ini)} a ${ddmmaaL(fim)}${S.wd >= 0 && S.per === 'DIA' ? ' · só ' + WDP[S.wd] : ''}).</div></div>`;
  }

  // ---- card principal ----
  function tituloNs(pg, cur) {
    const C = corteSeg(pg);
    if (pg === 'COE') return `NS ${C} min · sobre recebidas`;
    if (pg === 'MAN') return `NS ${C} min${manRegra2() ? '' : ' · humano'}`;
    return `NS ${C} min${cur.temMan ? ' · com manobra' : ''}`;
  }
  const tagTelP = (pg, cur) => pg !== 'TOTAL' ? '' : cur.soCo ? ' <span class="tag">só CO</span>' : cur.pre > 0 && cur.row.desde ? ` <span class="tag">TEL desde ${ddmm(cur.row.desde)}</span>` : '';
  function numerosDe(pg, cur, prev) {                                           // faixa 4: três números lado a lado
    const C = corteSeg(pg), v = cur.val, w = prev && prev.val;
    if (pg === 'MAN') {
      if (manRegra2()) return [['Manobras', v.v, w && w.v, varVol], [`Em ${C} min`, v.a, w && w.a, varQtd], [`Acima de ${C} min`, v.v - v.a, w && w.v - w.a, varVol]];
      return [['Solicitações', v.v, w && w.v, varVol], ['Atendidas', v.t, w && w.t, varQtd], [`Em ${C} min`, v.a, w && w.a, varQtd]];
    }
    return [['Recebidas', v.v, w && w.v, varVol], [cur.temMan ? 'Atend. + manobras' : 'Atendidas', v.t, w && w.t, varQtd], [`Em ${C} min`, v.a, w && w.a, varQtd]];
  }
  function cardNS() {
    const pg = pagina(), cur = SER[S.sel], prev = SER[S.sel - 1], ult = S.sel === SER.length - 1;
    const C = corteSeg(pg), M = cur.meta, ns = cur.ns;
    const lo = PN.baixoNs([ns], M), mk = (M - lo) / (1 - lo) * 100, fill = (Math.max(lo, Math.min(1, ns)) - lo) / (1 - lo) * 100, dist = PN.difPP(ns, M) / 100;   // piso 60%, ou mais baixo se o NS estiver perto dele
    const completos = cur.completo && prev && prev.completo;
    const kv = numerosDe(pg, cur, prev);
    const temParcial = SER.slice(jan.ini, jan.ini + jan.k).some(p => !p.completo);
    const legParc = `<span><i class="hch"></i>${S.per === 'MES' ? 'mês' : 'semana'} em aberto (parcial)</span>`;
    const cores = pg === 'TOTAL' ? '<span><i style="background:#642A90"></i>CO</span><span><i style="background:#b48fd3"></i>TEL</span>'
      : pg === 'MAN' ? (frentesPeriodo(cur.row) && manRegra2() ? '<span><i style="background:#642A90"></i>Humano</span><span><i style="background:#FF9901"></i>Robô</span>' : '<span><i style="background:#642A90"></i>Manobras</span>')
      : `<span><i style="background:${pg === 'CO' ? '#642A90' : '#b48fd3'}"></i>${pg === 'CO' ? 'CO' : pg === 'TEL' ? 'TEL' : 'Recebidas'}</span>`;
    const legLinha = `<span><svg width="22" height="10" style="vertical-align:-1px;margin-right:4px" aria-hidden="true"><path d="M1,7 C6,7 7,3 11,3 S16,7 21,6" fill="none" stroke="#FF9901" stroke-width="2.4" stroke-linecap="round"/><circle cx="11" cy="5" r="3.2" fill="#fff" stroke="#FF9901" stroke-width="2"/></svg>NS ${C} min (eixo à direita)</span>`;
    const dc = diasComDados();
    const wdMenu = S.per !== 'DIA' ? '' : `<div class="wdbox"><button class="chip${S.wd >= 0 ? ' on' : ''}" data-act="menu" aria-haspopup="menu" aria-expanded="${S.menu}">${S.wd < 0 ? 'Todos os dias' : 'Só ' + WDP[S.wd]} ${IC.dd}</button>
      ${S.menu ? `<div class="menu" role="menu"><button role="menuitem" data-wd="-1" class="${S.wd < 0 ? 'on' : ''}">Todos os dias ${S.wd < 0 ? IC.ck : ''}</button><hr>${[1, 2, 3, 4, 5, 6, 0].map(w => `<button role="menuitem" data-wd="${w}" class="${S.wd === w ? 'on' : ''}" ${dc.has(w) ? '' : 'disabled'}>Só ${WDP[w]} ${S.wd === w ? IC.ck : ''}</button>`).join('')}</div>` : ''}</div>`;
    const vol = pg === 'MAN' ? (manRegra2() ? 'Manobras' : 'Solicitações') : 'Recebidas';
    return `<section class="card" id="cardNs">
     <div class="ch"><div class="nav"><button class="a" data-act="prev" ${S.sel === 0 ? 'disabled' : ''} aria-label="${PN.unid(S.per)} anterior">${IC.l}</button><button class="d" data-act="cal" aria-haspopup="dialog" aria-expanded="${!!S.cal}" aria-label="Escolher ${PN.unid(S.per)} no calendário">${rotulo(cur, S.per)} ${IC.dd}<small>${subRotulo(cur, S.per, ult)}</small></button><button class="a" data-act="next" ${ult ? 'disabled' : ''} aria-label="próximo ${PN.unid(S.per)}">${IC.r}</button></div>${wdMenu}${calendario()}</div>
     <div class="lbl">${tituloNs(pg, cur)}${tagTelP(pg, cur)}</div>
     <div class="hero"><div class="big num">${pct(ns)}</div><div style="padding-bottom:5px"><span class="pill ${sta(ns, M)}">${staTxt(ns, M)}</span></div></div>
     <div class="vs">${prev ? `${varPP(ns, prev.ns)} vs ${vsRotulo(prev, S.per)} · ` : ''}<b class="${dist >= 0 ? 'up' : 'dn'}">${PN.ppTxt(dist * 100)} ${dist >= 0 ? 'acima' : 'abaixo'} da meta</b></div>
     <div style="margin-top:10px"><div class="mtrack"><div class="mfill" style="width:${fill}%;background:${COR[sta(ns, M)]}"></div><div class="mmark" style="left:${mk}%"></div></div>
     <div class="mleg"><span style="left:0">${pct0(lo)}</span><span style="left:${mk}%;transform:translateX(-50%)">meta ${pct0(M)}</span><span style="right:0">100%</span></div></div>
     <div class="divi"><div class="lbl"><span>${vol} ${PN.porUnid(S.per, S.wd)}</span></div>${PN.chartVol(ctxG())}
       <div class="leg">${cores}${legLinha}${temParcial ? legParc : ''}</div></div>
     <div class="divi"><div class="lbl"><span>NS ${C} min ${PN.porUnid(S.per, S.wd)}</span></div>${PN.chartNS(ctxG())}
       <div class="leg"><span><i style="background:#99CC33"></i>Meta atingida</span><span><i style="background:#FF9901"></i>Em atenção</span><span><i style="background:#EC357D"></i>Crítico</span><span>- - meta ${pct0(M)}</span>${temParcial ? legParc : ''}</div>
       <div class="hint">Toque numa coluna ou numa linha da tabela, ou use ‹ ›, para trocar ${S.per === 'MES' ? 'o mês' : S.per === 'SEMANA' ? 'a semana' : 'o dia'}. A página inteira acompanha.</div></div>
     <div class="divi"><div class="stats">${kv.map(([kk, a, b, fv]) => `<div class="st"><div class="k">${kk}</div><div class="v num">${fmt(a)}</div><div class="x">${prev ? fv(a, b, completos) : '<span class="neu">—</span>'}</div></div>`).join('')}</div></div>
    </section>`;
  }

  // ---- Problemas sistêmicos: o mesmo card (sistemas.js), com as mesmas colunas dos gráficos ----
  const sisItens = () => { const out = []; for (let j = 0; j < jan.k; j++) { const p = SER[jan.ini + j]; out.push({ inicio: p.ini, tipo: S.per, diasPeriodo: p.esperado, completo: p.completo, ordem: String(jan.ini + j) }); } return out; };
  function cardSistemas() {
    if (!SIS || (!sisDados && !sisAviso)) return '';
    return SIS.card(sisDados, sisItens(), { modo: S.per, sel: String(S.sel), filtro: S.per === 'DIA' && S.wd >= 0 ? WDP[S.wd] : null, erros: sisDados ? sisDados.erros : [], avisos: sisDados ? sisDados.avisos : [], aviso: sisAviso });
  }

  // ---- Composição ----
  const tituloComp = p => `<div class="ch"><h2>Composição · ${rotuloCurto(p, S.per)}</h2></div>`;
  // NS com manobra (B2C Todos e CO): geral (o do card), sem manobra e só da manobra, com variação contra o período anterior que também tem a manobra
  function secManobraNs(p, q) {
    if (!MNS) return '';
    const r = p.row, C = corteSeg(pagina());
    if (!r.man) return r.manSem ? `<div class="sec"><div class="lbl"><span>NS com manobra</span></div><div class="note" style="margin-top:6px">A manobra deste período ainda não chegou completa: o NS acima é o de antes (voz e chat, sem manobra).</div></div>` : '';
    const pm = q && q.row.man ? q : null;
    const g = MNS.nsGeral(r), sm = MNS.nsSem(r), mn = MNS.nsManobra(r), m = r.man;
    const d = (x, y) => y == null ? '<span class="neu">—</span>' : varPP(x, y);
    const bx = (tt, v, dv, rod) => `<div class="mb"><div class="k">${tt}</div><div class="v num">${pct(v)}</div><div class="x">${dv}</div>${rod}</div>`;
    return `<div class="sec"><div class="lbl"><span>NS com manobra</span><span>${pm ? 'vs ' + vsRotulo(pm, S.per) : ''}</span></div>
      <div class="mtri">${bx('Geral', g, d(g, pm && MNS.nsGeral(pm.row)), `<span class="pill ${sta(g, p.meta)}">${staTxt(g, p.meta)}</span>`)}${bx('Sem manobra', sm, d(sm, pm && MNS.nsSem(pm.row)), '<small>voz e chat</small>')}${bx('Manobra', mn, d(mn, pm && MNS.nsManobra(pm.row)), '<small>humano + robô</small>')}</div>
      <div class="hint">Geral = (voz/chat no corte + manobras até ${C} min) ÷ (atendidas + manobras): ${fmt(m.qtd)} manobras (humano ${fmt(m.hum)} · robô ${fmt(m.rob)}), ${fmt(m.ate5)} até ${C} min.</div></div>`;
  }
  function linhaC(cor, nome, sub, q, ns, alvo, m, vq, vns) {
    const tag = alvo ? `button data-fr="${alvo}"` : 'div';
    const nsx = ns != null ? `<span class="nsx"><span class="pill ${sta(ns, m)} num">${pct(ns)}</span>${vns ? `<small>${vns}</small>` : ''}</span>` : '<span></span>';
    return `<${tag} class="rowc"><span class="dot" style="background:${cor}"></span><span class="n">${nome}${sub ? `<small>${sub}</small>` : ''}</span><span class="q num">${q}${vq ? `<small>${vq}</small>` : ''}</span>${nsx}</${alvo ? 'button' : 'div'}>`;
  }
  // abertura por canal (canais.js): só aparece se a soma bater com o volume (can.confere / can.confereTel)
  function secCanais(pg, p, q, ok, nosDias) {
    if (!CAN || !canaisInfo) return '';
    const cr = pg === 'TOTAL' ? p.row : linhaB2c(p.row), crQ = q ? (pg === 'TOTAL' ? q.row : linhaB2c(q.row)) : null;
    const can = cr ? CAN.doPeriodo(canaisInfo, cr) : null, canQ = crQ ? CAN.doPeriodo(canaisInfo, crQ) : null;
    if (!can || !can.confere) return '';
    let itens, anterior = null;
    if (pg === 'CO') { itens = [['Voz', can.voz], ['Vivo +', can.vivo], ['Chat', can.chat]]; if (canQ && canQ.confere) anterior = [canQ.voz, canQ.vivo, canQ.chat]; }
    else if (pg === 'TEL') { if (!can.confereTel) return ''; itens = [['Voz', can.tvoz]]; if (can.tvivo > 0) itens.push(['Vivo +', can.tvivo]); if (canQ && canQ.confereTel) anterior = [canQ.tvoz, canQ.tvivo]; }
    else { if (!can.confereTel) return ''; itens = [['Voz', can.b2c.voz], ['Vivo +', can.b2c.vivo], ['Chat', can.b2c.chat]]; if (canQ && canQ.confereTel) anterior = [canQ.b2c.voz, canQ.b2c.vivo, canQ.b2c.chat]; }
    const tot = itens.reduce((s, x) => s + x[1], 0) || 1, cores = ['#642A90', '#b48fd3', '#d5bfe7'];
    const okC = ok && !!anterior && (pg === 'TOTAL' ? !nosDias : true);
    return `<div class="sec"><div class="lbl"><span>Por canal${nosDias || ''}</span><span>recebidas</span></div>
      <div class="stack">${itens.map((x, j) => `<span style="width:${x[1] / tot * 100}%;background:${cores[j]}"></span>`).join('')}</div>
      ${itens.map((x, j) => linhaC(cores[j], x[0], '', fmt(x[1]), null, null, null, anterior && okC ? vMiniVol(x[1], anterior[j], true) : '', '')).join('')}</div>`;
  }
  function cardComposicao() {
    const pg = pagina(), p = SER[S.sel], q = SER[S.sel - 1], r = p.row, C = corteSeg(pg);
    const ok = !!q && p.completo && q.completo;                               // variação de volume só entre períodos completos
    const tit = tituloComp(p);
    if (pg === 'TOTAL') {
      const nota = temConsolidado() ? `Período antes da TEL (indicadores dela desde ${r.desde ? ddmm(r.desde) : '16/11'}): o B2C aqui é só o CO, sem divisão por frente, canal e acionamentos.` : 'Este arquivo não tem a TEL: o B2C aqui é só o CO, sem divisão por frente, canal e acionamentos.';
      if (p.soCo) return `<section class="card" id="cardComp">${tit}${secManobraNs(p, q)}<div class="sec"><div class="note">${nota}</div></div></section>`;
      const co = r.co, te = r.tel, tot = co.volume + te.volume, nosDias = p.pre > 0 ? ` · nos dias com TEL (desde ${ddmm(r.desde)})` : '';
      const okT = !!q && !q.soCo && p.pre === 0 && q.pre === 0, cq = okT ? q.row.co : null, tq = okT ? q.row.tel : null;
      const mesmaRegra = okT && p.temMan === q.temMan;
      const man = FRT && frentesInfo && DISP_MAN() ? FRT.doPeriodo(frentesInfo, r) : null, manQ = okT && FRT && frentesInfo ? FRT.doPeriodo(frentesInfo, q.row) : null;
      const ac = FRT ? FRT.acionamentos(r, man) : null, acQ = FRT && manQ ? FRT.acionamentos(q.row, manQ) : null;
      const acion = !DISP_MAN() ? '' : ac
        ? `<div class="sec"><button class="foot" data-tab="MAN"><span>Acionamentos${nosDias ? '<small> (dias com TEL)</small>' : ''}<br><small>${fmt(tot)} recebidas + ${fmt(ac.man)} manobras finalizadas${okT && acQ ? ' · ' + vMiniVol(ac.total, acQ.total, ok) : ''}</small></span><b class="num" style="font-size:20px">${fmt(ac.total)}</b></button></div>`
        : `<div class="sec"><div class="note">Acionamentos: sem os dados da Manobra para todos os dias deste período, não dá para somar.</div></div>`;
      return `<section class="card" id="cardComp">${tit}${secManobraNs(p, q)}
       <div class="sec"><div class="lbl"><span>Por frente${nosDias}</span><span>recebidas · NS</span></div>
        <div class="stack"><span style="width:${co.volume / tot * 100}%;background:#642A90"></span><span style="width:${te.volume / tot * 100}%;background:#b48fd3"></span></div>
        ${linhaC('#642A90', 'CO', pct(co.volume / tot) + ' do B2C · toque para abrir', fmt(co.volume), co.ate / co.total, 'CO', r.meta, okT ? vMiniVol(co.volume, cq.volume, ok) : '', mesmaRegra ? vMiniPP(co.ate / co.total, cq.ate / cq.total) : '')}
        ${linhaC('#b48fd3', 'TEL', pct(te.volume / tot) + ' do B2C · toque para abrir', fmt(te.volume), te.ate / te.total, 'TEL', r.meta, okT ? vMiniVol(te.volume, tq.volume, ok) : '', okT ? vMiniPP(te.ate / te.total, tq.ate / tq.total) : '')}</div>
       ${secCanais('TOTAL', p, q, ok, nosDias)}
       ${acion}
      </section>`;
    }
    if (pg === 'CO' || pg === 'TEL') {
      const cr = linhaB2c(r), crQ = q ? linhaB2c(q.row) : null;
      const canais = secCanais(pg, p, q, ok, '');
      let part = '';
      if (cr && !cr.soCo && dispo().TEL) {
        const me = pg === 'CO' ? cr.co.volume : cr.tel.volume, tot = cr.co.volume + cr.tel.volume, parcTel = cr.pre > 0;
        const okT = !!crQ && cr.pre === 0 && !crQ.soCo && crQ.pre === 0;
        const shQ = okT ? (pg === 'CO' ? crQ.co.volume : crQ.tel.volume) / (crQ.co.volume + crQ.tel.volume) : null;
        part = `<button class="foot" data-fr="TOTAL" style="margin-top:12px"><span>Participação no B2C${parcTel ? '<small> (dias com TEL)</small>' : ''}<br><small>${fmt(me)} de ${fmt(tot)} recebidas · toque para ver o total${shQ != null ? ' · ' + vMiniPP(me / tot, shQ) : ''}</small></span><b class="num" style="font-size:20px">${pct(me / tot)}</b></button>`;
      }
      const corpo = (pg === 'CO' ? secManobraNs(p, q) : '') + canais + part;
      return corpo ? `<section class="card" id="cardComp">${tit}${corpo}</section>` : '';
    }
    if (pg === 'MAN') {
      const s = frentesPeriodo(r);
      if (!s) return '';                                                      // sem o campo "manobra" (ou que não confere): sem Composição, como o COE
      const sq = q ? frentesPeriodo(q.row) : null, r2 = s.regra === 2;
      const h = s.h, rb = s.r, T = s.t, hq = sq && sq.h, rq = sq && sq.r, Tq = sq && sq.t;
      const c = (x, xq) => `<td class="num">${fmt(x)}${xq != null ? `<small class="vv">${vMiniVol(x, xq, ok)}</small>` : ''}</td>`;
      const nsF = f => FRT.ns(f);
      const nc = (f, fq) => nsF(f) == null ? '<td>—</td>' : `<td><span class="pill ${sta(nsF(f), p.meta)} num">${pct(nsF(f))}</span>${fq && nsF(fq) != null ? `<small class="vv">${vMiniPP(nsF(f), nsF(fq))}</small>` : ''}</td>`;
      const linhasT = r2
        ? `<tr><td>Manobras</td>${c(h.vol, hq && hq.vol)}${c(rb.vol, rq && rq.vol)}${c(T.vol, Tq && Tq.vol)}</tr><tr><td>Em ${C} min</td>${c(h.cor)}${c(rb.cor)}${c(T.cor)}</tr><tr><td>NS</td>${nc(h, hq)}${nc(rb, rq)}${nc(T, Tq)}</tr>`
        : `<tr><td>Solicitações</td>${c(h.vol, hq && hq.vol)}${c(rb.vol, rq && rq.vol)}${c(T.vol, Tq && Tq.vol)}</tr><tr><td>Atendidas</td>${c(h.at)}${c(rb.at)}${c(T.at)}</tr><tr><td>Em ${C} min</td>${c(h.cor)}${c(rb.cor)}${c(T.cor)}</tr><tr><td>NS</td>${nc(h, hq)}${nc(rb, rq)}${nc(T, Tq)}</tr>`;
      const ph = FRT.parte(h, T), pr = FRT.parte(rb, T);
      return `<section class="card" id="cardComp">${tit}
        <div class="lbl" style="display:flex;justify-content:space-between"><span>Manobra · humano × robô</span><span>${r2 ? 'manobras' : 'solicitações'}</span></div>
        ${ph == null ? '' : `<div class="stack"><span style="width:${ph * 100}%;background:#642A90"></span><span style="width:${pr * 100}%;background:#FF9901"></span></div>
        <div class="leg" style="justify-content:space-between;font-size:13px;margin:-4px 0 4px"><span><i style="background:#642A90"></i><b>Humano</b> ${pct(ph)}</span><span><i style="background:#FF9901"></i><b>Robô</b> ${pct(pr)}</span></div>`}
        <table class="mt" style="margin-top:10px"><thead><tr><th></th><th>Humano</th><th>Robô</th><th>Total</th></tr></thead><tbody>${linhasT}</tbody></table>
        ${q ? `<div class="hint">Embaixo de cada número: variação contra ${vsRotulo(q, S.per)}.</div>` : ''}
        ${serieHumanoRobo(C)}
        <div class="note">${r2 ? `Regra do BI: manobras finalizadas (humano + robô), pelo dia da finalização. NS = manobras com espera até ${C} min ÷ manobras; o NS da aba é o do <b>total</b>.` : `NS = atendidas em até ${C} min ÷ atendidas. O NS oficial é o do <b>humano</b>; o robô é a automação e não entra nesse NS; o total soma os dois.`}</div></section>`;
    }
    return '';                                                                // COE: sem composição
  }
  const DISP_MAN = () => dispo().MAN;
  // NS de humano e robô como série (aba Manobra): as mesmas colunas dos gráficos, uma linha por período, a selecionada em destaque
  function serieHumanoRobo(C) {
    const linhas = [];
    for (let i = jan.ini + jan.k - 1; i >= jan.ini; i--) {
      const p = SER[i], s = frentesPeriodo(p.row), ast = p.completo ? '' : '*';
      const rot = S.per === 'DIA' ? `${PN.dd(p.ini)}/${PN.MES[PN.mm(p.ini)]} <small>${WD[p.wd]}</small>` : S.per === 'SEMANA' ? `${ddmm(p.ini)}${ast}` : rotuloCurto(p, S.per) + ast;
      const nc = f => { const n = s ? FRT.ns(f) : null; return n == null ? '<td>—</td>' : `<td><span class="pill ${sta(n, p.meta)} num">${pct(n)}</span></td>`; };
      linhas.push(`<tr data-i="${i}" class="${i === S.sel ? 'sel' : ''}"><td>${rot}</td>${nc(s && s.h)}${nc(s && s.r)}${nc(s && s.t)}</tr>`);
    }
    return `<div class="sec"><div class="lbl"><span>NS humano × robô ${PN.porUnid(S.per, S.wd)}</span><span>NS ${C} min</span></div>
      <table class="mt ser"><thead><tr><th>${PN.NOME_PER[S.per]}</th><th>Humano</th><th>Robô</th><th>Total</th></tr></thead><tbody>${linhas.join('')}</tbody></table>
      <div class="hint">Mostra quedas de um dos lados que o total esconde. Toque numa linha para abrir o período.</div></div>`;
  }

  // ---- tabela ----
  function cardTabela() {
    const pg = pagina(), idx = [];
    if (S.todos) for (let i = SER.length - 1; i >= 0; i--) idx.push(i); else for (let i = jan.ini + jan.k - 1; i >= jan.ini; i--) idx.push(i);
    const nome = S.per === 'DIA' ? 'Dias' : S.per === 'SEMANA' ? 'Semanas' : 'Meses';
    const lin = idx.map(i => {
      const p = SER[i], q = SER[i - 1], ast = p.completo ? '' : '*';
      const a = S.per === 'DIA' ? `${PN.dd(p.ini)}/${PN.MES[PN.mm(p.ini)]} <small>${WD[p.wd]}</small>` : S.per === 'SEMANA' ? `${ddmm(p.ini)}${ast}<small class="ate2">a ${ddmm(p.fim)}</small>` : rotuloCurto(p, S.per) + ast;
      const dz = S.per === 'DIA' ? '' : `<td class="num dz${p.completo ? '' : ' parc'}">${p.n}/${p.esperado}</td>`;
      return `<tr data-i="${i}" class="${i === S.sel ? 'sel' : ''}"><td>${a}</td>${dz}<td class="num">${fmt(p.val.v)}</td><td class="num vr">${q ? varVolC(p.val.v, q.val.v, p.completo && q.completo) : '—'}</td><td><span class="pill ${sta(p.ns, p.meta)} num">${pct(p.ns)}</span></td><td class="num vr">${q ? varPP(p.ns, q.ns).replace(' p.p.', '') : '—'}</td></tr>`;
    }).join('');
    return `<section class="card" id="cardTab"><div class="ch"><h2>${nome}${S.wd >= 0 && S.per === 'DIA' ? ' · só ' + WDP[S.wd] : ''}</h2><button class="chip" data-act="todos">${S.todos ? 'Ver menos' : `Ver todos (${SER.length})`} ${S.todos ? '' : IC.r}</button></div>
     <table><thead><tr><th>${nome.slice(0, -1).replace('Mese', 'Mês')}</th>${S.per === 'DIA' ? '' : '<th>Dias</th>'}<th>${pg === 'MAN' ? 'Manob.' : 'Receb.'}</th><th>Var.</th><th>NS</th><th>Var. NS</th></tr></thead><tbody>${lin}</tbody></table>
     <div class="hint">Var. = variação ${pg === 'MAN' ? 'das manobras' : 'das recebidas'} (%) · Var. NS = em pontos percentuais; sempre contra ${S.per === 'DIA' ? (S.wd >= 0 ? 'o mesmo dia da semana anterior' : 'o dia anterior') : S.per === 'SEMANA' ? 'a semana anterior' : 'o mês anterior'}.${S.per === 'DIA' ? '' : ` Dias = dias com dados de ${S.per === 'MES' ? 'cada mês' : 'cada semana'} ${S.per === 'MES' ? '(15/30 = só 15 dias do mês)' : '(1/7 = só 1 dia da semana)'}.`}${SER.some(p => !p.completo) ? ' * período parcial.' : ''}</div></section>`;
  }

  // ---- desenho da tela ----
  function renderPainel(anima) {
    const avisoMapi = MODO_MAPI && mapiInfo ? `<div class="banner info small">Visão do MAPI · ${esc(mapiInfo.origem || '')}</div>` : '';
    const pubErr = avisoMapi + (pubStatus && pubStatus.estado === 'invalido' ? '<div class="banner bad small">Os dados publicados têm erros e foram ignorados — mostrando os últimos dados válidos.</div>' : '');
    document.body.classList.add('pnv');
    if (!PN) { main.innerHTML = '<div class="card"><div class="banner bad">painel.js não carregou na versão certa. Recarregue o app.</div></div>'; return; }
    normalizaAba();
    SER = serieDe(pagina(), S.per, S.wd);
    if (!SER.length && S.wd >= 0) { S.wd = -1; SER = serieDe(pagina(), S.per, -1); }           // dia da semana sem dados: volta aos dias corridos
    if (!SER.length) {
      const outro = ['DIA', 'SEMANA', 'MES'].find(t => serieDe(pagina(), t, -1).length);
      if (outro && outro !== S.per) { S.per = outro; reinicia(); SER = serieDe(pagina(), S.per, -1); }
    }
    if (!SER.length) { main.innerHTML = `${pubErr}<div class="card empty"><p>Nenhum dado para esta visão.</p><button class="btn" id="bGo">Importar o TXT</button></div>`; if ($('#bGo')) $('#bGo').onclick = () => go('dados'); atualizaCabecalho(); return; }
    if (S.alvo) { S.sel = PN.indiceDaData(SER, S.alvo); S.fim = null; S.alvo = null; }          // veio de outra aba/frente: a mesma data (ou o período que a contém)
    jan = PN.janela(SER.length, S.sel, S.fim); S.sel = jan.sel; S.fim = jan.fim;
    const s0 = snaps[0];
    main.classList.toggle('anima', !!anima);
    main.innerHTML = pubErr + faixaBases() + seletorFrente() + cardNS() + cardSistemas() + cardComposicao() + cardTabela() +
      `<div class="footer">Nível de Serviço v${APP_VERSION} · Dados até ${ddmmaa(s0.dataRef)} · publicado ${fmtDT(s0.publicadoEm || s0.id)}</div>`;
    atualizaCabecalho();
    if (SIS) SIS.ligar(main, { dados: sisDados, items: sisItens(), rerender: redesenharPainel, toggleSel: o => { S.sel = +o; S.menu = false; redesenhar(false); } });
  }
  function redesenhar(anima) { const y = window.scrollY; renderPainel(anima); window.scrollTo(0, y); }
  function guardaSegmento() { if (!MODO_MAPI) try { localStorage.setItem('ns-segmento-hml', segGuardado(pagina())); } catch (e) {} }
  const dataAtual = () => SER[S.sel] && SER[S.sel].ini;
  function trocaPagina(tab, fr) {
    S.alvo = dataAtual(); S.tab = tab; if (fr) S.fr = fr; S.menu = false; S.cal = null; S.todos = false;
    if (SIS) SIS.fecharFolha();
    guardaSegmento(); renderPainel(true); window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  const mudaSel = d => { const n = S.sel + d; if (n < 0 || n >= SER.length) return; S.sel = n; S.menu = false; S.cal = null; redesenhar(false); };

  // ---- eventos ----
  document.addEventListener('click', e => {
    if (!document.body.classList.contains('pnv') || view !== 'painel' && !MODO_MAPI) return;
    if (e.target.closest('.sheet-bg')) return;
    const b = e.target.closest('[data-tab],[data-fr],[data-per],[data-wd],[data-act],[data-i],[data-cal],[data-calnav]');
    if (!b) { if (e.target.closest('.cal')) return; if (S.menu || S.cal) { S.menu = false; S.cal = null; redesenhar(false); } return; }
    const d = b.dataset;
    if (b.disabled) return;
    if (d.tab) { if (S.tab !== d.tab) trocaPagina(d.tab, d.tab === 'B2C' ? S.fr : 'TOTAL'); return; }
    if (d.fr) { if (S.tab !== 'B2C' || S.fr !== d.fr) trocaPagina('B2C', d.fr); return; }
    if (d.per) { if (S.per !== d.per) { S.per = d.per; S.wd = -1; S.menu = false; S.cal = null; reinicia(); if (SIS) SIS.fecharFolha(); renderPainel(true); } return; }
    if (d.wd != null) { const w = +d.wd; S.menu = false; S.cal = null; if (w !== S.wd) { S.wd = w; reinicia(); renderPainel(true); } else redesenhar(false); return; }
    if (d.cal != null) { S.sel = +d.cal; S.cal = null; S.menu = false; redesenhar(false); return; }
    if (d.calnav) { const n = +d.calnav; if (S.per === 'MES') S.cal.a += n; else { const t = S.cal.a * 12 + S.cal.m + n; S.cal.a = Math.floor(t / 12); S.cal.m = t % 12; } redesenhar(false); return; }
    if (d.i != null) { S.sel = +d.i; S.menu = false; S.cal = null; redesenhar(false); return; }
    if (d.act === 'cal') { S.cal = S.cal ? null : abrirCal(); S.menu = false; redesenhar(false); return; }
    if (d.act === 'menu') { S.menu = !S.menu; S.cal = null; redesenhar(false); return; }
    if (d.act === 'prev') { mudaSel(-1); return; }
    if (d.act === 'next') { mudaSel(1); return; }
    if (d.act === 'limpar') { if (!naMaisRecente() || S.wd >= 0) { S.wd = -1; S.menu = false; S.cal = null; reinicia(); renderPainel(true); window.scrollTo({ top: 0, behavior: 'smooth' }); toast('Voltou para a data mais recente.'); } return; }
    if (d.act === 'bases') { S.basesAberto = !S.basesAberto; redesenhar(false); return; }
    if (d.act === 'todos') { S.todos = !S.todos; redesenhar(false); return; }
  });
  document.addEventListener('keydown', e => {
    if (!document.body.classList.contains('pnv') || document.querySelector('.sheet-bg')) return;
    if (e.key === 'Escape' && (S.menu || S.cal)) { S.menu = false; S.cal = null; redesenhar(false); return; }
    if (e.target.closest('input,textarea')) return;
    if (e.key === 'ArrowLeft') mudaSel(-1);
    if (e.key === 'ArrowRight') mudaSel(1);
  });
  // arrastar para o lado (≥ 60 px, bem mais horizontal que vertical) sobre os cards troca o PERÍODO selecionado; no card de Problemas sistêmicos não vale (ele rola de lado)
  let toque = null;
  document.addEventListener('touchstart', e => {
    toque = document.body.classList.contains('pnv') && e.touches.length === 1 && e.target.closest('#main .card') && !e.target.closest('#cardSis') && !document.querySelector('.sheet-bg') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!toque) return;
    const dx = e.changedTouches[0].clientX - toque.x, dy = e.changedTouches[0].clientY - toque.y; toque = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    mudaSel(dx > 0 ? -1 : 1);
  }, { passive: true });

  // ---------------- Compartilhar (WhatsApp, Teams e imagem): "o que está na tela" ou "resumo completo" ----------------
  const APP_URL = PN ? PN.APP_URL : 'https://wro1984.github.io/CO_Painel/';
  // contexto de mensagem: o que está na tela (modo 'tela') ou Dia sem filtro na data mais recente + Dia/Semana/Mês juntos (modo 'resumo')
  function ctxCompartilhar(modo) {
    const pg = pagina(), C = corteSeg(pg), vol = pg === 'MAN' ? 'Manobras' : 'Chamadas recebidas';
    if (modo === 'resumo') {
      const dias = serieDe(pg, 'DIA', -1), ult = dias[dias.length - 1];
      return { pg, C, vol, per: 'DIA', wd: -1, P: dias, sel: dias.length - 1, ult, nomePg: NOME_PG(pg), tag: pg === 'TOTAL' && ult && ult.soCo ? ' · só CO' : '', temMan: !!(ult && ult.temMan) };
    }
    const cur = SER[S.sel];
    return { pg, C, vol, per: S.per, wd: S.wd, P: SER, sel: S.sel, ult: cur, nomePg: NOME_PG(pg), tag: pg === 'TOTAL' && cur.soCo ? ' · só CO' : '', temMan: !!cur.temMan };
  }
  function conteudoCompartilhar(modo) {
    const x = ctxCompartilhar(modo), j = PN.janela(x.P.length, x.sel, modo === 'resumo' ? x.sel : S.fim);
    if (modo === 'resumo') {
      return PN.resumoMsg({ C: x.C, vol: x.vol, nomePg: x.nomePg, tagTitulo: x.tag, temMan: x.temMan, blocos: ['DIA', 'SEMANA', 'MES'].map(per => ({ per, P: serieDe(x.pg, per, -1) })) });
    }
    return PN.conteudoMsg({ P: x.P, ini: j.ini, k: j.k, sel: x.sel, per: x.per, wd: x.wd, C: x.C, vol: x.vol, nomePg: x.nomePg, tagTitulo: x.tag, temManSel: x.temMan,
      lvR: x.pg === 'MAN' ? 'Manobras' : 'Recebidas', lvT: x.pg === 'MAN' ? '' : x.ult.temMan ? 'Atendidas + manobras' : 'Atendidas' });
  }
  const msgWhats = modo => modo === 'resumo' ? PN.textoResumo(conteudoCompartilhar('resumo')) : PN.textoWhats(conteudoCompartilhar('tela'));
  const msgTeams = modo => modo === 'resumo' ? PN.htmlResumo(conteudoCompartilhar('resumo')) : PN.htmlTeams(conteudoCompartilhar('tela'));
  const msgSimples = modo => PN.simples(msgWhats(modo));
  // quem compartilha: foto e nome do avatar do HUB (localStorage co-perfil, só neste aparelho). Só vale se a matrícula for a de quem está logado aqui.
  function perfilDoHub() {
    try {
      const p = JSON.parse(localStorage.getItem('co-perfil') || 'null'), mat = cred && cred.matricula ? K.normMatricula(cred.matricula) : '';
      return p && mat && K.normMatricula(p.mat) === mat ? PN.perfilOk(p) : null;
    } catch (e) { return null; }
  }
  function imagemCompartilhar(modo, incluirPerfil = true) {
    const x = ctxCompartilhar(modo), pg = x.pg, j = PN.janela(x.P.length, x.sel, modo === 'resumo' ? x.sel : S.fim), cur = x.P[x.sel], prev = x.P[x.sel - 1];
    const c = { P: x.P, ini: j.ini, k: j.k, sel: x.sel, per: x.per, wd: x.wd, M: cur.meta, C: x.C, pil: pilha };
    const kv = numerosDe(pg, cur, prev).map(([k, v]) => [k, fmt(v)]);
    const tituloNsTxt = `NS ${x.C} MIN${pg === 'COE' ? ' · SOBRE RECEBIDAS' : pg === 'MAN' ? (manRegra2() ? '' : ' · HUMANO') : cur.temMan ? ' · COM MANOBRA' : ''}${pg === 'TOTAL' ? (cur.soCo ? ' · SÓ CO' : cur.pre > 0 && cur.row.desde ? ` · TEL DESDE ${ddmm(cur.row.desde)}` : '') : ''}`;
    return PN.svgImagem({ c, cur, prev, nomePg: x.nomePg, filtroTxt: x.per === 'DIA' && x.wd >= 0 ? ` · só ${WDP[x.wd]}` : '', fimISO: ultimoDoArquivo(), kv, tituloNs: tituloNsTxt,
      legV: pg === 'TOTAL' ? 'CO + TEL' : pg === 'MAN' && frentesPeriodo(cur.row) && manRegra2() ? 'humano + robô' : '', volRot: pg === 'MAN' ? 'MANOBRAS' : 'RECEBIDAS', ultimo: x.sel === x.P.length - 1,
      parcial: x.P.slice(j.ini, j.ini + j.k).some(p => !p.completo), perfil: incluirPerfil ? perfilDoHub() : null });
  }
  async function pngDe({ svg, w, h }) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      await new Promise((ok, erro) => { img.onload = ok; img.onerror = erro; img.src = url; });
      const cv = document.createElement('canvas'); cv.width = w * 2; cv.height = h * 2;
      const cx = cv.getContext('2d'); cx.scale(2, 2); cx.drawImage(img, 0, 0, w, h);
      return await new Promise(r => cv.toBlob(r, 'image/png'));
    } finally { URL.revokeObjectURL(url); }
  }
  // copia com formatação (HTML) + texto simples; cai para execCommand se o navegador não suportar
  async function copiarFormatado(html, plain) {
    try {
      if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
        return true;
      }
    } catch (e) { /* tenta o método antigo */ }
    const div = document.createElement('div'); div.contentEditable = 'true'; div.innerHTML = html;
    div.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'; document.body.appendChild(div);
    const rg = document.createRange(); rg.selectNodeContents(div); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(rg);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    sl.removeAllRanges(); div.remove(); return ok;
  }
  async function copiarTexto(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { return copiarFormatado(escP(t).replace(/\n/g, '<br>'), t); } }
  const nomeArquivo = modo => modo === 'resumo' ? `nivel-de-servico-${segGuardado(pagina()).toLowerCase()}-resumo-${ultimoDoArquivo()}.png` : `nivel-de-servico-${segGuardado(pagina()).toLowerCase()}-${S.per.toLowerCase()}-${SER[S.sel].ini}.png`;
  async function abrirCompartilhar() {
    if ($('#shBg') || !PN || !SER.length) return;
    let modo = 'tela';
    const bg = document.createElement('div'); bg.className = 'sheet-bg'; bg.id = 'shBg';
    bg.innerHTML = `<div class="sheet shr" role="dialog" aria-modal="true" aria-label="Compartilhar"><div class="shtop"><h3>Compartilhar · ${escP(NOME_PG(pagina()))}</h3><button class="shx" id="shFechar">✕ Fechar</button></div>
      <div class="seg shmodo" role="tablist" aria-label="O que compartilhar"><button role="tab" data-m="tela" class="on">O que está na tela</button><button role="tab" data-m="resumo">Resumo completo</button></div>
      <div class="hint" id="shHint" style="margin:0 0 8px"></div>
      ${perfilDoHub() ? `<label class="shperfil"><input type="checkbox" id="shPerfil" checked> Incluir meu nome${perfilDoHub().foto ? ' e foto' : ''} na imagem</label>` : ''}
      <div class="shprev" id="shPrev"></div>
      <div class="shrow"><button class="btn sec" id="shBaixar" disabled>Baixar imagem</button><button class="btn sec" id="shCopImg" disabled>Copiar imagem</button></div>
      <div class="seg shtabs" role="tablist"><button role="tab" data-t="wa" class="on">WhatsApp</button><button role="tab" data-t="teams">Teams</button></div>
      <div id="tabWa"><pre class="shmsg" id="shMsg"></pre><button class="btn" id="shEnviar">Enviar pelo WhatsApp</button><button class="btn sec" id="shCopiar">Copiar texto do WhatsApp</button></div>
      <div id="tabTeams" hidden><div class="shteams" id="shTeams"></div><button class="btn" id="shTeamsCop">Copiar para o Teams</button>
        <div class="hint">Copia com negrito, tabelas e link. No Teams, cole (Ctrl+V) na conversa ou no canal; para a imagem, use <b>Copiar imagem</b>.</div></div></div>`;
    document.body.appendChild(bg);
    const q = sel => bg.querySelector(sel);
    let urlPrev = null, blob = null, geracao = 0;
    const esc2 = e => { if (e.key === 'Escape') fechar(); };
    const fechar = () => { bg.remove(); if (urlPrev) URL.revokeObjectURL(urlPrev); document.removeEventListener('keydown', esc2); };
    document.addEventListener('keydown', esc2);
    bg.addEventListener('click', e => { if (e.target === bg) fechar(); });
    q('#shFechar').onclick = fechar;
    bg.querySelectorAll('.shtabs button').forEach(b => b.onclick = () => {
      bg.querySelectorAll('.shtabs button').forEach(x => x.classList.toggle('on', x === b));
      q('#tabWa').hidden = b.dataset.t !== 'wa'; q('#tabTeams').hidden = b.dataset.t !== 'teams';
    });
    q('#shEnviar').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(msgWhats(modo)), '_blank', 'noopener');
    q('#shCopiar').onclick = async () => toast(await copiarTexto(msgWhats(modo)) ? 'Texto copiado.' : 'Não deu para copiar neste navegador.');
    q('#shTeamsCop').onclick = async () => toast(await copiarFormatado(msgTeams(modo), msgSimples(modo)) ? 'Copiado: cole no Teams.' : 'Não deu para copiar neste navegador.');
    q('#shBaixar').onclick = () => { if (!urlPrev) return; const a = document.createElement('a'); a.href = urlPrev; a.download = nomeArquivo(modo); document.body.appendChild(a); a.click(); a.remove(); };
    q('#shCopImg').onclick = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Imagem copiada.'); } catch (e) { toast('Este navegador não deixa copiar imagem: use Baixar imagem.'); } };
    async function atualiza() {
      const g = ++geracao;
      bg.querySelectorAll('.shmodo button').forEach(x => x.classList.toggle('on', x.dataset.m === modo));
      q('#shHint').innerHTML = modo === 'resumo'
        ? `Resumo completo de <b>${escP(NOME_PG(pagina()))}</b>: Dia, Semana e Mês numa mensagem só; a imagem são os últimos 7 dias. Confira antes de enviar.`
        : `Vai exatamente o que está na tela: <b>${escP(rotulo(SER[S.sel], S.per))}</b> · ${PN.NOME_PER[S.per]}${S.per === 'DIA' && S.wd >= 0 ? ' · só ' + WDP[S.wd] : ''}. Confira antes de enviar.`;
      q('#shMsg').textContent = msgWhats(modo); q('#shTeams').innerHTML = msgTeams(modo);
      q('#shPrev').innerHTML = '<div class="hint" style="padding:40px 0;text-align:center">Gerando a imagem…</div>';
      q('#shBaixar').disabled = true; q('#shCopImg').disabled = true;
      try {
        const b = await pngDe(imagemCompartilhar(modo, !q('#shPerfil') || q('#shPerfil').checked));
        if (!bg.isConnected || g !== geracao) return;
        if (urlPrev) URL.revokeObjectURL(urlPrev);
        blob = b; urlPrev = URL.createObjectURL(blob);
        q('#shPrev').innerHTML = `<img id="shImg" src="${urlPrev}" alt="Imagem do painel para compartilhar">`;
        q('#shBaixar').disabled = false; q('#shCopImg').disabled = false;
      } catch (e) { if (g === geracao) q('#shPrev').innerHTML = '<div class="hint" style="padding:20px 0;text-align:center">Não deu para gerar a imagem neste navegador. A mensagem continua disponível.</div>'; }
    }
    bg.querySelectorAll('.shmodo button').forEach(b => b.onclick = () => { if (modo !== b.dataset.m) { modo = b.dataset.m; atualiza(); } });
    if (q('#shPerfil')) q('#shPerfil').onchange = atualiza;
    await atualiza();
  }

  // ---------------- Histórico ----------------
  function renderHist() {
    main.innerHTML = `
      <div class="card"><h2>Arquivos recebidos (${snaps.length})</h2>
        ${snaps.length ? `<div class="list">${snaps.map(s => `<div class="it" data-id="${s.id}">
            <div class="t"><b>Dados até ${fmtData(s.dataRef)}</b> <span class="origem ${s.origem}">${s.origem}</span>
            <div class="small muted">${s.rows.length} linhas · recebido ${fmtDT(s.id)}${s.colunasExtras && s.colunasExtras.length ? ' · +' + s.colunasExtras.length + ' coluna(s)' : ''}</div></div>›</div>`).join('')}</div>`
        : '<div class="empty">Nada salvo ainda.</div>'}
        <div class="small muted" style="margin-top:8px">O painel mostra somente o arquivo com os dados mais recentes, exatamente como está no TXT. Os anteriores ficam aqui só como histórico.</div>
      </div>
      <div class="card"><h2>Backup</h2>
        <div class="small muted" style="margin-bottom:10px">Os dados ficam neste aparelho. Exporte de vez em quando.</div>
        <div class="row"><button class="btn sec" id="bExp">Exportar</button><button class="btn sec" id="bImp">Importar backup</button></div>
        <div class="small muted" id="persist" style="margin-top:10px"></div>
        <div class="small muted" style="margin-top:6px">Nível de Serviço v${APP_VERSION}</div>
      </div>
      <div class="card"><h2>Acesso</h2>
        ${cred && cred.via === 'hub'
          ? `<div class="small muted" style="margin-bottom:10px">Entrou como <b>${esc(cred.matricula || '')}</b> pelo <b>HUB dos apps</b>. Para sair de todos os apps, use Sair no HUB.</div>
        <a class="btn sec" href="/">Abrir o HUB</a>`
          : `<div class="small muted" style="margin-bottom:10px">Entrou como <b>${esc(cred ? cred.matricula : '')}</b>${cred && cred.desde ? ` em ${fmtDT(cred.desde)}` : ''}. Sair apaga deste aparelho o acesso e os dados salvos.</div>
        <button class="btn sec" id="bSair">Sair deste aparelho</button>`}
      </div>`;
    main.querySelectorAll('.it').forEach(it => it.onclick = () => abrirSnap(+it.dataset.id));
    $('#bExp').onclick = exportar;
    if ($('#bSair')) $('#bSair').onclick = () => { if (window.confirm('Sair? Para entrar de novo vai precisar da matrícula e do código.')) encerrarAcesso(''); };
    $('#bImp').onclick = () => $('#fileImp').click();
    if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(p => {
      const el = $('#persist'); if (el) el.textContent = p ? 'Armazenamento protegido contra limpeza automática ✓' : 'O navegador pode limpar os dados se faltar espaço — mantenha backup.';
    });
  }
  function abrirSnap(id) {
    const s = snaps.find(x => x.id === id); if (!s) return;
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet"><h3>Dados até ${fmtData(s.dataRef)}</h3>
      <div class="small muted">${esc(s.arquivo)} · ${s.origem} · recebido ${fmtDT(s.id)}${s.mudancasAceitas && s.mudancasAceitas.length ? ` · ${s.mudancasAceitas.length} alteração(ões) em período fechado confirmada(s)` : ''}</div>
      <table class="conf" style="cursor:default;margin-top:8px"><thead><tr><th>PERÍODO</th><th>DIAS</th><th>RECEBIDAS</th><th>NS</th></tr></thead><tbody>
      ${s.rows.filter(r => !r.semDados).map(r => `<tr style="cursor:default"><td>${new Set(s.rows.map(segDe)).size > 1 ? esc(nomeSeg(segDe(r))) + ' · ' : ''}${esc(P.rotulo(r, r.tipo === 'SEMANA'))}</td><td>${r.completo ? r.dias : r.dias + '/' + r.diasPeriodo}</td><td>${fmtInt(r.volume)}</td><td>${fmtPct(nsDe(r))}</td></tr>`).join('')}
      </tbody></table>
      <div class="row" style="margin-top:12px"><button class="btn sec" id="cClose">Fechar</button><button class="btn danger" id="cDel">Excluir</button></div></div>`;
    document.body.appendChild(bg);
    bg.addEventListener('click', e => { if (e.target === bg) bg.remove(); });
    bg.querySelector('#cClose').onclick = () => bg.remove();
    bg.querySelector('#cDel').onclick = async () => {
      if (!window.confirm('Excluir este arquivo do histórico? O painel passa a usar os outros arquivos salvos.')) return;
      try { await dbDel(id); await reload(); bg.remove(); toast('Excluído'); renderHist(); }
      catch (e) { alert('Erro ao excluir: ' + e.message); }
    };
  }
  function exportar() {
    const data = { app: 'ns-painel-hml', versao: APP_VERSION, exportadoEm: new Date().toISOString(), snapshots: snaps };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `ns-painel-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  $('#fileImp').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || data.app !== 'ns-painel-hml' || !Array.isArray(data.snapshots)) throw new Error('Arquivo não é um backup do Nível de Serviço.');
      const valid = data.snapshots.filter(s => Number.isInteger(s.id) && Array.isArray(s.rows) && s.rows.length && s.rows.every(r =>
        /^[123]\d{8}$/.test(r.ordem) && [r.volume, r.total, r.ate, r.dias].every(Number.isInteger) && r.ate <= r.total && r.total <= r.volume));
      if (valid.length !== data.snapshots.length && !window.confirm(`${data.snapshots.length - valid.length} item(ns) do backup estão inválidos e serão ignorados. Continuar?`)) return;
      const ids = new Set(snaps.map(s => s.id)), hs = new Set(snaps.map(s => s.hash));
      const novos = valid.filter(s => !ids.has(s.id) && !hs.has(s.hash));
      for (const s of novos) await salvarSnapshot(s);
      await reload();
      toast(`Importados ${novos.length} arquivo(s)` + (valid.length - novos.length ? ` · ${valid.length - novos.length} já existiam` : ''));
      renderHist();
    } catch (err) { alert('Não consegui importar o backup: ' + err.message); }
  });

  // ---------------- Início ----------------
  window.addEventListener('beforeunload', e => { if (preview) { e.preventDefault(); e.returnValue = ''; } });
  if (MODO_MAPI) {
    window.addEventListener('message', e => {
      if (e.source !== window.parent || !e.data || e.data.tipo !== 'co-painel:dados') return;
      const d = e.data;
      if (d.erro) { snaps = []; sistemasDoMapi(null); frentesDoMapi(null); canaisDoMapi(null); manobraNsDoMapi(null); mapiInfo = { erro: d.erro }; render(); return; }
      const texto = String(d.texto || '');
      const pr = P.parse(texto);
      if (pr.erros.length) {
        snaps = []; sistemasDoMapi(null); frentesDoMapi(null); canaisDoMapi(null); manobraNsDoMapi(null);
        mapiInfo = { erro: `Os dados têm ${pr.erros.length} erro(s): ` + pr.erros.slice(0, 3).map(x => x.msg).join(' · ') };
      } else {
        snaps = [montarSnap(pr, P.hash(texto), 'publicado', 'MAPI', d.publicadoEm ? Date.parse(d.publicadoEm) : Date.now())];
        sistemasDoMapi(d.sistemas);
        basesDoMapi(d.bases);
        frentesDoMapi(d.manobra);
        canaisDoMapi(d.canais);
        manobraNsDoMapi(d.manobra_ns);
        mapiInfo = { origem: d.origem || '' };
      }
      S.sel = null; S.fim = null; render();
    });
    render();
    window.parent.postMessage({ tipo: 'co-painel:pronto', versao: APP_VERSION }, '*');
  } else (async () => {
    // login único: sem acesso próprio, usa o do HUB (quem já entrou no HUB neste aparelho não digita de novo)
    try { cred = await K.lerCred(); if (!cred) cred = await K.lerCredHub(); await reload(); await carregarSistemasSalvos(); await carregarManobraNsSalva(); } catch (e) { main.innerHTML = `<div class="card"><div class="banner bad">Erro ao abrir os dados: ${esc(e.message)}</div></div>`; return; }
    if (!cred && snaps.length) { for (const s of snaps) await dbDel(s.id).catch(() => {}); snaps = []; }  // dados sem acesso: não ficam
    if (!cred) await apagarSistemas();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    go(snaps.length ? 'painel' : 'dados');
    buscarPublicado(false);
  })();
  if (!MODO_MAPI && 'serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (MODO_MAPI) { if ($('#bHub')) $('#bHub').hidden = true; if ($('#bHub2')) $('#bHub2').hidden = true; }   // dentro do MAPI não há HUB para onde voltar
  $('#bShare').addEventListener('click', abrirCompartilhar);
  window.__ns = { version: APP_VERSION, state: () => ({ view, pubStatus, logado: !!cred, pagina: pagina(), segmento: segDaPag(pagina()), S: { ...S }, janela: { ...jan }, corte: corteSeg(pagina()), n: SER.length,
    periodo: SER[S.sel] ? { ini: SER[S.sel].ini, ns: SER[S.sel].ns, volume: SER[S.sel].val.v } : null, limpar: $('#bLimpar') ? !$('#bLimpar').disabled : null,
    disponivel: dispo(), bases: basesInfo ? { segmentos: Object.keys(basesInfo.segmentos) } : null, frentes: frentesInfo ? { dias: frentesInfo.dias.length, ate: frentesInfo.ate } : null,
    sistemas: { carregado: !!sisDados, itens: sisDados ? sisDados.itens.length : 0, aviso: sisAviso, modulo: !!SIS } }),
    serie: () => SER, reload, buscarPublicado, share: { abrir: abrirCompartilhar, texto: m => msgWhats(m || 'tela'), teams: m => msgTeams(m || 'tela'), imagem: m => imagemCompartilhar(m || 'tela'), png: async m => { const b = await pngDe(imagemCompartilhar(m || 'tela')); return { size: b.size, type: b.type }; } } };
})();
