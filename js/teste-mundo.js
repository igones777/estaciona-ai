// =====================================================================
//  ROTEIRO DE TESTE DO MUNDO ABERTO — dirige pela cidade com eventos de
//  teclado de verdade e confere trânsito, PARE, missão e posto.
//  Use: jogo.html?teste&modo=mundo&roteiro=teste-mundo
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
  const c = () => J.sim.carro;
  const f2 = (n) => (Math.round(n * 100) / 100).toString();
  const andouTrafego = () => J.sim.trafego.carros.reduce((s, m) => s + m.andou, 0);
  let trafego0 = 0, comb0 = 0;
  localStorage.removeItem("estacionaAi3d.config");

  const passos = [
    [300, () => aperta("Enter")],
    [800, () => {
      ok("Mundo aberto começa com a cidade e o trânsito", J.sim.estado === "jogando" && J.sim.trafego.carros.length >= 10 && J.fase.mundo.nos.length === 25,
        J.sim.trafego.carros.length + " carros na cidade");
      ok("Painel avisa o PARE à frente", /PARE a \d+ m/.test($("infoDirecao").textContent), $("infoDirecao").textContent.split("📍")[0]);
      trafego0 = andouTrafego(); comb0 = c().combustivel;
      aperta("Space"); tecla("KeyQ"); aperta("KeyE");
    }],
    [950, () => { solta("KeyQ"); tecla("ArrowUp"); }],
    [3400, () => { tecla("KeyQ"); aperta("KeyE"); }],
    [3550, () => { ok("Q + E passa para a 2ª andando", c().marcha === "2"); solta("KeyQ"); }],
    [4200, () => {
      ok("Carros da cidade estão circulando", andouTrafego() - trafego0 > 60, f2(andouTrafego() - trafego0) + " m percorridos pelo trânsito");
    }],
    [9500, () => {
      solta("ArrowUp");
      const passouCruz = c().x > J.fase.mundo.nos[6].x + 5;
      ok("Passar direto pelo PARE sem parar gera infração (−50)", passouCruz && J.MM.infracoes >= 1 && J.diag.infracoes.some((m) => /PARE/.test(m)),
        "x=" + f2(c().x) + ", infrações: " + J.diag.infracoes.join(" | "));
      ok("Combustível diminui dirigindo", c().combustivel < comb0, f2(comb0 - c().combustivel) + "% gastos");
      tecla("ArrowDown"); tecla("KeyQ");   // freia com a embreagem apertada (não deixa o motor morrer)
    }],
    [11500, () => {
      solta("ArrowDown"); solta("KeyQ");
      ok("Freou até parar com a embreagem apertada: motor continua ligado", c().v === 0 && c().motorLigado);
      // ----- posto: parado embaixo da cobertura enche o tanque -----
      const p = J.fase.mundo.postos[0];
      Object.assign(c(), { x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 + 4, ang: 0, v: 0, combustivel: 40 });
    }],
    [13000, () => {
      ok("No posto, parado, o tanque enche e o HUD mostra 'Abastecendo'", c().combustivel > 50 && /Abastecendo/.test($("infoDirecao").textContent), f2(c().combustivel) + "%");
      aperta("KeyN");
    }],
    [13200, () => {
      const a = J.fase.alvo;
      ok("N cria uma missão com vaga marcada e rota pelas ruas", !!a && J.rota && J.rota.length >= 3 && /Estacione/.test($("objetivo").textContent),
        a ? a.nome + " (rota com " + J.rota.length + " pontos)" : "sem missão");
      // leva o carro até a vaga para testar a conclusão
      Object.assign(c(), { x: a.x, z: a.z, ang: a.ang + (a.sentido === "re" ? Math.PI : 0), v: 0, direcao: 0 });
    }],
    [13500, () => { aperta("KeyP"); }],
    [14500, () => {
      ok("Na vaga, P conclui a missão e soma pontos", J.MM.missoes === 1 && J.fase.alvo === null && J.MM.pontos > 0,
        "missões " + J.MM.missoes + ", pontos " + J.MM.pontos);
      ok("HUD mostra missões e infrações", $("missoes").textContent === "1" && Number($("infracoes").textContent) >= 1);
      const info = J.cena.info();
      ok("Cidade renderizou sem erros de JavaScript", J.diag.quadros > 20 && J.diag.erros.length === 0,
        J.diag.quadros + " quadros, " + info.chamadas + " chamadas de desenho" + (J.diag.erros.length ? " ERROS: " + J.diag.erros.join(" | ") : ""));
      const saida = document.createElement("pre");
      saida.id = "roteiro";
      saida.textContent = "ROTEIRO " + passou + "/" + total + "\n" + linhas.join("\n") + "\nFIMROTEIRO";
      document.body.appendChild(saida);
      document.title = "ROTEIRO " + passou + "/" + total;
    }],
  ];
  for (const [t, fn] of passos) setTimeout(fn, t);
})();
