// Caçadas (1.41.0, pedido do André em 29/10, ideias do ZaryImortal no relato #3): dois modos de caça
// que levam o time sozinho às hunts certas, no mesmo jeito do "Caçar o meta" (piloto/metacaca.js):
//
// - MELHORAR O TIME: para cada pokémon do time de campo, caça a família dele atrás de um exemplar
//   com mais Poder no nível máximo que você pode usar (a mesma fórmula do ⚔ do jogo: qualidade, IV e
//   Potência). Até 1 h por pokémon (o tempo na hunt certa). O melhor fica na Coleção (nunca vendido)
//   e vai para o XP Share treinar; quando passar o do time em Poder, a janela Time põe ele no lugar.
// - COMPLETAR A POKÉDEX: caça as espécies que você nunca capturou (a Pokédex do próprio jogo,
//   `estado.pokedex`, a mesma chave nacional da ficha). Vai à hunt segura com mais espécies faltando
//   por hora, fica até capturar ou até 45 min sem novidade ali, e passa para a próxima. Capturou,
//   a espécie entra na Pokédex: o pokémon pode seguir para a venda normal.
//
// - PROJETO SHINY (2.1.0): sugere os melhores shiny para capturar (as espécies com forma shiny que
//   aparecem nas suas hunts, pelo Poder do shiny ×3 e pelo tempo esperado até aparecer um: encontros
//   por hora × a chance de shiny que o servidor manda) e, ligado, caça um por vez: vai à hunt segura
//   com mais encontros da espécie, deixa a Pokébola automática em "Só shiny" (e devolve como estava
//   no fim) e fica até capturar. Capturou: vai para a Coleção (nunca vendido) e segue para o próximo.
//
// Os modos começam desligados e só um anda por vez. Ligar um desliga o outro, o Caçar o meta e a
// Troca de hunt (e o rodízio, que volta junto com a Troca de hunt). Ligar a Troca de hunt desliga
// estes. No fim, a Troca de hunt e o rodízio voltam como estavam. Precisa de bola: VIP (Lançar sem
// Parar) ou a Pokébola automática em "Todo corpo".
(function (raiz) {
  'use strict';
  const PIH = raiz.__pokeidleHunt;
  if (!PIH || !PIH.on || !PIH.pedir || !PIH.kit) return;
  const K = PIH.kit;
  const esc = K.esc;

  const CHAVE = 'piloto:cacadas:v1';
  const IR_A_CADA_MS = 2 * 60_000;
  const ESCOLHA_VALE_MS = 10 * 60_000;
  const MELHORAR_POR_ALVO_MS = 60 * 60_000;
  const DEX_SEM_NOVIDADE_MS = 45 * 60_000;
  const ESPERA_MS = 30 * 60_000;
const SUG_VALE_MS = 5 * 60_000;
  const MARGEM = 1.03;
  const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  // os textos que mudam (status e Diário) saem direto no idioma da pessoa
  const L = () => { try { const l = PIH.idioma && PIH.idioma.atual ? PIH.idioma.atual() : 'pt'; return ['pt', 'en', 'es'].includes(l) ? l : 'pt'; } catch { return 'pt'; } };
  const t3 = (pt, en, es) => ({ pt, en, es })[L()] || pt;

  const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
  const ler = () => {
    try {
      const c = JSON.parse(localStorage.getItem(CHAVE) || 'null') || {};
      return {
        modo: c.modo === 'melhorar' || c.modo === 'dex' || c.modo === 'outland' || c.modo === 'shiny' ? c.modo : null,
        alvos: Array.isArray(c.alvos) ? c.alvos : [], escolhidos: Array.isArray(c.escolhidos) ? c.escolhidos : null, soFinal: c.soFinal !== false, avisar: c.avisar !== false, i: Number(c.i) || 0, vistos: Array.isArray(c.vistos) ? c.vistos : [],
        promessas: Array.isArray(c.promessas) ? c.promessas : [], shinyFila: Array.isArray(c.shinyFila) ? c.shinyFila.map(Number).filter(Number.isFinite) : [], shinyFeitos: obj(c.shinyFeitos), shinyMs: obj(c.shinyMs), shinyPular: obj(c.shinyPular), shinyOrdem: ['forte', 'facil'].includes(c.shinyOrdem) ? c.shinyOrdem : 'equilibrio', capturaAntes: c.capturaAntes && typeof c.capturaAntes === 'object' ? c.capturaAntes : null, dexFrio: c.dexFrio && typeof c.dexFrio === 'object' ? c.dexFrio : {},
        dexPegos: Array.isArray(c.dexPegos) ? c.dexPegos : [], outDrops: c.outDrops && typeof c.outDrops === 'object' ? c.outDrops : {}, huntDepois: c.huntDepois === true, rodizioDepois: c.rodizioDepois === true,
        desde: Number(c.desde) || 0, fim: c.fim || null,
      };
    } catch { return { modo: null, alvos: [], escolhidos: null, soFinal: true, avisar: true, i: 0, vistos: [], promessas: [], shinyFila: [], shinyFeitos: {}, shinyMs: {}, shinyPular: {}, shinyOrdem: 'equilibrio', capturaAntes: null, dexFrio: {}, dexPegos: [], outDrops: {}, huntDepois: false, rodizioDepois: false, desde: 0, fim: null }; }
  };
  let cfg = ler();
  const gravar = () => { try { localStorage.setItem(CHAVE, JSON.stringify(cfg)); } catch { /* sem armazenamento */ } };
  const diario = (txt, tipo, modo = cfg.modo) => PIH.cofre?.diario?.(`${modo === 'dex' ? 'Pokédex' : modo === 'shiny' ? 'Projeto Shiny' : modo === 'outland' ? 'FARM Outland' : t3('melhorar o time', 'improve the team', 'mejorar el equipo')}: ${txt}`, tipo);

  let eu = null;
  let welcome = null;
  PIH.on('estado', (e) => { eu = e; });
  PIH.on('welcome', (w) => { welcome = w; });

  const meus = () => ((eu && eu.pokemons) || []).filter((p) => p && Number.isInteger(p.id) && !p.ovo);
  const porId = (id) => meus().find((p) => p.id === id) || null;
  const podeUsar = (p) => !!p && (p.starter || (Number(p.level) || 0) <= (Number(eu && eu.level) || 0) + 5);
  const poderDe = (p) => Number(p && p.poder) || 0;
  const timeCampo = () => meus().filter((p) => p.slot != null).sort((a, b) => a.slot - b.slot);
  const nomeHunt = (slug) => ((welcome && welcome.hunts) || []).find((h) => h.slug === slug)?.nome || slug || '—';
  const F = () => PIH.meta && PIH.meta.familia;
  const ehOutland = (id) => (F() && F().ehOutland ? F().ehOutland(id) : Number(id) >= 2001 && Number(id) < 2100);
  const huntOutland = (h) => h.area === 'outland' || h.regiao === 'outland' || /outland/i.test(String(h.slug || ''));

  // ---- o "melhor": o Poder no nível máximo que você pode usar (a fórmula do ⚔ do jogo) ----------
  let N = null;
  let R = null;
  (async () => { try { N = await import(`${location.origin}/shared/nota-pokemon.mjs`); } catch { N = null; } })();
  (async () => { try { R = await import(`${location.origin}/shared/evolucoes-ramificadas.mjs`); } catch { R = null; } })();
  // a espécie e todas as que ela ainda pode virar (Gastly → Haunter → Gengar)
  function linhagemAte(esp, especies) {
    const vistos = new Map();
    const fila = [esp];
    while (fila.length && vistos.size < 12) {
      const e = fila.shift();
      if (!e || vistos.has(e.pokeId)) continue;
      vistos.set(e.pokeId, e);
      let prox = [];
      try { prox = R && R.destinosDeEvolucao ? R.destinosDeEvolucao(e, (id) => especies.get(id)).map((d) => d.especie) : []; } catch { prox = []; }
      if (!prox.length && e.evolvesToId) prox = [especies.get(e.evolvesToId)];
      for (const x of prox) if (x) fila.push(x);
    }
    return [...vistos.values()];
  }
  // 1.53.1: mede o pokémon já na melhor evolução que ele alcança (um Gastly bom vale como o Gengar
  // que vai ser), senão só um Gengar já pronto ganharia do Gengar do time
  async function potencial(p) {
    try {
      const j = await PIH.carregarJogo();
      const e = j.especies.get(p.speciesId);
      if (!N || !N.poderDePokemon || !e) return poderDe(p);
      const nivel = Math.max(p.level || 1, (Number(eu && eu.level) || 1) + 5);
      let melhor = 0;
      for (const f of linhagemAte(e, j.especies)) {
        try { melhor = Math.max(melhor, N.poderDePokemon({ ...p, level: nivel, speciesId: f.pokeId }, f) || 0); } catch { /* espécie sem dados */ }
      }
      return melhor || poderDe(p);
    } catch { return poderDe(p); }
  }

  // ---- a Pokédex do jogo (chave nacional; a Outland não grava) ----------------------------------
  const chaveDex = (id) => (Number(id) <= 1025 ? Number(id) : Number(id) % 1000);
  const pegos = new Set(); // capturados nesta sessão (antes de o estado trazer a Pokédex nova)
  function jaCapturou(id) {
    if (pegos.has(id) || cfg.dexPegos.includes(id)) return true;
    const dex = (eu && eu.pokedex) || {};
    const a = dex[chaveDex(id)];
    const b = chaveDex(id) !== Number(id) ? dex[id] : null;
    return ((a && Number(a.c)) || 0) + ((b && Number(b.c)) || 0) > 0;
  }
  const temPokedex = () => !!(eu && eu.pokedex && typeof eu.pokedex === 'object');
  PIH.on('batalha.achados', (d) => {
    for (const e of (d && d.ev) || []) {
      if (e && e.k === 'capturado' && e.pokemon && Number(e.pokemon.speciesId)) {
        const id = Number(e.pokemon.speciesId);
        if (cfg.modo === 'dex' && !jaCapturou(id)) {
          cfg.dexPegos = [...cfg.dexPegos, id].slice(-2000); gravar();
          diario(t3(`capturou ${e.pokemon.nome || `#${id}`} — nova na Pokédex`, `caught ${e.pokemon.nome || `#${id}`} — new in the Pokédex`, `capturó ${e.pokemon.nome || `#${id}`} — nueva en la Pokédex`), 'ok');
          if (st.escolha) st.escolha.novidadeEm = Date.now();
        }
        pegos.add(id);
      }
    }
  });
  // FARM Outland: conta os Boss Tokens e fragmentos que caem enquanto o modo está ligado
  PIH.on('batalha.achados', (d) => {
    if (cfg.modo !== 'outland') return;
    for (const e of (d && d.ev) || []) {
      if (!e || (e.k !== 'morte' && e.k !== 'bossMorto')) continue;
      for (const x of e.drops || []) {
        if (!x || !/token|fragment/i.test(String(x.nome))) continue;
        cfg.outDrops[x.nome] = (cfg.outDrops[x.nome] || 0) + Math.max(1, Math.round(Number(x.qtd) || 1)); gravar();
      }
    }
  });
  function faltamNaDex() {
    const out = new Map();
    for (const h of (welcome && welcome.hunts) || []) {
      if (huntOutland(h)) continue;
      for (const e of h.especies || []) {
        const id = Number(e.pokeId);
        if (!id || ehOutland(id) || out.has(id) || jaCapturou(id)) continue;
        out.set(id, true);
      }
    }
    return [...out.keys()];
  }

  // ---- Projeto Shiny: as sugestões --------------------------------------------------------------
  // Espécie com forma shiny (a mesma regra da ficha do jogo: shinyLooks pelo número da dex ou do id)
  // que aparece numa hunt segura e que você ainda não tem em shiny. O tempo esperado é o de ver um
  // shiny da espécie (encontros/h × chanceShiny do servidor); acertar a bola depende da bola.
  const sug = { lista: [], em: 0, calculando: null, chance: 0 };
  const temShiny = (id) => { const l = welcome && welcome.shinyLooks; return !!l && (l[chaveDex(id)] != null || l[id] != null); };
  const shinyDe = (id) => !!cfg.shinyFeitos[id] || meus().some((p) => p.shiny === true && p.speciesId === id);
  function calcularSugestoes() {
    if (sug.calculando) return sug.calculando;
    sug.calculando = (async () => {
      try {
        sug.chance = Number(welcome && welcome.chanceShiny) || 0;
        const pk = cacadores()[0];
        const hunts = ((welcome && welcome.hunts) || []).filter((h) => !huntOutland(h));
        if (!pk || !hunts.length) { sug.lista = []; return; }
        const jogo = await PIH.carregarJogo();
        const ctx = {
          mod: jogo.mod, especies: jogo.especies, precoItem: jogo.precoItem, hunts,
          consts: PIH.constsDoRanking(welcome, { sazonal: false }),
          eu, geo: (slug) => (PIH.geo ? PIH.geo.daHunt(slug) : null), ritmoMedido: () => null,
        };
        const melhor = new Map();
        for (const l of PIH.engine.analisar(pk, ctx, { soLiberadas: true, comPocao: true }).linhas || []) {
          if (!l || l.inviavel || PIH.engine.arriscada(l)) continue;
          const h = hunts.find((x) => x.slug === l.slug);
          if (!h) continue;
          const total = (h.especies || []).reduce((n, e) => n + (Number(e.pontos) || 0), 0) || 1;
          for (const e of h.especies || []) {
            const id = Number(e.pokeId);
            if (!id || ehOutland(id) || !temShiny(id) || shinyDe(id)) continue;
            const enc = (Number(l.kph) || 0) * ((Number(e.pontos) || 0) / total);
            if (enc > 0 && (!melhor.get(id) || enc > melhor.get(id).enc)) melhor.set(id, { enc, slug: h.slug, huntNome: h.nome });
          }
        }
        const nivel = (Number(eu && eu.level) || 1) + 5;
        sug.lista = [...melhor].map(([id, m]) => {
          const esp = jogo.especies.get(id);
          let poder = null;
          try { if (N && N.poderDePokemon && esp) poder = N.poderDePokemon({ speciesId: id, level: nivel, iv: 100, quality: 1, potencia: 1, shiny: true }, esp); } catch { poder = null; }
          return { id, nome: (esp && esp.name) || `#${id}`, poder, horas: sug.chance > 0 ? 1 / (m.enc * sug.chance) : null, enc: m.enc, slug: m.slug, huntNome: m.huntNome };
        });
      } catch (err) { console.warn('[piloto] projeto shiny:', err); } finally { sug.em = Date.now(); sug.calculando = null; }
    })();
    return sug.calculando;
  }
  // "equilíbrio": o Poder do shiny pesa mais que o tempo (raiz das horas); "forte" e "fácil" são os extremos
  function sugestoesOrdenadas() {
    const h = (x) => (x.horas > 0 ? x.horas : Infinity);
    const pd = (x) => x.poder || 0;
    const ordem = sug.lista.some((x) => x.poder) ? cfg.shinyOrdem : 'facil'; // sem o Poder (módulo do jogo fora), só o tempo
    const nota = { forte: pd, facil: (x) => -h(x), equilibrio: (x) => (h(x) === Infinity ? pd(x) / 1e3 : pd(x) / Math.sqrt(h(x))) }[ordem];
    return [...sug.lista].sort((a, b) => nota(b) - nota(a));
  }
  // o alvo da vez: a fila que você montou; senão o que já vinha sendo caçado; senão o primeiro da lista
  function proximoShiny() {
    const agora = Date.now();
    const livre = (id) => !(cfg.shinyPular[id] > agora) && !cfg.shinyFeitos[id] && sug.lista.some((x) => x.id === id);
    const id = cfg.shinyFila.find(livre) ?? (livre(cfg.shinyAtual) ? cfg.shinyAtual : sugestoesOrdenadas().find((x) => livre(x.id))?.id);
    if (id == null) return null;
    if (cfg.shinyAtual !== id) { cfg.shinyAtual = id; gravar(); }
    return sug.lista.find((x) => x.id === id);
  }
  const horasTxt = (h) => (!(h > 0) ? '?' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${h < 10 ? h.toFixed(1).replace('.', ',') : nf.format(h)} h`);

  // ---- ligar e desligar -----------------------------------------------------------------------
  const st = { motivo: '', escolha: null, irEm: 0, ultimaTroca: 0, farmEm: 0 };
  async function ligar(modo) {
    if (!eu || !welcome) return { ok: false, motivo: t3('o jogo ainda não carregou', "the game hasn't loaded yet", 'el juego aún no cargó') };
    if (!F() || !(await F().pronta())) return { ok: false, motivo: t3('o catálogo do jogo ainda não carregou', "the game catalog hasn't loaded yet", 'el catálogo del juego aún no cargó') };
    const nomeModo = modo === 'dex' ? t3('Completar a Pokédex', 'Complete the Pokédex', 'Completar la Pokédex') : modo === 'shiny' ? t3('Projeto Shiny', 'Shiny Project', 'Proyecto Shiny') : modo === 'outland' ? 'FARM Outland' : t3('Melhorar o time', 'Improve the team', 'Mejorar el equipo');
    if (cfg.modo && cfg.modo !== modo) desligar(t3(`ligou ${nomeModo}`, `turned on ${nomeModo}`, `encendió ${nomeModo}`));
    // 1.47.0: um modo de cada vez — o Modo farm desliga (e devolve o rodízio e a Troca de hunt antes)
    try { if (PIH.farm && PIH.farm.ativo()) PIH.farm.desligar(t3(`ligou ${nomeModo}`, `turned on ${nomeModo}`, `encendió ${nomeModo}`)); } catch { /* sem farm */ }
    let alvos = [];
    if (modo === 'melhorar') {
      const time = timeCampo().filter((p) => p.stats && (!cfg.escolhidos || cfg.escolhidos.includes(p.id)));
      if (!time.length && cfg.escolhidos) return { ok: false, motivo: t3('escolha ao menos um pokémon do time', 'pick at least one team Pokémon', 'elige al menos un pokémon del equipo') };
      if (!time.length) return { ok: false, motivo: t3('o time de campo está vazio', 'the field team is empty', 'el equipo de campo está vacío') };
      for (const p of time) {
        const raizId = F().raizDePk(p);
        let membros = raizId != null ? F().membros(raizId) : [];
        if (!ehOutland(p.speciesId)) membros = membros.filter((m) => !ehOutland(m.id));
        if (!membros.length) membros = [{ id: p.speciesId, nome: p.nome, estagio: 0 }];
        // só a forma final (Charizard, não Charmander); se ela não aparece em nenhuma hunt, cai para a família toda
        if (cfg.soFinal) {
          const topo = Math.max(...membros.map((m) => Number(m.estagio) || 0));
          const finais = membros.filter((m) => (Number(m.estagio) || 0) === topo);
          const aparece = (welcome.hunts || []).some((h) => !huntOutland(h) && (h.especies || []).some((e) => finais.some((m) => m.id === Number(e.pokeId))));
          if (aparece) membros = finais;
        }
        alvos.push({ pkId: p.id, nome: p.nome, speciesId: p.speciesId, raiz: raizId, membros, base: await potencial(p), melhorId: null, melhorPot: 0, naHuntMs: 0, espera: null, semHunt: false, feito: false });
      }
    } else if (modo === 'shiny') {
      if (!welcome.shinyLooks || typeof welcome.shinyLooks !== 'object') return { ok: false, motivo: t3('o jogo ainda não mandou a lista de shiny', "the game hasn't sent the shiny list yet", 'el juego aún no envió la lista de shiny') };
      await calcularSugestoes();
      if (!sug.lista.length) return { ok: false, motivo: t3('nenhum shiny novo aparece nas hunts que você pode fazer com segurança', 'no new shiny spawns in the hunts you can safely run', 'ningún shiny nuevo aparece en las hunts que puedes hacer con seguridad') };
    } else if (modo === 'outland') {
      if (!(welcome.hunts || []).some(huntOutland)) return { ok: false, motivo: t3('nenhuma hunt da Outland liberada', 'no Outland hunt unlocked', 'ninguna hunt de la Outland desbloqueada') };
    } else {
      if (!temPokedex()) return { ok: false, motivo: t3('o jogo ainda não mandou a Pokédex', "the game hasn't sent the Pokédex yet", 'el juego aún no envió la Pokédex') };
      if (!faltamNaDex().length) return { ok: false, motivo: t3('você já capturou todas as espécies que aparecem em hunt', "you've already caught every species that spawns in a hunt", 'ya capturaste todas las especies que aparecen en hunt') };
    }
    cfg = { ...cfg, modo, alvos, i: 0, vistos: meus().map((p) => p.id), desde: Date.now(), fim: null, dexFrio: {}, outDrops: {}, huntDepois: false, rodizioDepois: false, shinyPular: {} };
    // Projeto Shiny: a Pokébola automática só nos corpos shiny (poupa bola); o que estava volta no fim
    if (modo === 'shiny') {
      const c = PIH.captura && PIH.captura.resumo ? PIH.captura.resumo() : null;
      if (c && !c.vip) {
        if (!cfg.capturaAntes) cfg.capturaAntes = { ligado: c.ligado, modo: c.modo };
        PIH.captura.definir('ligado', true); PIH.captura.definir('modo', 'shiny');
      }
    }
    if (cfg.modo !== modo) cfg.modo = modo;
    // os modos de caça não andam juntos com a Troca de hunt nem com o Caçar o meta
    // o Caçar o meta tinha desligado a Troca de hunt e o rodízio: eles ficam para voltar no fim deste
    let vinhaDoMeta = false;
    try { if (PIH.metaCaca && PIH.metaCaca.ativo()) { vinhaDoMeta = true; PIH.metaCaca.desligar(t3(`ligou ${nomeModo}`, `turned on ${nomeModo}`, `encendió ${nomeModo}`)); PIH.metaCaca.religarRodizio(); } } catch { /* sem meta */ }
    if (vinhaDoMeta) cfg.huntDepois = true;
    try { if (PIH.auto && PIH.auto._interno.cfg().hunt.ligado) { cfg.huntDepois = true; gravar(); PIH.auto.definir('hunt.ligado', false); } } catch { /* sem auto */ }
    try { if (PIH.rotina && PIH.rotina._interno.cfg().rodizio.ligado) { cfg.rodizioDepois = true; PIH.rotina.definir('rodizio.ligado', false); } } catch { /* sem rotina */ }
    gravar();
    diario(modo === 'shiny' ? t3(`ligado — ${sug.lista.length} shiny possíveis; Pokébola automática em "Só shiny"`, `on — ${sug.lista.length} possible shiny; automatic Poké Ball on "Shiny only"`, `encendido — ${sug.lista.length} shiny posibles; Pokébola automática en "Solo shiny"`) : modo === 'outland' ? t3('ligado — farmando Boss Token e fragmentos na Outland', 'on — farming Boss Tokens and fragments in the Outland', 'encendido — farmeando Boss Tokens y fragmentos en la Outland') : modo === 'dex' ? t3(`ligado — faltam ${faltamNaDex().length} espécies que aparecem em hunt`, `on — ${faltamNaDex().length} species that spawn in a hunt are missing`, `encendido — faltan ${faltamNaDex().length} especies que aparecen en hunt`) : t3(`ligado — vai caçar um melhor de: ${alvos.map((a) => a.nome).join(', ')}`, `on — will hunt a better one of: ${alvos.map((a) => a.nome).join(', ')}`, `encendido — va a cazar uno mejor de: ${alvos.map((a) => a.nome).join(', ')}`), 'ok');
    st.escolha = null; st.indo = false; st.motivo = t3('começando…', 'starting…', 'empezando…');
    return { ok: true };
  }
  function desligar(motivo, semReligar = false) {
    if (!cfg.modo) return;
    const modo = cfg.modo;
    cfg.fim = { em: Date.now(), modo, motivo: motivo || '' };
    diario(`${t3('desligado', 'off', 'apagado')}${motivo ? ` (${motivo})` : ''}`, 'info', modo);
    cfg.modo = null;
    st.escolha = null;
    st.indo = false;
    if (modo === 'shiny' && cfg.capturaAntes) {
      try { PIH.captura.definir('modo', cfg.capturaAntes.modo === 'shiny' ? 'shiny' : 'todos'); PIH.captura.definir('ligado', cfg.capturaAntes.ligado !== false); } catch { /* sem captura */ }
      cfg.capturaAntes = null;
    }
    gravar();
    if (!semReligar && !TROCA_LIGADA.test(motivo || '')) religar(modo);
  }
  // a Troca de hunt e o rodízio voltam como estavam antes de ligar
  const TROCA_LIGADA = /Troca de hunt foi ligada|hunt switching was turned on|cambio de hunt se encendió/;
  function religar(modo) {
    try { if (cfg.huntDepois && PIH.auto && !PIH.auto._interno.cfg().hunt.ligado) { PIH.auto.definir('hunt.ligado', true); diario(t3('Troca de hunt ligada de novo', 'hunt switching back on', 'cambio de hunt encendido de nuevo'), 'info', modo); } } catch { /* sem auto */ }
    try { if (cfg.rodizioDepois && PIH.rotina && !PIH.rotina._interno.cfg().rodizio.ligado) { PIH.rotina.definir('rodizio.ligado', true); diario(t3('Rodízio do time ligado de novo', 'team rotation back on', 'rotación del equipo encendida de nuevo'), 'info', modo); } } catch { /* sem rotina */ }
    cfg.huntDepois = false; cfg.rodizioDepois = false; gravar();
  }

  // ---- capturas (Melhorar o time) -------------------------------------------------------------
  const daFamilia = (a, p) => !!p && a.membros.some((m) => m.id === p.speciesId);
  async function conferirCapturas() {
    const vistos = new Set(cfg.vistos);
    const novos = meus().filter((p) => !vistos.has(p.id));
    if (!novos.length) return;
    for (const p of novos) {
      vistos.add(p.id);
      if (cfg.modo === 'shiny' && p.shiny === true) {
        const alvo = cfg.shinyAtual === p.speciesId;
        cfg.shinyFeitos[p.speciesId] = Date.now();
        cfg.shinyFila = cfg.shinyFila.filter((x) => x !== p.speciesId);
        sug.lista = sug.lista.filter((x) => x.id !== p.speciesId);
        guardarNaColecao(p);
        st.escolha = null;
        diario(t3(`✨ shiny capturado: ${p.nome} Nv ${p.level}${alvo ? '' : ' (de brinde)'} — guardado na Coleção`, `✨ shiny caught: ${p.nome} Lv ${p.level}${alvo ? '' : ' (a bonus)'} — kept in the Collection`, `✨ shiny capturado: ${p.nome} Nv ${p.level}${alvo ? '' : ' (de regalo)'} — guardado en la Colección`), 'ok');
        continue;
      }
      if (cfg.modo !== 'melhorar') continue;
      const a = cfg.alvos.find((x) => !x.feito && daFamilia(x, p)) || cfg.alvos.find((x) => daFamilia(x, p));
      if (!a) continue;
      const v = await potencial(p);
      // o pokémon do time pode ter treinado ou mudado desde que o modo ligou: compara com o Poder de agora
      const doTime = porId(a.pkId);
      if (doTime) a.base = Math.max(a.base, await potencial(doTime));
      if (v > a.base * MARGEM && v > a.melhorPot) {
        const antes = a.melhorId ? porId(a.melhorId) : null;
        a.melhorId = p.id; a.melhorPot = v;
        cfg.promessas = [...cfg.promessas.filter((id) => !antes || id !== antes.id), p.id].slice(-10);
        guardarNaColecao(p);
        const pct = Math.round((v / a.base - 1) * 100);
        diario(t3(`achou um ${p.nome} melhor que o ${a.nome} do time (+${pct}% de Poder no seu nível máximo) — guardado na Coleção e indo para o XP Share`, `found a ${p.nome} better than the team's ${a.nome} (+${pct}% Power at your max level) — kept in the Collection and going to the XP Share`, `encontró un ${p.nome} mejor que el ${a.nome} del equipo (+${pct}% de Poder en tu nivel máximo) — guardado en la Colección y yendo al XP Share`), 'ok');
        avisarMelhor(p, a, pct);
        if (a === cfg.alvos[cfg.i]) a.feito = true;
      }
    }
    cfg.vistos = [...vistos].slice(-3000);
    gravar();
  }
  // aviso de "achou um melhor": cartão na tela (ou notificação do Chrome com a aba em segundo plano) + som
  // de captura. O Chrome só toca som depois de um clique/tecla na página; antes disso fica calado.
  let gestoFeito = false;
  let audio = null;
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { gestoFeito = true; }, { capture: true, passive: true });
  function somCaptura() {
    if (!gestoFeito) return;
    try {
      const Ctx = raiz.AudioContext || raiz.webkitAudioContext;
      if (!Ctx) return;
      if (!audio) audio = new Ctx();
      const ctx = audio;
      if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); return; }
      const t0 = ctx.currentTime;
      // do-mi-sol-do agudo, curtinho e alegre
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = freq;
        const ini = t0 + i * 0.11;
        const dur = i === 3 ? 0.4 : 0.1;
        g.gain.setValueAtTime(0.0001, ini);
        g.gain.exponentialRampToValueAtTime(0.09, ini + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, ini + dur);
        osc.connect(g).connect(ctx.destination);
        osc.start(ini);
        osc.stop(ini + dur + 0.02);
      });
    } catch { /* sem áudio */ }
  }
  function avisarMelhor(p, a, pct) {
    if (!cfg.avisar) return;
    const titulo = t3('Achou um pokémon melhor!', 'Found a better Pokémon!', '¡Encontró un pokémon mejor!');
    const linha = t3(`${p.nome} Nv ${p.level || '?'}: +${pct}% de Poder que o ${a.nome} do time`, `${p.nome} Lv ${p.level || '?'}: +${pct}% Power over the team's ${a.nome}`, `${p.nome} Nv ${p.level || '?'}: +${pct}% de Poder que el ${a.nome} del equipo`);
    somCaptura();
    const aVista = document.visibilityState === 'visible' && (typeof document.hasFocus !== 'function' || document.hasFocus());
    if (aVista) { try { PIH.emit('piloto.achado', { titulo, linha, categoria: 'pokemon', speciesId: p.speciesId, nome: p.nome, tag: `melhor:${p.id}` }); } catch { /* sem cartão */ } }
  }
  function guardarNaColecao(p) {
    const colecao = (eu && eu.automation && Array.isArray(eu.automation.pokemonTravado)) ? eu.automation.pokemonTravado : [];
    if (colecao.includes(p.id) || p.slot != null) return;
    PIH.pedir({ t: 'colecao.mover', pokemonId: p.id, para: 'colecao' }, 'cacadas');
  }
  // a promessa que já passou o do time em Poder (a janela Time pôs no time) ou sumiu sai da lista
  function podarPromessas() {
    const antes = cfg.promessas.length;
    cfg.promessas = cfg.promessas.filter((id) => { const p = porId(id); return p && p.slot == null; });
    if (cfg.promessas.length !== antes) gravar();
  }

  // ---- onde caçar -----------------------------------------------------------------------------
  const cacadores = () => meus().filter((p) => p.slot != null && p.stats && podeUsar(p) && !(p.hp != null && Number(p.hp) <= 0)).sort((a, b) => poderDe(b) - poderDe(a));
  // nota de cada hunt: encontros por hora com o que se procura (a fatia dos spawns × abates/h)
  async function escolherHunt(querId, slugsFrios = {}, daOutland = false) {
    const hunts = ((welcome && welcome.hunts) || []).filter((h) => (daOutland ? huntOutland(h) : !huntOutland(h) && (h.especies || []).some((e) => querId(Number(e.pokeId)))) && !(slugsFrios[h.slug] > Date.now()));
    if (!hunts.length) return { semHunt: true };
    const jogo = await PIH.carregarJogo();
    const ctx = {
      mod: jogo.mod, especies: jogo.especies, precoItem: jogo.precoItem, hunts,
      consts: PIH.constsDoRanking(welcome, { sazonal: false }),
      eu, geo: (slug) => (PIH.geo ? PIH.geo.daHunt(slug) : null), ritmoMedido: () => null,
    };
    let melhor = null;
    for (const pk of cacadores()) {
      let linhas = [];
      try { linhas = PIH.engine.analisar(pk, ctx, { soLiberadas: true, comPocao: true }).linhas || []; } catch { linhas = []; }
      for (const l of linhas) {
        if (!l || l.inviavel || PIH.engine.arriscada(l)) continue;
        const h = hunts.find((x) => x.slug === l.slug);
        if (!h) continue;
        // Outland: os drops saem por abate, então vale a hunt com mais abates por hora
        if (daOutland) { const nota = Number(l.kph) || 0; if (nota > 0 && (!melhor || nota > melhor.nota)) melhor = { slug: h.slug, nome: h.nome, nota, quais: [], pkId: pk.id, pkNome: pk.nome }; continue; }
        const total = (h.especies || []).reduce((s, e) => s + (Number(e.pontos) || 0), 0) || 1;
        let nota = 0;
        const quais = [];
        for (const e of h.especies || []) {
          if (!querId(Number(e.pokeId))) continue;
          nota += (Number(l.kph) || 0) * ((Number(e.pontos) || 0) / total);
          quais.push(Number(e.pokeId));
        }
        if (nota > 0 && (!melhor || nota > melhor.nota)) melhor = { slug: h.slug, nome: h.nome, nota, quais, pkId: pk.id, pkNome: pk.nome };
      }
    }
    return melhor || { semSegura: true };
  }
  const podeTentar = (a) => !a.espera || (Number(eu && eu.level) || 0) > (Number(a.espera.nivel) || 0) || Date.now() - (Number(a.espera.em) || 0) > ESPERA_MS;

  // ---- o relógio --------------------------------------------------------------------------------
  let andando = false;
  let ultimoTique = 0;
  async function tique() {
    if (!cfg.modo || andando || !eu || !welcome) return;
    if (!PIH.cofre || !PIH.cofre.liberado || !PIH.cofre.liberado('cacadas')) { st.motivo = t3('Netrix Hub desligado (ou disjuntor)', 'Netrix Hub off (or circuit breaker)', 'Netrix Hub apagado (o disyuntor)'); return; }
    andando = true;
    const agora = Date.now();
    const passou = ultimoTique ? Math.min(agora - ultimoTique, 60_000) : 0;
    ultimoTique = agora;
    try {
      await conferirCapturas();
      podarPromessas();
      if (!cacadores().length) { st.motivo = t3('nenhum pokémon do time pode lutar', 'no team Pokémon can fight', 'ningún pokémon del equipo puede luchar'); return; }
      const alvoAtual = cfg.modo === 'melhorar' ? proximoMelhorar() : null;
      if (cfg.modo === 'melhorar' && !alvoAtual) return concluirMelhorar();
      let alvoShiny = null;
      if (cfg.modo === 'shiny') {
        if (!sug.em || agora - sug.em > SUG_VALE_MS) await calcularSugestoes();
        alvoShiny = proximoShiny();
        if (!alvoShiny) {
          if (!sug.lista.length) return desligar(t3('não sobrou shiny novo para caçar', 'no new shiny left to hunt', 'no quedó shiny nuevo para cazar'));
          return farmarEsperando(t3('um shiny', 'a shiny', 'un shiny')); // todos esperando hunt segura
        }
      }
      const querId = cfg.modo === 'melhorar' ? (id) => alvoAtual.membros.some((m) => m.id === id) : cfg.modo === 'shiny' ? (id) => id === alvoShiny.id : (id) => !ehOutland(id) && !jaCapturou(id);
      if (cfg.modo === 'dex' && !faltamNaDex().length) { desligar(t3('todas as espécies que aparecem em hunt já estão na Pokédex', 'every species that spawns in a hunt is in the Pokédex', 'todas las especies que aparecen en hunt ya están en la Pokédex')); return; }
      // a escolha da hunt vale 10 min; no modo Pokédex, troca quando a hunt fica sem espécie faltando ou 45 min sem novidade
      if (st.escolha && cfg.modo === 'dex') {
        const ainda = st.escolha.quais.some((id) => querId(id));
        if (!ainda || agora - (st.escolha.novidadeEm || st.escolha.em) > DEX_SEM_NOVIDADE_MS) {
          if (ainda) { cfg.dexFrio[st.escolha.slug] = agora + 3 * 3_600_000; gravar(); diario(t3(`45 min sem espécie nova em ${st.escolha.nome} — vou para outra hunt (volto a ela em 3 h)`, `45 min with no new species in ${st.escolha.nome} — moving to another hunt (back to it in 3 h)`, `45 min sin especie nueva en ${st.escolha.nome} — voy a otra hunt (vuelvo a ella en 3 h)`)); }
          st.escolha = null;
        }
      }
      const chaveAlvo = cfg.modo === 'melhorar' ? `m${cfg.i}` : cfg.modo === 'shiny' ? `s${alvoShiny.id}` : cfg.modo;
      if (!st.escolha || st.escolha.chave !== chaveAlvo || (cfg.modo !== 'dex' && agora - st.escolha.em > ESCOLHA_VALE_MS)) {
        const h = await escolherHunt(querId, cfg.modo === 'dex' ? cfg.dexFrio : {}, cfg.modo === 'outland');
        if ((h.semHunt || h.semSegura) && cfg.modo === 'shiny') {
          cfg.shinyPular[alvoShiny.id] = agora + ESPERA_MS; gravar(); st.escolha = null;
          diario(t3(`${alvoShiny.nome}: nenhuma hunt segura onde aparece agora — passo para o próximo e tento de novo em 30 min`, `${alvoShiny.nome}: no safe hunt where it spawns right now — moving on, trying again in 30 min`, `${alvoShiny.nome}: ninguna hunt segura donde aparece ahora — sigo con el siguiente y lo intento en 30 min`), 'aviso');
          return;
        }
        if (h.semHunt) {
          if (cfg.modo === 'melhorar') { alvoAtual.semHunt = true; alvoAtual.feito = true; gravar(); diario(t3(`${alvoAtual.nome}: a família não aparece em nenhuma hunt (vem de boss ou ovo) — pula`, `${alvoAtual.nome}: the family doesn't spawn in any hunt (comes from bosses or eggs) — skipped`, `${alvoAtual.nome}: la familia no aparece en ninguna hunt (viene de boss o huevo) — se salta`), 'aviso'); return; }
          if (cfg.modo === 'outland') return desligar(t3('nenhuma hunt da Outland liberada', 'no Outland hunt unlocked', 'ninguna hunt de la Outland desbloqueada'));
          cfg.dexFrio = {}; gravar(); st.motivo = t3('nenhuma hunt com espécie faltando', 'no hunt with a missing species', 'ninguna hunt con especie faltante'); return;
        }
        if (h.semSegura) {
          if (cfg.modo === 'melhorar') { alvoAtual.espera = { em: agora, nivel: Number(eu.level) || 0 }; gravar(); diario(t3(`${alvoAtual.nome}: nenhuma hunt segura onde a família aparece — tento de novo quando o treinador subir de nível ou em 30 min`, `${alvoAtual.nome}: no safe hunt where the family spawns — trying again when the trainer levels up or in 30 min`, `${alvoAtual.nome}: ninguna hunt segura donde aparece la familia — lo intento de nuevo cuando el entrenador suba de nivel o en 30 min`), 'aviso'); }
          st.escolha = null;
          return farmarEsperando(cfg.modo === 'dex' ? t3('as espécies que faltam', 'the missing species', 'las especies que faltan') : cfg.modo === 'outland' ? 'a Outland' : alvoAtual.nome);
        }
        st.escolha = { ...h, chave: chaveAlvo, em: agora, novidadeEm: st.escolha && st.escolha.slug === h.slug ? st.escolha.novidadeEm : agora };
      }
      const e = st.escolha;
      const pk = porId(e.pkId) || cacadores()[0];
      if (eu.activeId !== pk.id && agora - st.ultimaTroca > 60_000) { st.ultimaTroca = agora; PIH.pedir({ t: 'team.active', pokemonId: pk.id }, 'cacadas'); diario(t3(`${pk.nome} (⚔ ${nf.format(poderDe(pk))}) entra para caçar em ${e.nome}`, `${pk.nome} (⚔ ${nf.format(poderDe(pk))}) steps in to hunt in ${e.nome}`, `${pk.nome} (⚔ ${nf.format(poderDe(pk))}) entra a cazar en ${e.nome}`)); }
      const nQ = e.quais.filter((id) => querId(id)).length;
      const alvoTxt = cfg.modo === 'shiny' ? `${alvoShiny.nome} shiny` : cfg.modo === 'outland' ? t3('Boss Token e fragmentos', 'Boss Tokens and fragments', 'Boss Tokens y fragmentos') : cfg.modo === 'melhorar' ? t3(`um ${alvoAtual.nome} melhor`, `a better ${alvoAtual.nome}`, `un ${alvoAtual.nome} mejor`) : t3(`${nQ} espécie(s) que faltam`, `${nQ} missing species`, `${nQ} especie(s) que faltan`);
      if (eu.huntSlug !== e.slug || eu.noCentro) {
        if (PIH.auto && !PIH.auto.rotinaAtual() && agora - st.irEm > IR_A_CADA_MS) {
          st.irEm = agora;
          const r = PIH.auto.irParaHunt(e.slug);
          st.motivo = r.ok ? t3(`indo para ${e.nome} atrás de ${alvoTxt}`, `going to ${e.nome} after ${alvoTxt}`, `yendo a ${e.nome} tras ${alvoTxt}`) : t3(`não deu para ir a ${e.nome}: ${r.motivo}`, `couldn't go to ${e.nome}: ${r.motivo}`, `no se pudo ir a ${e.nome}: ${r.motivo}`);
        } else if (!st.indo) st.motivo = t3(`a caminho de ${e.nome} (atrás de ${alvoTxt})`, `on the way to ${e.nome} (after ${alvoTxt})`, `camino a ${e.nome} (tras ${alvoTxt})`);
        st.indo = true;
        return;
      }
      st.indo = false;
      if (cfg.modo === 'melhorar') { alvoAtual.naHuntMs = (alvoAtual.naHuntMs || 0) + passou; gravar(); }
      if (cfg.modo === 'shiny') { cfg.shinyMs[alvoShiny.id] = (cfg.shinyMs[alvoShiny.id] || 0) + passou; gravar(); }
      const captura = PIH.captura && PIH.captura.resumo ? PIH.captura.resumo() : null;
      const semBola = captura && !captura.vip && (!captura.ligado || (cfg.modo !== 'shiny' && captura.modo === 'shiny'));
      const min = Math.max(1, Math.ceil((MELHORAR_POR_ALVO_MS - (alvoAtual ? alvoAtual.naHuntMs : 0)) / 60_000));
      const resta = cfg.modo === 'melhorar' ? t3(` · ${min} min para o próximo`, ` · ${min} min to the next`, ` · ${min} min para el siguiente`) : cfg.modo === 'shiny' ? t3(` · esperado ~${horasTxt(alvoShiny.horas)} · ${horasTxt((cfg.shinyMs[alvoShiny.id] || 0) / 3_600_000)} nesta caçada`, ` · expected ~${horasTxt(alvoShiny.horas)} · ${horasTxt((cfg.shinyMs[alvoShiny.id] || 0) / 3_600_000)} so far`, ` · esperado ~${horasTxt(alvoShiny.horas)} · ${horasTxt((cfg.shinyMs[alvoShiny.id] || 0) / 3_600_000)} en esta caza`) : '';
      st.motivo = t3(`caçando ${alvoTxt} em ${e.nome}`, `hunting ${alvoTxt} in ${e.nome}`, `cazando ${alvoTxt} en ${e.nome}`) + resta + (semBola ? t3(' · ligue a Pokébola automática em "Todo corpo"!', ' · turn on the automatic Poké Ball on "Every body"!', ' · ¡enciende la Pokébola automática en "Todo cuerpo"!') : '');
    } catch (err) { st.motivo = t3('não consegui calcular', "couldn't calculate", 'no pude calcular'); console.warn('[piloto] cacadas:', err); } finally { andando = false; }
  }
  // Melhorar: o alvo atual, ou o próximo (passou 1 h na hunt dele, ou achou um melhor)
  function proximoMelhorar() {
    while (cfg.i < cfg.alvos.length) {
      const a = cfg.alvos[cfg.i];
      if (a.feito || a.semHunt || (a.naHuntMs || 0) >= MELHORAR_POR_ALVO_MS || !porId(a.pkId)) {
        if (!a.feito) { a.feito = true; diario(a.melhorId ? t3(`${a.nome}: achou um melhor — próximo`, `${a.nome}: found a better one — next`, `${a.nome}: encontró uno mejor — siguiente`) : t3(`${a.nome}: 1 h caçando e nenhum melhor — próximo`, `${a.nome}: 1 h hunting and none better — next`, `${a.nome}: 1 h cazando y ninguno mejor — siguiente`)); }
        cfg.i++; st.escolha = null; gravar();
        continue;
      }
      if (!podeTentar(a)) {
        // esperando hunt segura: tenta o próximo e volta a este depois
        const outro = cfg.alvos.findIndex((x, k) => k > cfg.i && !x.feito && podeTentar(x));
        if (outro < 0) return a;
        const [x] = cfg.alvos.splice(cfg.i, 1); cfg.alvos.push(x); gravar();
        continue;
      }
      return a;
    }
    return null;
  }
  function concluirMelhorar() {
    const achados = cfg.alvos.filter((a) => a.melhorId && porId(a.melhorId));
    const lista = achados.map((a) => `${porId(a.melhorId).nome} (${a.nome})`).join(', ');
    diario(achados.length ? t3(`terminou: achou ${achados.length} melhor(es) — ${lista}. Eles treinam no XP Share e entram no time quando passarem em Poder.`, `done: found ${achados.length} better — ${lista}. They train in the XP Share and join the team once they pass in Power.`, `terminó: encontró ${achados.length} mejor(es) — ${lista}. Entrenan en el XP Share y entran al equipo cuando superen en Poder.`) : t3('terminou: nenhum exemplar melhor desta vez', 'done: no better one this time', 'terminó: ninguno mejor esta vez'), 'ok');
    desligar(t3('passou por todo o time', 'went through the whole team', 'pasó por todo el equipo'));
  }
  async function farmarEsperando(oQue) {
    const pk = cacadores()[0];
    st.motivo = t3(`esperando hunt segura para ${oQue} · farmando XP enquanto isso`, `waiting for a safe hunt for ${oQue} · farming XP meanwhile`, `esperando una hunt segura para ${oQue} · farmeando XP mientras tanto`);
    if (!pk || !PIH.auto || PIH.auto.rotinaAtual() || Date.now() - st.farmEm < IR_A_CADA_MS) return;
    st.farmEm = Date.now();
    if (eu.activeId !== pk.id) { PIH.pedir({ t: 'team.active', pokemonId: pk.id }, 'cacadas'); return; }
    const m = PIH.auto.melhorHuntPara ? await PIH.auto.melhorHuntPara(pk.id) : null;
    if (m && m.slug && (eu.huntSlug !== m.slug || eu.noCentro)) PIH.auto.irParaHunt(m.slug);
  }
  setInterval(() => { tique(); }, 10_000);

  // ---- para os outros módulos -------------------------------------------------------------------
  // guardados: as promessas e, enquanto o Melhorar caça, toda a família do alvo (até ser avaliada)
  const protegidos = () => cfg.promessas.slice();
  const especiesAlvo = () => (cfg.modo === 'melhorar' ? cfg.alvos.filter((a) => !a.feito).flatMap((a) => a.membros.map((m) => m.id)) : []);
  // o XP Share treina primeiro as promessas (as que ainda não estão no time)
  const treinar = () => cfg.promessas.map(porId).filter((p) => p && p.slot == null);

  // ---- as linhas na aba Caçar -------------------------------------------------------------------
  function linhas(modo) {
    const trava = modo === 'desligado';
    const sMel = cfg.modo === 'melhorar'
      ? `${Math.min(cfg.i + 1, cfg.alvos.length)}/${cfg.alvos.length} · ${esc(st.motivo || t3('começando…', 'starting…', 'empezando…'))}`
      : cfg.promessas.length ? t3(`${cfg.promessas.length} melhor(es) treinando no XP Share`, `${cfg.promessas.length} better one(s) training in the XP Share`, `${cfg.promessas.length} mejor(es) entrenando en el XP Share`) : t3('desligado', 'off', 'apagado');
    const faltam = welcome && eu ? faltamNaDex().length : null;
    const sDex = cfg.modo === 'dex' ? `${t3('faltam', 'missing', 'faltan')} ${faltam ?? '?'} · ${esc(st.motivo || t3('começando…', 'starting…', 'empezando…'))}`
      : !temPokedex() ? t3('esperando a Pokédex do jogo', "waiting for the game's Pokédex", 'esperando la Pokédex del juego')
        : faltam != null ? t3(`faltam ${faltam} espécies que aparecem em hunt`, `${faltam} species that spawn in a hunt are missing`, `faltan ${faltam} especies que aparecen en hunt`) : t3('desligado', 'off', 'apagado');
    const dOut = Object.entries(cfg.outDrops || {}).map(([n, q]) => `${q}× ${n}`).join(', ');
    const sOut = cfg.modo === 'outland' ? `${dOut || t3('nada caiu ainda', 'nothing yet', 'nada aún')} · ${esc(st.motivo || t3('começando…', 'starting…', 'empezando…'))}` : t3('desligado', 'off', 'apagado');
    const semTr = (x) => `<span data-sem-traducao="1">${x}</span>`;
    const lista = cfg.modo === 'melhorar' && cfg.alvos.length ? `<div class="plt-an">${cfg.alvos.map((a, k) => {
      const m = a.melhorId ? porId(a.melhorId) : null;
      const est = m ? `<span class="plt-meta-tem on" data-sem-traducao="1">${t3('achou', 'found', 'encontró')}: ${esc(m.nome)} ${t3('Nv', 'Lv', 'Nv')} ${nf.format(m.level || 0)}</span>`
        : a.semHunt ? '<span class="plt-meta-tem plt-meta-falta">não aparece em hunt</span>'
          : a.feito ? '<span class="plt-meta-tem">nenhum melhor</span>'
            : k === cfg.i ? '<span class="plt-meta-tem plt-meta-cacando">caçando</span>' : '<span class="plt-meta-tem">na fila</span>';
      return `<div class="plt-an-l"><span class="plt-an-nome"><b>${esc(a.nome)}</b><small>${esc(a.membros.map((x) => x.nome).join(' → '))}</small></span><span class="plt-an-acoes">${est}</span></div>`;
    }).join('')}</div>` : '';
    const rodando = cfg.modo === 'melhorar';
    const auto = !cfg.escolhidos;
    const escolha = `${K.mini('cacadas:avisar', cfg.avisar, t3('Avisar com som quando achar um melhor', 'Sound alert when a better one is found', 'Avisar con sonido al encontrar uno mejor'), '', false)}${K.mini('cacadas:final', cfg.soFinal, t3('Só a forma final', 'Final form only', 'Solo la forma final'), t3('Caça só a evolução final (ex.: Charizard). Se ela não aparece em hunt, caça a família toda.', 'Hunts only the final evolution (e.g. Charizard). If it does not spawn in any hunt, hunts the whole family.', 'Caza solo la evolución final (p. ej. Charizard). Si no aparece en hunt, caza toda la familia.'), rodando)}${K.mini('cacadas:auto', auto, t3('Automático (o time todo)', 'Automatic (whole team)', 'Automático (todo el equipo)'), '', rodando)}${auto ? '' : timeCampo().map((p) => K.mini(`cacadas:pk:${p.id}`, cfg.escolhidos.includes(p.id), `<span data-sem-traducao="1">${esc(p.nome)} ${t3('Nv', 'Lv', 'Nv')} ${nf.format(p.level || 0)}</span>`, '', rodando)).join('')}`;
    const sShiny = cfg.modo === 'shiny' ? `${Object.keys(cfg.shinyFeitos).length} ✨ · ${esc(st.motivo || t3('começando…', 'starting…', 'empezando…'))}`
      : sug.lista.length ? t3(`${sug.lista.length} shiny possíveis nas suas hunts`, `${sug.lista.length} possible shiny in your hunts`, `${sug.lista.length} shiny posibles en tus hunts`) : sug.calculando || !sug.em ? t3('calculando sugestões…', 'calculating suggestions…', 'calculando sugerencias…') : t3('desligado', 'off', 'apagado');
    return `${K.grupo('Caçadas')}${K.linha({ id: 'cacadas-melhorar', ajustes: escolha, icone: 'cacar', nome: 'Melhorar o time', alvo: 'cacadas:melhorar', on: cfg.modo === 'melhorar', trava, status: semTr(sMel),
      dica: 'Para cada pokémon do time de campo, caça a família dele (até 1 h por pokémon) atrás de um exemplar com mais Poder no nível máximo que você pode usar — qualidade, IV e Potência, a fórmula do ⚔ do jogo. O melhor vai para a Coleção (nunca vendido) e treina no XP Share; quando passar o do time em Poder, entra no lugar. Ligar desliga a Troca de hunt, o rodízio, o Caçar o meta e o Completar a Pokédex; no fim, a Troca de hunt e o rodízio voltam. Precisa de bola: VIP ou a Pokébola automática em "Todo corpo".' })}${lista}${K.linha({ id: 'cacadas-dex', icone: 'bola', nome: 'Completar a Pokédex', alvo: 'cacadas:dex', on: cfg.modo === 'dex', trava, status: semTr(sDex),
      dica: 'Caça as espécies que você nunca capturou (pela Pokédex do próprio jogo). Vai à hunt segura com mais espécies faltando por hora e fica até capturar todas de lá, ou até 45 min sem novidade (aí troca de hunt). Capturou, a espécie entra na Pokédex e o pokémon segue o caminho normal (Coleção ou venda). A Outland fica de fora (não conta na Pokédex). Ligar desliga a Troca de hunt, o rodízio, o Caçar o meta e o Melhorar o time; no fim, voltam. Precisa de bola: VIP ou a Pokébola automática em "Todo corpo".' })}${K.linha({ id: 'cacadas-outland', icone: 'outland', nome: 'FARM Outland', alvo: 'cacadas:outland', on: cfg.modo === 'outland', trava, status: semTr(sOut),
      dica: 'Fica na Outland, na hunt onde o pokémon do time mais abate por hora, atrás de Boss Token e fragmentos (o tier mais alto aumenta a chance: deixe o "Tier da Outland" da Rotina ligado). Conta o que caiu desde que ligou. Ligar desliga a Troca de hunt, o rodízio, o Caçar o meta e os outros modos de caça; no fim, voltam. Precisa de bola: VIP ou a Pokébola automática em "Todo corpo".' })}${linhaShiny(trava, sShiny, semTr)}`;
  }
  // Projeto Shiny: o interruptor, a ordem das sugestões e a lista (Escolher põe na fila; sem fila vai pela ordem)
  function linhaShiny(trava, status, semTr) {
    if (welcome && eu && !sug.calculando && Date.now() - sug.em > SUG_VALE_MS) calcularSugestoes().catch(() => {});
    const rodando = cfg.modo === 'shiny';
    const chance = sug.chance > 0 ? ` ${t3('Chance de shiny por encontro', 'Shiny chance per encounter', 'Probabilidad de shiny por encuentro')}: ${(sug.chance * 100).toFixed(sug.chance >= 0.001 ? 2 : 4).replace('.', ',')}%.` : '';
    const ordem = K.fcampo(t3('Ordenar por', 'Sort by', 'Ordenar por'), K.escala('cacadas:shinyordem', cfg.shinyOrdem, [['equilibrio', t3('Equilíbrio', 'Balanced', 'Equilibrio'), t3('Poder do shiny pesando mais que o tempo', 'Shiny Power weighs more than time', 'El Poder del shiny pesa más que el tiempo')], ['forte', t3('Mais fortes', 'Strongest', 'Más fuertes')], ['facil', t3('Mais rápidos', 'Fastest', 'Más rápidos')]]));
    const lista = sugestoesOrdenadas().slice(0, 8).map((x) => {
      const k = cfg.shinyFila.indexOf(x.id);
      const atual = rodando && cfg.shinyAtual === x.id;
      const est = atual ? `<span class="plt-meta-tem plt-meta-cacando">${t3('caçando', 'hunting', 'cazando')}</span>` : k >= 0 ? `<span class="plt-meta-tem on">${t3('na fila', 'queued', 'en cola')} #${k + 1}</span>` : '';
      const bt = `<button type="button" class="cfg-escala-bt${k >= 0 ? ' on' : ''}" data-escolha="cacadas:shinyfila" data-valor="${x.id}">${k >= 0 ? t3('Tirar', 'Remove', 'Quitar') : t3('Escolher', 'Pick', 'Elegir')}</button>`;
      const arte = PIH.arte && PIH.arte.retrato ? PIH.arte.retrato(x.id, 34) : '';
      const feito = (cfg.shinyMs[x.id] || 0) > 0 ? ` · ${horasTxt(cfg.shinyMs[x.id] / 3_600_000)} ${t3('caçados', 'hunted', 'cazadas')}` : '';
      return `<div class="plt-an-l"><span class="plt-an-arte">${arte}</span><span class="plt-an-nome"><b>${esc(x.nome)}</b><small data-sem-traducao="1">${x.poder ? `⚔ ${nf.format(x.poder)} · ` : ''}~${horasTxt(x.horas)} · ${esc(x.huntNome)}${feito}</small></span><span class="plt-an-acoes">${est}${bt}</span></div>`;
    }).join('');
    return `${K.linha({ id: 'cacadas-shiny', icone: 'raio', nome: t3('Projeto Shiny', 'Shiny Project', 'Proyecto Shiny'), alvo: 'cacadas:shiny', on: rodando, trava, status: semTr(status), ajustes: ordem,
      dica: t3('Sugere os melhores shiny para capturar: espécies com forma shiny que aparecem nas suas hunts, com o Poder do shiny (×3) e o tempo esperado até aparecer um (encontros por hora × chance de shiny; acertar a bola depende da bola). Ligado, caça um por vez (os que você pôs na fila, senão pela ordem da lista): vai à hunt segura com mais encontros da espécie e fica até capturar. Deixa a Pokébola automática em "Só shiny" (e devolve como estava ao desligar). Capturou: vai para a Coleção (nunca vendido) e segue para o próximo. Quem você já tem em shiny não entra na lista.' + chance, 'Suggests the best shiny to catch: species with a shiny form that spawn in your hunts, with the shiny Power (×3) and the expected time until one shows up (encounters per hour × shiny chance; landing the ball depends on the ball). When on, hunts one at a time (the ones you queued, otherwise list order): goes to the safe hunt with the most encounters of the species and stays until caught. Sets the automatic Poké Ball to "Shiny only" (and puts it back when turned off). Caught: goes to the Collection (never sold) and moves on to the next. Species you already own as shiny are left out.' + chance, 'Sugiere los mejores shiny para capturar: especies con forma shiny que aparecen en tus hunts, con el Poder del shiny (×3) y el tiempo esperado hasta que aparezca uno (encuentros por hora × probabilidad de shiny; acertar la bola depende de la bola). Encendido, caza uno a la vez (los de la cola, si no el orden de la lista): va a la hunt segura con más encuentros de la especie y se queda hasta capturar. Deja la Pokébola automática en "Solo shiny" (y la devuelve al apagar). Capturado: va a la Colección (nunca se vende) y sigue con el siguiente. Las especies que ya tienes en shiny no entran en la lista.' + chance) })}${lista ? `<div class="plt-an">${lista}</div>` : ''}`;
  }
  async function definir(caminho, v) {
    if (caminho === 'avisar') { cfg.avisar = !!v; gravar(); return null; }
    if (caminho === 'shinyordem') { if (['equilibrio', 'forte', 'facil'].includes(v)) { cfg.shinyOrdem = v; gravar(); } return null; }
    if (caminho === 'shinyfila') {
      const id = Number(v);
      if (!sug.lista.some((x) => x.id === id) && !cfg.shinyFila.includes(id)) return null;
      cfg.shinyFila = cfg.shinyFila.includes(id) ? cfg.shinyFila.filter((x) => x !== id) : [...cfg.shinyFila, id].slice(-20);
      if (cfg.modo === 'shiny') st.escolha = null; // a fila nova vale já
      gravar();
      return null;
    }
    if (caminho === 'final') { if (cfg.modo !== 'melhorar') { cfg.soFinal = !!v; gravar(); } return null; }
    if (caminho === 'auto' || caminho.startsWith('pk:')) {
      if (cfg.modo === 'melhorar') return null; // a seleção só muda com o modo desligado
      if (caminho === 'auto') cfg.escolhidos = v ? null : timeCampo().map((p) => p.id);
      else {
        const id = Number(caminho.slice(3));
        const atual = new Set(cfg.escolhidos || timeCampo().map((p) => p.id));
        if (v) atual.add(id); else atual.delete(id);
        cfg.escolhidos = [...atual];
      }
      gravar();
      return null;
    }
    if (caminho !== 'melhorar' && caminho !== 'dex' && caminho !== 'outland' && caminho !== 'shiny') return null;
    if (v) { const r = await ligar(caminho); if (!r.ok) { st.motivo = r.motivo; diario(`${t3('não liguei', "didn't turn on", 'no encendí')}: ${r.motivo}`, 'aviso', caminho); } return r; }
    if (cfg.modo === caminho) desligar(t3('você desligou', 'you turned it off', 'lo apagaste'));
    return null;
  }

  PIH.cacadas = { linhas, definir, desligar, ativo: () => !!cfg.modo, modo: () => cfg.modo, protegidos, especiesAlvo, treinar, _interno: { cfg: () => cfg, st, sug, calcularSugestoes, proximoShiny, tique, escolherHunt, faltamNaDex, jaCapturou, conferirCapturas, proximoMelhorar, potencial } };
})(globalThis);
