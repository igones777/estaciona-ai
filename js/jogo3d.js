// =====================================================================
//  JOGO 3D — o "maestro": lê teclado e mouse, roda a física, atualiza a
//  cena 3D, o minimapa, o painel (HUD), os sons e salva o progresso.
//  Dois modos:  jogo.html?fase=N  (30 fases)   ·   jogo.html?modo=mundo
// =====================================================================
(function () {
  "use strict";

  // ---------- configurações (teclas e mouse) ----------
  let cfg = Config.carregar();
  const T = (texto) => Config.textoComTeclas(cfg, texto);       // troca {embreagem} por "Q" etc.
  const K = (acao) => Config.nomeTecla(cfg.teclas[acao]);

  // ---------- qual modo / fase abrir ----------
  const params = new URLSearchParams(location.search);
  const modoTeste = params.has("teste");
  const modoMundo = params.get("modo") === "mundo";
  let fase;
  if (modoMundo) fase = Mundo.criar();
  else {
    let id = parseInt(params.get("fase"), 10) || Progresso.carregar().liberada;
    id = Math.max(1, Math.min(Fases.total, id));
    if (!modoTeste && !Progresso.estaLiberada(id)) { location.href = "index.html"; return; }
    fase = Fases.lista[id - 1];
  }

  const $ = (s) => document.getElementById(s);
  const fmtTempo = (s) => Math.floor(s / 60) + ":" + (s % 60).toFixed(1).padStart(4, "0");

  // ---------- montar tudo ----------
  function criarSim() {
    const s = Fisica.criarSimulacao(fase, { consumo: modoMundo });
    if (modoMundo) s.trafego = Trafego.criar(fase.mundo, 14, null, fase.inicio);
    return s;
  }
  let sim = criarSim();
  const cena = Cena.criar($("palco"), fase, { capturavel: modoTeste });
  cena.criarMoveis(sim);
  if (sim.trafego) cena.criarTrafego(sim.trafego.carros);
  const grade = modoMundo ? null : Rota.criarGrade(fase, sim.obstaculos);
  const minimapa = Minimapa.criar($("minimapa"), fase, sim.obstaculos);
  let rota = null, tempoRota = 0;

  const MODOS = ["interna", "externa", "aerea"];
  const NOMES_CAM = { interna: "Câmera interna", externa: "Câmera externa", aerea: "Vista aérea" };
  let modoCam = MODOS.indexOf(params.get("cam"));
  if (modoCam < 0) modoCam = 0;
  let pausado = false;
  let sensoresAtuais = { frente: 3, tras: 3 };

  // ---------- estado do mundo aberto ----------
  const MM = modoMundo ? {
    regras: Mundo.criarRegras(fase.mundo),
    missao: null, missoes: 0, pontos: 0, infracoes: 0, tempoMissao: 0, batidasInicio: 0,
    proximaEm: 0, abastecendo: false,
  } : null;

  // ---------- textos fixos ----------
  function textosFixos() {
    if (modoMundo) {
      $("numFase").textContent = "MUNDO ABERTO";
      $("ambiente").textContent = "Cidade";
      $("nomeFase").textContent = MM.missao ? MM.missao.nome : "Direção livre";
      $("objetivo").textContent = MM.missao
        ? T("Estacione na vaga amarela" + (MM.missao.sentido === "re" ? " DE RÉ" : "") + " e aperte {estacionar} para engatar P.")
        : T("Dirija pela cidade respeitando PARE e semáforos. Aperte {missao} para uma missão de estacionamento.");
      $("rotTempo").textContent = "Missão";
      $("meta").textContent = MM.missao ? "vale pontos" : "sem missão";
      $("blocoMissoes").style.display = $("blocoInfra").style.display = "";
      $("iNum").textContent = "MUNDO ABERTO";
      $("iAmb").textContent = "Cidade com trânsito";
      $("iNome").textContent = "Cidade Estaciona Aí";
      $("iObjetivo").textContent = "Dirija livremente: ruas, avenidas, casas com garagem, estacionamentos, shopping e posto de combustível. " +
        "Os carros da cidade param no PARE, respeitam os semáforos e desviam de você.";
      $("iDica").textContent = T("💡 Aperte {missao} para receber uma missão: a rota aparece no chão e no minimapa. Pare totalmente na linha do PARE e espere o verde no semáforo. Abasteça no posto parando embaixo da cobertura.");
      $("iCritTit").textContent = "Pontuação";
      $("iCriterios").innerHTML = "<div>✔ Missão cumprida: 500 pontos + bônus de precisão e de tempo</div>" +
        "<div>✘ Batida: −100 · Não parar no PARE: −50 · Sinal vermelho: −100</div>";
    } else {
      $("numFase").textContent = "FASE " + fase.id + "/" + Fases.total;
      $("ambiente").textContent = fase.nomeAmbiente;
      $("nomeFase").textContent = fase.nome;
      $("objetivo").textContent = T(fase.objetivo);
      $("meta").textContent = "meta " + fmtTempo(fase.tempoPar).replace(/\.0$/, "");
      $("iNum").textContent = "FASE " + fase.id;
      $("iAmb").textContent = fase.nomeAmbiente;
      $("iNome").textContent = fase.nome;
      $("iObjetivo").textContent = T(fase.objetivo) + " Tolerância: " + fase.tolerancia + "° de inclinação.";
      $("iDica").textContent = "💡 " + T(fase.dica);
      $("iCriterios").innerHTML =
        "<div>★ Estacionar na vaga</div>" +
        "<div>★★ Precisão de 70% ou mais e no máximo 1 batida</div>" +
        "<div>★★★ Precisão de 85% ou mais, nenhuma batida e tempo até " + fmtTempo(fase.tempoPar) + "</div>";
    }
    const kbd = (a) => "<kbd>" + K(a) + "</kbd>";
    $("iControles").innerHTML =
      "<span>" + kbd("acelerar") + "</span><span>Acelerar (o carro vai para onde a marcha manda: 1ª–6ª para frente, R para trás)</span>" +
      "<span>" + kbd("frear") + "</span><span>Frear</span>" +
      "<span>" + kbd("esquerda") + " " + kbd("direita") + "</span><span>Virar o volante (volta ao centro sozinho)</span>" +
      "<span>" + kbd("embreagem") + "</span><span>Embreagem — <b>segure</b> para trocar de marcha; solte para acoplar</span>" +
      "<span>" + kbd("embreagem") + " + " + kbd("subir") + "</span><span>Subir marcha (N → 1 → 2 … 6)</span>" +
      "<span>" + kbd("embreagem") + " + " + kbd("reduzir") + "</span><span>Reduzir marcha (… 2 → 1 → N)</span>" +
      "<span>" + kbd("embreagem") + " + " + kbd("re") + "</span><span>Engatar a ré (com o carro parado)</span>" +
      "<span>" + kbd("estacionar") + "</span><span>Engatar P (estacionamento) — finaliza a vaga</span>" +
      "<span>" + kbd("freioMao") + "</span><span>Puxar / soltar o freio de mão</span>" +
      "<span>🖱️ Mouse</span><span>Olhar em volta (clique na tela para travar o mouse) · " + kbd("camera") + " troca a câmera</span>" +
      "<span>" + kbd("pausar") + "</span><span>Pausar · " + kbd("reiniciar") + " reiniciar · " + kbd("som") + " som" + (modoMundo ? " · " + kbd("missao") + " nova missão" : "") + "</span>";
  }
  textosFixos();

  // ---------- mensagens rápidas ----------
  const ultimoAviso = {};
  function avisar(texto, tipo, chave, intervalo) {
    const agora = performance.now();
    if (chave && ultimoAviso[chave] && agora - ultimoAviso[chave] < (intervalo || 4000)) return;
    if (chave) ultimoAviso[chave] = agora;
    const el = document.createElement("div");
    el.className = "aviso " + (tipo || "");
    el.textContent = texto;
    const caixa = $("avisos");
    caixa.appendChild(el);
    while (caixa.children.length > 3) caixa.removeChild(caixa.firstChild);
    setTimeout(() => el.remove(), 2800);
  }

  // ---------- telas ----------
  const telas = ["telaInicio", "telaPausa", "telaFim"];
  function mostrarTela(nome) { telas.forEach((t) => $(t).classList.toggle("escondida", t !== nome)); }
  const telaAberta = () => telas.find((t) => !$(t).classList.contains("escondida"));
  let botaoPrincipal = () => comecar();

  function comecar() {
    mostrarTela(null);
    Fisica.iniciar(sim);
    Audio3D.iniciar();
    avisar(T("Freio de mão puxado. Solte com {freioMao}, segure {embreagem} e aperte {subir} para a 1ª."), "", "inicio");
  }
  function pausar() {
    if (sim.estado !== "jogando") return;
    pausado = true;
    if (document.pointerLockElement) document.exitPointerLock();
    mostrarTela("telaPausa");
    botaoPrincipal = continuar;
  }
  function continuar() { pausado = false; mostrarTela(null); }
  function irMenu() { location.href = "index.html"; }
  function reiniciar() {
    sim = criarSim();
    cena.criarMoveis(sim);
    if (sim.trafego) cena.criarTrafego(sim.trafego.carros);
    if (modoMundo) {
      Object.assign(MM, { regras: Mundo.criarRegras(fase.mundo), missao: null, missoes: 0, pontos: 0, infracoes: 0, tempoMissao: 0, proximaEm: 0 });
      fase.alvo = null; cena.definirAlvo(null); textosFixos();
    }
    rota = null; tempoRota = 0; pausado = false;
    mostrarTela(null);
    Fisica.iniciar(sim);
    avisar(modoMundo ? "Cidade reiniciada" : "Fase reiniciada", "", "reinicio", 500);
  }
  function abrirConfig() {
    if (document.pointerLockElement) document.exitPointerLock();
    ConfigUI.abrir(cfg, (novo) => {
      cfg = novo;
      for (const k in teclas) teclas[k] = false;
      textosFixos();
      avisar("Configurações salvas", "ok");
    });
  }
  $("bComecar").onclick = comecar;
  $("bContinuar").onclick = continuar;
  $("bReiniciar").onclick = reiniciar;
  $("bConfig1").onclick = $("bConfig2").onclick = abrirConfig;
  $("bMenu1").onclick = $("bMenu2").onclick = irMenu;

  function botoesFim(lista) {
    const caixa = $("fBotoes");
    caixa.innerHTML = "";
    lista.forEach((b, i) => {
      const el = document.createElement("button");
      el.className = "botao" + (i ? " sec" : "");
      el.textContent = b.texto + (i === 0 ? " (Enter)" : "");
      el.onclick = b.acao;
      caixa.appendChild(el);
    });
    botaoPrincipal = lista[0].acao;
  }

  function terminouBem(r) {
    const salvo = modoTeste ? { novoRecorde: false } : Progresso.registrar(fase.id, r.estrelas, r.pontos);
    Audio3D.sucesso();
    $("fTitulo").textContent = r.estrelas === 3 ? "Estacionamento perfeito!" : r.estrelas === 2 ? "Muito bem!" : "Estacionado!";
    $("fTexto").textContent = "Você concluiu a fase " + fase.id + " – " + fase.nome + ".";
    $("fEstrelas").innerHTML = [1, 2, 3].map((n) => '<span class="' + (n <= r.estrelas ? "ganha" : "") + '" style="animation-delay:' + n * 0.25 + 's">★</span>').join("");
    $("fRecorde").innerHTML = salvo.novoRecorde ? '<div class="recorde">🏆 Novo recorde!</div>' : "";
    $("fTabela").innerHTML =
      "<tr><td>Pontos base</td><td>1000</td></tr>" +
      "<tr><td>Precisão do estacionamento: " + r.precisao + "%</td><td>+" + r.bonus + "</td></tr>" +
      "<tr><td>Batidas: " + r.batidas + "</td><td>−" + r.penBatidas + "</td></tr>" +
      "<tr><td>Dano no carro: " + Math.round(r.dano) + "%</td><td>−" + r.penDano + "</td></tr>" +
      "<tr><td>Tempo: " + fmtTempo(r.tempo) + " (meta " + fmtTempo(fase.tempoPar) + ")</td><td>−" + r.penTempo + "</td></tr>" +
      '<tr class="total"><td>Total</td><td>' + r.pontos + "</td></tr>";
    const lista = [];
    if (fase.id < Fases.total) lista.push({ texto: "Próxima fase", acao: () => (location.href = "jogo.html?fase=" + (fase.id + 1)) });
    else lista.push({ texto: "Ver todas as fases", acao: irMenu });
    lista.push({ texto: "Repetir", acao: reiniciar });
    if (fase.id < Fases.total) lista.push({ texto: "Menu", acao: irMenu });
    botoesFim(lista);
    setTimeout(() => mostrarTela("telaFim"), 700);
  }

  function terminouMal(motivo) {
    Audio3D.falha();
    if (document.pointerLockElement) document.exitPointerLock();
    $("fTitulo").textContent = modoMundo ? "Fim de jogo" : "Fase perdida";
    $("fTexto").textContent = motivo + (modoMundo ? " Missões cumpridas: " + MM.missoes + " · Pontos: " + MM.pontos : "");
    $("fEstrelas").innerHTML = "";
    $("fRecorde").innerHTML = "";
    $("fTabela").innerHTML = "";
    botoesFim([{ texto: "Tentar de novo", acao: reiniciar }, { texto: "Menu", acao: irMenu }]);
    setTimeout(() => mostrarTela("telaFim"), 900);
  }

  // ---------- mundo aberto: missões ----------
  function novaMissao() {
    const c = sim.carro;
    const m = Mundo.novaMissao(fase, c, MM.missao && MM.missao.origem);
    MM.missao = m;
    MM.tempoMissao = 0;
    MM.batidasInicio = c.batidas;
    MM.proximaEm = 0;
    fase.alvo = m;                // a física passa a avaliar esta vaga
    sim.tempoNaVaga = 0;
    cena.definirAlvo(m);
    rota = Mundo.rota(fase.mundo, c, m); tempoRota = 0.5;
    textosFixos();
    Audio3D.clique();
    avisar("📍 Nova missão: " + m.nome + (m.sentido === "re" ? " (de ré)" : ""), "ok");
  }
  function missaoCumprida() {
    const c = sim.carro, v = sim.vaga;
    const batidas = c.batidas - MM.batidasInicio;
    const bonusTempo = Math.max(0, Math.round(300 - MM.tempoMissao * 2));
    const ganho = Math.max(50, 500 + v.precisao * 3 + bonusTempo - batidas * 100);
    MM.pontos += ganho;
    MM.missoes++;
    Audio3D.sucesso();
    avisar("🏁 Missão cumprida! +" + ganho + " pontos (precisão " + v.precisao + "%)", "ok");
    MM.missao = null;
    fase.alvo = null;
    cena.definirAlvo(null);
    rota = null;
    sim.estado = "jogando";       // o mundo continua
    sim.tempoNaVaga = 0;
    MM.proximaEm = 5;             // nova missão em 5 s
    textosFixos();
  }

  // ---------- teclado ----------
  const teclas = {};
  const segurando = (acao) => !!teclas[cfg.teclas[acao]];
  const BLOQUEAR = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Backspace"];
  function resultadoCambio(r) {
    if (r.ok) { Audio3D.clique(); avisar(r.msg, "ok", "cambio", 300); Fisica.acaoJogador(sim); }
    else { Audio3D.erro(); avisar(T(r.msg + (/embreagem/.test(r.msg) ? " ({embreagem})" : "")), "erro", "cambioErro", 600); }
  }
  document.addEventListener("keydown", (e) => {
    if (ConfigUI.aberta()) return;
    const acao = Config.acaoDaTecla(cfg, e.code);
    if (BLOQUEAR.includes(e.code) || acao) e.preventDefault();
    Audio3D.iniciar();
    if (telaAberta()) {
      if (e.code === "Enter" || e.code === "NumpadEnter") { e.preventDefault(); botaoPrincipal(); }
      else if (acao === "pausar" && telaAberta() === "telaPausa") continuar();
      return;
    }
    teclas[e.code] = true;
    if (e.repeat || sim.estado !== "jogando" || pausado) return;
    const c = sim.carro;
    c.embreagem = segurando("embreagem");   // vale já neste quadro (Q e E quase juntos)
    switch (acao) {
      case "subir": resultadoCambio(Fisica.subirMarcha(c)); break;
      case "reduzir": resultadoCambio(Fisica.reduzirMarcha(c)); break;
      case "re": resultadoCambio(Fisica.engatarRe(c)); break;
      case "estacionar": resultadoCambio(Fisica.engatarP(c)); break;
      case "freioMao": {
        const r = Fisica.alternarFreioMao(c);
        Audio3D.clique(); avisar(r.msg, c.freioMao ? "erro" : "ok", "freioMsg", 200); Fisica.acaoJogador(sim);
        break;
      }
      case "camera":
        modoCam = (modoCam + 1) % MODOS.length;
        olhar.yaw = olhar.pitch = 0;
        avisar(NOMES_CAM[MODOS[modoCam]], "", null);
        break;
      case "reiniciar": reiniciar(); break;
      case "pausar": pausar(); break;
      case "som": avisar(Audio3D.alternarMudo() ? "Som desligado" : "Som ligado"); break;
      case "missao": if (modoMundo) novaMissao(); break;
    }
  });
  document.addEventListener("keyup", (e) => { teclas[e.code] = false; });
  window.addEventListener("blur", () => { for (const k in teclas) teclas[k] = false; });

  // ---------- mouse: olhar em volta ----------
  const olhar = { yaw: 0, pitch: 0 };
  let arrastando = false, ultimoMouse = -10;
  const palco = $("palco");
  function moverOlhar(dx, dy) {
    const s = 0.0028 * cfg.mouse.sensibilidade;
    const lim = MODOS[modoCam] === "interna" ? 2.4 : Math.PI;
    olhar.yaw = Math.max(-lim, Math.min(lim, olhar.yaw + dx * s));
    olhar.pitch = Math.max(-0.7, Math.min(0.6, olhar.pitch - dy * s * (cfg.mouse.inverterY ? -1 : 1)));
    ultimoMouse = performance.now() / 1000;
  }
  palco.addEventListener("mousedown", (e) => {
    if (telaAberta() || ConfigUI.aberta()) return;
    arrastando = true;
    if (!document.pointerLockElement && palco.requestPointerLock && !modoTeste) {
      try { const p = palco.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (err) { /* sem trava: usa arrastar */ }
    }
    e.preventDefault();
  });
  window.addEventListener("mouseup", () => (arrastando = false));
  window.addEventListener("mousemove", (e) => {
    if (telaAberta() || ConfigUI.aberta()) return;
    if (document.pointerLockElement === palco || arrastando) moverOlhar(e.movementX || 0, e.movementY || 0);
  });
  palco.addEventListener("dblclick", () => { olhar.yaw = olhar.pitch = 0; });
  palco.addEventListener("contextmenu", (e) => e.preventDefault());

  // ---------- dicas automáticas ----------
  function dicas(ent) {
    const c = sim.carro;
    if (!c.motorLigado && ent.acelerar) avisar(T(c.combustivel <= 0 ? "Sem combustível! Vá até o posto." : "Motor desligado: pise na embreagem ({embreagem}) para dar partida"), "erro", "motorOff");
    else if (c.freioMao && ent.acelerar && Fisica.RELACOES[c.marcha]) avisar(T("Solte o freio de mão: aperte {freioMao}"), "erro", "freio");
    if ((c.marcha === "P" || c.marcha === "N") && ent.acelerar && !ent.embreagem) avisar(T("Câmbio em " + c.marcha + ". Segure {embreagem} e aperte {subir} (1ª) ou {re} (ré)"), "erro", "semMarcha");
    if (ent.embreagem && ent.acelerar && Fisica.RELACOES[c.marcha]) avisar(T("Com a embreagem apertada o motor não move o carro. Solte {embreagem}"), "", "embrSolta", 7000);
    if (Fisica.RELACOES[c.marcha] && c.marcha !== "6" && c.marcha !== "R" && c.rpm > 6000 && !c.embreagem) avisar(T("Giro alto! {embreagem} + {subir} para subir a marcha"), "", "giroAlto", 6000);
    if (sim.vaga && sim.vaga.ok && Math.abs(c.v) < 0.05 && c.marcha !== "P") avisar(T("Perfeito! Agora aperte {estacionar} para engatar P e finalizar"), "ok", "finalize", 5000);
    if (sim.vaga && sim.vaga.sentidoErrado && sim.vaga.dentro) avisar(fase.alvo.sentido === "re" ? "Esta vaga é de RÉ: a traseira deve entrar primeiro" : "Esta vaga é DE FRENTE", "erro", "sentido", 5000);
    if (modoMundo && c.combustivel < 15 && c.combustivel > 0) avisar("⛽ Combustível acabando! Vá ao posto (veja no minimapa)", "erro", "comb", 15000);
  }

  // ---------- HUD ----------
  const elMarchas = Array.from(document.querySelectorAll(".marcha"));
  function checar(idEl, ok, texto) {
    const el = $(idEl);
    el.classList.toggle("ok", !!ok);
    el.classList.toggle("ruim", ok === false);
    el.querySelector(".st").textContent = texto !== undefined ? texto : ok ? "✓" : "✗";
  }
  function barrasSensor(idEl, d) {
    const n = d >= 1.5 ? 0 : Math.ceil((1.5 - d) / 0.3);
    const cor = d < 0.4 ? "#ff3b3b" : d < 0.8 ? "#ffb02b" : "#2ee66b";
    Array.from($(idEl).children).forEach((b, i) => (b.style.background = i < n ? cor : "#1d2736"));
    $(idEl + "Txt").textContent = d < 1.5 ? d.toFixed(1) + " m" : "";
  }
  function nomeRua(c) {
    const W = fase.mundo;
    for (const n of W.nos) {
      if (n.i === 0 && Math.abs(c.z - n.z) < W.RW / 2 + 0.5) return W.ruasH[n.j];
      if (n.j === 0 && Math.abs(c.x - n.x) < W.RW / 2 + 0.5) return W.ruasV[n.i];
    }
    return null;
  }
  let chaveInfo = "";
  function atualizarInfoDirecao() {
    if (!modoMundo) return;
    const c = sim.carro, t = sim.trafego.estado.tempo;
    const p = MM.regras.proxima(c, t);
    const rua = nomeRua(c), kmh = Math.abs(c.v) * 3.6;
    let sinal = "Caminho livre à frente";
    let classe = "verde";
    if (p) {
      const d = Math.max(0, Math.round(p.dist));
      if (p.tipo === "pare") { sinal = "🛑 PARE a " + d + " m" + (p.parou ? " — pode seguir" : " — pare na linha branca"); classe = p.parou ? "verde" : "pare"; }
      else { sinal = "🚦 Semáforo " + p.estado.toUpperCase() + " a " + d + " m"; classe = p.estado; }
    }
    const posto = Mundo.noPosto(fase.mundo, c);
    const linhas = [
      '<div class="sinal ' + classe + '">' + sinal + "</div>",
      "<div>📍 " + (rua || (posto ? "Posto de combustível" : "Fora da rua")) + " · limite 40 km/h" + (kmh > 45 ? ' <b class="vermelho">acima do limite!</b>' : "") + "</div>",
    ];
    if (MM.abastecendo) linhas.push('<div class="verde">⛽ Abastecendo… ' + Math.round(c.combustivel) + "%</div>");
    else if (MM.proximaEm > 0) linhas.push("<div>Próxima missão em " + Math.ceil(MM.proximaEm) + " s</div>");
    const h = linhas.join("");
    if (h !== chaveInfo) { $("infoDirecao").innerHTML = h; chaveInfo = h; }
  }
  function atualizarHUD() {
    const c = sim.carro;
    const kmh = Math.abs(c.v) * 3.6;
    $("vel").textContent = Math.round(kmh);
    $("rpmTxt").textContent = Math.round(c.rpm / 50) * 50;
    $("barraRpm").style.width = Math.min(100, (c.rpm / 7000) * 100) + "%";
    $("marchaGrande").textContent = c.marcha;
    $("marchaGrande").className = "marchaGrande " + c.marcha;
    elMarchas.forEach((el) => el.classList.toggle("ativa", el.dataset.m === c.marcha));
    $("marchas").classList.toggle("liberado", c.embreagem);
    $("estadoCambio").innerHTML = c.embreagem
      ? "<b>Embreagem apertada</b> — " + K("subir") + " sobe · " + K("reduzir") + " reduz · " + K("re") + " ré"
      : "Segure <b>" + K("embreagem") + "</b> (embreagem) para trocar de marcha";
    $("indEmbreagem").classList.toggle("embr", c.embreagem);
    $("indFreio").classList.toggle("ligado", c.freioMao);
    $("indMotor").classList.toggle("motorOff", !c.motorLigado);
    $("indMotor").textContent = c.motorLigado ? "MOTOR OK" : "MOTOR DESLIGADO";
    $("volante").style.transform = "rotate(" + (c.direcao / Fisica.CARRO.direcaoMax) * 430 + "deg)";
    $("danoTxt").textContent = Math.round(c.dano) + "%";
    $("barraDano").style.width = c.dano + "%";
    $("barraDano").style.background = c.dano > 60 ? "#ff3b3b" : c.dano > 25 ? "#ffb02b" : "#2ecc71";
    $("combTxt").textContent = Math.round(c.combustivel) + "%";
    $("barraComb").style.width = c.combustivel + "%";
    $("barraComb").style.background = c.combustivel < 15 ? "#ff3b3b" : c.combustivel < 30 ? "#ffb02b" : "#29d3ff";

    if (modoMundo) {
      $("tempo").textContent = MM.missao ? fmtTempo(MM.tempoMissao) : "—";
      $("pontos").textContent = MM.pontos;
      $("missoes").textContent = MM.missoes;
      $("infracoes").textContent = MM.infracoes;
    } else {
      $("tempo").textContent = fmtTempo(sim.tempo);
      $("tempo").classList.toggle("estourou", sim.tempo > fase.tempoPar);
      $("pontos").textContent = Fisica.pontuacaoAoVivo(sim);
    }
    $("batidas").textContent = c.batidas;
    $("batidas").classList.toggle("tem", c.batidas > 0);

    const v = sim.vaga;
    $("distVaga").textContent = v ? (v.dist < 1 ? "0" : Math.round(v.dist)) + " m" : "—";
    if (v) {
      checar("ckDentro", v.dentro);
      checar("ckAlinhado", v.alinhado, v.sentidoErrado ? "sentido errado" : v.erroGraus.toFixed(1) + "° / " + fase.tolerancia + "°");
      $("ckAlinhado").classList.toggle("ruim", !v.alinhado);
    } else { checar("ckDentro", null, "—"); checar("ckAlinhado", null, "—"); }
    checar("ckParado", Math.abs(c.v) < 0.05);
    checar("ckMarcha", c.marcha === "P", c.marcha === "P" ? "✓" : c.marcha);
    $("progressoVaga").style.width = Math.min(100, (sim.tempoNaVaga / 0.5) * 100) + "%";
    barrasSensor("sFrente", sensoresAtuais.frente);
    barrasSensor("sTras", sensoresAtuais.tras);
    $("camNome").textContent = "🎥 " + NOMES_CAM[MODOS[modoCam]] + " — " + K("camera") + " para trocar";
    atualizarInfoDirecao();
  }

  // ---------- laço principal ----------
  let ultimo = performance.now();
  const pularQuadros = modoTeste ? Number(params.get("pular")) || 0 : 0;
  const diag ={ quadros: 0, erros: [], eventos: [], infracoes: [] };
  window.addEventListener("error", (e) => diag.erros.push(e.message + " @" + (e.filename || "").split("/").pop() + ":" + e.lineno));

  function tratarEventos(ev) {
    for (const e of ev) {
      diag.eventos.push(e.tipo);
      if (e.tipo === "batida") {
        Audio3D.batida(e.impacto);
        cena.sacudir(Math.min(1, e.impacto / 3));
        if (modoMundo) MM.pontos = Math.max(0, MM.pontos - 100);
        avisar("💥 Batida! −100 pontos, +" + Math.round(e.dano) + "% de dano", "batida");
      } else if (e.tipo === "morreu" || e.tipo === "semCombustivel") { Audio3D.erro(); avisar(T(e.msg), "erro"); }
      else if (e.tipo === "partida") { Audio3D.clique(); avisar(e.msg, "ok", "partida", 1000); }
      else if (e.tipo === "falhou") terminouMal(e.motivo);
      else if (e.tipo === "concluido") {
        if (modoMundo) missaoCumprida(); else terminouBem(e.resultado);
      }
    }
  }

  function quadro(agora) {
    const dt = Math.min(0.05, Math.max(0, (agora - ultimo) / 1000));
    ultimo = agora;
    const c = sim.carro;
    const jogando = sim.estado === "jogando" && !pausado && !ConfigUI.aberta();
    if (jogando) {
      const ent = {
        acelerar: segurando("acelerar"), frear: segurando("frear"),
        esquerda: segurando("esquerda"), direita: segurando("direita"), embreagem: segurando("embreagem"),
      };
      tratarEventos(Fisica.passo(sim, ent, dt / 2).concat(Fisica.passo(sim, ent, dt / 2)));
      dicas(ent);
      if (modoMundo && sim.estado === "jogando") {
        for (const e of MM.regras.atualizar(c, sim.trafego.estado.tempo)) {
          MM.infracoes++; MM.pontos = Math.max(0, MM.pontos + e.pontos);
          diag.infracoes.push(e.msg);
          Audio3D.erro(); avisar("🚨 " + e.msg, "batida");
        }
        if (MM.missao) MM.tempoMissao += dt;
        if (MM.proximaEm > 0) { MM.proximaEm -= dt; if (MM.proximaEm <= 0) novaMissao(); }
        // posto: parado embaixo da cobertura enche o tanque
        MM.abastecendo = !!Mundo.noPosto(fase.mundo, c) && Math.abs(c.v) < 0.1 && c.combustivel < 100;
        if (MM.abastecendo) c.combustivel = Math.min(100, c.combustivel + 12 * dt);
      }
      tempoRota -= dt;
      if (tempoRota <= 0) {
        rota = modoMundo ? Mundo.rota(fase.mundo, c, fase.alvo) : Rota.rotaAteVaga(grade, c, fase.alvo);
        tempoRota = 0.5;
      }
      sensoresAtuais = Fisica.sensores(sim);
      const usarFrente = c.marcha !== "R" && c.v >= -0.05;
      const dSensor = usarFrente ? sensoresAtuais.frente : sensoresAtuais.tras;
      Audio3D.sensor(dSensor, Math.abs(c.v) < 4 && !!Fisica.RELACOES[c.marcha] && (c.marcha === "R" || c.marcha === "1"), dt);
      Audio3D.motor(c, true);
      // câmera volta sozinha para trás do carro quando o mouse fica parado e o carro anda
      if (cfg.mouse.recentrar && agora / 1000 - ultimoMouse > 1.5 && Math.abs(c.v) > 1 && !arrastando && document.pointerLockElement !== palco) {
        const k = Math.exp(-dt * 1.5);
        olhar.yaw *= k; olhar.pitch *= k;
      }
    } else {
      Audio3D.motor(c, false);
      Audio3D.sensor(9, false, dt);
    }
    if (sim.estado === "pronto" && !rota && fase.alvo) rota = modoMundo ? Mundo.rota(fase.mundo, c, fase.alvo) : Rota.rotaAteVaga(grade, c, fase.alvo);

    const sensorMin = c.marcha === "R" ? sensoresAtuais.tras : sensoresAtuais.frente;
    // ?pular=N (só nos testes sem placa de vídeo): desenha 1 a cada N quadros; a lógica roda em todos
    const desenhar = !pularQuadros || diag.quadros % pularQuadros === 0 || diag.quadros < 3;
    cena.atualizar(sim, dt, MODOS[modoCam], { rota, sensorMin, olhar });
    if (desenhar) cena.renderizar(MODOS[modoCam], c.marcha);
    minimapa.desenhar(sim, rota, agora / 1000);
    atualizarHUD();
    diag.quadros++;
    if (modoTeste && diag.quadros % 20 === 0) {
      $("diagnostico").textContent = "DIAG" + JSON.stringify({
        quadros: diag.quadros, erros: diag.erros, eventos: diag.eventos.slice(-8), infracoes: diag.infracoes, estado: sim.estado,
        carro: { x: +c.x.toFixed(2), z: +c.z.toFixed(2), v: +c.v.toFixed(2), marcha: c.marcha, rpm: Math.round(c.rpm) },
        trafego: sim.trafego ? sim.trafego.carros.length : 0, render: cena.info(),
      }) + "FIMDIAG";
    }
    if (modoTeste && diag.quadros ===(Number(params.get("foto")) || 100)) {
      // o navegador sem janela não captura o WebGL no print: copia para uma imagem comum
      const img = document.createElement("img");
      img.src = cena.renderer.domElement.toDataURL("image/png");
      img.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:0";
      $("palco").appendChild(img);
    }
    agendar(quadro);
  }
  // no navegador normal usa requestAnimationFrame; nos testes automáticos
  // (navegador sem janela) usa um relógio próprio de ~60 quadros/s
  const agendar = modoTeste ? (fn) => setTimeout(() => fn(performance.now()), 16) : requestAnimationFrame;
  agendar(quadro);

  // ---------- modo de teste (usado pelos testes automáticos) ----------
  if (modoTeste) {
    window.__jogo = {
      get sim() { return sim; }, cena, fase, diag, teclas, olhar, MM,
      get cfg() { return cfg; },
      get modoCam() { return MODOS[modoCam]; },
      get rota() { return rota; },
      comecar, reiniciar, novaMissao, abrirConfig,
    };
    // ?pos=x,z,graus  ?marcha=R  ?volante=0.4  ?olhar=yaw,pitch — só para capturas de tela
    if (params.get("pos")) {
      const [x, z, g] = params.get("pos").split(",").map(Number);
      Object.assign(sim.carro, { x, z, ang: (g * Math.PI) / 180 });
    }
    if (params.get("marcha")) sim.carro.marcha = params.get("marcha");
    if (params.get("volante")) sim.carro.direcao = Number(params.get("volante"));
    if (params.get("olhar")) { const [y, p] = params.get("olhar").split(",").map(Number); olhar.yaw = y; olhar.pitch = p; ultimoMouse = 1e9; }
    if (params.has("auto")) comecar();
    if (params.has("missao") && modoMundo) novaMissao();
    if (params.has("roteiro")) {
      const s = document.createElement("script");
      s.src = "js/" + (params.get("roteiro") || "teste-jogo") + ".js";
      document.body.appendChild(s);
    }
  }
})();
