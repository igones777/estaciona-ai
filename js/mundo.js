// =====================================================================
//  MUNDO ABERTO — gera a cidade (dados), as regras de trânsito do
//  jogador (PARE e semáforo) e as missões de estacionamento.
//  A cidade é uma grade de 5×5 cruzamentos e 4×4 quarteirões.
// =====================================================================
(function (global) {
  "use strict";
  const U = Fases.util, PI = Math.PI;

  const N = 5;            // cruzamentos por eixo
  const M = 24;           // margem até a primeira rua
  const B = 66;           // distância entre cruzamentos
  const RW = 10;          // largura da rua (2 faixas)
  const CAL = 3;          // largura da calçada
  const FAIXA = 2.25;     // distância do centro da rua até o centro da faixa
  const LP = RW / 2 + 3.5; // linha de parada (antes da faixa de pedestres)
  const S = 2 * M + (N - 1) * B;
  const pos = (k) => M + k * B;

  const TIPOS = [
    ["residencial", "estacionamento", "residencial", "praca"],
    ["comercial", "shopping", "posto", "residencial"],
    ["residencial", "comercial", "estacionamento", "comercial"],
    ["praca", "residencial", "comercial", "estacionamento"],
  ];
  const RUAS_H = ["Rua das Flores", "Avenida Brasil", "Avenida Central", "Rua Ipê", "Rua do Lago"];
  const RUAS_V = ["Rua Aurora", "Rua das Palmeiras", "Avenida da Paz", "Rua Jasmim", "Rua da Serra"];

  // Cor/estado do semáforo: ciclo de 30 s (eixo x verde → amarelo → vermelho; depois o eixo z)
  function estadoSemaforo(no, eixo, t) {
    const tt = (((t + no.atraso) % 30) + 30) % 30;
    if (eixo === "x") return tt < 11 ? "verde" : tt < 14 ? "amarelo" : "vermelho";
    return tt < 15 ? "vermelho" : tt < 26 ? "verde" : tt < 29 ? "amarelo" : "vermelho";
  }

  function criar() {
    const F = {
      id: "mundo", nome: "Cidade Estaciona Aí", ambiente: "mundo", nomeAmbiente: "Mundo aberto",
      limites: { x0: 0, z0: 0, x1: S, z1: S },
      obstaculos: [], moveis: [], vagas: [], decor: [],
      alvo: null, inicio: null, tolerancia: 10, tempoPar: 150,
      objetivo: "Dirija livremente. Aperte {missao} para receber uma missão de estacionamento.", dica: "",
      cena: { mundo: true, noite: false, piso: "asfalto", teto: null },
      rand: U.gerador(2024), livresMissao: [],
    };
    const W = { N, M, B, RW, CAL, FAIXA, LP, S, nos: [], quadras: [], postos: [], placas: [], semaforos: [], marcas: [], ruasH: RUAS_H, ruasV: RUAS_V };
    F.mundo = W;

    // ---------- cruzamentos ----------
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const canto = (i === 0 || i === N - 1) && (j === 0 || j === N - 1);
        const avenida = (i === 2 && j >= 1 && j <= 3) || (j === 2 && i >= 1 && i <= 3);
        W.nos.push({ id: j * N + i, i, j, x: pos(i), z: pos(j), viz: [], tipo: canto ? "livre" : avenida ? "semaforo" : "pare", atraso: (i * 7 + j * 11) % 30 });
      }
    }
    for (const n of W.nos) {
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const i = n.i + di, j = n.j + dj;
        if (i >= 0 && j >= 0 && i < N && j < N) n.viz.push(j * N + i);
      }
    }

    // ---------- sinalização de cada chegada a um cruzamento ----------
    for (const n of W.nos) {
      for (const vid of n.viz) {
        const v = W.nos[vid];
        const d = { x: Math.sign(n.x - v.x), z: Math.sign(n.z - v.z) };   // sentido de quem chega
        const r = { x: -d.z, z: d.x };                                      // lado direito
        const ang = Math.atan2(d.z, d.x);
        // faixa central tracejada (uma vez por trecho)
        if (vid < n.id) W.marcas.push({ tipo: "centro", x0: v.x + d.x * (RW / 2 + 1), z0: v.z + d.z * (RW / 2 + 1), x1: n.x - d.x * (RW / 2 + 1), z1: n.z - d.z * (RW / 2 + 1) });
        if (n.tipo === "livre") continue;
        W.marcas.push({ tipo: "faixaPedestre", x: n.x - d.x * (RW / 2 + 1.6), z: n.z - d.z * (RW / 2 + 1.6), ang });
        W.marcas.push({ tipo: "linhaParada", x: n.x - d.x * LP + r.x * (RW / 4), z: n.z - d.z * LP + r.z * (RW / 4), ang, larg: RW / 2 - 0.3 });
        if (n.tipo === "pare") {
          W.marcas.push({ tipo: "textoPare", x: n.x - d.x * (LP + 2.6) + r.x * FAIXA, z: n.z - d.z * (LP + 2.6) + r.z * FAIXA, ang });
          W.placas.push({ tipo: "pare", x: n.x - d.x * (LP + 0.3) + r.x * (RW / 2 + 1.3), z: n.z - d.z * (LP + 0.3) + r.z * (RW / 2 + 1.3), ang });
        } else {
          // fica do outro lado do cruzamento, à direita: visível de quem está parado na faixa
          W.semaforos.push({ no: n.id, eixo: d.x !== 0 ? "x" : "z", x: n.x + d.x * (RW / 2 + 1.0) + r.x * (RW / 2 + 1.0), z: n.z + d.z * (RW / 2 + 1.0) + r.z * (RW / 2 + 1.0), ang });
        }
      }
    }
    // placas de velocidade e nomes de rua
    for (let j = 0; j < N; j++) W.placas.push({ tipo: "velocidade", x: pos(0) + B / 2, z: pos(j) + RW / 2 + 1.2, ang: 0 });

    // ---------- borda da cidade: calçada larga e prédios ----------
    const ext = pos(0) - RW / 2, extFim = pos(N - 1) + RW / 2;
    U.bloco(F, 0, ext - CAL, S, ext, "calcada", 0.15);
    U.bloco(F, 0, extFim, S, extFim + CAL, "calcada", 0.15);
    U.bloco(F, ext - CAL, ext, ext, extFim, "calcada", 0.15);
    U.bloco(F, extFim, ext, extFim + CAL, extFim, "calcada", 0.15);
    let variante = 0;
    for (let x = 0; x < S; x += 19) {
      const w = Math.min(17, S - x), h = 10 + ((x * 7) % 5) * 4;
      F.obstaculos.push({ tipo: "predio", x: x + w / 2, z: (ext - CAL) / 2, comp: w, larg: ext - CAL - 1, alt: h, variante: variante++ % 5, ang: 0 });
      F.obstaculos.push({ tipo: "predio", x: x + w / 2, z: (extFim + CAL + S) / 2, comp: w, larg: S - extFim - CAL - 1, alt: h + 4, variante: variante++ % 5, ang: 0 });
    }
    for (let z = ext; z < extFim; z += 19) {
      const w = Math.min(17, extFim - z), h = 12 + ((z * 3) % 4) * 4;
      F.obstaculos.push({ tipo: "predio", x: (ext - CAL) / 2, z: z + w / 2, comp: ext - CAL - 1, larg: w, alt: h, variante: variante++ % 5, ang: 0 });
      F.obstaculos.push({ tipo: "predio", x: (extFim + CAL + S) / 2, z: z + w / 2, comp: S - extFim - CAL - 1, larg: w, alt: h, variante: variante++ % 5, ang: 0 });
    }

    // ---------- quarteirões ----------
    const construtores = { residencial, estacionamento, shopping, comercial, posto, praca };
    for (let j = 0; j < N - 1; j++) {
      for (let i = 0; i < N - 1; i++) {
        const q = {
          i, j, tipo: TIPOS[j][i],
          x0: pos(i) + RW / 2 + CAL, z0: pos(j) + RW / 2 + CAL, x1: pos(i + 1) - RW / 2 - CAL, z1: pos(j + 1) - RW / 2 - CAL,
          entradas: { norte: [], sul: [], oeste: [], leste: [] },
          ruaNorte: RUAS_H[j], ruaSul: RUAS_H[j + 1],
        };
        // pontos na faixa da rua ao lado de cada face (para a rota até a vaga)
        q.acessoNorte = (x) => ({ x, z: q.z0 - CAL - RW / 2 + FAIXA });
        q.acessoSul = (x) => ({ x, z: q.z1 + CAL + RW / 2 - FAIXA });
        construtores[q.tipo](F, W, q);
        calcadas(F, q);
        W.quadras.push({ i, j, tipo: q.tipo, x0: q.x0, z0: q.z0, x1: q.x1, z1: q.z1 });
      }
    }

    // ---------- pedestres nas calçadas ----------
    for (let k = 0; k < 10; k++) {
      const q = W.quadras[(k * 5) % W.quadras.length];
      const z = k % 2 ? q.z0 - CAL / 2 : q.z1 + CAL / 2;
      U.pedestre(F, [{ x: q.x0 + 2, z }, { x: q.x1 - 2, z }], 1.1);
    }

    // começa na rua, perto do canto noroeste, parado em neutro com o freio de mão
    F.inicio = { x: pos(0) + 22, z: pos(1) + FAIXA, ang: 0, marcha: "N" };
    delete F.rand;
    return F;
  }

  // Calçadas em volta do quarteirão, com rebaixos onde há entradas
  function calcadas(F, q) {
    const segmentos = (a0, a1, gaps) => {
      const ord = gaps.slice().sort((p, r) => p.c - r.c);
      const lista = [];
      let ini = a0;
      for (const g of ord) { if (g.c - g.w / 2 > ini) lista.push([ini, g.c - g.w / 2]); ini = g.c + g.w / 2; }
      if (a1 > ini) lista.push([ini, a1]);
      return lista;
    };
    for (const [a, b] of segmentos(q.x0, q.x1, q.entradas.norte)) U.bloco(F, a, q.z0 - CAL, b, q.z0, "calcada", 0.15);
    for (const [a, b] of segmentos(q.x0, q.x1, q.entradas.sul)) U.bloco(F, a, q.z1, b, q.z1 + CAL, "calcada", 0.15);
    for (const [a, b] of segmentos(q.z0 - CAL, q.z1 + CAL, q.entradas.oeste)) U.bloco(F, q.x0 - CAL, a, q.x0, b, "calcada", 0.15);
    for (const [a, b] of segmentos(q.z0 - CAL, q.z1 + CAL, q.entradas.leste)) U.bloco(F, q.x1, a, q.x1 + CAL, b, "calcada", 0.15);
    q.entradas.norte.forEach((g) => F.decor.push({ tipo: "rebaixo", x0: g.c - g.w / 2, z0: q.z0 - CAL, x1: g.c + g.w / 2, z1: q.z0 }));
    q.entradas.sul.forEach((g) => F.decor.push({ tipo: "rebaixo", x0: g.c - g.w / 2, z0: q.z1, x1: g.c + g.w / 2, z1: q.z1 + CAL }));
    F.decor.push({ tipo: "chao", tipo2: q.tipo, x0: q.x0, z0: q.z0, x1: q.x1, z1: q.z1 });
  }

  function muro(F, x0, z0, x1, z1) { U.bloco(F, x0, z0, x1, z1, "muro", 0.9); }

  // Casas com garagem dos dois lados do quarteirão
  function residencial(F, W, q) {
    const L3 = (q.x1 - q.x0) / 3;
    for (const lado of ["norte", "sul"]) {
      const frente = lado === "norte" ? q.z0 : q.z1, dir = lado === "norte" ? 1 : -1;
      const zf = (d) => frente + dir * d;
      const faixaZ = (d0, d1) => [Math.min(zf(d0), zf(d1)), Math.max(zf(d0), zf(d1))];
      for (let k = 0; k < 3; k++) {
        const lx = q.x0 + k * L3, gx = lx + 12.4;
        const [hz0, hz1] = faixaZ(5, 14);
        F.obstaculos.push({ tipo: "casa", x: lx + 5.4, z: (hz0 + hz1) / 2, comp: 9.2, larg: 9, alt: 6.5, ang: 0 });
        const [gz0, gz1] = faixaZ(5, 11.7);
        const [fz0, fz1] = faixaZ(11.5, 11.7);
        U.bloco(F, lx + 10.4, fz0, lx + 14.4, fz1, "parede", 2.6);
        U.bloco(F, lx + 10.4, gz0, lx + 10.6, gz1, "parede", 2.6);
        U.bloco(F, lx + 14.2, gz0, lx + 14.4, gz1, "parede", 2.6);
        F.decor.push({ tipo: "telhado", x0: lx + 10.4, z0: gz0, x1: lx + 14.4, z1: gz1, y: 2.6 });
        const [cz0, cz1] = faixaZ(0.3, 0.7);
        U.bloco(F, lx + 0.2, cz0, gx - 2.4, cz1, "cerca", 0.8);
        U.bloco(F, gx + 2.4, cz0, lx + L3 - 0.2, cz1, "cerca", 0.8);
        q.entradas[lado].push({ c: gx, w: 4.6 });
        const ang = dir > 0 ? PI / 2 : -PI / 2;
        if (F.rand() < 0.4) U.carroParado(F, gx, zf(8.4), F.rand() < 0.5 ? ang : ang + PI, U.escolher(F, ["hatch", "sedan"]));
        else {
          const acesso = lado === "norte" ? q.acessoNorte(gx) : q.acessoSul(gx);
          F.livresMissao.push({ x: gx, z: zf(8.25), ang, comp: 6.2, larg: 3.3, entrada: { x: gx, z: zf(2.6) }, nome: "Garagem de casa — " + (lado === "norte" ? q.ruaNorte : q.ruaSul), caminho: [acesso], garagem: true });
        }
      }
    }
    U.bloco(F, q.x0, q.z0 + 24.8, q.x1, q.z0 + 25.2, "cerca", 1.8);
    for (let k = 0; k < 4; k++) F.decor.push({ tipo: "arvore", x: q.x0 + 6 + k * 12.5, z: q.z0 + 20 + (k % 2) * 10 });
  }

  // Estacionamento aberto com 5 fileiras
  function estacionamento(F, W, q) {
    muro(F, q.x0 + 6.8, q.z0, q.x1, q.z0 + 0.3);
    muro(F, q.x0, q.z1 - 0.3, q.x1 - 6.8, q.z1);
    muro(F, q.x0, q.z0, q.x0 + 0.3, q.z1 - 0.3);
    muro(F, q.x1 - 0.3, q.z0 + 0.3, q.x1, q.z1);
    q.entradas.norte.push({ c: q.x0 + 3.4, w: 6.2 });
    q.entradas.sul.push({ c: q.x1 - 3.4, w: 6.2 });
    const xs = q.x0 + 6.8, n = 13, nome = "Estacionamento — " + q.ruaNorte;
    const filas = [[0.3, 1], [17.3, -1], [17.3, 1], [34.3, -1], [34.3, 1]];
    for (const [l, dir] of filas) {
      const linha = q.z0 + l;
      const zEntrada = linha + dir * 8.2;
      U.fileiraPerp(F, {
        x0: xs, linha, dir, n, larg: 2.8, comp: 5, alvo: -1, ocupacao: 0.65, nome,
        caminho: [q.acessoNorte(q.x0 + 3.4), { x: q.x0 + 3.4, z: q.z0 + 2 }, { x: q.x0 + 3.4, z: zEntrada }],
      });
    }
    F.decor.push({ tipo: "placaE", x: q.x0 + 7.2, z: q.z0 - 0.8 });
    for (const z of [q.z0 + 17.3, q.z0 + 34.3]) F.decor.push({ tipo: "poste", x: xs - 0.4, z, ang: 0 });
  }

  // Shopping: prédio grande + estacionamento na frente
  function shopping(F, W, q) {
    F.obstaculos.push({ tipo: "predio", x: (q.x0 + q.x1) / 2, z: q.z0 + 7.5, comp: q.x1 - q.x0, larg: 15, alt: 14, variante: 1, ang: 0, letreiro: "SHOPPING CENTRAL" });
    U.bloco(F, q.x0, q.z0 + 15, q.x1, q.z0 + 17.5, "calcada", 0.15);
    muro(F, q.x0 + 6.8, q.z1 - 0.3, q.x1 - 6.8, q.z1);
    muro(F, q.x0, q.z0 + 17.5, q.x0 + 0.3, q.z1);
    muro(F, q.x1 - 0.3, q.z0 + 17.5, q.x1, q.z1);
    q.entradas.sul.push({ c: q.x0 + 3.4, w: 6.2 }, { c: q.x1 - 3.4, w: 6.2 });
    const xs = q.x0 + 6.8, nome = "Shopping Central";
    for (const [l, dir] of [[17.5, 1], [34.5, -1], [34.5, 1]]) {
      const linha = q.z0 + l;
      U.fileiraPerp(F, {
        x0: xs, linha, dir, n: 13, larg: 2.8, comp: 5, alvo: -1, ocupacao: 0.7, nome,
        caminho: [q.acessoSul(q.x0 + 3.4), { x: q.x0 + 3.4, z: q.z1 - 2 }, { x: q.x0 + 3.4, z: linha + dir * 8.2 }],
      });
    }
    U.pedestre(F, [{ x: q.x0 + 4, z: q.z0 + 16.2 }, { x: q.x1 - 4, z: q.z0 + 16.2 }], 1.0);
    U.pedestre(F, [{ x: q.x1 - 6, z: q.z0 + 16.4 }, { x: q.x0 + 6, z: q.z0 + 16.4 }], 1.2);
  }

  // Lojas e escritórios com estacionamento na frente
  function comercial(F, W, q) {
    const alturas = [18, 26, 22];
    [[q.x0, q.x0 + 15.5], [q.x0 + 17.25, q.x0 + 32.75], [q.x0 + 34.5, q.x1]].forEach(([a, b], k) =>
      F.obstaculos.push({ tipo: "predio", x: (a + b) / 2, z: (q.z0 + 16 + q.z1) / 2, comp: b - a, larg: q.z1 - q.z0 - 16, alt: alturas[(k + q.i) % 3], variante: (k + q.j + 2) % 5, ang: 0 }));
    muro(F, q.x0 + 6.8, q.z0, q.x1 - 6.8, q.z0 + 0.3);
    muro(F, q.x0, q.z0, q.x0 + 0.3, q.z0 + 16);
    muro(F, q.x1 - 0.3, q.z0, q.x1, q.z0 + 16);
    q.entradas.norte.push({ c: q.x0 + 3.4, w: 6.2 }, { c: q.x1 - 3.4, w: 6.2 });
    const linha = q.z0 + 16;
    U.fileiraPerp(F, {
      x0: q.x0 + 6.8, linha, dir: -1, n: 13, larg: 2.8, comp: 5, alvo: -1, ocupacao: 0.6, nome: "Lojas da " + q.ruaNorte,
      caminho: [q.acessoNorte(q.x0 + 3.4), { x: q.x0 + 3.4, z: q.z0 + 2 }, { x: q.x0 + 3.4, z: linha - 8.2 }],
    });
  }

  // Posto de combustível
  function posto(F, W, q) {
    F.obstaculos.push({ tipo: "predio", x: (q.x0 + q.x1) / 2, z: q.z1 - 5.5, comp: q.x1 - q.x0 - 24, larg: 11, alt: 4.5, variante: 3, ang: 0, letreiro: "LOJA" });
    F.obstaculos.push({ tipo: "bomba", x: q.x0 + 19, z: q.z0 + 20, comp: 1.2, larg: 4, alt: 1.6, ang: 0 });
    F.obstaculos.push({ tipo: "bomba", x: q.x0 + 31, z: q.z0 + 20, comp: 1.2, larg: 4, alt: 1.6, ang: 0 });
    F.decor.push({ tipo: "cobertura", x0: q.x0 + 11, z0: q.z0 + 12, x1: q.x1 - 11, z1: q.z0 + 28, y: 5.2 });
    W.postos.push({ x0: q.x0 + 12, z0: q.z0 + 12, x1: q.x1 - 12, z1: q.z0 + 28, nome: "Posto Estaciona Aí" });
    muro(F, q.x0 + 8.5, q.z0, q.x1 - 8.5, q.z0 + 0.3);
    muro(F, q.x0, q.z0, q.x0 + 0.3, q.z1);
    muro(F, q.x1 - 0.3, q.z0, q.x1, q.z1);
    muro(F, q.x0, q.z1 - 0.3, q.x1, q.z1);
    q.entradas.norte.push({ c: q.x0 + 4.4, w: 7 }, { c: q.x1 - 4.4, w: 7 });
    const linha = q.z1 - 11;
    U.fileiraPerp(F, {
      x0: q.x0 + 19, linha, dir: -1, n: 4, larg: 3, comp: 5, alvo: -1, ocupacao: 0.3, nome: "Posto Estaciona Aí",
      caminho: [q.acessoNorte(q.x0 + 4.4), { x: q.x0 + 4.4, z: q.z0 + 3 }, { x: q.x0 + 4.4, z: linha - 8.2 }],
    });
    F.decor.push({ tipo: "totem", x: q.x0 + 9.5, z: q.z0 + 2 });
  }

  // Praça com árvores (sem entrada de carros)
  function praca(F, W, q) {
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * PI * 2;
      F.decor.push({ tipo: "arvore", x: (q.x0 + q.x1) / 2 + Math.cos(a) * 18, z: (q.z0 + q.z1) / 2 + Math.sin(a) * 18 });
    }
    F.decor.push({ tipo: "fonte", x: (q.x0 + q.x1) / 2, z: (q.z0 + q.z1) / 2 });
    const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2;
    U.pedestre(F, [{ x: q.x0 + 4, z: cz }, { x: cx - 4, z: cz }], 0.9);
    U.pedestre(F, [{ x: cx, z: q.z0 + 4 }, { x: cx, z: cz - 4 }], 1.0);
  }

  // ---------- regras de trânsito do jogador ----------
  function criarRegras(W) {
    const parou = {};
    let noDentro = -1, antX = null, antZ = null;
    const meio = W.RW / 2;
    return {
      // devolve uma lista de infrações cometidas neste passo
      atualizar(c, t) {
        const ev = [];
        let dentro = -1;
        for (const n of W.nos) {
          if (n.tipo === "livre") continue;
          const dx = c.x - n.x, dz = c.z - n.z, ax = Math.abs(dx), az = Math.abs(dz);
          if (ax <= meio && az <= meio) { dentro = n.id; continue; }
          const naChegada = (az < meio && ax < meio + 16) || (ax < meio && az < meio + 16);
          if (naChegada && Math.abs(c.v) < 0.4) parou[n.id] = true;
        }
        if (dentro >= 0 && dentro !== noDentro && antX !== null) {
          const n = W.nos[dentro];
          const eixo = Math.abs(antX - n.x) > Math.abs(antZ - n.z) ? "x" : "z";
          if (n.tipo === "pare" && !parou[n.id]) ev.push({ tipo: "infracao", msg: "Não parou no PARE! −50 pontos", pontos: -50 });
          if (n.tipo === "semaforo" && estadoSemaforo(n, eixo, t) === "vermelho") ev.push({ tipo: "infracao", msg: "Avançou o sinal vermelho! −100 pontos", pontos: -100 });
        }
        if (dentro < 0 && noDentro >= 0) parou[noDentro] = false;
        noDentro = dentro;
        antX = c.x; antZ = c.z;
        return ev;
      },
      // próxima sinalização à frente do carro
      proxima(c, t) {
        const co = Math.cos(c.ang), s = Math.sin(c.ang);
        let melhor = null;
        for (const n of W.nos) {
          if (n.tipo === "livre") continue;
          const dx = n.x - c.x, dz = n.z - c.z;
          const frente = dx * co + dz * s, lado = Math.abs(-dx * s + dz * co);
          if (frente > meio && frente < 80 && lado < meio + 1 && (!melhor || frente < melhor.dist)) {
            const eixo = Math.abs(co) > Math.abs(s) ? "x" : "z";
            melhor = { tipo: n.tipo, dist: frente - W.LP, estado: n.tipo === "semaforo" ? estadoSemaforo(n, eixo, t) : null, parou: !!parou[n.id] };
          }
        }
        return melhor;
      },
      parou,
    };
  }

  // ---------- missões ----------
  function novaMissao(F, c, anterior, rand) {
    rand = rand || Math.random;
    const opcoes = F.livresMissao.filter((v) => v !== anterior && Math.hypot(v.x - c.x, v.z - c.z) > 45);
    const v = opcoes[Math.floor(rand() * opcoes.length)];
    const sentido = v.garagem ? "qualquer" : rand() < 0.35 ? "re" : "qualquer";
    return Object.assign({}, v, { sentido, origem: v });
  }

  // Rota pelas ruas: carro → cruzamentos → acesso → caminho interno → vaga
  function rota(W, c, alvo) {
    if (!alvo) return null;
    const pts = [{ x: c.x, z: c.z }];
    const acesso = alvo.caminho && alvo.caminho[0] ? alvo.caminho[0] : alvo.entrada;
    if (Math.hypot(c.x - alvo.x, c.z - alvo.z) > 30) {
      const maisPerto = (p) => W.nos.reduce((m, n) => (Math.hypot(n.x - p.x, n.z - p.z) < Math.hypot(m.x - p.x, m.z - p.z) ? n : m));
      const ini = maisPerto(c), fim = maisPerto(acesso);
      // busca em largura na grade de ruas
      const veio = { [ini.id]: -1 }, fila = [ini.id];
      while (fila.length) {
        const u = fila.shift();
        if (u === fim.id) break;
        for (const v of W.nos[u].viz) if (veio[v] === undefined) { veio[v] = u; fila.push(v); }
      }
      const nos = [];
      for (let u = fim.id; u !== -1; u = veio[u]) nos.unshift(W.nos[u]);
      nos.forEach((n) => pts.push({ x: n.x, z: n.z }));
      (alvo.caminho || []).forEach((p) => pts.push(p));
    } else (alvo.caminho || []).slice(1).forEach((p) => pts.push(p));
    pts.push(alvo.entrada, { x: alvo.x, z: alvo.z });
    return pts;
  }

  function noPosto(W, c) {
    return W.postos.find((p) => c.x > p.x0 && c.x < p.x1 && c.z > p.z0 && c.z < p.z1) || null;
  }

  global.Mundo = { criar, criarRegras, novaMissao, rota, noPosto, estadoSemaforo, CONST: { N, M, B, RW, CAL, FAIXA, LP, S } };
})(typeof window !== "undefined" ? window : globalThis);
