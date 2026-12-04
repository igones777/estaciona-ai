// =====================================================================
//  FÍSICA — carro, câmbio manual com embreagem, motor, combustível,
//  colisões, sensores e avaliação da vaga.
//  Este arquivo não desenha nada: é só a "regra do jogo". Por isso ele
//  pode ser testado sozinho (veja testes.html).
//
//  Sistema de coordenadas (visto de cima):
//    x → direita,  z → "para baixo" no mapa,  ângulo 0 = apontando para +x.
//    A frente do carro aponta para (cos(ang), sin(ang)).
// =====================================================================
(function (global) {
  "use strict";

  const CARRO = {
    comp: 4.5,          // comprimento (m)
    larg: 1.85,         // largura (m)
    entreEixos: 2.7,    // distância entre eixos (m)
    direcaoMax: 0.55,   // ângulo máximo das rodas da frente (rad ≈ 31°)
    raioRoda: 0.33,
  };

  const MOTOR = {
    marchaLenta: 850, rpmMax: 6500, corte: 6900,
    freio: 7.5,             // desaceleração do pedal de freio (m/s²)
    freioMao: 5.0,
    rolamento: 0.3,         // atrito dos pneus
    arrasto: 0.0009,      // resistência do ar (cresce com v²)
    creepVel: 1.3,          // em 1ª/ré, sem acelerar, o carro anda devagar (marcha lenta)
    creepAcel: 0.9,
    volanteVel: 0.75,       // rad/s que as rodas viram segurando a seta
    volanteRetorno: 0.35,   // volante volta ao centro sozinho...
    volanteRetornoPorVel: 0.25, // ...mais rápido quando o carro anda
    giroVolanteMax: 7.5,    // quanto o VOLANTE gira no batente (rad ≈ 430°)
    embreagemSolta: 2.2,    // velocidade com que a embreagem acopla ao soltar (por segundo)
  };

  // Cada marcha: velocidade máxima (m/s, no giro máximo) e força (m/s²)
  const RELACOES = {
    R: { vmax: 16 / 3.6, forca: 3.0 },
    1: { vmax: 24 / 3.6, forca: 3.4 },
    2: { vmax: 45 / 3.6, forca: 2.8 },
    3: { vmax: 68 / 3.6, forca: 2.2 },
    4: { vmax: 92 / 3.6, forca: 2.0 },
    5: { vmax: 118 / 3.6, forca: 1.6 },
    6: { vmax: 145 / 3.6, forca: 1.3 },
  };
  const MARCHAS = ["P", "R", "N", "1", "2", "3", "4", "5", "6"];
  const TEMPO_FINALIZAR = 0.5;    // segundos parado em P na vaga para concluir

  // ---------------- utilidades de ângulo ----------------
  function normalizarAng(a) {
    a = a % (2 * Math.PI);
    if (a > Math.PI) a -= 2 * Math.PI;
    if (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }
  function difAng(a, b) { return Math.abs(normalizarAng(a - b)); }

  // ---------------- geometria ----------------
  function cantos(x, z, ang, comp, larg) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const hc = comp / 2, hl = larg / 2;
    return [[hc, hl], [hc, -hl], [-hc, -hl], [-hc, hl]].map(([a, b]) => ({
      x: x + a * c - b * s,
      z: z + a * s + b * c,
    }));
  }

  function prepararCaixa(o) {
    o.ang = o.ang || 0;
    o.cantos = cantos(o.x, o.z, o.ang, o.comp, o.larg);
    o.raio = Math.hypot(o.comp, o.larg) / 2;
    return o;
  }

  function paraLocal(px, pz, o) {
    const c = Math.cos(o.ang || 0), s = Math.sin(o.ang || 0);
    const dx = px - o.x, dz = pz - o.z;
    return { lx: dx * c + dz * s, lz: -dx * s + dz * c };
  }

  function pontoNaCaixa(px, pz, o, margem) {
    const p = paraLocal(px, pz, o);
    margem = margem || 0;
    return Math.abs(p.lx) <= o.comp / 2 + margem && Math.abs(p.lz) <= o.larg / 2 + margem;
  }

  function distPontoCaixa(px, pz, o) {
    const p = paraLocal(px, pz, o);
    const ex = Math.max(Math.abs(p.lx) - o.comp / 2, 0);
    const ez = Math.max(Math.abs(p.lz) - o.larg / 2, 0);
    return Math.hypot(ex, ez);
  }

  // Teste dos Eixos Separadores. Retorna null (não encostam) ou o menor
  // empurrão {nx, nz, prof} que tira A de dentro de B.
  function sat(A, B) {
    let menor = Infinity, nx = 0, nz = 0;
    for (const forma of [A, B]) {
      for (let i = 0; i < 2; i++) {
        const p1 = forma[i], p2 = forma[i + 1];
        let ax = -(p2.z - p1.z), az = p2.x - p1.x;
        const len = Math.hypot(ax, az) || 1;
        ax /= len; az /= len;
        let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
        for (const p of A) { const v = p.x * ax + p.z * az; if (v < minA) minA = v; if (v > maxA) maxA = v; }
        for (const p of B) { const v = p.x * ax + p.z * az; if (v < minB) minB = v; if (v > maxB) maxB = v; }
        const sobre = Math.min(maxA, maxB) - Math.max(minA, minB);
        if (sobre <= 0) return null;
        if (sobre < menor) {
          menor = sobre;
          const sinal = (minA + maxA) / 2 >= (minB + maxB) / 2 ? 1 : -1;
          nx = ax * sinal; nz = az * sinal;
        }
      }
    }
    return { nx, nz, prof: menor };
  }

  // ---------------- o carro ----------------
  function criarCarro(inicio) {
    return {
      x: inicio.x, z: inicio.z, ang: inicio.ang,
      v: 0,                 // velocidade (m/s), negativa = andando de ré
      direcao: 0,           // ângulo atual das rodas da frente
      marcha: inicio.marcha || "P",
      freioMao: true,       // começa com o freio de mão puxado
      embreagem: false,     // pedal da embreagem apertado?
      acoplamento: 1,       // 0 = motor solto das rodas, 1 = totalmente acoplado
      motorLigado: true,
      rpm: MOTOR.marchaLenta,
      combustivel: 100,     // %
      dano: 0,              // %
      batidas: 0,
      giroRodas: 0,
      acelerando: false,
      freando: false,
      eventos: [],          // avisos do motor (morreu, sem combustível...)
    };
  }

  const nomeMarcha = (m) => (m === "P" ? "P (estacionamento)" : m === "R" ? "ré" : m === "N" ? "neutro" : m + "ª");

  // Tecla de SUBIR marcha (só com a embreagem apertada)
  function subirMarcha(c) {
    if (!c.embreagem) return { ok: false, arranhou: true, msg: "Segure a embreagem para trocar de marcha" };
    let prox;
    if (c.marcha === "P" || c.marcha === "N") prox = "1";
    else if (c.marcha === "R") {
      if (Math.abs(c.v) > 0.5) return { ok: false, arranhou: true, msg: "Pare o carro antes de sair da ré" };
      prox = "1";
    } else if (c.marcha === "6") return { ok: false, msg: "Já está na 6ª marcha" };
    else prox = String(Number(c.marcha) + 1);
    c.marcha = prox;
    return { ok: true, msg: "Marcha " + nomeMarcha(prox) + " — solte a embreagem", marcha: prox };
  }

  // Tecla de REDUZIR marcha
  function reduzirMarcha(c) {
    if (!c.embreagem) return { ok: false, arranhou: true, msg: "Segure a embreagem para reduzir a marcha" };
    let prox;
    if (c.marcha === "N") return { ok: false, msg: "Já está em neutro" };
    if (c.marcha === "P" || c.marcha === "R" || c.marcha === "1") prox = "N";
    else prox = String(Number(c.marcha) - 1);
    if (RELACOES[prox] && Math.abs(c.v) > RELACOES[prox].vmax * 1.02) {
      return { ok: false, arranhou: true, msg: "Rápido demais para a " + prox + "ª marcha" };
    }
    c.marcha = prox;
    return { ok: true, msg: "Marcha " + nomeMarcha(prox), marcha: prox };
  }

  // Tecla de RÉ
  function engatarRe(c) {
    if (c.marcha === "R") return { ok: false, msg: "Já está em ré" };
    if (!c.embreagem) return { ok: false, arranhou: true, msg: "Segure a embreagem para engatar a ré" };
    if (Math.abs(c.v) > 0.5) return { ok: false, arranhou: true, msg: "Pare o carro antes de engatar a ré" };
    c.marcha = "R";
    return { ok: true, msg: "Ré engatada — solte a embreagem", marcha: "R" };
  }

  // Tecla de ESTACIONAMENTO (P)
  function engatarP(c) {
    if (c.marcha === "P") return { ok: false, msg: "Já está em P" };
    if (Math.abs(c.v) > 0.5) return { ok: false, arranhou: true, msg: "Pare o carro antes de engatar P" };
    c.marcha = "P";
    return { ok: true, msg: "P engatado: carro travado", marcha: "P" };
  }

  function alternarFreioMao(c) {
    c.freioMao = !c.freioMao;
    return { ok: true, msg: c.freioMao ? "Freio de mão puxado" : "Freio de mão solto" };
  }

  // Um passo da física do carro.
  // ent = {acelerar, frear, esquerda, direita, embreagem}
  function atualizarCarro(c, ent, dt, opcoes) {
    opcoes = opcoes || {};
    // --- embreagem: apertar solta na hora; soltar acopla aos poucos ---
    c.embreagem = !!ent.embreagem;
    if (c.embreagem) c.acoplamento = Math.max(0, c.acoplamento - 8 * dt);
    else c.acoplamento = Math.min(1, c.acoplamento + MOTOR.embreagemSolta * dt);

    // dar partida: com o motor desligado, pisar na embreagem liga de novo
    if (!c.motorLigado && c.embreagem && c.combustivel > 0) {
      c.motorLigado = true;
      c.eventos.push({ tipo: "partida", msg: "Motor ligado" });
    }

    // --- volante ---
    const comando = (ent.direita ? 1 : 0) - (ent.esquerda ? 1 : 0);
    if (comando !== 0) {
      c.direcao += comando * MOTOR.volanteVel * dt;
    } else {
      const r = (MOTOR.volanteRetorno + Math.abs(c.v) * MOTOR.volanteRetornoPorVel) * dt;
      c.direcao = Math.abs(c.direcao) <= r ? 0 : c.direcao - Math.sign(c.direcao) * r;
    }
    c.direcao = Math.max(-CARRO.direcaoMax, Math.min(CARRO.direcaoMax, c.direcao));

    // --- motor e câmbio ---
    const acel = !!ent.acelerar && c.motorLigado && c.combustivel > 0;
    const freio = !!ent.frear;
    c.acelerando = acel;
    c.freando = freio;
    const rel = RELACOES[c.marcha];
    const sentido = c.marcha === "R" ? -1 : 1;
    const engatado = !!rel && c.motorLigado && c.acoplamento > 0.05;
    const rpmRodas = rel ? (Math.abs(c.v) / rel.vmax) * MOTOR.rpmMax : 0;   // giro imposto pelas rodas
    const marchaDeSaida = c.marcha === "1" || c.marcha === "R";

    // motor morre: marcha alta, embreagem solta e carro quase parado
    if (engatado && !c.embreagem && c.acoplamento > 0.9 && !marchaDeSaida && rpmRodas < 520) {
      c.motorLigado = false;
      c.eventos.push({ tipo: "morreu", msg: "O motor morreu! Pise na embreagem e engate a 1ª" });
    }

    // giro do motor (só para mostrar no painel e para o som)
    let alvoRpm;
    if (!c.motorLigado) alvoRpm = 0;
    else {
      const livre = MOTOR.marchaLenta + (acel ? 4200 : 0);
      const preso = Math.max(MOTOR.marchaLenta, rpmRodas);
      alvoRpm = rel ? livre * (1 - c.acoplamento) + preso * c.acoplamento : livre;
    }
    c.rpm += (Math.min(MOTOR.corte, alvoRpm) - c.rpm) * Math.min(1, dt * 8);

    let a = 0, freioMotor = 0;
    if (engatado) {
      // força cai com giro muito baixo (marcha alta devagar) e no corte de giro
      const fatorGiro = rpmRodas > MOTOR.rpmMax * 0.92 ? Math.max(0, (MOTOR.rpmMax - rpmRodas) / (MOTOR.rpmMax * 0.08))
        : rpmRodas < 1200 && !marchaDeSaida ? 0.45 : 1;
      if (acel) a = sentido * rel.forca * fatorGiro * c.acoplamento;
      else if (marchaDeSaida && !freio && c.v * sentido < MOTOR.creepVel) a = sentido * MOTOR.creepAcel * c.acoplamento;
      else freioMotor = (0.3 + (Math.min(rpmRodas, MOTOR.corte) / MOTOR.rpmMax) * 0.9) * c.acoplamento;
    }
    c.v += a * dt;

    let desacel = MOTOR.rolamento + MOTOR.arrasto * c.v * c.v + freioMotor;
    if (freio) desacel += MOTOR.freio;
    if (c.freioMao) desacel += MOTOR.freioMao;
    if (c.marcha === "P") desacel += 20;      // trava de estacionamento
    const q = desacel * dt;
    c.v = Math.abs(c.v) <= q ? 0 : c.v - Math.sign(c.v) * q;

    // --- combustível ---
    if (opcoes.consumo && c.motorLigado) {
      c.combustivel -= dt * (0.012 + (acel ? 0.05 * (0.4 + c.rpm / MOTOR.rpmMax) : 0));
      if (c.combustivel <= 0) {
        c.combustivel = 0;
        c.motorLigado = false;
        c.eventos.push({ tipo: "semCombustivel", msg: "Acabou o combustível! Empurrar não dá… volte ao posto" });
      }
    }

    // --- movimento (modelo de bicicleta: o carro gira em torno do eixo traseiro) ---
    const meio = CARRO.entreEixos / 2;
    let fx = Math.cos(c.ang), fz = Math.sin(c.ang);
    const rx = c.x - fx * meio + fx * c.v * dt;
    const rz = c.z - fz * meio + fz * c.v * dt;
    c.ang = normalizarAng(c.ang + (c.v / CARRO.entreEixos) * Math.tan(c.direcao) * dt);
    fx = Math.cos(c.ang); fz = Math.sin(c.ang);
    c.x = rx + fx * meio;
    c.z = rz + fz * meio;
    c.giroRodas += (c.v * dt) / CARRO.raioRoda;
  }

  // ---------------- veículos e pedestres que se movem (fases) ----------------
  function criarMovel(m) {
    const p0 = m.caminho[0], p1 = m.caminho[1];
    return {
      tipo: m.tipo, modelo: m.modelo, cor: m.cor,
      caminho: m.caminho, vel: m.vel, modo: m.modo || "loop", reinicio: m.reinicio || null,
      comp: m.comp, larg: m.larg,
      x: p0.x, z: p0.z, ang: Math.atan2(p1.z - p0.z, p1.x - p0.x),
      alvo: 1, passo: 1, parado: false, andou: 0,
    };
  }

  function caixaMovel(m) { return cantos(m.x, m.z, m.ang, m.comp, m.larg); }

  function atualizarMovel(m, carroCantos, dt) {
    const olhar = m.tipo === "pessoa" ? 1.0 : 3.5;
    const fx = Math.cos(m.ang), fz = Math.sin(m.ang);
    const d = m.comp / 2 + olhar / 2;
    const zonaFrente = cantos(m.x + fx * d, m.z + fz * d, m.ang, olhar, m.larg + 0.4);
    m.parado = !!sat(zonaFrente, carroCantos) || !!sat(caixaMovel(m), carroCantos);
    if (m.parado) return;

    let resta = m.vel * dt;
    for (let guarda = 0; resta > 1e-6 && guarda < 5; guarda++) {
      const t = m.caminho[m.alvo];
      const dx = t.x - m.x, dz = t.z - m.z, dist = Math.hypot(dx, dz);
      if (dist <= resta) {
        m.x = t.x; m.z = t.z; resta -= dist;
        const n = m.caminho.length;
        if (m.modo === "loop") m.alvo = (m.alvo + 1) % n;
        else if (m.modo === "vaivem") {
          if (m.alvo + m.passo < 0 || m.alvo + m.passo >= n) m.passo *= -1;
          m.alvo += m.passo;
        } else {
          if (m.alvo === n - 1) {
            const r = m.reinicio || m.caminho[0];
            m.x = r.x; m.z = r.z; m.alvo = 1;
            const p = m.caminho[1];
            m.ang = Math.atan2(p.z - m.z, p.x - m.x);
            resta = 0;
          } else m.alvo++;
        }
      } else {
        m.x += (dx / dist) * resta; m.z += (dz / dist) * resta; resta = 0;
      }
    }
    const t = m.caminho[m.alvo];
    if (Math.hypot(t.x - m.x, t.z - m.z) > 0.01) {
      const desejado = Math.atan2(t.z - m.z, t.x - m.x);
      const dif = normalizarAng(desejado - m.ang);
      const taxa = (m.tipo === "pessoa" ? 8 : 2.5) * dt;
      m.ang = normalizarAng(m.ang + Math.max(-taxa, Math.min(taxa, dif)));
    }
    m.andou += m.vel * dt;
  }

  // ---------------- avaliação da vaga ----------------
  function avaliarVaga(c, alvo, tolRad) {
    const A = cantos(c.x, c.z, c.ang, CARRO.comp, CARRO.larg);
    const dentro = A.every((p) => pontoNaCaixa(p.x, p.z, alvo, 0.001));
    const errFrente = difAng(c.ang, alvo.ang);
    const errRe = difAng(c.ang, alvo.ang + Math.PI);
    let erro;
    if (alvo.sentido === "frente") erro = errFrente;
    else if (alvo.sentido === "re") erro = errRe;
    else erro = Math.min(errFrente, errRe);
    const alinhado = erro <= tolRad;
    const sentidoErrado = alvo.sentido !== "qualquer" && !alinhado && Math.min(errFrente, errRe) <= tolRad;

    const p = paraLocal(c.x, c.z, alvo);
    const lon = Math.abs(p.lx), lat = Math.abs(p.lz);
    const folgaLat = Math.max(0.05, (alvo.larg - CARRO.larg) / 2);
    const folgaLon = Math.max(0.05, (alvo.comp - CARRO.comp) / 2);
    const precisao = Math.max(0, Math.round(100 * (1
      - 0.45 * Math.min(1, lat / folgaLat)
      - 0.25 * Math.min(1, lon / folgaLon)
      - 0.30 * Math.min(1, erro / tolRad))));

    return {
      dentro, alinhado, sentidoErrado,
      erroGraus: (erro * 180) / Math.PI,
      precisao,
      dist: Math.hypot(c.x - alvo.x, c.z - alvo.z),
      ok: dentro && alinhado,
    };
  }

  // ---------------- simulação completa ----------------
  function criarSimulacao(fase, opcoes) {
    opcoes = opcoes || {};
    return {
      fase,
      carro: criarCarro(fase.inicio),
      obstaculos: fase.obstaculos.map((o, i) => prepararCaixa(Object.assign({ id: i }, o))),
      moveis: (fase.moveis || []).map(criarMovel),
      trafego: null,            // carros da cidade (mundo aberto), controlados por trafego.js
      tolRad: (fase.tolerancia * Math.PI) / 180,
      consumo: !!opcoes.consumo,
      tempo: 0, relogio: 0, cronometro: false,
      estado: "pronto",          // pronto → jogando → concluido | falhou
      tempoNaVaga: 0, vaga: null, ultimaBatida: {}, resultado: null, motivo: "",
    };
  }

  function iniciar(sim) { if (sim.estado === "pronto") sim.estado = "jogando"; }
  function acaoJogador(sim) { if (sim.estado === "jogando") sim.cronometro = true; }

  function todosMoveis(sim) {
    return sim.trafego ? sim.moveis.concat(sim.trafego.carros) : sim.moveis;
  }

  function resolverContato(sim, m, chave, tipoAlvo, ev, ehPessoa) {
    const c = sim.carro;
    c.x += m.nx * (m.prof + 0.002);
    c.z += m.nz * (m.prof + 0.002);
    const vn = c.v * (Math.cos(c.ang) * m.nx + Math.sin(c.ang) * m.nz);
    if (vn >= 0) return;
    const impacto = -vn;
    const fator = Math.min(1, impacto / Math.max(Math.abs(c.v), 1e-6));
    c.v *= 1 - 1.25 * fator;

    if (ehPessoa && impacto > 0.05) {
      sim.estado = "falhou";
      sim.motivo = "Você atingiu um pedestre! Sempre espere as pessoas passarem.";
      ev.push({ tipo: "falhou", motivo: sim.motivo });
      return;
    }
    const ultima = sim.ultimaBatida[chave];
    if (impacto > 0.12 && (ultima === undefined || sim.relogio - ultima > 0.8)) {
      sim.ultimaBatida[chave] = sim.relogio;
      const dano = Math.min(100 - c.dano, impacto * 8 + 2);
      c.dano += dano;
      c.batidas++;
      ev.push({ tipo: "batida", em: tipoAlvo, impacto, dano });
    }
  }

  function colisoes(sim, ev) {
    const c = sim.carro;
    let A = cantos(c.x, c.z, c.ang, CARRO.comp, CARRO.larg);
    for (const o of sim.obstaculos) {
      const dx = o.x - c.x, dz = o.z - c.z, r = o.raio + 2.5;
      if (dx * dx + dz * dz > r * r) continue;
      const m = sat(A, o.cantos);
      if (!m) continue;
      resolverContato(sim, m, "o" + o.id, o.tipo, ev, false);
      A = cantos(c.x, c.z, c.ang, CARRO.comp, CARRO.larg);
    }
    todosMoveis(sim).forEach((mv, i) => {
      if (sim.estado !== "jogando") return;
      const dx = mv.x - c.x, dz = mv.z - c.z;
      if (dx * dx + dz * dz > 64) return;
      const m = sat(A, caixaMovel(mv));
      if (!m) return;
      resolverContato(sim, m, "m" + i, mv.tipo === "pessoa" ? "pedestre" : "carro", ev, mv.tipo === "pessoa");
      A = cantos(c.x, c.z, c.ang, CARRO.comp, CARRO.larg);
    });
  }

  // Sensores de estacionamento: distância (m) do para-choque até o obstáculo mais perto
  function sensores(sim) {
    const c = sim.carro;
    const co = Math.cos(c.ang), s = Math.sin(c.ang);
    const hc = CARRO.comp / 2, hl = (CARRO.larg / 2) * 0.8;
    const pontos = (lado) => [-hl, 0, hl].map((b) => ({ x: c.x + lado * hc * co - b * s, z: c.z + lado * hc * s + b * co }));
    const caixas = sim.obstaculos.concat(todosMoveis(sim).map((m) => ({ x: m.x, z: m.z, ang: m.ang, comp: m.comp, larg: m.larg, raio: m.comp })));
    function menor(pts) {
      let d = 3;
      for (const o of caixas) {
        const dx = o.x - c.x, dz = o.z - c.z, r = (o.raio || 3) + 6;
        if (dx * dx + dz * dz > r * r) continue;
        for (const p of pts) d = Math.min(d, distPontoCaixa(p.x, p.z, o));
      }
      return d;
    }
    return { frente: menor(pontos(1)), tras: menor(pontos(-1)) };
  }

  function pontuacaoAoVivo(sim) {
    const c = sim.carro;
    return Math.max(0, Math.round(1000 - c.batidas * 100 - c.dano * 3 - Math.max(0, sim.tempo - sim.fase.tempoPar) * 5));
  }

  function calcularResultado(sim) {
    const c = sim.carro, f = sim.fase, prec = sim.vaga.precisao;
    const penBatidas = c.batidas * 100;
    const penDano = Math.round(c.dano * 3);
    const penTempo = Math.round(Math.max(0, sim.tempo - f.tempoPar) * 5);
    const bonus = prec * 5;
    const pontos = Math.max(0, 1000 - penBatidas - penDano - penTempo + bonus);
    let estrelas = 1;
    if (prec >= 70 && c.batidas <= 1) estrelas = 2;
    if (prec >= 85 && c.batidas === 0 && sim.tempo <= f.tempoPar) estrelas = 3;
    return { pontos, estrelas, precisao: prec, tempo: sim.tempo, batidas: c.batidas, dano: c.dano, penBatidas, penDano, penTempo, bonus };
  }

  // Um passo da simulação inteira. Devolve uma lista de eventos.
  function passo(sim, ent, dt) {
    const ev = [];
    if (sim.estado !== "jogando") return ev;
    const c = sim.carro;
    sim.relogio += dt;
    if (ent.acelerar || ent.frear || ent.esquerda || ent.direita || ent.embreagem) sim.cronometro = true;
    if (sim.cronometro) sim.tempo += dt;

    atualizarCarro(c, ent, dt, { consumo: sim.consumo });
    while (c.eventos.length) ev.push(c.eventos.shift());
    const A = cantos(c.x, c.z, c.ang, CARRO.comp, CARRO.larg);
    for (const m of sim.moveis) atualizarMovel(m, A, dt);
    if (sim.trafego) sim.trafego.atualizar(dt, A, sim);
    colisoes(sim, ev);
    if (sim.estado !== "jogando") return ev;

    if (c.dano >= 100) {
      sim.estado = "falhou";
      sim.motivo = "O carro ficou destruído (dano 100%).";
      ev.push({ tipo: "falhou", motivo: sim.motivo });
      return ev;
    }

    if (!sim.fase.alvo) { sim.vaga = null; sim.tempoNaVaga = 0; return ev; }
    sim.vaga = avaliarVaga(c, sim.fase.alvo, sim.tolRad);
    if (sim.vaga.ok && Math.abs(c.v) < 0.05 && c.marcha === "P") {
      sim.tempoNaVaga += dt;
      if (sim.tempoNaVaga >= TEMPO_FINALIZAR) {
        sim.estado = "concluido";
        sim.resultado = calcularResultado(sim);
        ev.push({ tipo: "concluido", resultado: sim.resultado });
      }
    } else {
      sim.tempoNaVaga = 0;
    }
    return ev;
  }

  global.Fisica = {
    CARRO, MOTOR, MARCHAS, RELACOES,
    normalizarAng, difAng, cantos, prepararCaixa, sat, pontoNaCaixa, distPontoCaixa, paraLocal,
    criarCarro, atualizarCarro, subirMarcha, reduzirMarcha, engatarRe, engatarP, alternarFreioMao,
    criarMovel, atualizarMovel, caixaMovel, todosMoveis,
    avaliarVaga, criarSimulacao, iniciar, acaoJogador, passo, sensores,
    pontuacaoAoVivo, calcularResultado,
  };
})(typeof window !== "undefined" ? window : globalThis);
