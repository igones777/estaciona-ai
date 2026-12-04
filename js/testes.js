// =====================================================================
//  TESTES AUTOMÁTICOS — abra testes.html no navegador.
//  Testa câmbio manual, embreagem, motor, física, colisões, avaliação
//  da vaga, as 30 fases, as configurações, o mundo aberto e o trânsito.
// =====================================================================
(function () {
  "use strict";
  const F = Fisica, PI = Math.PI;
  const resultados = [];

  function teste(nome, fn) {
    try { resultados.push({ nome, ok: true, info: fn() || "" }); }
    catch (e) { resultados.push({ nome, ok: false, info: e.message }); }
  }
  function afirmar(cond, msg) { if (!cond) throw new Error(msg); }
  const fmt = (n) => (Math.round(n * 100) / 100).toString();
  const NADA = {};

  function faseVazia(extras) {
    return Object.assign({
      id: 0, limites: { x0: -300, z0: -300, x1: 300, z1: 300 },
      obstaculos: [], moveis: [], vagas: [],
      alvo: { x: 250, z: 250, ang: 0, comp: 5.5, larg: 2.6, sentido: "qualquer", entrada: { x: 240, z: 250 } },
      inicio: { x: 0, z: 0, ang: 0 }, tolerancia: 10, tempoPar: 60,
    }, extras || {});
  }
  function novaSim(fase, opcoes) { const s = F.criarSimulacao(fase, opcoes); F.iniciar(s); return s; }
  function rodar(sim, ent, segundos, aCada) {
    const dt = 1 / 60, ev = [];
    for (let t = 0; t < segundos; t += dt) { ev.push(...F.passo(sim, ent, dt)); if (aCada) aCada(sim, t); }
    return ev;
  }
  // Pisa na embreagem, engata a marcha pedida e solta a embreagem
  function engatar(sim, marcha) {
    const c = sim.carro;
    c.embreagem = true;
    if (marcha === "R") F.engatarRe(c);
    else if (marcha === "P") F.engatarP(c);
    else for (let i = 0; i < 9 && c.marcha !== marcha; i++) {
      const alvo = marcha === "N" ? -1 : Number(marcha), atual = isNaN(Number(c.marcha)) ? 0 : Number(c.marcha);
      if (alvo === -1 || alvo < atual) F.reduzirMarcha(c); else F.subirMarcha(c);
    }
    if (c.marcha !== marcha) throw new Error("não conseguiu engatar " + marcha + " (está em " + c.marcha + ")");
    rodar(sim, { embreagem: true }, 0.15);
  }
  const soltarFreio = (s) => { s.carro.freioMao = false; };

  // ------------------------- CÂMBIO MANUAL -------------------------
  teste("Câmbio: sem embreagem não troca a marcha", () => {
    const c = novaSim(faseVazia()).carro;
    c.marcha = "N";
    const r = F.subirMarcha(c);
    afirmar(!r.ok && r.arranhou && c.marcha === "N", "trocou sem embreagem");
    return r.msg;
  });
  teste("Câmbio: embreagem + subir vai de N até a 6ª", () => {
    const c = novaSim(faseVazia()).carro;
    c.marcha = "N"; c.embreagem = true;
    const seq = [];
    for (let i = 0; i < 7; i++) { F.subirMarcha(c); seq.push(c.marcha); }
    afirmar(seq.join("") === "1234566", seq.join(","));
    return "N → " + seq.slice(0, 6).join(" → ");
  });
  teste("Câmbio: embreagem + reduzir desce 3 → 2 → 1 → N", () => {
    const c = novaSim(faseVazia()).carro;
    c.marcha = "3"; c.embreagem = true;
    const seq = [];
    for (let i = 0; i < 3; i++) { F.reduzirMarcha(c); seq.push(c.marcha); }
    afirmar(seq.join("") === "21N", seq.join(","));
  });
  teste("Câmbio: não reduz para uma marcha curta demais na velocidade atual", () => {
    const c = novaSim(faseVazia()).carro;
    c.marcha = "4"; c.embreagem = true; c.v = 70 / 3.6;
    F.reduzirMarcha(c);                    // 4 → 3 (68 km/h máx) deve ser recusado
    afirmar(c.marcha === "4", "reduziu para " + c.marcha);
  });
  teste("Ré: precisa de embreagem e carro parado", () => {
    const c = novaSim(faseVazia()).carro;
    c.marcha = "N";
    afirmar(!F.engatarRe(c).ok, "engatou sem embreagem");
    c.embreagem = true; c.v = 3;
    afirmar(!F.engatarRe(c).ok, "engatou andando");
    c.v = 0;
    afirmar(F.engatarRe(c).ok && c.marcha === "R", "não engatou parado");
  });
  teste("P: só engata com o carro parado", () => {
    const c = novaSim(faseVazia()).carro;
    c.marcha = "2"; c.v = 4;
    afirmar(!F.engatarP(c).ok, "engatou P andando");
    c.v = 0;
    afirmar(F.engatarP(c).ok && c.marcha === "P", "não engatou P parado");
  });

  // ------------------------- EMBREAGEM E MOTOR -------------------------
  teste("Embreagem apertada: acelerar não move o carro (motor desacoplado)", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "1");
    rodar(s, { embreagem: true, acelerar: true }, 2);
    afirmar(Math.abs(s.carro.v) < 1e-6, "v=" + s.carro.v);
    afirmar(s.carro.rpm > 3000, "motor não subiu o giro: " + Math.round(s.carro.rpm));
    return "giro em falso: " + Math.round(s.carro.rpm) + " rpm";
  });
  teste("Embreagem: ao soltar, acopla aos poucos (≈0,5 s)", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "1");
    afirmar(s.carro.acoplamento < 0.1, "não desacoplou");
    rodar(s, NADA, 0.2);
    const meio = s.carro.acoplamento;
    rodar(s, NADA, 0.4);
    afirmar(meio > 0.2 && meio < 0.8 && s.carro.acoplamento === 1, "meio=" + fmt(meio) + " fim=" + fmt(s.carro.acoplamento));
  });
  teste("1ª marcha: sem acelerar o carro anda devagar; acelerando chega a ~24 km/h", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "1");
    rodar(s, NADA, 4);
    const lento = s.carro.v;
    rodar(s, { acelerar: true }, 10);
    const kmh = s.carro.v * 3.6;
    afirmar(lento > 1 && lento < 1.5 && kmh > 20 && kmh < 25, "lento=" + fmt(lento) + " máx=" + fmt(kmh));
    return "lento " + fmt(lento * 3.6) + " km/h, máximo " + fmt(kmh) + " km/h";
  });
  teste("Trocando de marcha até a 6ª passa de 100 km/h", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "1");
    let trocas = 0;
    rodar(s, { acelerar: true }, 40, (sim) => {
      const c = sim.carro, rel = F.RELACOES[c.marcha];
      if (rel && c.marcha !== "6" && c.v > rel.vmax * 0.92) { engatar(sim, String(Number(c.marcha) + 1)); trocas++; }
    });
    const kmh = s.carro.v * 3.6;
    afirmar(s.carro.marcha === "6" && kmh > 100, "marcha " + s.carro.marcha + " a " + fmt(kmh));
    return trocas + " trocas, " + fmt(kmh) + " km/h";
  });
  teste("Motor morre ao sair em 3ª; pisar na embreagem dá partida", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "3");
    const ev = rodar(s, { acelerar: true }, 1.5);
    afirmar(!s.carro.motorLigado && ev.some((e) => e.tipo === "morreu"), "não morreu");
    const ev2 = rodar(s, { embreagem: true }, 0.5);
    afirmar(s.carro.motorLigado && ev2.filter((e) => e.tipo === "partida").length === 1 && !ev2.some((e) => e.tipo === "morreu"), "partida instável: " + ev2.map((e) => e.tipo).join(","));
  });
  teste("Ré: R + acelerar anda para trás (até 16 km/h)", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "R");
    rodar(s, { acelerar: true }, 8);
    const kmh = -s.carro.v * 3.6;
    afirmar(s.carro.x < -5 && kmh > 13 && kmh <= 16.5, "x=" + fmt(s.carro.x) + " v=" + fmt(kmh));
    return fmt(kmh) + " km/h de ré";
  });
  teste("Freio para o carro; freio de mão segura mesmo acelerando", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "1");
    rodar(s, { acelerar: true }, 3);
    rodar(s, { frear: true }, 2);
    afirmar(s.carro.v === 0, "freio: v=" + s.carro.v);
    s.carro.freioMao = true;
    rodar(s, { acelerar: true }, 2);
    afirmar(s.carro.v === 0, "freio de mão: v=" + s.carro.v);
  });
  teste("Neutro e P: acelerar não move o carro", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    s.carro.marcha = "N";
    rodar(s, { acelerar: true }, 2);
    afirmar(s.carro.v === 0, "N andou");
    s.carro.marcha = "P";
    rodar(s, { acelerar: true }, 2);
    afirmar(s.carro.v === 0, "P andou");
  });
  teste("Combustível: gasta acelerando; vazio desliga o motor", () => {
    const s = novaSim(faseVazia(), { consumo: true }); soltarFreio(s);
    engatar(s, "1");
    rodar(s, { acelerar: true }, 10);
    const gasto = 100 - s.carro.combustivel;
    afirmar(gasto > 0.3 && gasto < 2, "gasto=" + fmt(gasto));
    s.carro.combustivel = 0.01;
    const ev = rodar(s, { acelerar: true }, 1);
    afirmar(!s.carro.motorLigado && ev.some((e) => e.tipo === "semCombustivel"), "motor seguiu ligado");
    return "10 s acelerando gastaram " + fmt(gasto) + "%";
  });

  // ------------------------- VOLANTE -------------------------
  teste("Volante: → vira as rodas e o carro para a direita", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "1");
    rodar(s, { acelerar: true, direita: true }, 1.5);
    afirmar(s.carro.direcao > 0.5 && s.carro.ang > 0.2, "direcao=" + fmt(s.carro.direcao) + " ang=" + fmt(s.carro.ang));
  });
  teste("Volante: ← vira para a esquerda", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "1");
    rodar(s, { acelerar: true, esquerda: true }, 1.5);
    afirmar(s.carro.direcao < -0.5 && s.carro.ang < -0.2, "ang=" + fmt(s.carro.ang));
  });
  teste("Volante: volta ao centro suavemente ao soltar", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "1");
    rodar(s, { direita: true }, 1);
    const cheio = s.carro.direcao;
    rodar(s, NADA, 0.4);
    const meio = s.carro.direcao;
    rodar(s, NADA, 3);
    afirmar(meio > 0 && meio < cheio && s.carro.direcao === 0, "cheio=" + fmt(cheio) + " meio=" + fmt(meio) + " fim=" + fmt(s.carro.direcao));
  });
  teste("Volante: raio de giro realista (4 a 6 m)", () => {
    const s = novaSim(faseVazia()); soltarFreio(s);
    engatar(s, "1");
    s.carro.direcao = F.CARRO.direcaoMax;
    let minX = 0, maxX = 0;
    rodar(s, { direita: true }, 30, (sim) => { minX = Math.min(minX, sim.carro.x); maxX = Math.max(maxX, sim.carro.x); });
    const raio = (maxX - minX) / 2;
    afirmar(raio > 4 && raio < 6, "raio=" + fmt(raio));
    return "raio " + fmt(raio) + " m";
  });

  // ------------------------- COLISÕES -------------------------
  function faseComParede() {
    return faseVazia({ obstaculos: [{ tipo: "parede", x: 12, z: 0, ang: 0, comp: 1, larg: 10, alt: 2 }] });
  }
  teste("Colisão: bater na parede conta batida, dá dano e não atravessa", () => {
    const s = novaSim(faseComParede()); soltarFreio(s);
    engatar(s, "1");
    const ev = rodar(s, { acelerar: true }, 6);
    const batidas = ev.filter((e) => e.tipo === "batida");
    afirmar(batidas.length >= 1 && s.carro.dano > 0, "sem batida");
    afirmar(s.carro.x + F.CARRO.comp / 2 <= 11.5 + 0.02, "atravessou");
    return batidas.length + " batida(s), dano " + fmt(s.carro.dano) + "%";
  });
  teste("Colisão: dano 100% = fase perdida", () => {
    const s = novaSim(faseComParede()); soltarFreio(s);
    s.carro.dano = 99;
    engatar(s, "1");
    rodar(s, { acelerar: true }, 6);
    afirmar(s.estado === "falhou", "estado=" + s.estado);
  });
  teste("Pedestres e carros param quando o jogador está na frente", () => {
    const fase = faseVazia({ moveis: [{ tipo: "carro", modelo: "sedan", caminho: [{ x: -20, z: 0 }, { x: 20, z: 0 }], vel: 4, modo: "vaivem", comp: 4.5, larg: 1.8 }] });
    const s = novaSim(fase);
    rodar(s, NADA, 8);
    afirmar(s.moveis[0].parado, "não parou");
  });
  teste("Pedestre: atropelar = fase perdida", () => {
    const fase = faseVazia({ moveis: [{ tipo: "pessoa", caminho: [{ x: 8, z: 0 }, { x: 8.1, z: 0 }], vel: 0.01, modo: "vaivem", comp: 0.5, larg: 0.6 }] });
    const s = novaSim(fase); soltarFreio(s);
    engatar(s, "1");
    rodar(s, { acelerar: true }, 5);
    afirmar(s.estado === "falhou", "estado=" + s.estado);
  });

  // ------------------------- VAGA / PONTUAÇÃO -------------------------
  function colocarNaVaga(s, inverter) {
    const a = s.fase.alvo;
    Object.assign(s.carro, { x: a.x, z: a.z, ang: a.ang + (inverter ? PI : 0), v: 0 });
  }
  teste("Vaga: parado, alinhado e em P = concluído com 3 estrelas", () => {
    const s = novaSim(Fases.lista[0]);
    colocarNaVaga(s, false);
    const ev = rodar(s, NADA, 1);
    const r = ev.find((e) => e.tipo === "concluido").resultado;
    afirmar(r.estrelas === 3 && r.precisao === 100, "estrelas=" + r.estrelas);
    return r.pontos + " pontos";
  });
  teste("Vaga: só conclui em P (em N não)", () => {
    const s = novaSim(Fases.lista[0]);
    colocarNaVaga(s, false);
    s.carro.marcha = "N";
    rodar(s, NADA, 1.5);
    afirmar(s.estado === "jogando", "concluiu em N");
    F.engatarP(s.carro);
    rodar(s, NADA, 1);
    afirmar(s.estado === "concluido", "não concluiu em P");
  });
  teste("Vaga: fase de ré não aceita o carro de frente", () => {
    const s = novaSim(Fases.lista[2]);
    colocarNaVaga(s, false);
    rodar(s, NADA, 1);
    afirmar(s.estado === "jogando" && s.vaga.sentidoErrado, "aceitou de frente");
    colocarNaVaga(s, true);
    rodar(s, NADA, 1);
    afirmar(s.estado === "concluido", "não aceitou de ré");
  });
  teste("Pontuação: batidas reduzem pontos e estrelas", () => {
    const s = novaSim(Fases.lista[0]);
    colocarNaVaga(s, false);
    s.carro.batidas = 2; s.carro.dano = 20;
    const r = rodar(s, NADA, 1).find((e) => e.tipo === "concluido").resultado;
    afirmar(r.estrelas === 1 && r.pontos === 1000 - 200 - 60 + 500, "estrelas=" + r.estrelas + " pontos=" + r.pontos);
  });
  teste("Sensores: medem a distância até a parede", () => {
    const s = novaSim(faseComParede());
    s.carro.x = 11.5 - F.CARRO.comp / 2 - 0.8;
    const d = F.sensores(s);
    afirmar(Math.abs(d.frente - 0.8) < 0.01 && d.tras >= 2.99, "frente=" + fmt(d.frente));
  });

  // ------------------------- CONFIGURAÇÕES -------------------------
  teste("Configurações: trocar tecla, trocar de lugar se repetida, salvar e restaurar", () => {
    const original = localStorage.getItem("estacionaAi3d.config");
    try {
      const cfg = Config.restaurar(Config.carregar());
      Config.definirTecla(cfg, "reduzir", "KeyZ");
      const outra = Config.definirTecla(cfg, "embreagem", "KeyE"); // E era do "subir"
      afirmar(outra === "subir" && cfg.teclas.subir === "KeyQ", "não trocou de lugar");
      cfg.mouse.sensibilidade = 2.3; Config.salvar(cfg);
      const lida = Config.carregar();
      afirmar(lida.teclas.reduzir === "KeyZ" && lida.teclas.embreagem === "KeyE" && lida.mouse.sensibilidade === 2.3, "não salvou");
      afirmar(Config.acaoDaTecla(lida, "KeyE") === "embreagem", "acaoDaTecla errada");
      Config.restaurar(lida);
      afirmar(Config.carregar().teclas.embreagem === "KeyQ", "não restaurou");
      afirmar(Config.textoComTeclas(Config.carregar(), "{embreagem} + {subir}") === "Q + E", "texto");
    } finally {
      if (original === null) localStorage.removeItem("estacionaAi3d.config"); else localStorage.setItem("estacionaAi3d.config", original);
    }
  });

  // ------------------------- FASES -------------------------
  teste("Fases: existem 30 com dificuldade progressiva", () => {
    afirmar(Fases.lista.length === 30, "total " + Fases.lista.length);
    const tol = Fases.lista.map((f) => f.tolerancia);
    afirmar(tol[0] === 15 && tol[29] === 5, tol.join(","));
  });

  const colideEstatico = (sim, x, z, ang, comp, larg) => {
    const A = F.cantos(x, z, ang, comp || F.CARRO.comp, larg || F.CARRO.larg);
    return sim.obstaculos.find((o) => F.sat(A, o.cantos));
  };

  for (const fase of Fases.lista) {
    teste("Fase " + fase.id + " (" + fase.nome + "): é possível estacionar", () => {
      const s = F.criarSimulacao(fase);
      const a = fase.alvo, i = fase.inicio;
      let o = colideEstatico(s, i.x, i.z, i.ang);
      afirmar(!o, "começa encostado em " + (o && o.tipo));
      const ang = a.sentido === "re" ? a.ang + PI : a.ang;
      o = colideEstatico(s, a.x, a.z, ang);
      afirmar(!o, "carro não cabe na vaga (" + (o && o.tipo) + ")");
      afirmar(F.avaliarVaga({ x: a.x, z: a.z, ang }, a, s.tolRad).ok, "centro da vaga não aceito");
      if (!a.paralela) {
        for (let d = 0; d <= a.comp / 2 + 3; d += 0.2) {
          o = colideEstatico(s, a.x - Math.cos(a.ang) * d, a.z - Math.sin(a.ang) * d, a.ang);
          afirmar(!o, "entrada bloqueada a " + fmt(d) + " m (" + (o && o.tipo) + ")");
        }
      } else afirmar(!colideEstatico(s, a.x, a.z, a.ang, F.CARRO.comp + 0.9), "baliza curta");
      const rota = Rota.rotaAteVaga(Rota.criarGrade(fase, s.obstaculos), i, a);
      afirmar(rota, "sem rota até a vaga");
      afirmar(/\{estacionar\}/.test(fase.objetivo), "objetivo sem a tecla configurável");
      return "rota " + fmt(Rota.comprimento(rota)) + " m";
    });
  }

  teste("Integração: piloto automático completa a fase 1 só com os controles", () => {
    const fase = Fases.lista[0];
    const s = novaSim(fase);
    const c = s.carro, a = fase.alvo, R = 4.4;
    const pts = [];
    for (let x = fase.inicio.x; x <= a.x - R; x += 0.25) pts.push({ x, z: fase.inicio.z });
    const cx = a.x - R, cz = fase.inicio.z - R;
    for (let t = PI / 2; t >= 0; t -= 0.05) pts.push({ x: cx + R * Math.cos(t), z: cz + R * Math.sin(t) });
    for (let z = cz; z >= a.z; z -= 0.25) pts.push({ x: a.x, z });

    F.alternarFreioMao(c);                       // Espaço
    c.embreagem = true; F.subirMarcha(c);         // Q + E → 1ª
    afirmar(c.marcha === "1", "não engatou a 1ª");
    const dt = 1 / 60;
    let etapa = "dirigindo", t = 0;
    while (t < 60 && s.estado === "jogando") {
      const ent = {};
      if (etapa === "dirigindo") {
        let alvoP = pts[pts.length - 1];
        for (const p of pts) {
          const dx = p.x - c.x, dz = p.z - c.z;
          if (dx * Math.cos(c.ang) + dz * Math.sin(c.ang) > 0 && Math.hypot(dx, dz) >= 2.2) { alvoP = p; break; }
        }
        const alfa = F.normalizarAng(Math.atan2(alvoP.z - c.z, alvoP.x - c.x) - c.ang);
        const desejado = Math.atan2(2 * F.CARRO.entreEixos * Math.sin(alfa), 2.2);
        if (desejado > c.direcao + 0.02) ent.direita = true; else if (desejado < c.direcao - 0.02) ent.esquerda = true;
        if (c.z <= a.z + 0.15) etapa = "freando";
      } else if (etapa === "freando") {
        ent.frear = true; ent.embreagem = true;
        if (c.v === 0) { F.engatarP(c); etapa = "em P"; }   // P
      }
      F.passo(s, ent, dt);
      t += dt;
    }
    afirmar(s.estado === "concluido", "não concluiu (" + s.estado + ", " + etapa + ")");
    const r = s.resultado;
    return r.estrelas + " estrela(s), " + r.pontos + " pontos, precisão " + r.precisao + "%, " + fmt(r.tempo) + " s";
  });

  // ------------------------- MUNDO ABERTO -------------------------
  const mundo = Mundo.criar();
  const W = mundo.mundo;
  teste("Mundo: cidade com ruas, cruzamentos, quarteirões, PARE e semáforos", () => {
    const tipos = {};
    W.quadras.forEach((q) => (tipos[q.tipo] = (tipos[q.tipo] || 0) + 1));
    const pare = W.nos.filter((n) => n.tipo === "pare").length, sem = W.nos.filter((n) => n.tipo === "semaforo").length;
    afirmar(W.nos.length === 25 && W.quadras.length === 16 && pare > 5 && sem >= 4, "estrutura");
    afirmar(W.placas.filter((p) => p.tipo === "pare").length > 20 && W.semaforos.length > 10, "sinalização");
    return W.nos.length + " cruzamentos (" + pare + " com PARE, " + sem + " com semáforo), quarteirões: " +
      Object.entries(tipos).map(([k, v]) => v + " " + k).join(", ") + "; " + mundo.obstaculos.length + " obstáculos";
  });
  teste("Mundo: o carro começa na rua, sem encostar em nada", () => {
    const s = F.criarSimulacao(mundo);
    const o = colideEstatico(s, mundo.inicio.x, mundo.inicio.z, mundo.inicio.ang);
    afirmar(!o, "encostado em " + (o && o.tipo));
  });
  teste("Mundo: todas as vagas de missão cabem o carro e têm acesso livre", () => {
    const s = F.criarSimulacao(mundo);
    const vagas = mundo.livresMissao;
    afirmar(vagas.length >= 40, "só " + vagas.length + " vagas");
    for (const v of vagas) {
      const o = colideEstatico(s, v.x, v.z, v.ang);
      afirmar(!o, v.nome + ": não cabe (" + (o && o.tipo) + ")");
      for (let d = 0; d <= v.comp / 2 + 2; d += 0.25) {
        const o2 = colideEstatico(s, v.x - Math.cos(v.ang) * d, v.z - Math.sin(v.ang) * d, v.ang);
        afirmar(!o2, v.nome + ": entrada bloqueada (" + (o2 && o2.tipo) + ")");
      }
      for (const p of v.caminho.concat([v.entrada])) {
        const o3 = s.obstaculos.find((ob) => F.distPontoCaixa(p.x, p.z, ob) < 0.95);
        afirmar(!o3, v.nome + ": caminho passa por " + (o3 && o3.tipo));
      }
    }
    const garagens = vagas.filter((v) => v.garagem).length;
    return vagas.length + " vagas livres (" + garagens + " garagens)";
  });
  teste("Mundo: missões sorteiam vagas longe e a rota passa pelas ruas", () => {
    const c = F.criarCarro(mundo.inicio);
    let ant = null;
    for (let k = 0; k < 20; k++) {
      const m = Mundo.novaMissao(mundo, c, ant);
      afirmar(m && Math.hypot(m.x - c.x, m.z - c.z) > 45, "missão perto demais");
      const r = Mundo.rota(W, c, m);
      afirmar(r && r.length >= 4, "rota curta");
      ant = m.origem;
    }
  });
  teste("Regras: passar no PARE sem parar é infração; parando, não", () => {
    const n = W.nos.find((x) => x.tipo === "pare" && x.i === 1 && x.j === 1);
    const passar = (parar) => {
      const regras = Mundo.criarRegras(W);
      const c = { x: n.x - 30, z: n.z + W.FAIXA, ang: 0, v: 8 };
      const ev = [];
      for (let x = n.x - 30; x < n.x + 10; x += 0.3) {
        c.x = x;
        c.v = parar && x > n.x - W.LP - 3 && x < n.x - W.LP - 1 ? 0 : 8;
        ev.push(...regras.atualizar(c, 0));
      }
      return ev.filter((e) => e.tipo === "infracao");
    };
    afirmar(passar(false).length === 1, "não marcou infração");
    afirmar(passar(true).length === 0, "marcou infração mesmo parando");
  });
  teste("Regras: avançar o sinal vermelho é infração", () => {
    const n = W.nos.find((x) => x.tipo === "semaforo");
    let tVermelho = 0;
    while (Mundo.estadoSemaforo(n, "x", tVermelho) !== "vermelho") tVermelho += 0.5;
    const regras = Mundo.criarRegras(W);
    const c = { x: n.x - 20, z: n.z + W.FAIXA, ang: 0, v: 8 };
    const ev = [];
    for (let x = n.x - 20; x < n.x + 10; x += 0.3) { c.x = x; ev.push(...regras.atualizar(c, tVermelho)); }
    afirmar(ev.some((e) => /vermelho/.test(e.msg)), "não marcou");
  });
  teste("Regras: o painel avisa a próxima sinalização à frente", () => {
    const n = W.nos.find((x) => x.tipo === "pare" && x.i === 1 && x.j === 1);
    const info = Mundo.criarRegras(W).proxima({ x: n.x - 40, z: n.z + W.FAIXA, ang: 0 }, 0);
    afirmar(info && info.tipo === "pare" && Math.abs(info.dist - (40 - W.LP)) < 0.01, JSON.stringify(info));
    return "PARE a " + fmt(info.dist) + " m";
  });

  // ------------------------- TRÂNSITO -------------------------
  for (const sementeInicial of [7, 11, 23, 99]) teste("Trânsito (sorteio " + sementeInicial + "): 3 minutos de cidade — carros circulam, param no PARE, respeitam o sinal e não batem", () => {
    let semente = sementeInicial;
    const rand = () => { semente = (semente * 16807) % 2147483647; return semente / 2147483647; };
    const tr = Trafego.criar(W, 16, rand);
    const dt = 1 / 30;
    let sobreposicoes = 0, vermelhos = 0, semParar = 0, entradas = 0;
    const antes = tr.carros.map((c) => c.fase);
    const marcoAndou = tr.carros.map(() => 0);
    let parados60 = 0;
    for (let t = 0; t < 180; t += dt) {
      tr.atualizar(dt, null);
      tr.carros.forEach((c, k) => {
        if (antes[k] === "via" && c.fase === "cruz") {
          entradas++;
          const n = c.b, eixo = c.a.x !== n.x ? "x" : "z";
          if (n.tipo === "semaforo" && tr.semaforo(n, eixo) === "vermelho") vermelhos++;
          if (n.tipo === "pare" && !c.parouNoPare) semParar++;
        }
        antes[k] = c.fase;
      });
      if (Math.abs(t - 120) < dt / 2) tr.carros.forEach((c, k) => (marcoAndou[k] = c.andou));
      if (Math.round(t / dt) % 15 === 0) {
        const cx = tr.carros.map((c) => F.cantos(c.x, c.z, c.ang, c.comp - 0.3, c.larg - 0.2));
        for (let a = 0; a < cx.length; a++) for (let b = a + 1; b < cx.length; b++) if (F.sat(cx[a], cx[b])) sobreposicoes++;
      }
    }
    tr.carros.forEach((c, k) => { if (c.andou - marcoAndou[k] < 5) parados60++; });
    const andouMin = Math.min(...tr.carros.map((c) => c.andou));
    const paradasPare = tr.carros.reduce((s2, c) => s2 + c.paradasNoPare, 0);
    afirmar(andouMin > 150, "algum carro quase não andou: " + fmt(andouMin) + " m");
    afirmar(entradas > 60 && paradasPare > 10, "poucas passagens por cruzamentos");
    afirmar(vermelhos === 0, vermelhos + " avançaram o vermelho");
    afirmar(semParar === 0, semParar + " passaram o PARE sem parar");
    afirmar(sobreposicoes === 0, sobreposicoes + " batidas entre carros");
    afirmar(parados60 === 0, parados60 + " carros travados no último minuto");
    return tr.carros.length + " carros, " + entradas + " cruzamentos atravessados, " + paradasPare + " paradas no PARE, menor percurso " + Math.round(andouMin) + " m";
  });
  teste("Trânsito: carros param atrás do jogador parado na rua", () => {
    let semente = 3;
    const rand = () => { semente = (semente * 16807) % 2147483647; return semente / 2147483647; };
    const tr = Trafego.criar(W, 1, rand);
    const car = tr.carros[0];
    // jogador parado logo à frente na mesma faixa
    const fx = Math.cos(car.ang), fz = Math.sin(car.ang);
    const jog = F.cantos(car.x + fx * 9, car.z + fz * 9, car.ang, 4.5, 1.85);
    const s0 = car.s, fase0 = car.fase;
    for (let t = 0; t < 10; t += 1 / 30) tr.atualizar(1 / 30, jog);
    afirmar(fase0 === "via" && car.v === 0, "não parou (v=" + fmt(car.v) + ")");
    afirmar(!F.sat(F.cantos(car.x, car.z, car.ang, car.comp, car.larg), jog), "encostou no jogador");
    return "parou após andar " + fmt(car.s - s0) + " m";
  });

  // ------------------------- RESULTADO -------------------------
  const ok = resultados.filter((r) => r.ok).length;
  document.getElementById("resumo").innerHTML =
    '<span class="' + (ok === resultados.length ? "ok" : "falha") + '">' + ok + " de " + resultados.length + " testes passaram</span>";
  document.getElementById("saida").innerHTML = resultados.map((r) =>
    '<span class="' + (r.ok ? "ok" : "falha") + '">' + (r.ok ? "✔ " : "✘ ") + r.nome + "</span>" + (r.info ? "  — " + r.info : "")
  ).join("\n");
  document.title = "TESTES " + ok + "/" + resultados.length;
})();
