// =====================================================================
//  FASES — as 30 fases do simulador, descritas só com dados.
//  Cada fase tem: limites do mapa, obstáculos (caixas), vagas pintadas,
//  a vaga-alvo, posição inicial, veículos/pedestres em movimento e
//  configurações do cenário (noite, teto, piso...).
//  Medidas em metros. x → direita, z → "para baixo" no mapa.
// =====================================================================
(function (global) {
  "use strict";
  const PI = Math.PI;

  const MODELOS = {
    hatch:  { comp: 4.0, larg: 1.75 },
    sedan:  { comp: 4.5, larg: 1.82 },
    suv:    { comp: 4.7, larg: 1.92 },
    van:    { comp: 5.0, larg: 2.0 },
    picape: { comp: 5.3, larg: 1.95 },
  };
  const CORES = ["#b3261e", "#1f2d3d", "#e8e8e8", "#7d8790", "#2a6fb0", "#138a72", "#6c3483",
    "#c45a12", "#151515", "#b8c0c8", "#2e8b3d", "#d9cfb4", "#8a1c1c", "#33415c"];
  const ROUPAS = ["#e74c3c", "#3498db", "#f1c40f", "#9b59b6", "#1abc9c", "#ecf0f1", "#e67e22", "#2c3e50"];

  const AMBIENTES = {
    bairro: "Bairro",
    rua: "Rua",
    shopping: "Shopping",
    garagem: "Garagem residencial",
    predio: "Edifício garagem",
    subsolo: "Subsolo",
    centro: "Centro à noite",
  };

  // Gerador de números "aleatórios" sempre iguais para a mesma fase
  function gerador(semente) {
    return function () {
      semente = (semente + 0x6d2b79f5) | 0;
      let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function base(id, nome, ambiente, W, H) {
    return {
      id, nome, ambiente,
      limites: { x0: 0, z0: 0, x1: W, z1: H },
      obstaculos: [], moveis: [], vagas: [], decor: [],
      alvo: null, inicio: null,
      tolerancia: 10, tempoPar: 90,
      objetivo: "", dica: "",
      cena: {},
      rand: gerador(id * 7919 + 13),
    };
  }

  function escolher(F, lista) { return lista[Math.floor(F.rand() * lista.length)]; }

  function bloco(F, x0, z0, x1, z1, tipo, alt, extra) {
    F.obstaculos.push(Object.assign({
      tipo, x: (x0 + x1) / 2, z: (z0 + z1) / 2, ang: 0, comp: x1 - x0, larg: z1 - z0, alt,
    }, extra || {}));
  }

  function objeto(F, tipo, x, z, ang, comp, larg, alt) {
    F.obstaculos.push({ tipo, x, z, ang: ang || 0, comp, larg, alt });
  }
  const cone = (F, x, z) => objeto(F, "cone", x, z, 0, 0.45, 0.45, 0.7);
  const carrinho = (F, x, z, ang) => objeto(F, "carrinho", x, z, ang || 0, 0.95, 0.6, 1.0);
  const barreira = (F, x, z, ang, comp) => objeto(F, "barreira", x, z, ang || 0, comp || 2, 0.6, 0.8);
  const pilar = (F, x, z, tam) => objeto(F, "pilar", x, z, 0, tam || 0.45, tam || 0.45, 3);

  // Paredes em volta de todo o mapa
  function contorno(F, tipo, alt) {
    const { x0, z0, x1, z1 } = F.limites, e = 0.6;
    bloco(F, x0 - e, z0 - e, x1 + e, z0, tipo, alt);
    bloco(F, x0 - e, z1, x1 + e, z1 + e, tipo, alt);
    bloco(F, x0 - e, z0, x0, z1, tipo, alt);
    bloco(F, x1, z0, x1 + e, z1, tipo, alt);
  }

  function carroParado(F, x, z, ang, modelo) {
    const M = MODELOS[modelo];
    F.obstaculos.push({ tipo: "carro", modelo, cor: escolher(F, CORES), x, z, ang, comp: M.comp, larg: M.larg, alt: 1.5 });
  }

  function escolherModelo(F, compVaga, lista) {
    const ok = (lista || ["hatch", "sedan", "sedan", "suv", "hatch", "van", "picape"])
      .filter((m) => MODELOS[m].comp <= compVaga - 0.2);
    return escolher(F, ok.length ? ok : ["hatch"]);
  }

  // Fileira de vagas perpendiculares (de frente para uma linha/parede).
  // dir = +1: as vagas crescem para +z a partir da "linha"; dir = -1: para -z.
  function fileiraPerp(F, o) {
    const ang = o.dir > 0 ? -PI / 2 : PI / 2;   // de frente = nariz apontando para a linha
    for (let i = 0; i < o.n; i++) {
      const cx = o.x0 + (i + 0.5) * o.larg;
      const cz = o.linha + (o.dir * o.comp) / 2;
      const vaga = { x: cx, z: cz, ang, comp: o.comp, larg: o.larg };
      F.vagas.push(vaga);
      const ehAlvo = i === o.alvo;
      const vizinho = o.alvo >= 0 && Math.abs(i - o.alvo) === 1;
      if (ehAlvo) {
        F.alvo = Object.assign({}, vaga, {
          sentido: o.sentido || "qualquer",
          entrada: { x: cx, z: o.linha + o.dir * (o.comp + 3.2) },
        });
        continue;
      }
      const livre = (o.livres || []).includes(i) || (!vizinho && o.ocupacao !== undefined && F.rand() > o.ocupacao);
      if (livre) {
        // no mundo aberto, as vagas livres viram destinos de missões
        if (F.livresMissao) F.livresMissao.push(Object.assign({}, vaga, { entrada: { x: cx, z: o.linha + o.dir * (o.comp + 3.2) }, nome: o.nome || "", caminho: o.caminho || [] }));
        continue;
      }

      let modelo;
      if (vizinho && o.vizinhos && o.vizinhos.modelos) modelo = o.vizinhos.modelos[i < o.alvo ? 0 : 1];
      else modelo = escolherModelo(F, o.comp, o.modelos);
      const M = MODELOS[modelo];
      const folga = Math.max(0, (o.larg - M.larg) / 2 - 0.05);
      let lateral = o.semJitter ? 0 : (F.rand() * 2 - 1) * Math.min(0.12, folga);
      if (vizinho && o.vizinhos && o.vizinhos.aperto) lateral = Math.sign(o.alvo - i) * Math.min(o.vizinhos.aperto, folga);
      const deFrente = F.rand() < 0.6;
      const recuo = 0.25 + F.rand() * 0.25;
      const giro = o.semJitter ? 0 : (F.rand() * 2 - 1) * 0.025;
      carroParado(F, cx + lateral, o.linha + o.dir * (recuo + M.comp / 2), (deFrente ? ang : ang + PI) + giro, modelo);
    }
  }

  // Fileira de vagas paralelas ao meio-fio (baliza).
  function fileiraParalela(F, o) {
    for (let i = 0; i < o.n; i++) {
      const cx = o.x0 + (i + 0.5) * o.comp;
      const cz = o.meioFio + (o.dir * o.larg) / 2;
      const vaga = { x: cx, z: cz, ang: o.sentidoVia, comp: o.comp, larg: o.larg };
      F.vagas.push(vaga);
      if (i === o.alvo) {
        F.alvo = Object.assign({}, vaga, {
          sentido: "frente",
          paralela: true,
          entrada: { x: cx + Math.cos(o.sentidoVia) * (o.comp / 2 + 2.5), z: o.meioFio + o.dir * (o.larg + 1.9) },
        });
        continue;
      }
      if (o.ocupacao !== undefined && F.rand() > o.ocupacao && Math.abs(i - o.alvo) !== 1) continue;
      const modelo = escolherModelo(F, o.comp - 0.4, ["hatch", "sedan", "sedan", "suv"]);
      const M = MODELOS[modelo];
      const folga = Math.max(0, (o.comp - M.comp) / 2 - 0.1);
      let desloc = (F.rand() * 2 - 1) * Math.min(0.25, folga);
      if (o.alvo >= 0 && Math.abs(i - o.alvo) === 1 && o.aperto) desloc = Math.sign(o.alvo - i) * Math.min(o.aperto, folga);
      const lateral = o.meioFio + o.dir * (0.15 + M.larg / 2);
      carroParado(F, cx + desloc, lateral, o.sentidoVia + (F.rand() * 2 - 1) * 0.02, modelo);
    }
  }

  function pedestre(F, caminho, vel, modo) {
    F.moveis.push({ tipo: "pessoa", caminho, vel: vel || 1.2, modo: modo || "vaivem", comp: 0.5, larg: 0.6, cor: escolher(F, ROUPAS) });
  }

  function carroMovel(F, caminho, vel, modo, reinicio) {
    const modelo = escolher(F, ["hatch", "sedan", "suv"]);
    const M = MODELOS[modelo];
    F.moveis.push({ tipo: "carro", modelo, cor: escolher(F, CORES), caminho, vel: vel || 4, modo: modo || "loop", reinicio, comp: M.comp, larg: M.larg });
  }

  // =================================================================
  //  AMBIENTES (cada um monta um tipo de cenário)
  // =================================================================

  // Estacionamento aberto pequeno (bairro / centro à noite)
  function lote(id, nome, p) {
    const W = 36, H = 22, comp = 5.3, larg = p.larg;
    const F = base(id, nome, p.ambiente || "bairro", W, H);
    F.cena = { noite: !!p.noite, piso: "asfalto", teto: null };
    contorno(F, "muro", 1.2);
    const n = Math.floor((W - 4) / larg), x0 = (W - n * larg) / 2;
    const alvo = p.alvo === "fim" ? n - 1 : p.alvo;
    fileiraPerp(F, { x0, linha: 0, dir: 1, n, larg, comp, alvo: p.fileira === 0 ? alvo : -1, livres: p.livres0, ocupacao: p.ocupacao, sentido: p.sentido, vizinhos: p.vizinhos });
    if (p.duas) fileiraPerp(F, { x0, linha: H, dir: -1, n, larg, comp, alvo: p.fileira === 1 ? alvo : -1, livres: p.livres1, ocupacao: p.ocupacao, sentido: p.sentido, vizinhos: p.vizinhos });
    F.inicio = { x: 3.4, z: p.duas ? H / 2 : 12.5, ang: 0 };
    (p.fileirasCones || []).forEach((fc) => {
      for (let z = fc.z0; z <= fc.z1 + 1e-6; z += 0.8) cone(F, fc.x, z);
    });
    (p.pessoas || []).forEach((cam) => pedestre(F, cam, 1.1));
    return F;
  }

  // Rua com vagas paralelas (baliza)
  function rua(id, nome, p) {
    const W = p.W || 64, via = p.via || 11, cal = 3, H = cal * 2 + via;
    const F = base(id, nome, p.ambiente || "rua", W, H);
    F.cena = { noite: !!p.noite, piso: "asfalto", teto: null, rua: { z0: cal, z1: cal + via } };
    contorno(F, "limite", 2.5);
    bloco(F, 0, 0, W, cal, "calcada", 0.15);
    bloco(F, 0, H - cal, W, H, "calcada", 0.15);
    const larg = 2.3, comp = p.comp;
    const n = Math.floor((W - 8) / comp), x0 = (W - n * comp) / 2;
    fileiraParalela(F, { x0, meioFio: H - cal, dir: -1, n, comp, larg, alvo: p.alvo, sentidoVia: 0, aperto: p.aperto, ocupacao: 1 });
    if (p.ambosLados) fileiraParalela(F, { x0, meioFio: cal, dir: 1, n, comp, larg, alvo: -1, sentidoVia: p.maoUnica ? 0 : PI, ocupacao: 0.85 });
    const zTopo = cal + (p.ambosLados ? larg : 0), zBase = H - cal - larg;
    const zDireita = p.maoUnica ? (zTopo + zBase) / 2 : zBase - (zBase - zTopo) / 4;
    const zContra = zTopo + (zBase - zTopo) / 4;
    F.cena.rua.centro = (zTopo + zBase) / 2;
    F.cena.rua.maoUnica = !!p.maoUnica;
    F.inicio = { x: 3.5, z: zDireita, ang: 0 };
    for (let k = 0; k < (p.trafegoContra || 0); k++) {
      carroMovel(F, [{ x: W + 6 - k * (W / Math.max(1, p.trafegoContra)), z: zContra }, { x: -6, z: zContra }], 5.5, "teletransporte", { x: W + 6, z: zContra });
    }
    for (let k = 0; k < (p.trafegoMesmo || 0); k++) {
      carroMovel(F, [{ x: -10 - k * 30, z: zDireita }, { x: W + 6, z: zDireita }], 5, "teletransporte", { x: -8, z: zDireita });
    }
    (p.pessoas || []).forEach((cam) => pedestre(F, cam, 1.2));
    return F;
  }

  // Estacionamento grande de shopping: 4 fileiras e 2 corredores
  function shopping(id, nome, p) {
    const W = 56, H = 34, comp = 5, larg = p.larg;
    const F = base(id, nome, "shopping", W, H);
    F.cena = { noite: !!p.noite, piso: "asfalto", teto: null };
    contorno(F, "muro", 0.8);
    const n = Math.floor(42 / larg), x0 = (W - n * larg) / 2;
    const filas = [{ linha: 0, dir: 1 }, { linha: 17, dir: -1 }, { linha: 17, dir: 1 }, { linha: 34, dir: -1 }];
    filas.forEach((f, k) => fileiraPerp(F, {
      x0, linha: f.linha, dir: f.dir, n, larg, comp,
      alvo: p.fileira === k ? p.alvo : -1, ocupacao: p.ocupacao, sentido: p.sentido, vizinhos: p.vizinhos,
    }));
    for (let k = 0; k <= n; k += 4) objeto(F, "poste", x0 + k * larg, 17, 0, 0.3, 0.3, 7);
    const volta = [{ x: 3.6, z: 9.7 }, { x: 52.4, z: 9.7 }, { x: 52.4, z: 24.3 }, { x: 3.6, z: 24.3 }];
    for (let k = 0; k < (p.carros || 0); k++) {
      const desloc = (k * 2 + 1) % 4;
      carroMovel(F, volta.slice(desloc).concat(volta.slice(0, desloc)), 3.5, "loop");
    }
    const caminhosPessoas = [
      [{ x: 9, z: 5.7 }, { x: 46, z: 5.7 }],
      [{ x: 46, z: 28.3 }, { x: 9, z: 28.3 }],
      [{ x: 5.8, z: 30 }, { x: 5.8, z: 4 }],
      [{ x: 20, z: 11.3 }, { x: 40, z: 11.3 }],
    ];
    for (let k = 0; k < (p.pessoas || 0); k++) pedestre(F, caminhosPessoas[k % caminhosPessoas.length], 1.1);
    (p.objetos || []).forEach((o) => (o.tipo === "cone" ? cone(F, o.x, o.z) : carrinho(F, o.x, o.z, o.ang)));
    F.inicio = { x: 10, z: 26.6, ang: 0 };
    F.decor.push({ tipo: "shopping", x0: 2, x1: W - 2, z: -1 });
    return F;
  }

  // Casa com garagem: sai da rua, entra na garagem
  function garagem(id, nome, p) {
    const W = 40, H = 22, gx = 20, e = 0.2, zF = 1, zP = 7.5, altG = 2.6;
    const F = base(id, nome, "garagem", W, H);
    const Wi = p.Wi, D = p.porta, xe = gx - Wi / 2, xd = gx + Wi / 2;
    F.cena = { noite: !!p.noite, piso: "asfalto", teto: null };
    contorno(F, "limite", 3);
    // paredes da garagem
    bloco(F, xe - e, zF - e, xd + e, zF, "parede", altG);
    bloco(F, xe - e, zF, xe, zP + e, "parede", altG);
    bloco(F, xd, zF, xd + e, zP + e, "parede", altG);
    if (D < Wi) {
      bloco(F, xe, zP, gx - D / 2, zP + e, "parede", altG);
      bloco(F, gx + D / 2, zP, xd, zP + e, "parede", altG);
    }
    // casas dos lados
    bloco(F, xd + e, 0, Math.min(W, xd + e + 11), zP + e, "casa", 5.5);
    bloco(F, Math.max(0, xe - e - 11), 0, xe - e, zP + e, "casa", 5);
    if (xe - e - 11 > 0) bloco(F, 0, 0, xe - e - 11, zP + e, "cerca", 1.6);
    if (xd + e + 11 < W) bloco(F, xd + e + 11, 0, W, zP + e, "cerca", 1.6);
    // jardim e calçada com rebaixo para o carro passar
    const dl = gx - D / 2 - 0.6, dr = gx + D / 2 + 0.6;
    bloco(F, 0, zP + e, dl, 10, "cerca", 0.9);
    bloco(F, dr, zP + e, W, 10, "cerca", 0.9);
    bloco(F, 0, 10, dl, 12, "calcada", 0.15);
    bloco(F, dr, 10, W, 12, "calcada", 0.15);
    bloco(F, 0, 20, W, 22, "calcada", 0.15);

    // coisas dentro da garagem
    let zMin = zF + 0.1, xMin = xe + 0.1, xMax = xd - 0.1;
    if (p.prateleira) { bloco(F, xe, zF, xd, zF + 0.45, "prateleira", 1.8); zMin = zF + 0.55; }
    if (p.bicicleta) { objeto(F, "bicicleta", xe + 0.35, zMin + 1.0, PI / 2, 1.7, 0.5, 1.0); xMin = xe + 0.7; }
    if (p.lixeiras) { objeto(F, "lixeira", xd - 0.4, zMin + 0.35, 0, 0.6, 0.6, 1.1); zMin += 0.8; }
    if (p.dupla) {
      carroParado(F, gx - Wi / 4, (zMin + zP) / 2, -PI / 2, "suv");
      xMin = gx + 0.05;
    }
    F.alvo = {
      x: (xMin + xMax) / 2, z: (zMin + zP) / 2, ang: -PI / 2,
      comp: zP - zMin, larg: xMax - xMin, sentido: p.sentido,
      entrada: { x: (xMin + xMax) / 2, z: 15.8 },
    };
    if (p.ruaOcupada) fileiraParalela(F, { x0: 2, meioFio: 20, dir: -1, n: 6, comp: 6.2, larg: 2.1, alvo: -1, sentidoVia: PI, ocupacao: 1 });
    F.inicio = { x: 4, z: p.ruaOcupada ? 14.9 : 17.6, ang: 0 };
    if (p.pedestre) pedestre(F, [{ x: 3, z: 11 }, { x: 37, z: 11 }], 1.1);
    F.decor.push({ tipo: "telhado", x0: xe - e, z0: zF - e, x1: xd + e, z1: zP + e, y: altG });
    F.decor.push({ tipo: "portao", x: gx, z: zP + 0.1, larg: Math.min(D, Wi), y: altG });
    F.decor.push({ tipo: "luzInterna", x: gx, z: (zF + zP) / 2, y: altG - 0.15 });
    return F;
  }

  // Estacionamento coberto: edifício garagem ou subsolo
  function coberto(id, nome, amb, p) {
    const sub = amb === "subsolo";
    const comp = 5.0, corr = p.corredor || (sub ? 6.0 : 6.5);
    const W = sub ? 46 : 50;
    const zMid = comp + corr + comp, H = zMid + comp + corr + comp;
    const F = base(id, nome, amb, W, H);
    F.cena = { noite: false, piso: "concreto", teto: sub ? 2.5 : 2.8, escuro: !!p.escuro, subsolo: sub };
    contorno(F, "parede", 3);
    const larg = p.larg, lateral = 6.5;
    const n = Math.floor((W - 2 * lateral) / larg), x0 = (W - n * larg) / 2;
    const cada = p.pilarCada || (sub ? 2 : 3);
    const modelos = larg >= 2.6 ? ["hatch", "sedan", "sedan", "suv"] : ["hatch", "sedan", "hatch"];
    const filas = [{ linha: 0, dir: 1 }, { linha: zMid, dir: -1 }, { linha: zMid, dir: 1 }, { linha: H, dir: -1 }];
    const alvo = p.alvo === "fim" ? n - 1 : p.alvo;
    filas.forEach((f, k) => fileiraPerp(F, {
      x0, linha: f.linha, dir: f.dir, n, larg, comp, modelos, semJitter: true,
      alvo: p.fileira === k ? alvo : -1, ocupacao: p.ocupacao, sentido: p.sentido,
    }));
    const tam = 0.45;
    for (let k = 0; k * cada <= n; k++) {
      const x = x0 + k * cada * larg;
      pilar(F, x, comp - tam / 2 - 0.05, tam);
      pilar(F, x, zMid, tam);
      pilar(F, x, H - comp + tam / 2 + 0.05, tam);
    }
    if (p.canto) bloco(F, x0 + n * larg + 0.02, 0, x0 + n * larg + 0.32, comp, "parede", 3);

    const z1 = comp + corr / 2, z2 = zMid + comp + corr / 2;
    const volta = [{ x: 3.6, z: z1 + 1.0 }, { x: W - 3.6, z: z1 + 1.0 }, { x: W - 3.6, z: z2 - 1.0 }, { x: 3.6, z: z2 - 1.0 }];
    for (let k = 0; k < (p.carros || 0); k++) {
      const desloc = (k * 2 + 1) % 4;
      carroMovel(F, volta.slice(desloc).concat(volta.slice(0, desloc)), 3, "loop");
    }
    const caminhosPessoas = [
      [{ x: 9, z: comp + 0.6 }, { x: W - 9, z: comp + 0.6 }],
      [{ x: W - 9, z: H - comp - 0.6 }, { x: 9, z: H - comp - 0.6 }],
      [{ x: 5.5, z: 4 }, { x: 5.5, z: H - 4 }],
    ];
    for (let k = 0; k < (p.pessoas || 0); k++) pedestre(F, caminhosPessoas[k % caminhosPessoas.length], 1.1);
    (p.extras || []).forEach((o) => {
      if (o.tipo === "cone") cone(F, o.x, o.z);
      else if (o.tipo === "barreira") barreira(F, o.x, o.z, o.ang, o.comp);
      else if (o.tipo === "carro") carroParado(F, o.x, o.z, o.ang, o.modelo || "sedan");
    });
    F.inicio = { x: 8.5, z: z2 + 1.0, ang: 0 };
    F.decor.push({ tipo: "elevador", x: 0.05, z: H / 2 });
    return F;
  }

  // =================================================================
  //  AS 30 FASES
  // =================================================================
  const f = [];

  // --- Bairro (1–4) ---
  f.push(Object.assign(lote(1, "Primeira vaga", { larg: 3.4, fileira: 0, alvo: 4, livres0: [3, 5], ocupacao: 0.5, sentido: "qualquer" }), {
    tolerancia: 15, tempoPar: 75,
    dica: "Solte o freio de mão ({freioMao}). Segure a embreagem ({embreagem}) e aperte {subir} para engatar a 1ª; solte a embreagem e o carro anda devagar. Entre na vaga, freie ({frear}) e aperte {estacionar}.",
  }));
  f.push(Object.assign(lote(2, "Entre dois carros", { larg: 3.0, duas: true, fileira: 0, alvo: 5, ocupacao: 0.85, sentido: "qualquer" }), {
    tolerancia: 12, tempoPar: 75,
    dica: "Abra um pouco para o lado oposto antes de virar: assim o carro entra mais reto.",
  }));
  f.push(Object.assign(lote(3, "Estacionar de ré", { larg: 3.1, duas: true, fileira: 1, alvo: 3, ocupacao: 0.8, sentido: "re" }), {
    tolerancia: 12, tempoPar: 90,
    dica: "Passe da vaga e pare. Segure a embreagem ({embreagem}) e aperte {re} para engatar a ré; solte a embreagem e acelere com cuidado. Olhe os retrovisores!",
  }));
  f.push(Object.assign(lote(4, "Vaga apertada", { larg: 2.6, duas: true, fileira: 0, alvo: 6, ocupacao: 0.9, sentido: "qualquer", vizinhos: { modelos: ["suv", "van"] } }), {
    tolerancia: 10, tempoPar: 90,
    dica: "Vaga estreita entre uma SUV e uma van. Entre bem devagar e corrija com pequenas manobras.",
  }));

  // --- Rua (5) ---
  f.push(Object.assign(rua(5, "Baliza na rua", { comp: 7.0, alvo: 4 }), {
    tolerancia: 10, tempoPar: 100,
    dica: "Pare ao lado do carro da frente, engate a ré ({embreagem} + {re}), vire tudo para a direita e dê ré. No meio do caminho, vire tudo para a esquerda.",
  }));

  // --- Shopping (6–10) ---
  f.push(Object.assign(shopping(6, "Estacionamento do shopping", { larg: 2.9, fileira: 2, alvo: 7, ocupacao: 0.7, sentido: "qualquer" }), {
    tolerancia: 10, tempoPar: 85,
    dica: "Estacionamento grande: siga a rota azul do minimapa até a vaga.",
  }));
  f.push(Object.assign(shopping(7, "Shopping lotado", { larg: 2.8, fileira: 0, alvo: 12, ocupacao: 1, pessoas: 2, sentido: "qualquer" }), {
    tolerancia: 10, tempoPar: 95,
    dica: "Só sobrou uma vaga, lá do outro lado. Cuidado com os pedestres: espere eles passarem.",
  }));
  f.push(Object.assign(shopping(8, "Local movimentado", { larg: 2.75, fileira: 3, alvo: 4, ocupacao: 0.9, carros: 2, pessoas: 3, sentido: "qualquer" }), {
    tolerancia: 9, tempoPar: 95,
    dica: "Carros circulando! Eles param se você estiver na frente, mas não fique no caminho por muito tempo.",
  }));
  f.push(Object.assign(shopping(9, "Carrinhos e cones", {
    larg: 2.7, fileira: 1, alvo: 9, ocupacao: 0.85, sentido: "re",
    objetos: [
      { tipo: "carrinho", x: 14, z: 7.2, ang: 0.4 }, { tipo: "carrinho", x: 30, z: 10.8, ang: 2.0 },
      { tipo: "cone", x: 22, z: 6.0 }, { tipo: "cone", x: 22, z: 6.8 }, { tipo: "cone", x: 42, z: 11.2 },
      { tipo: "carrinho", x: 25, z: 26.5, ang: 1.2 }, { tipo: "cone", x: 46, z: 23.5 },
    ],
  }), {
    tolerancia: 9, tempoPar: 105,
    dica: "Desvie dos carrinhos e cones. A vaga é de ré: passe dela e volte.",
  }));
  f.push(Object.assign(shopping(10, "Hora do rush", { larg: 2.6, fileira: 2, alvo: 5, ocupacao: 1, carros: 3, pessoas: 3, sentido: "re", vizinhos: { modelos: ["sedan", "suv"], aperto: 0.15 } }), {
    tolerancia: 8, tempoPar: 110,
    dica: "Tudo lotado e muito movimento. Vaga apertada, de ré.",
  }));

  // --- Garagem residencial (11–15) ---
  f.push(Object.assign(garagem(11, "Garagem de casa", { Wi: 4.2, porta: 3.2, sentido: "frente" }), {
    tolerancia: 10, tempoPar: 75,
    dica: "Abra para o lado de cima da rua antes de virar para entrar reto pelo portão.",
  }));
  f.push(Object.assign(garagem(12, "Garagem dupla", { Wi: 6.6, porta: 6.0, dupla: true, prateleira: true, sentido: "frente" }), {
    tolerancia: 9, tempoPar: 80,
    dica: "Uma SUV já ocupa o lado esquerdo. Pare no lado direito, sem encostar nela.",
  }));
  f.push(Object.assign(garagem(13, "Garagem de ré", { Wi: 3.7, porta: 2.9, prateleira: true, lixeiras: true, pedestre: true, sentido: "re" }), {
    tolerancia: 8, tempoPar: 95,
    dica: "Passe do portão, engate a ré ({embreagem} + {re}) e entre de ré. Cuidado com quem passa na calçada.",
  }));
  f.push(Object.assign(garagem(14, "Garagem estreita", { Wi: 3.2, porta: 2.5, prateleira: true, bicicleta: true, sentido: "frente" }), {
    tolerancia: 7, tempoPar: 95,
    dica: "O portão tem só 2,5 m. Alinhe o carro na rua antes de entrar.",
  }));
  f.push(Object.assign(garagem(15, "Garagem à noite", { Wi: 3.4, porta: 2.6, prateleira: true, ruaOcupada: true, pedestre: true, noite: true, sentido: "re" }), {
    tolerancia: 7, tempoPar: 110,
    dica: "Noite, rua estreita com carros parados e entrada de ré. Use os faróis e os retrovisores.",
  }));

  // --- Edifício garagem (16–20) ---
  f.push(Object.assign(coberto(16, "Edifício garagem", "predio", { larg: 2.8, fileira: 2, alvo: 5, ocupacao: 0.7, sentido: "qualquer" }), {
    tolerancia: 9, tempoPar: 85,
    dica: "Os pilares ficam entre as vagas. Não raspe neles ao virar!",
  }));
  f.push(Object.assign(coberto(17, "Entre pilares", "predio", { larg: 2.7, fileira: 1, alvo: 6, ocupacao: 0.9, sentido: "qualquer" }), {
    tolerancia: 8, tempoPar: 95,
    dica: "Tem um pilar bem na quina da vaga. Faça a curva mais aberta.",
  }));
  f.push(Object.assign(coberto(18, "Andar movimentado", "predio", { larg: 2.65, fileira: 3, alvo: 7, ocupacao: 0.9, carros: 2, pessoas: 2, sentido: "re" }), {
    tolerancia: 8, tempoPar: 105,
    dica: "Carros e pessoas circulando entre os pilares. Estacione de ré.",
  }));
  f.push(Object.assign(coberto(19, "Vaga do canto", "predio", { larg: 2.55, fileira: 0, alvo: "fim", ocupacao: 1, canto: true, pessoas: 1, sentido: "qualquer" }), {
    tolerancia: 7, tempoPar: 105,
    dica: "A vaga fica colada na parede. Deixe espaço do lado da parede ao entrar.",
  }));
  f.push(Object.assign(coberto(20, "Vaga mínima", "predio", { larg: 2.45, fileira: 2, alvo: 4, ocupacao: 1, carros: 2, sentido: "re" }), {
    tolerancia: 6, tempoPar: 115,
    dica: "A vaga mais estreita do prédio. Várias manobras curtas valem mais que uma longa.",
  }));

  // --- Subsolo (21–25) ---
  f.push(Object.assign(coberto(21, "Subsolo", "subsolo", { larg: 2.7, fileira: 2, alvo: 6, ocupacao: 0.8, sentido: "frente" }), {
    tolerancia: 8, tempoPar: 95,
    dica: "Teto baixo, corredores estreitos e pilares a cada duas vagas.",
  }));
  f.push(Object.assign(coberto(22, "Pouca luz", "subsolo", { larg: 2.65, fileira: 1, alvo: 5, ocupacao: 0.9, escuro: true, sentido: "re" }), {
    tolerancia: 7, tempoPar: 105,
    dica: "Metade das lâmpadas queimou. Os sensores de estacionamento vão te ajudar.",
  }));
  f.push(Object.assign(coberto(23, "Subsolo lotado", "subsolo", { larg: 2.6, fileira: 3, alvo: 8, ocupacao: 1, carros: 2, pessoas: 2, sentido: "qualquer" }), {
    tolerancia: 7, tempoPar: 105,
    dica: "Muito movimento no subsolo. Paciência!",
  }));
  f.push(Object.assign(coberto(24, "Corredor estreito", "subsolo", {
    larg: 2.6, corredor: 5.6, fileira: 0, alvo: 7, ocupacao: 0.9, pessoas: 2, sentido: "re",
    extras: [{ tipo: "carro", x: 36, z: 6.1, ang: 0, modelo: "sedan" }, { tipo: "cone", x: 30, z: 10.2 }, { tipo: "cone", x: 31, z: 10.2 }],
  }), {
    tolerancia: 6, tempoPar: 115,
    dica: "Corredor de 5,6 m e um carro parado em fila dupla. Manobra de ré em espaço curto.",
  }));
  f.push(Object.assign(coberto(25, "Labirinto subterrâneo", "subsolo", {
    larg: 2.5, fileira: 1, alvo: 3, ocupacao: 1, pessoas: 2, sentido: "qualquer",
    extras: [
      { tipo: "barreira", x: 14, z: 22.5, ang: PI / 2, comp: 3 }, { tipo: "barreira", x: 22, z: 25.5, ang: PI / 2, comp: 3 },
      { tipo: "barreira", x: 30, z: 22.5, ang: PI / 2, comp: 3 },
    ],
  }), {
    tolerancia: 6, tempoPar: 120,
    dica: "Barreiras em zigue-zague. Siga a rota do minimapa e dê a volta pelo outro corredor.",
  }));

  // --- Centro à noite (26–30) ---
  f.push(Object.assign(rua(26, "Baliza no centro", { ambiente: "centro", noite: true, comp: 6.4, alvo: 4, trafegoContra: 2, trafegoMesmo: 1 }), {
    tolerancia: 8, tempoPar: 105,
    dica: "Trânsito nos dois sentidos. Quem vem atrás espera você manobrar.",
  }));
  f.push(Object.assign(rua(27, "Baliza apertada", { ambiente: "centro", noite: true, comp: 6.0, alvo: 5, aperto: 0.3, trafegoContra: 3 }), {
    tolerancia: 7, tempoPar: 115,
    dica: "A vaga tem só 1,5 m a mais que o carro. Use várias idas e voltas.",
  }));
  f.push(Object.assign(lote(28, "Entre a van e a SUV", {
    ambiente: "centro", noite: true, larg: 2.5, duas: true, fileira: 1, alvo: 6, ocupacao: 1, sentido: "re",
    vizinhos: { modelos: ["van", "suv"], aperto: 0.2 },
    pessoas: [[{ x: 6, z: 6.2 }, { x: 30, z: 6.2 }]],
  }), {
    tolerancia: 6, tempoPar: 115,
    dica: "Os vizinhos estacionaram colados na linha. De ré, devagar.",
  }));
  f.push(Object.assign(rua(29, "Rua estreita", { ambiente: "centro", noite: true, comp: 5.9, alvo: 4, via: 9.5, ambosLados: true, maoUnica: true, trafegoMesmo: 2 }), {
    tolerancia: 6, tempoPar: 125,
    dica: "Rua de mão única com carros dos dois lados. Pouco espaço para abrir a manobra.",
  }));
  f.push(Object.assign(lote(30, "Desafio final", {
    ambiente: "centro", noite: true, larg: 2.4, duas: true, fileira: 1, alvo: 10, ocupacao: 1, sentido: "re",
    vizinhos: { modelos: ["van", "suv"], aperto: 0.2 },
    fileirasCones: [{ x: 9, z0: 5.8, z1: 9.0 }, { x: 15, z0: 13.2, z1: 16.4 }, { x: 21, z0: 5.8, z1: 9.0 }],
    pessoas: [[{ x: 24, z: 11 }, { x: 34, z: 11 }], [{ x: 33.5, z: 6.5 }, { x: 33.5, z: 15.5 }]],
  }), {
    tolerancia: 5, tempoPar: 125,
    dica: "Zigue-zague entre os cones, pedestres e a vaga mais estreita do jogo, de ré. Boa sorte!",
  }));

  // Textos de objetivo + limpeza
  for (const F of f) {
    const a = F.alvo;
    let txt;
    if (a.paralela) txt = "Faça a baliza na vaga amarela, no sentido da rua";
    else if (a.sentido === "re") txt = "Estacione DE RÉ na vaga amarela";
    else if (a.sentido === "frente") txt = "Estacione DE FRENTE na vaga amarela";
    else txt = "Estacione na vaga amarela (de frente ou de ré)";
    F.objetivo = txt + " e aperte {estacionar} para engatar P e finalizar.";
    F.nomeAmbiente = AMBIENTES[F.ambiente];
    delete F.rand;
  }

  global.Fases = {
    lista: f, MODELOS, AMBIENTES, total: f.length,
    // ferramentas de montagem reaproveitadas pelo mundo aberto (mundo.js)
    util: { gerador, escolher, bloco, objeto, cone, pilar, carroParado, escolherModelo, fileiraPerp, pedestre, CORES, ROUPAS },
  };
})(typeof window !== "undefined" ? window : globalThis);
