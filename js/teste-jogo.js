// =====================================================================
//  ROTEIRO DE TESTE DO JOGO 3D (modo fases) — simula um jogador
//  apertando teclas e mexendo o mouse de verdade (eventos do navegador)
//  e confere se cada controle mudou o jogo.
//  Use: jogo.html?teste&fase=1&roteiro
// =====================================================================
(function () {
  "use strict";
  const J = window.__jogo;
  const linhas = [];
  let total = 0, passou = 0;
  const ok = (nome, cond, info) => { total++; if (cond) passou++; linhas.push((cond ? "✔ " : "✘ ") + nome + (info ? " — " + info : "")); };
  const tecla = (code, tipo) => document.dispatchEvent(new KeyboardEvent(tipo || "keydown", { code, key: code, bubbles: true }));
  const solta = (code) => tecla(code, "keyup");
  const aperta = (code) => { tecla(code, "keydown"); tecla(code, "keyup"); };
  const $ = (id) => document.getElementById(id);
  const hudMarcha = () => { const el = document.querySelector(".marcha.ativa"); return el ? el.dataset.m : "?"; };
  const c = () => J.sim.carro;
  const f2 = (n) => (Math.round(n * 100) / 100).toString();
  const kmh = () => f2(Math.abs(c().v) * 3.6) + " km/h";
  let x0 = 0, z0 = 0, eventosAntes = 0, rotCam = 0;
  function arrastar(dx, dy) {
    $("palco").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 600, clientY: 300 }));
    window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, movementX: dx, movementY: dy }));
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  }
  localStorage.removeItem("estacionaAi3d.config");   // começa com as teclas padrão

  const passos = [
    [300, () => aperta("Enter")],
    [600, () => { ok("Enter fecha as instruções e começa", J.sim.estado === "jogando"); aperta("Space"); }],
    [800, () => { ok("Espaço solta o freio de mão (HUD apaga o aviso)", !c().freioMao && !$("indFreio").classList.contains("ligado")); aperta("KeyE"); }],
    [1000, () => { ok("E sem embreagem NÃO troca a marcha", c().marcha === "P"); tecla("KeyQ"); }],
    [1150, () => {
      ok("Segurar Q aperta a embreagem (HUD acende)", c().embreagem && $("indEmbreagem").classList.contains("embr"));
      aperta("KeyE");
    }],
    [1300, () => {
      ok("Q + E engata a 1ª (HUD mostra 1)", c().marcha === "1" && hudMarcha() === "1" && $("marchaGrande").textContent === "1");
      x0 = c().x; tecla("ArrowUp");
    }],
    [2000, () => {
      ok("Com a embreagem apertada, acelerar só sobe o giro", Math.abs(c().x - x0) < 0.01 && c().rpm > 2500, "giro " + Math.round(c().rpm) + " rpm, " + kmh());
      solta("KeyQ");
    }],
    [3600, () => {
      ok("Soltar Q acopla a 1ª e ↑ leva o carro para frente", c().v > 3 && c().x - x0 > 2, kmh() + ", andou " + f2(c().x - x0) + " m");
      ok("Velocímetro e conta-giros do HUD acompanham", Math.abs(parseInt($("vel").textContent, 10) - c().v * 3.6) < 3 && parseInt($("rpmTxt").textContent, 10) > 2000,
        $("vel").textContent + " km/h, " + $("rpmTxt").textContent + " rpm");
      tecla("KeyQ"); aperta("KeyE");
    }],
    [3750, () => { ok("Andando: Q + E sobe para a 2ª", c().marcha === "2" && hudMarcha() === "2"); solta("KeyQ"); }],
    [4600, () => { solta("ArrowUp"); tecla("ArrowRight"); }],
    [5300, () => {
      ok("→ vira as rodas para a direita", c().direcao > 0.3, f2(c().direcao * 180 / Math.PI) + "° nas rodas");
      ok("Volante 3D gira junto com as rodas", Math.abs(J.cena.volanteAngulo() - (c().direcao / Fisica.CARRO.direcaoMax) * Fisica.MOTOR.giroVolanteMax) < 0.01 && J.cena.volanteAngulo() > 3,
        f2(J.cena.volanteAngulo() * 180 / Math.PI) + "° no volante");
      solta("ArrowRight");
    }],
    [7000, () => {
      ok("Soltando →, o volante volta sozinho ao centro", Math.abs(c().direcao) < 0.02, f2(c().direcao * 180 / Math.PI) + "°");
      eventosAntes = J.diag.eventos.length;
      tecla("ArrowDown");
    }],
    [9500, () => {
      solta("ArrowDown");
      ok("↓ freia até parar", c().v === 0);
      ok("Parar em 2ª sem embreagem faz o motor morrer (aviso no HUD)", !c().motorLigado && J.diag.eventos.slice(eventosAntes).includes("morreu") && $("indMotor").classList.contains("motorOff"));
      tecla("KeyQ");
    }],
    [9700, () => {
      ok("Pisar na embreagem dá partida no motor", c().motorLigado);
      aperta("KeyW");
    }],
    [9850, () => { ok("Q + W reduz para a 1ª", c().marcha === "1"); aperta("KeyR"); }],
    [10000, () => {
      ok("Q + R engata a ré com o carro parado (HUD mostra R)", c().marcha === "R" && hudMarcha() === "R");
      solta("KeyQ"); x0 = c().x; z0 = c().z; tecla("ArrowUp");
    }],
    [11500, () => {
      solta("ArrowUp");
      const fx = Math.cos(c().ang), fz = Math.sin(c().ang);
      const andou = (c().x - x0) * fx + (c().z - z0) * fz;
      ok("Em R, ↑ leva o carro para trás", c().v < -0.5 && andou < -0.5, kmh() + ", andou " + f2(andou) + " m");
      tecla("ArrowDown");
    }],
    [12800, () => { solta("ArrowDown"); aperta("KeyP"); }],
    [13000, () => {
      ok("P engata o estacionamento com o carro parado", c().marcha === "P" && hudMarcha() === "P");
      // ----- configurações: trocar a tecla de reduzir para Z -----
      J.abrirConfig();
    }],
    [13200, () => {
      ok("Tela de configurações abre", !!$("telaConfig"));
      document.querySelector('#telaConfig button[data-acao="reduzir"]').click();
    }],
    [13300, () => { tecla("KeyZ"); }],
    [13400, () => {
      ok("Clicar e apertar Z troca a tecla de reduzir", document.querySelector('#telaConfig button[data-acao="reduzir"]').textContent === "Z");
      const s = document.getElementById("cfgSens"); s.value = "2"; s.oninput();
      $("cfgFechar").click();
    }],
    [13600, () => {
      const salvo = JSON.parse(localStorage.getItem("estacionaAi3d.config") || "{}");
      ok("Configuração salva (tecla e sensibilidade do mouse)", salvo.teclas && salvo.teclas.reduzir === "KeyZ" && salvo.mouse.sensibilidade === 2 && !$("telaConfig"));
      ok("Lista de controles da tela usa a nova tecla", /Z/.test($("iControles").textContent));
      tecla("KeyQ"); aperta("KeyE");
    }],
    [13750, () => { aperta("KeyZ"); }],
    [13900, () => {
      ok("Q + Z (nova tecla) reduz a marcha 1 → N", c().marcha === "N");
      solta("KeyQ");
      // ----- mouse: arrastar para olhar em volta -----
      rotCam = J.cena.cameras.interna.rotation.y;
      arrastar(220, -40);
    }],
    [14100, () => {
      ok("Mouse olha para os lados e para cima (sensibilidade 2x)", J.olhar.yaw > 1 && J.olhar.pitch > 0.1 && Math.abs(J.cena.cameras.interna.rotation.y - rotCam) > 1,
        "giro " + f2(J.olhar.yaw * 180 / Math.PI) + "°, inclinação " + f2(J.olhar.pitch * 180 / Math.PI) + "°");
      aperta("KeyC");
      arrastar(220, 0);
    }],
    [14300, () => {
      const cam = J.cena.cameras.externa.position, car = c();
      // câmera externa orbitou: com o olhar virado para a direita ela fica do lado esquerdo do carro
      const lado = -(cam.x - car.x) * Math.sin(car.ang) + (cam.z - car.z) * Math.cos(car.ang);
      ok("C troca para a câmera externa, que gira em volta do carro com o mouse", J.modoCam === "externa" && lado < -1, "lado " + f2(lado) + " m");
      aperta("KeyC");
    }],
    [14500, () => { ok("C troca para a vista aérea", J.modoCam === "aerea"); aperta("KeyC"); }],
    [14700, () => {
      ok("C volta para a câmera interna", J.modoCam === "interna");
      ok("Minimapa recebeu uma rota até a vaga", J.rota && J.rota.length >= 2, J.rota ? J.rota.length + " pontos" : "sem rota");
      aperta("Backspace");
    }],
    [15000, () => {
      const i = J.fase.inicio;
      ok("Backspace reinicia a fase (posição, P e freio de mão)", Math.hypot(c().x - i.x, c().z - i.z) < 0.05 && c().marcha === "P" && c().freioMao);
      aperta("Escape");
    }],
    [15200, () => { ok("Esc pausa o jogo", !$("telaPausa").classList.contains("escondida")); aperta("Escape"); }],
    [15400, () => {
      ok("Esc de novo continua", $("telaPausa").classList.contains("escondida"));
      const info = J.cena.info();
      ok("Renderizou sem erros de JavaScript", J.diag.quadros > 20 && J.diag.erros.length === 0,
        J.diag.quadros + " quadros, " + info.chamadas + " chamadas de desenho" + (J.diag.erros.length ? " ERROS: " + J.diag.erros.join(" | ") : ""));
      localStorage.removeItem("estacionaAi3d.config");
      const saida = document.createElement("pre");
      saida.id = "roteiro";
      saida.textContent = "ROTEIRO " + passou + "/" + total + "\n" + linhas.join("\n") + "\nFIMROTEIRO";
      document.body.appendChild(saida);
      document.title = "ROTEIRO " + passou + "/" + total;
    }],
  ];
  for (const [t, fn] of passos) setTimeout(fn, t);
})();
