// =====================================================================
//  TELA DE CONFIGURAÇÕES — trocar teclas, sensibilidade do mouse etc.
//  Usada no menu e dentro do jogo (pausa).
// =====================================================================
(function (global) {
  "use strict";
  let aberta = false;

  const CSS = `
  .cfgFundo { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; background: rgba(5,8,14,0.78); font-family: "Segoe UI", Arial, sans-serif; }
  .cfgCaixa { width: min(680px, 94vw); max-height: 92vh; overflow: auto; background: #0f1724; color: #e8eef6; border: 1px solid rgba(255,255,255,0.12); border-radius: 18px; padding: 24px 28px; box-shadow: 0 30px 60px rgba(0,0,0,0.5); }
  .cfgCaixa h1 { font-size: 26px; margin-bottom: 4px; }
  .cfgCaixa h2 { font-size: 15px; color: #f2b705; margin: 18px 0 8px; text-transform: uppercase; letter-spacing: 1px; }
  .cfgCaixa p.sub { color: #9fb0c4; font-size: 14px; }
  .cfgLinha { display: flex; align-items: center; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 15px; }
  .cfgTecla { min-width: 120px; padding: 7px 12px; border-radius: 8px; border: 1px solid #3a4a62; background: #1a2638; color: #fff; font-weight: 800; font-size: 14px; cursor: pointer; font-family: inherit; }
  .cfgTecla:hover { border-color: #f2b705; }
  .cfgTecla.esperando { background: #f2b705; color: #111; animation: cfgPisca 0.8s infinite; }
  @keyframes cfgPisca { 50% { opacity: 0.6; } }
  .cfgCaixa input[type=range] { width: 220px; accent-color: #f2b705; }
  .cfgCaixa input[type=checkbox] { width: 18px; height: 18px; accent-color: #f2b705; }
  .cfgBotoes { display: flex; gap: 10px; margin-top: 20px; }
  .cfgBotoes button { flex: 1; padding: 12px; font-size: 16px; font-weight: 800; border: none; border-radius: 12px; cursor: pointer; font-family: inherit; }
  .cfgOk { background: #f2b705; color: #111; box-shadow: 0 4px 0 #a87f00; }
  .cfgSec { background: #2a3a52; color: #e8eef6; box-shadow: 0 4px 0 #18233a; }
  .cfgAviso { min-height: 20px; color: #29d3ff; font-size: 14px; margin-top: 10px; }`;

  function abrir(cfg, aoFechar) {
    if (aberta) return;
    aberta = true;
    if (!document.getElementById("cfgEstilo")) {
      const st = document.createElement("style"); st.id = "cfgEstilo"; st.textContent = CSS; document.head.appendChild(st);
    }
    const fundo = document.createElement("div");
    fundo.className = "cfgFundo";
    fundo.id = "telaConfig";
    fundo.innerHTML = `
      <div class="cfgCaixa">
        <h1>⚙️ Configurações</h1>
        <p class="sub">Clique em um comando e aperte a nova tecla. Tudo fica salvo automaticamente.</p>
        <h2>Teclas</h2>
        <div id="cfgTeclas"></div>
        <h2>Mouse (câmera)</h2>
        <div class="cfgLinha"><span>Sensibilidade: <b id="cfgSensTxt"></b></span><input type="range" id="cfgSens" min="0.2" max="3" step="0.1"></div>
        <div class="cfgLinha"><span>Inverter eixo vertical</span><input type="checkbox" id="cfgInv"></div>
        <div class="cfgLinha"><span>Câmera volta para trás do carro sozinha</span><input type="checkbox" id="cfgRec"></div>
        <div class="cfgAviso" id="cfgAviso"></div>
        <div class="cfgBotoes">
          <button class="cfgSec" id="cfgPadrao">Restaurar padrão</button>
          <button class="cfgOk" id="cfgFechar">Salvar e fechar</button>
        </div>
      </div>`;
    document.body.appendChild(fundo);
    const $ = (id) => fundo.querySelector("#" + id);
    let esperando = null;

    function desenhar() {
      $("cfgTeclas").innerHTML = "";
      for (const a of Config.ACOES) {
        const linha = document.createElement("div");
        linha.className = "cfgLinha";
        linha.innerHTML = "<span>" + a.nome + "</span>";
        const b = document.createElement("button");
        b.className = "cfgTecla" + (esperando === a.id ? " esperando" : "");
        b.dataset.acao = a.id;
        b.textContent = esperando === a.id ? "Aperte uma tecla…" : Config.nomeTecla(cfg.teclas[a.id]);
        b.onclick = () => { esperando = a.id; desenhar(); };
        linha.appendChild(b);
        $("cfgTeclas").appendChild(linha);
      }
      $("cfgSens").value = cfg.mouse.sensibilidade;
      $("cfgSensTxt").textContent = Number(cfg.mouse.sensibilidade).toFixed(1) + "x";
      $("cfgInv").checked = !!cfg.mouse.inverterY;
      $("cfgRec").checked = !!cfg.mouse.recentrar;
    }

    function capturar(e) {
      if (!esperando) {
        if (e.code === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); fechar(); }
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === "Escape") { esperando = null; desenhar(); $("cfgAviso").textContent = "Cancelado."; return; }
      const acao = esperando;
      const trocou = Config.definirTecla(cfg, acao, e.code);
      const nome = Config.ACOES.find((a) => a.id === acao).nome;
      $("cfgAviso").textContent = nome + " agora é " + Config.nomeTecla(e.code) +
        (trocou ? ". (" + Config.ACOES.find((a) => a.id === trocou).nome + " passou para " + Config.nomeTecla(cfg.teclas[trocou]) + ")" : ".");
      esperando = null;
      desenhar();
    }
    window.addEventListener("keydown", capturar, true);
    window.addEventListener("keyup", bloquear, true);
    function bloquear(e) { e.stopImmediatePropagation(); }

    $("cfgSens").oninput = () => { cfg.mouse.sensibilidade = Number($("cfgSens").value); Config.salvar(cfg); desenhar(); };
    $("cfgInv").onchange = () => { cfg.mouse.inverterY = $("cfgInv").checked; Config.salvar(cfg); };
    $("cfgRec").onchange = () => { cfg.mouse.recentrar = $("cfgRec").checked; Config.salvar(cfg); };
    $("cfgPadrao").onclick = () => { Config.restaurar(cfg); esperando = null; desenhar(); $("cfgAviso").textContent = "Controles padrão restaurados."; };
    $("cfgFechar").onclick = fechar;

    function fechar() {
      window.removeEventListener("keydown", capturar, true);
      window.removeEventListener("keyup", bloquear, true);
      Config.salvar(cfg);
      fundo.remove();
      aberta = false;
      if (aoFechar) aoFechar(cfg);
    }
    desenhar();
  }

  global.ConfigUI = { abrir, aberta: () => aberta };
})(window);
