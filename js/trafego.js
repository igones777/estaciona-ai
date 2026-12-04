// =====================================================================
//  TRÂNSITO — carros controlados pelo computador no mundo aberto.
//  Cada carro anda na faixa da direita de um trecho de rua (de um
//  cruzamento A até um cruzamento B). Ao chegar em B ele:
//    • para na linha se houver PARE (espera 1 s) ou semáforo vermelho;
//    • só entra se o cruzamento estiver livre (ninguém atravessando
//      em sentido que cruze o dele, nem o jogador);
//    • faz a curva (ou segue reto) e escolhe o próximo trecho.
//  Também freiam se houver um carro (ou o jogador) logo à frente.
// =====================================================================
(function (global) {
  "use strict";
  const VMAX = 9;          // ≈ 32 km/h
  const VCURVA = 4.5;
  const ACEL = 2.5, FREIO = 6;

  function criar(W, quantidade, rand, evitar) {
    rand = rand || Math.random;
    const nos = W.nos;
    nos.forEach((n) => (n.ocupantes = new Map()));
    const carros = [];
    const modelos = [["hatch", 4.0, 1.75], ["sedan", 4.5, 1.82], ["suv", 4.7, 1.92]];
    const cores = Fases.util.CORES;

    function vetor(a, b) { return { x: Math.sign(b.x - a.x), z: Math.sign(b.z - a.z) }; }
    function fimTrecho(b) { return W.B - W.RW / 2 - (b.tipo === "livre" ? W.RW / 2 + 0.5 : W.LP); }
    function pontoFaixa(a, d, s) {
      return { x: a.x + d.x * (W.RW / 2 + s) - d.z * W.FAIXA, z: a.z + d.z * (W.RW / 2 + s) + d.x * W.FAIXA };
    }
    function escolherProximo(a, b) {
      const op = b.viz.filter((v) => v !== a.id);
      return nos[op[Math.floor(rand() * op.length)]];
    }

    // curva de Bézier quadrática pelo cruzamento, amostrada por distância
    function montarCurva(car) {
      const a = car.a, b = car.b, c = car.prox;
      const d = vetor(a, b), d2 = vetor(b, c);
      const r = { x: -d.z, z: d.x }, r2 = { x: -d2.z, z: d2.x };
      const p0 = pontoFaixa(a, d, fimTrecho(b));
      const p2 = { x: b.x + d2.x * (W.RW / 2) + r2.x * W.FAIXA, z: b.z + d2.z * (W.RW / 2) + r2.z * W.FAIXA };
      const reto = d.x === d2.x && d.z === d2.z;
      const p1 = reto ? { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 } : { x: b.x + (r.x + r2.x) * W.FAIXA, z: b.z + (r.z + r2.z) * W.FAIXA };
      const pts = [];
      let total = 0;
      for (let k = 0; k <= 16; k++) {
        const t = k / 16, u = 1 - t;
        const p = { x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, z: u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z };
        if (k) total += Math.hypot(p.x - pts[k - 1].x, p.z - pts[k - 1].z);
        p.s = total;
        pts.push(p);
      }
      car.curva = { pts, total, reto };
      car.cs = 0;
    }

    function pontoNaCurva(cv, s) {
      const pts = cv.pts;
      for (let k = 1; k < pts.length; k++) {
        if (pts[k].s >= s) {
          const p0 = pts[k - 1], p1 = pts[k], t = (s - p0.s) / Math.max(1e-6, p1.s - p0.s);
          return { x: p0.x + (p1.x - p0.x) * t, z: p0.z + (p1.z - p0.z) * t, ang: Math.atan2(p1.z - p0.z, p1.x - p0.x) };
        }
      }
      const p0 = pts[pts.length - 2], p1 = pts[pts.length - 1];
      return { x: p1.x, z: p1.z, ang: Math.atan2(p1.z - p0.z, p1.x - p0.x) };
    }

    // ---- nascimento dos carros em trechos aleatórios ----
    const trechos = [];
    nos.forEach((a) => a.viz.forEach((v) => trechos.push([a, nos[v]])));
    let tentativas = 0;
    while (carros.length < quantidade && tentativas++ < 500) {
      const [a, b] = trechos[Math.floor(rand() * trechos.length)];
      const s = 6 + rand() * (fimTrecho(b) - 12);
      const d = vetor(a, b), p = pontoFaixa(a, d, s);
      if (carros.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 14)) continue;
      if (evitar && Math.hypot(evitar.x - p.x, evitar.z - p.z) < 25) continue;
      const [modelo, comp, larg] = modelos[Math.floor(rand() * modelos.length)];
      carros.push({
        id: carros.length, tipo: "carro", modelo, comp, larg, cor: cores[Math.floor(rand() * cores.length)],
        a, b, prox: escolherProximo(a, b), s, fase: "via", curva: null, cs: 0,
        x: p.x, z: p.z, ang: Math.atan2(d.z, d.x), v: VMAX * 0.6, andou: 0,
        parado: false, freando: false, esperaPare: 0, parouNoPare: false, travado: 0,
        paradasNoPare: 0, entradasCruzamento: 0,
      });
    }

    const estado = { tempo: 0 };

    function jogadorNoCruzamento(b, jogador) {
      if (!jogador) return false;
      const m = W.RW / 2 + 0.8;
      return jogador.some((p) => Math.abs(p.x - b.x) < m && Math.abs(p.z - b.z) < m);
    }

    function viraEsquerda(car) {
      const d = vetor(car.a, car.b), d2 = vetor(car.b, car.prox);
      return d.x * d2.z - d.z * d2.x < 0;
    }

    function podeEntrar(car, jogador) {
      const b = car.b, eixo = car.a.x !== b.x ? "x" : "z";
      if (b.tipo === "pare" && !car.parouNoPare) return false;
      if (b.tipo === "semaforo") {
        const cor = Mundo.estadoSemaforo(b, eixo, estado.tempo);
        if (cor === "vermelho") return false;
        if (cor === "amarelo" && !car.comprometido) return false;
      }
      if (jogadorNoCruzamento(b, jogador)) return false;
      // no semáforo, carros do mesmo eixo passam juntos (reto ou à direita);
      // quem vira à esquerda cruza a contramão, então espera o cruzamento esvaziar
      const esq = viraEsquerda(car);
      for (const [, e] of b.ocupantes) {
        if (b.tipo !== "semaforo" || e.eixo !== eixo || e.esq || esq) return false;
      }
      // só entra se houver espaço na rua de saída (não fica parado no meio do cruzamento)
      for (const o of carros) {
        if (o !== car && o.fase === "via" && o.a === b && o.b === car.prox && o.s < o.comp + 2.5) return false;
      }
      return true;
    }

    // Quais carros este carro precisa respeitar à frente?
    //  • na rua: quem está na mesma faixa ou atravessando o cruzamento à frente;
    //  • no cruzamento: quem entrou antes nele e quem está na rua de saída.
    // (Ignorar carros parados nas outras ruas evita que dois fiquem esperando um pelo outro.)
    function relevante(car, o) {
      if (car.fase === "via") {
        return (o.fase === "via" && o.a === car.a && o.b === car.b && o.s > car.s) || (o.fase === "cruz" && o.b === car.b);
      }
      if (o.fase === "cruz") return o.b === car.b && o.entrouEm < car.entrouEm;
      return o.a === car.b && o.b === car.prox;
    }

    function atualizar(dt, jogadorCantos) {
      estado.tempo += dt;
      const caixas = carros.map((c) => Fisica.cantos(c.x, c.z, c.ang, c.comp, c.larg));
      for (const car of carros) {
        const b = car.b;
        let vAlvo = VMAX;
        if (car.fase === "via") {
          const fim = fimTrecho(b), dist = fim - car.s;
          const eixo = car.a.x !== b.x ? "x" : "z";
          let parar = false;
          if (b.tipo === "pare" && !car.parouNoPare) parar = true;
          if (b.tipo === "semaforo") {
            const cor = Mundo.estadoSemaforo(b, eixo, estado.tempo);
            // no amarelo, só segue quem já está perto demais para frear com conforto
            if (cor === "amarelo" && !car.comprometido) car.comprometido = dist < (car.v * car.v) / (2 * 3.5) + 0.5;
            if (cor === "verde") car.comprometido = false;
            if (cor === "vermelho" || (cor === "amarelo" && !car.comprometido)) parar = true;
          }
          if (dist < 12 && !podeEntrar(car, jogadorCantos)) parar = true;
          if (parar) vAlvo = Math.min(vAlvo, Math.sqrt(Math.max(0, 2 * 3.5 * (dist - 0.2))));
          const virando = !(vetor(car.a, b).x === vetor(b, car.prox).x && vetor(car.a, b).z === vetor(b, car.prox).z);
          if (virando) vAlvo = Math.min(vAlvo, VCURVA + dist * 0.35);
          // parada obrigatória no PARE
          if (b.tipo === "pare" && !car.parouNoPare && dist < 0.6 && car.v < 0.15) {
            car.esperaPare += dt;
            if (car.esperaPare >= 1.0) { car.parouNoPare = true; car.paradasNoPare++; }
          }
        } else {
          vAlvo = car.curva.reto ? 7 : VCURVA;
        }

        // distância de segurança: olha à frente (outros carros e o jogador)
        const olhar = 3 + car.v * 1.6;
        const fx = Math.cos(car.ang), fz = Math.sin(car.ang), d = car.comp / 2 + olhar / 2;
        const zona = Fisica.cantos(car.x + fx * d, car.z + fz * d, car.ang, olhar, car.larg + 0.3);
        let bloqueado = false, porCarro = false;
        if (jogadorCantos && Fisica.sat(zona, jogadorCantos)) bloqueado = true;
        for (let k = 0; k < carros.length && !bloqueado; k++) {
          const o = carros[k];
          if (o === car || Math.abs(o.x - car.x) > 15 || Math.abs(o.z - car.z) > 15) continue;
          if (car.forcar || !relevante(car, o)) continue;
          if (Fisica.sat(zona, caixas[k])) { bloqueado = true; porCarro = true; }
        }
        if (bloqueado) vAlvo = 0;
        // segurança extra: se ficar preso no cruzamento por 4 s, termina a travessia devagar
        car.travado = bloqueado && porCarro && car.fase === "cruz" ? car.travado + dt : 0;
        if (car.travado > 4) car.forcar = true;
        if (car.forcar) vAlvo = Math.min(vAlvo, 2);

        const vAntes = car.v;
        if (car.v < vAlvo) car.v = Math.min(vAlvo, car.v + ACEL * dt);
        else car.v = Math.max(vAlvo, car.v - FREIO * dt);
        car.freando = car.v < vAntes - 0.01;
        car.parado = car.freando || car.v < 0.3;
        let anda = car.v * dt;
        car.andou += anda;

        if (car.fase === "via") {
          const fim = fimTrecho(b);
          if (car.s + anda >= fim) {
            if (podeEntrar(car, jogadorCantos)) {
              const eixo = car.a.x !== b.x ? "x" : "z";
              b.ocupantes.set(car.id, { eixo, esq: viraEsquerda(car) });
              car.entradasCruzamento++;
              car.entrouEm = estado.tempo + car.id * 1e-6;
              montarCurva(car);
              car.fase = "cruz";
              anda -= fim - car.s;
              car.s = fim;
            } else { car.s = fim; car.v = 0; anda = 0; }
          } else car.s += anda;
          if (car.fase === "via") {
            const dv = vetor(car.a, b), p = pontoFaixa(car.a, dv, car.s);
            car.x = p.x; car.z = p.z; car.ang = Math.atan2(dv.z, dv.x);
          }
        }
        if (car.fase === "cruz") {
          car.cs += anda;
          if (car.cs >= car.curva.total) {
            // saiu do cruzamento: entra no próximo trecho
            b.ocupantes.delete(car.id);
            const sobra = car.cs - car.curva.total;
            car.a = b; car.b = car.prox; car.prox = escolherProximo(car.a, car.b);
            car.s = sobra; car.fase = "via"; car.curva = null;
            car.parouNoPare = false; car.esperaPare = 0; car.comprometido = false; car.travado = 0; car.forcar = false;
            const dv = vetor(car.a, car.b), p = pontoFaixa(car.a, dv, car.s);
            car.x = p.x; car.z = p.z; car.ang = Math.atan2(dv.z, dv.x);
          } else {
            const p = pontoNaCurva(car.curva, car.cs);
            car.x = p.x; car.z = p.z; car.ang = p.ang;
          }
        }
      }
    }

    return {
      carros, estado,
      atualizar,
      semaforo: (no, eixo) => Mundo.estadoSemaforo(no, eixo, estado.tempo),
    };
  }

  global.Trafego = { criar, VMAX };
})(typeof window !== "undefined" ? window : globalThis);
