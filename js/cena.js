// =====================================================================
//  CENA 3D — tudo o que é desenhado, usando a biblioteca Three.js:
//  cenário, carros, cockpit (volante, painel, retrovisores), luzes e
//  câmeras. Ela só DESENHA o que a física (fisica.js) calcula.
//
//  Conversão de coordenadas: mundo 3D (x, y, z) = (x, altura, z) da física.
//  Um objeto com ângulo "ang" na física tem rotation.y = -ang no 3D.
// =====================================================================
(function (global) {
  "use strict";
  const T = THREE, PI = Math.PI;

  // -----------------------------------------------------------------
  //  Utilidades
  // -----------------------------------------------------------------
  function texturaCanvas(w, h, desenhar, repetir) {
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    desenhar(cv.getContext("2d"), w, h);
    const t = new T.CanvasTexture(cv);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    if (repetir) t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }

  function ruido(g, w, h, base, variacao, qtd) {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < qtd; i++) {
      const v = Math.floor((Math.random() - 0.5) * variacao);
      g.fillStyle = "rgba(" + (v > 0 ? "255,255,255," : "0,0,0,") + Math.abs(v) / 255 + ")";
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  }

  // Junta várias geometrias em uma só (menos chamadas de desenho = mais FPS)
  function fundir(lista) {
    const partes = lista.map((g) => (g.index ? g.toNonIndexed() : g));
    let n = 0;
    partes.forEach((g) => (n += g.attributes.position.count));
    const comCor = partes.length > 0 && partes.every((g) => g.attributes.color);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const cor = comCor ? new Float32Array(n * 3) : null;
    let o = 0;
    for (const g of partes) {
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      if (comCor) cor.set(g.attributes.color.array, o * 3);
      o += g.attributes.position.count;
    }
    const r = new T.BufferGeometry();
    r.setAttribute("position", new T.BufferAttribute(pos, 3));
    r.setAttribute("normal", new T.BufferAttribute(nor, 3));
    r.setAttribute("uv", new T.BufferAttribute(uv, 2));
    if (comCor) r.setAttribute("color", new T.BufferAttribute(cor, 3));
    r.computeBoundingSphere();
    return r;
  }

  // Pinta uma geometria inteira com uma cor (para juntar peças de cores diferentes numa malha só)
  function colorir(geo, cor) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const c = new T.Color(cor), n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute("color", new T.BufferAttribute(arr, 3));
    return g;
  }

  // Coordenadas de textura pelo mundo (a textura não estica em caixas de tamanhos diferentes).
  // topoFixo: as faces de cima usam um único ponto da textura (telhado liso, sem janelas)
  function uvMundo(geo, tile, topoFixo) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position, nr = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const ax = Math.abs(nr.getX(i)), ay = Math.abs(nr.getY(i));
      if (ay > 0.5) { if (topoFixo) uv.setXY(i, 0.02, 0.02); else uv.setXY(i, x / tile, z / tile); }
      else if (ax > 0.5) uv.setXY(i, z / tile, y / tile);
      else uv.setXY(i, x / tile, y / tile);
    }
    uv.needsUpdate = true;
    return g;
  }

  function caixaGeo(w, h, d, x, y, z, rotZ, rotY) {
    const g = new T.BoxGeometry(w, h, d);
    if (rotZ) g.rotateZ(rotZ);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    return g;
  }

  // Barra entre dois pontos (para colunas do carro)
  function barraGeo(x1, y1, x2, y2, z, esp) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    return caixaGeo(len, esp, esp, (x1 + x2) / 2, (y1 + y2) / 2, z, Math.atan2(y2 - y1, x2 - x1));
  }

  // -----------------------------------------------------------------
  //  Texturas (feitas na hora, desenhando em canvas)
  // -----------------------------------------------------------------
  const TX = {};
  function tex(nome) {
    if (TX[nome]) return TX[nome];
    let t;
    switch (nome) {
      case "asfalto": t = texturaCanvas(256, 256, (g, w, h) => ruido(g, w, h, "#3b3f45", 40, 9000), true); break;
      case "concreto": t = texturaCanvas(256, 256, (g, w, h) => {
        ruido(g, w, h, "#7d8186", 30, 7000);
        g.fillStyle = "rgba(0,0,0,0.06)";
        for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 10 + Math.random() * 30, 0, 7); g.fill(); }
      }, true); break;
      case "calcada": t = texturaCanvas(128, 128, (g, w, h) => {
        ruido(g, w, h, "#b4afa6", 30, 2500);
        g.strokeStyle = "rgba(60,60,60,0.35)"; g.lineWidth = 2;
        for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke(); }
      }, true); break;
      case "muro": t = texturaCanvas(128, 64, (g, w, h) => {
        ruido(g, w, h, "#d9d0bd", 25, 2500);
        g.fillStyle = "#b9ae98"; g.fillRect(0, 0, w, 6);
      }, true); break;
      case "parede": t = texturaCanvas(256, 128, (g, w, h) => {
        ruido(g, w, h, "#9ea3a8", 25, 5000);
        g.fillStyle = "#2f6fb3"; g.fillRect(0, h * 0.55, w, h * 0.12);
        g.fillStyle = "rgba(0,0,0,0.15)"; g.fillRect(0, h - 10, w, 10);
      }, true); break;
      case "listras": t = texturaCanvas(128, 128, (g, w, h) => {
        g.fillStyle = "#f2c200"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#1a1a1a";
        for (let i = -2; i < 6; i++) { g.beginPath(); g.moveTo(i * 32, h); g.lineTo(i * 32 + 16, h); g.lineTo(i * 32 + 16 + h, 0); g.lineTo(i * 32 + h, 0); g.fill(); }
      }, true); break;
      case "barreira": t = texturaCanvas(128, 64, (g, w, h) => {
        g.fillStyle = "#f4f4f4"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#d12b2b";
        for (let i = 0; i < 4; i += 2) g.fillRect(i * 32, 0, 32, h);
      }, true); break;
      case "grama": t = texturaCanvas(256, 256, (g, w, h) => ruido(g, w, h, "#4f7a3a", 50, 12000), true); break;
      case "cerca": t = texturaCanvas(128, 128, (g, w, h) => ruido(g, w, h, "#2f5a2a", 80, 6000), true); break;
      case "telhas": t = texturaCanvas(128, 128, (g, w, h) => {
        ruido(g, w, h, "#9c4a2f", 40, 3000);
        g.strokeStyle = "rgba(0,0,0,0.25)";
        for (let y = 0; y < h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      }, true); break;
      case "aro": t = texturaCanvas(128, 128, (g, w, h) => {
        g.fillStyle = "#151515"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#9aa1a8"; g.beginPath(); g.arc(64, 64, 40, 0, 7); g.fill();
        g.fillStyle = "#3a3f44"; g.beginPath(); g.arc(64, 64, 34, 0, 7); g.fill();
        g.strokeStyle = "#c9ced3"; g.lineWidth = 9;
        for (let i = 0; i < 5; i++) { const a = (i * 2 * PI) / 5; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * 36, 64 + Math.sin(a) * 36); g.stroke(); }
        g.fillStyle = "#c9ced3"; g.beginPath(); g.arc(64, 64, 9, 0, 7); g.fill();
      }); break;
      case "ceu": t = texturaCanvas(4, 256, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, "#3d7cc9"); gr.addColorStop(0.5, "#a9cbee"); gr.addColorStop(0.52, "#dfe9f2"); gr.addColorStop(1, "#dfe9f2");
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
      }); break;
      case "ceuNoite": t = texturaCanvas(512, 256, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, "#02040c"); gr.addColorStop(0.5, "#0d1630"); gr.addColorStop(0.52, "#141a2a"); gr.addColorStop(1, "#141a2a");
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
        g.fillStyle = "#fff";
        for (let i = 0; i < 300; i++) { g.globalAlpha = Math.random(); g.fillRect(Math.random() * w, Math.random() * h * 0.45, 1, 1); }
      }); break;
      case "feixe": t = texturaCanvas(4, 128, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(1, "rgba(255,255,255,0.9)");
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
      }); break;
      case "placaP": t = texturaCanvas(128, 128, (g, w, h) => {
        g.fillStyle = "#1d5fbf"; g.fillRect(0, 0, w, h);
        g.strokeStyle = "#fff"; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
        g.fillStyle = "#fff"; g.font = "bold 96px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("E", 64, 70);
      }); break;
      case "saida": t = texturaCanvas(256, 96, (g, w, h) => {
        g.fillStyle = "#0b8a3e"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#fff"; g.font = "bold 54px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("SAÍDA ➜", w / 2, h / 2 + 3);
      }); break;
      case "elevador": t = texturaCanvas(128, 256, (g, w, h) => {
        g.fillStyle = "#6d7378"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#b9c0c6"; g.fillRect(14, 30, 48, 220); g.fillRect(66, 30, 48, 220);
        g.fillStyle = "#222"; g.fillRect(63, 30, 2, 220);
        g.fillStyle = "#ffd34d"; g.font = "bold 22px Arial"; g.textAlign = "center"; g.fillText("ELEVADOR", 64, 22);
      }); break;
      default: throw new Error("textura desconhecida " + nome);
    }
    TX[nome] = t;
    return t;
  }

  // Fachada de prédio com janelas (acesas à noite)
  function texFachada(variante, noite) {
    const chave = "fachada" + variante + (noite ? "n" : "d");
    if (TX[chave]) return TX[chave];
    const cores = ["#c9b79c", "#8e9aa6", "#b5643f", "#d8d3c8", "#6b7d8c"];
    const par = { map: null, emissiveMap: null };
    const desenhar = (emissivo) => (g, w, h) => {
      g.fillStyle = emissivo ? "#000" : cores[variante % cores.length];
      g.fillRect(0, 0, w, h);
      if (!emissivo) ruido(g, w, h, cores[variante % cores.length], 20, 1500);
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          const acesa = noite && Math.random() < 0.45;
          if (emissivo) g.fillStyle = acesa ? (Math.random() < 0.5 ? "#ffd98a" : "#fff1c9") : "#000";
          else g.fillStyle = noite ? "#1b2333" : "#5f7f9e";
          g.fillRect(x * 64 + 14, y * 64 + 12, 36, 40);
          if (!emissivo) { g.fillStyle = "rgba(255,255,255,0.25)"; g.fillRect(x * 64 + 14, y * 64 + 12, 36, 6); }
        }
      }
    };
    par.map = texturaCanvas(256, 256, desenhar(false), true);
    if (noite) par.emissiveMap = texturaCanvas(256, 256, desenhar(true), true);
    TX[chave] = par;
    return par;
  }

  function texTexto(texto, cor, fundo, w, h, tamanho) {
    return texturaCanvas(w || 256, h || 128, (g, W, H) => {
      if (fundo) { g.fillStyle = fundo; g.fillRect(0, 0, W, H); }
      g.fillStyle = cor; g.font = "bold " + (tamanho || 80) + "px Arial";
      g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(texto, W / 2, H / 2 + 4);
    });
  }

  // -----------------------------------------------------------------
  //  Materiais
  // -----------------------------------------------------------------
  const MAT = {};
  function mat(nome) {
    if (MAT[nome]) return MAT[nome];
    const S = (o) => new T.MeshStandardMaterial(o);
    let m;
    switch (nome) {
      case "vidro": m = S({ color: 0x1b2833, metalness: 0.2, roughness: 0.08, transparent: true, opacity: 0.55 }); break;
      case "escuro": m = S({ color: 0x1c1d20, roughness: 0.7 }); break;
      case "farol": m = S({ color: 0xffffff, emissive: 0xfff4d6, emissiveIntensity: 1.2 }); break;
      case "lanterna": m = S({ color: 0x7a0b0b, emissive: 0xff1a1a, emissiveIntensity: 0.5 }); break;
      case "re": m = S({ color: 0xbbbbbb, emissive: 0xffffff, emissiveIntensity: 0 }); break;
      case "placa": m = S({ color: 0xf2f2f2, roughness: 0.5 }); break;
      case "interior": m = S({ color: 0x141518, roughness: 0.9 }); break;
      case "pneu": m = S({ color: 0x141414, roughness: 0.95 }); break;
      case "aro": m = S({ map: tex("aro"), roughness: 0.5, metalness: 0.3 }); break;
      case "asfalto": m = S({ map: tex("asfalto"), roughness: 0.95 }); break;
      case "concreto": m = S({ map: tex("concreto"), roughness: 0.9 }); break;
      case "calcada": m = S({ map: tex("calcada"), roughness: 0.9 }); break;
      case "muro": m = S({ map: tex("muro"), roughness: 0.9 }); break;
      case "parede": m = S({ map: tex("parede"), roughness: 0.85 }); break;
      case "listras": m = S({ map: tex("listras"), roughness: 0.7 }); break;
      case "barreira": m = S({ map: tex("barreira"), roughness: 0.6 }); break;
      case "grama": m = S({ map: tex("grama"), roughness: 1 }); break;
      case "cerca": m = S({ map: tex("cerca"), roughness: 1 }); break;
      case "telhas": m = S({ map: tex("telhas"), roughness: 0.8 }); break;
      case "linha": m = S({ color: 0xf2f2f2, roughness: 0.6, emissive: 0x222222 }); break;
      case "linhaAmarela": m = S({ color: 0xf2c200, roughness: 0.6, emissive: 0x332200 }); break;
      case "cone": m = S({ color: 0xff6a00, roughness: 0.6 }); break;
      case "branco": m = S({ color: 0xf5f5f5, roughness: 0.5 }); break;
      case "metal": m = S({ color: 0x8c949c, metalness: 0.6, roughness: 0.4 }); break;
      case "metalEscuro": m = S({ color: 0x3b4046, metalness: 0.5, roughness: 0.5 }); break;
      case "madeira": m = S({ color: 0x9b7448, roughness: 0.8 }); break;
      case "papelao": m = S({ color: 0xb08a5a, roughness: 0.9 }); break;
      case "verde": m = S({ color: 0x2e6b3a, roughness: 0.8 }); break;
      case "tronco": m = S({ color: 0x5b3f2a, roughness: 1 }); break;
      case "folhas": m = S({ color: 0x3f7d34, roughness: 0.9 }); break;
      case "lampada": m = S({ color: 0xffffff, emissive: 0xfff2cc, emissiveIntensity: 2 }); break;
      case "painelInterno": m = S({ color: 0x23252a, roughness: 0.8 }); break;
      case "volante": m = S({ color: 0x18191c, roughness: 0.55 }); break;
      default: throw new Error("material desconhecido " + nome);
    }
    MAT[nome] = m;
    return m;
  }
  function matPintura(cor) {
    const k = "pintura" + cor;
    if (!MAT[k]) MAT[k] = new T.MeshStandardMaterial({ color: new T.Color(cor), metalness: 0.35, roughness: 0.35 });
    return MAT[k];
  }

  // -----------------------------------------------------------------
  //  Modelos de carro (perfil lateral extrudado + detalhes)
  // -----------------------------------------------------------------
  const PERFIS = {
    hatch:  { L: 4.0, W: 1.75, eixo: 2.5,  r: 0.31, nariz: 0.70, capo: 0.92, xPB: 0.85, xTF: 0.12, xTT: -1.35, xVT: -1.78, yVT: 1.0,  mala: 1.0,  teto: 1.47 },
    sedan:  { L: 4.5, W: 1.82, eixo: 2.7,  r: 0.33, nariz: 0.68, capo: 0.95, xPB: 0.95, xTF: 0.18, xTT: -0.95, xVT: -1.55, yVT: 1.0,  mala: 0.98, teto: 1.42 },
    suv:    { L: 4.7, W: 1.92, eixo: 2.75, r: 0.37, nariz: 0.88, capo: 1.12, xPB: 1.0,  xTF: 0.35, xTT: -1.9,  xVT: -2.12, yVT: 1.2,  mala: 1.2,  teto: 1.72 },
    van:    { L: 5.0, W: 2.0,  eixo: 3.0,  r: 0.35, nariz: 0.95, capo: 1.15, xPB: 1.7,  xTF: 1.1,  xTT: -2.2,  xVT: -2.28, yVT: 1.25, mala: 1.25, teto: 2.0 },
    picape: { L: 5.3, W: 1.95, eixo: 3.1,  r: 0.38, nariz: 0.88, capo: 1.1,  xPB: 1.15, xTF: 0.55, xTT: -0.6,  xVT: -0.75, yVT: 1.12, mala: 1.12, teto: 1.8 },
  };
  const GEO_CARRO = {};

  function geometriasCarro(modelo) {
    if (GEO_CARRO[modelo]) return GEO_CARRO[modelo];
    const p = PERFIS[modelo];
    const { L, W } = p, B = 0.3, ra = p.r + 0.07, xr = -p.eixo / 2, xf = p.eixo / 2, rc = p.r;

    // lataria inferior (perfil com caixas de roda)
    const s = new T.Shape();
    s.moveTo(-L / 2 + 0.15, B);
    s.lineTo(xr - ra, B); s.lineTo(xr - ra, rc); s.absarc(xr, rc, ra, PI, 0, true); s.lineTo(xr + ra, B);
    s.lineTo(xf - ra, B); s.lineTo(xf - ra, rc); s.absarc(xf, rc, ra, PI, 0, true); s.lineTo(xf + ra, B);
    s.lineTo(L / 2 - 0.15, B);
    s.quadraticCurveTo(L / 2, B, L / 2, B + 0.15);
    s.lineTo(L / 2, p.nariz);
    s.quadraticCurveTo(L / 2 - 0.04, p.nariz + 0.14, L / 2 - 0.4, p.nariz + 0.17);
    s.lineTo(p.xPB, p.capo);
    s.lineTo(p.xVT, p.yVT);
    s.lineTo(-L / 2 + 0.2, p.mala);
    s.quadraticCurveTo(-L / 2, p.mala, -L / 2, p.mala - 0.18);
    s.lineTo(-L / 2, B + 0.15);
    s.quadraticCurveTo(-L / 2, B, -L / 2 + 0.15, B);
    const prof = W - 0.06;
    const corpo = new T.ExtrudeGeometry(s, { depth: prof, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 8 });
    corpo.translate(0, 0, -prof / 2);

    // cabine de vidro
    const c = new T.Shape();
    c.moveTo(p.xPB, p.capo); c.lineTo(p.xTF, p.teto); c.lineTo(p.xTT, p.teto); c.lineTo(p.xVT, p.yVT); c.lineTo(p.xPB, p.capo);
    const larguraCab = W - 0.2;
    const vidro = new T.ExtrudeGeometry(c, { depth: larguraCab, bevelEnabled: false });
    vidro.translate(0, 0, -larguraCab / 2);

    const zc = larguraCab / 2;
    const pintura = fundir([
      corpo,
      caixaGeo(p.xTF - p.xTT + 0.08, 0.06, larguraCab + 0.05, (p.xTF + p.xTT) / 2, p.teto, 0),     // teto
      barraGeo(p.xPB, p.capo, p.xTF, p.teto, zc, 0.07), barraGeo(p.xPB, p.capo, p.xTF, p.teto, -zc, 0.07), // colunas A
      barraGeo(p.xVT, p.yVT, p.xTT, p.teto, zc, 0.09), barraGeo(p.xVT, p.yVT, p.xTT, p.teto, -zc, 0.09), // colunas C
      caixaGeo(0.1, p.teto - p.capo, 0.04, (p.xTF + p.xTT) / 2 + 0.1, (p.teto + p.capo) / 2, zc),        // colunas B
      caixaGeo(0.1, p.teto - p.capo, 0.04, (p.xTF + p.xTT) / 2 + 0.1, (p.teto + p.capo) / 2, -zc),
      caixaGeo(0.12, 0.1, 0.16, p.xPB - 0.05, p.capo + 0.08, W / 2 + 0.08),                            // retrovisores
      caixaGeo(0.12, 0.1, 0.16, p.xPB - 0.05, p.capo + 0.08, -W / 2 - 0.08),
    ]);
    const escuro = fundir([
      caixaGeo(0.12, 0.2, W - 0.04, L / 2 - 0.03, B + 0.1, 0),
      caixaGeo(0.12, 0.22, W - 0.04, -L / 2 + 0.03, B + 0.12, 0),
      caixaGeo(0.06, 0.14, W * 0.45, L / 2 - 0.01, p.nariz - 0.2, 0),
      caixaGeo(p.L - 1.6, 0.08, W + 0.005, 0, B + 0.06, 0),                                         // saia lateral
    ]);
    const farol = fundir([
      caixaGeo(0.08, 0.12, 0.38, L / 2 - 0.02, p.nariz - 0.08, W / 2 - 0.32),
      caixaGeo(0.08, 0.12, 0.38, L / 2 - 0.02, p.nariz - 0.08, -W / 2 + 0.32),
    ]);
    const lanterna = fundir([
      caixaGeo(0.06, 0.13, 0.33, -L / 2 + 0.02, p.mala - 0.15, W / 2 - 0.25),
      caixaGeo(0.06, 0.13, 0.33, -L / 2 + 0.02, p.mala - 0.15, -W / 2 + 0.25),
    ]);
    const re = fundir([
      caixaGeo(0.06, 0.08, 0.12, -L / 2 + 0.01, p.mala - 0.15, W / 2 - 0.5),
      caixaGeo(0.06, 0.08, 0.12, -L / 2 + 0.01, p.mala - 0.15, -W / 2 + 0.5),
    ]);
    const placa = fundir([
      caixaGeo(0.02, 0.12, 0.4, L / 2 + 0.01, B + 0.26, 0),
      caixaGeo(0.02, 0.12, 0.4, -L / 2 - 0.01, p.mala - 0.36, 0),
    ]);
    const interior = caixaGeo(p.xPB - p.xVT - 0.35, p.teto - p.capo - 0.12, W - 0.4, (p.xPB + p.xVT) / 2, (p.capo + p.teto) / 2 - 0.05, 0);
    const roda = new T.CylinderGeometry(p.r, p.r, 0.22, 22);
    roda.rotateX(PI / 2);

    GEO_CARRO[modelo] = { p, pintura, vidro, escuro, farol, lanterna, re, placa, interior, roda };
    return GEO_CARRO[modelo];
  }

  function criarCarro3D(modelo, cor, jogador) {
    const G = geometriasCarro(modelo), p = G.p;
    const grupo = new T.Group();
    const add = (geo, m, sombra) => { const me = new T.Mesh(geo, m); me.castShadow = sombra !== false; me.receiveShadow = false; grupo.add(me); return me; };
    add(G.pintura, matPintura(cor));
    add(G.vidro, mat("vidro"), false);
    add(G.escuro, mat("escuro"));
    add(G.farol, mat("farol"), false);
    add(G.placa, mat("placa"), false);
    const matLanterna = jogador ? mat("lanterna").clone() : mat("lanterna");
    const matRe = jogador ? mat("re").clone() : mat("re");
    add(G.lanterna, matLanterna, false);
    add(G.re, matRe, false);
    if (jogador !== true) add(G.interior, mat("interior"), false);   // o jogador tem o cockpit no lugar

    const rodas = [], pivos = [];
    const matsRoda = [mat("pneu"), mat("aro"), mat("aro")];
    for (const [x, frente] of [[p.eixo / 2, true], [-p.eixo / 2, false]]) {
      for (const lado of [1, -1]) {
        const pivo = new T.Group();
        pivo.position.set(x, p.r, lado * (p.W / 2 - 0.13));
        const r = new T.Mesh(G.roda, matsRoda);
        r.castShadow = true;
        pivo.add(r);
        grupo.add(pivo);
        rodas.push(r);
        if (frente) pivos.push(pivo);
      }
    }
    return { grupo, rodas, pivos, matLanterna, matRe, perfil: p };
  }

  // -----------------------------------------------------------------
  //  Pedestre
  // -----------------------------------------------------------------
  function criarPessoa(cor) {
    const g = new T.Group();
    const peles = [0xf1c27d, 0xc68642, 0x8d5524, 0xe0ac69];
    const mPele = new T.MeshStandardMaterial({ color: peles[Math.floor(Math.random() * peles.length)], roughness: 0.8 });
    const mRoupa = new T.MeshStandardMaterial({ color: new T.Color(cor), roughness: 0.8 });
    const mCalca = new T.MeshStandardMaterial({ color: 0x2b3a55, roughness: 0.9 });
    const membro = (w, h, d, material, px, py, pz) => {
      const piv = new T.Group(); piv.position.set(px, py, pz);
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), material); m.position.y = -h / 2; m.castShadow = true;
      piv.add(m); g.add(piv); return piv;
    };
    const pernas = [membro(0.15, 0.86, 0.16, mCalca, 0, 0.88, 0.1), membro(0.15, 0.86, 0.16, mCalca, 0, 0.88, -0.1)];
    const tronco = new T.Mesh(new T.BoxGeometry(0.26, 0.62, 0.44), mRoupa); tronco.position.y = 1.2; tronco.castShadow = true; g.add(tronco);
    const cabeca = new T.Mesh(new T.SphereGeometry(0.12, 12, 10), mPele); cabeca.position.y = 1.66; cabeca.castShadow = true; g.add(cabeca);
    const bracos = [membro(0.1, 0.6, 0.1, mRoupa, 0, 1.48, 0.28), membro(0.1, 0.6, 0.1, mRoupa, 0, 1.48, -0.28)];
    return { grupo: g, pernas, bracos };
  }

  // -----------------------------------------------------------------
  //  Objetos do cenário
  // -----------------------------------------------------------------
  function arvore(x, z, escala) {
    const g = new T.Group();
    escala = escala || 1;
    const tr = new T.Mesh(new T.CylinderGeometry(0.12, 0.18, 2.2, 8), mat("tronco"));
    tr.position.y = 1.1; tr.castShadow = true; g.add(tr);
    const copa = new T.Mesh(new T.IcosahedronGeometry(1.4, 1), mat("folhas"));
    copa.position.y = 3.0; copa.castShadow = true; g.add(copa);
    const copa2 = new T.Mesh(new T.IcosahedronGeometry(1.0, 1), mat("folhas"));
    copa2.position.set(0.5, 3.7, 0.3); copa2.castShadow = true; g.add(copa2);
    g.position.set(x, 0, z); g.scale.setScalar(escala);
    return g;
  }

  function poste(x, z, ang, altura) {
    const g = new T.Group();
    altura = altura || 6.5;
    const haste = new T.Mesh(new T.CylinderGeometry(0.08, 0.12, altura, 8), mat("metalEscuro"));
    haste.position.y = altura / 2; haste.castShadow = true; g.add(haste);
    const braco = new T.Mesh(new T.BoxGeometry(1.4, 0.08, 0.08), mat("metalEscuro"));
    braco.position.set(0.6, altura - 0.1, 0); g.add(braco);
    const luz = new T.Mesh(new T.BoxGeometry(0.6, 0.12, 0.3), mat("lampada"));
    luz.position.set(1.2, altura - 0.2, 0); g.add(luz);
    g.position.set(x, 0, z); g.rotation.y = -(ang || 0);
    return g;
  }

  function predio(x0, z0, x1, z1, altura, variante, noite) {
    const w = x1 - x0, d = z1 - z0;
    const f = texFachada(variante, noite);
    const mapa = f.map.clone(); mapa.needsUpdate = true; mapa.repeat.set(Math.max(1, Math.round(Math.max(w, d) / 8)), Math.max(1, Math.round(altura / 8)));
    const opc = { map: mapa, roughness: 0.85 };
    if (noite) {
      const em = f.emissiveMap.clone(); em.needsUpdate = true; em.repeat.copy(mapa.repeat);
      Object.assign(opc, { emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 1.2 });
    }
    const m = new T.Mesh(new T.BoxGeometry(w, altura, d), new T.MeshStandardMaterial(opc));
    m.position.set((x0 + x1) / 2, altura / 2, (z0 + z1) / 2);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  function casa(o, noite) {
    const g = new T.Group();
    const corpo = predio(-o.comp / 2, -o.larg / 2, o.comp / 2, o.larg / 2, o.alt - 1.6, 3, noite);
    g.add(corpo);
    const s = new T.Shape();
    s.moveTo(-o.larg / 2 - 0.3, 0); s.lineTo(o.larg / 2 + 0.3, 0); s.lineTo(0, 1.7); s.lineTo(-o.larg / 2 - 0.3, 0);
    const telhado = new T.Mesh(new T.ExtrudeGeometry(s, { depth: o.comp + 0.6, bevelEnabled: false }), mat("telhas"));
    telhado.rotation.y = PI / 2;
    telhado.position.set(-o.comp / 2 - 0.3, o.alt - 1.6, 0);
    telhado.castShadow = true;
    g.add(telhado);
    g.position.set(o.x, 0, o.z);
    return g;
  }

  function criarObstaculo(o, F) {
    const alt = o.alt || 1;
    const caixa = (material, a) => {
      const m = new T.Mesh(new T.BoxGeometry(o.comp, a || alt, o.larg), material);
      m.position.set(o.x, (a || alt) / 2, o.z); m.rotation.y = -o.ang;
      m.castShadow = true; m.receiveShadow = true;
      return m;
    };
    const comTextura = (nome, a, repetirX, repetirY) => {
      const material = mat(nome).clone();
      material.map = material.map.clone(); material.map.needsUpdate = true;
      material.map.repeat.set(repetirX, repetirY);
      return caixa(material, a);
    };
    const maior = Math.max(o.comp, o.larg);
    switch (o.tipo) {
      case "carro": return null; // carros são criados à parte
      case "muro": return comTextura("muro", alt, maior / 3, 1);
      case "parede": return comTextura("parede", F.cena.teto ? F.cena.teto + 0.05 : alt, maior / 4, 1);
      case "calcada": return comTextura("calcada", alt, o.comp / 2, o.larg / 2);
      case "cerca": return comTextura("cerca", alt, maior / 2, 1);
      case "prateleira": {
        const g = new T.Group();
        const base = new T.Mesh(new T.BoxGeometry(o.comp, alt, o.larg), mat("metal"));
        base.position.y = alt / 2; base.castShadow = true; g.add(base);
        for (let i = 0; i < Math.floor(o.comp / 0.7); i++) {
          const cx = new T.Mesh(new T.BoxGeometry(0.45, 0.35, o.larg * 0.8), mat("papelao"));
          cx.position.set(-o.comp / 2 + 0.4 + i * 0.7, alt + 0.17, 0); cx.castShadow = true; g.add(cx);
        }
        g.position.set(o.x, 0, o.z); g.rotation.y = -o.ang;
        return g;
      }
      case "limite": {
        const noite = F.cena.noite;
        const h = 9 + ((Math.abs(Math.round(o.x * 7 + o.z * 3)) % 4) * 3);
        const variante = Math.abs(Math.round(o.x + o.z)) % 5;
        const espessura = 8;
        // prédio "colado" do lado de fora do limite
        let x0 = o.x - o.comp / 2, x1 = o.x + o.comp / 2, z0 = o.z - o.larg / 2, z1 = o.z + o.larg / 2;
        if (o.comp > o.larg) { if (o.z < (F.limites.z0 + F.limites.z1) / 2) z0 = z1 - espessura; else z1 = z0 + espessura; }
        else { if (o.x < (F.limites.x0 + F.limites.x1) / 2) x0 = x1 - espessura; else x1 = x0 + espessura; }
        return predio(x0, z0, x1, z1, h, variante, noite);
      }
      case "casa": return casa(o, F.cena.noite);
      case "pilar": {
        const g = new T.Group();
        const h = F.cena.teto || 3;
        const c = new T.Mesh(new T.BoxGeometry(o.comp, h, o.larg), mat("concreto"));
        c.position.y = h / 2; c.castShadow = true; c.receiveShadow = true; g.add(c);
        const faixa = new T.Mesh(new T.BoxGeometry(o.comp + 0.02, 0.9, o.larg + 0.02), mat("listras"));
        faixa.position.y = 0.45; g.add(faixa);
        g.position.set(o.x, 0, o.z);
        return g;
      }
      case "cone": {
        const g = new T.Group();
        const base = new T.Mesh(new T.BoxGeometry(0.42, 0.04, 0.42), mat("cone")); base.position.y = 0.02; g.add(base);
        const corpo = new T.Mesh(new T.ConeGeometry(0.17, 0.68, 14), mat("cone")); corpo.position.y = 0.38; corpo.castShadow = true; g.add(corpo);
        const faixa = new T.Mesh(new T.CylinderGeometry(0.095, 0.125, 0.12, 14), mat("branco")); faixa.position.y = 0.45; g.add(faixa);
        g.position.set(o.x, 0, o.z);
        return g;
      }
      case "carrinho": {
        const g = new T.Group();
        const cesto = new T.Mesh(new T.BoxGeometry(0.9, 0.5, 0.55), new T.MeshStandardMaterial({ color: 0xc0c6cc, metalness: 0.7, roughness: 0.3, wireframe: true }));
        cesto.position.y = 0.75; g.add(cesto);
        const fundo = new T.Mesh(new T.BoxGeometry(0.88, 0.03, 0.53), mat("metal")); fundo.position.y = 0.52; fundo.castShadow = true; g.add(fundo);
        const alca = new T.Mesh(new T.BoxGeometry(0.04, 0.04, 0.6), new T.MeshStandardMaterial({ color: 0xd32f2f })); alca.position.set(-0.5, 1.05, 0); g.add(alca);
        for (const [x, z] of [[0.35, 0.22], [0.35, -0.22], [-0.35, 0.22], [-0.35, -0.22]]) {
          const r = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.04, 10), mat("escuro")); r.rotation.x = PI / 2; r.position.set(x, 0.06, z); g.add(r);
        }
        g.position.set(o.x, 0, o.z); g.rotation.y = -o.ang;
        return g;
      }
      case "barreira": return caixa(mat("barreira"), alt);
      case "lixeira": {
        const m = new T.Mesh(new T.CylinderGeometry(0.28, 0.25, alt, 14), mat("verde"));
        m.position.set(o.x, alt / 2, o.z); m.castShadow = true;
        return m;
      }
      case "bicicleta": {
        const g = new T.Group();
        for (const x of [-0.55, 0.55]) {
          const r = new T.Mesh(new T.TorusGeometry(0.32, 0.03, 8, 20), mat("escuro"));
          r.position.set(x, 0.34, 0); g.add(r);
        }
        const quadro = new T.Mesh(new T.BoxGeometry(1.1, 0.05, 0.05), new T.MeshStandardMaterial({ color: 0xd62d20 }));
        quadro.position.set(0, 0.62, 0); g.add(quadro);
        const banco = new T.Mesh(new T.BoxGeometry(0.25, 0.06, 0.12), mat("escuro")); banco.position.set(-0.3, 0.9, 0); g.add(banco);
        const guidao = new T.Mesh(new T.BoxGeometry(0.05, 0.05, 0.5), mat("metal")); guidao.position.set(0.45, 0.95, 0); g.add(guidao);
        g.position.set(o.x, 0, o.z); g.rotation.y = -o.ang;
        return g;
      }
      case "poste": return poste(o.x, o.z, 0, 6.5);
      default: return caixa(mat("concreto"), alt);
    }
  }

  // Linhas pintadas das vagas (tudo numa geometria só)
  function criarLinhas(F) {
    const geos = [], amarelas = [];
    const esp = 0.12, y = 0.012;
    const linha = (x, z, ang, comp, lista) => {
      const g = new T.BoxGeometry(comp, 0.01, esp);
      g.rotateY(-ang); g.translate(x, y, z); (lista || geos).push(g);
    };
    for (const v of F.vagas) {
      const c = Math.cos(v.ang), s = Math.sin(v.ang);
      const ponto = (lx, lz) => ({ x: v.x + lx * c - lz * s, z: v.z + lx * s + lz * c });
      // laterais (ao longo do comprimento)
      for (const lado of [-1, 1]) {
        const p = ponto(0, (lado * v.larg) / 2);
        linha(p.x, p.z, v.ang, v.comp);
      }
      // fundo (lado do "nariz") e, nas paralelas, as duas pontas
      const pf = ponto(v.comp / 2, 0);
      linha(pf.x, pf.z, v.ang + PI / 2, v.larg + esp);
      if (Math.abs(Math.sin(v.ang)) < 0.01) {
        const pt = ponto(-v.comp / 2, 0);
        linha(pt.x, pt.z, v.ang + PI / 2, v.larg + esp);
      }
    }
    const r = F.cena.rua;
    if (r) {
      for (let x = 2; x < F.limites.x1 - 2; x += 6) {
        if (r.maoUnica) linha(x + 1.5, r.centro, 0, 3);
        else { linha(x + 1.5, r.centro - 0.12, 0, 3, amarelas); linha(x + 1.5, r.centro + 0.12, 0, 3, amarelas); }
      }
    }
    const grupo = new T.Group();
    if (geos.length) { const m = new T.Mesh(fundir(geos), mat("linha")); m.receiveShadow = true; grupo.add(m); }
    if (amarelas.length) { const m = new T.Mesh(fundir(amarelas), mat("linhaAmarela")); m.receiveShadow = true; grupo.add(m); }
    return grupo;
  }

  // Marcador da vaga-alvo: pintura no chão, contorno, coluna de luz e placa "P"
  function criarMarcador(a, tetoAltura) {
    const F = { cena: { teto: tetoAltura || null } };
    const g = new T.Group();
    g.position.set(a.x, 0, a.z);
    g.rotation.y = -a.ang;
    const cor = new T.Color(0xffc400);
    const mFundo = new T.MeshBasicMaterial({ color: cor, transparent: true, opacity: 0.22, depthWrite: false });
    const fundo = new T.Mesh(new T.PlaneGeometry(a.comp, a.larg), mFundo);
    fundo.rotation.x = -PI / 2; fundo.position.y = 0.015; g.add(fundo);
    const mBorda = new T.MeshBasicMaterial({ color: cor });
    const bordas = fundir([
      caixaGeo(a.comp, 0.012, 0.16, 0, 0.018, a.larg / 2 - 0.08), caixaGeo(a.comp, 0.012, 0.16, 0, 0.018, -a.larg / 2 + 0.08),
      caixaGeo(0.16, 0.012, a.larg, a.comp / 2 - 0.08, 0.018, 0), caixaGeo(0.16, 0.012, a.larg, -a.comp / 2 + 0.08, 0.018, 0),
    ]);
    g.add(new T.Mesh(bordas, mBorda));
    // texto no chão: P e seta mostrando para onde a FRENTE do carro deve ficar
    const texto = a.sentido === "re" ? "RÉ" : "P";
    const tChao = texturaCanvas(256, 512, (c, w, h) => {
      c.fillStyle = "rgba(255,255,255,0.85)"; c.font = "bold 150px Arial"; c.textAlign = "center"; c.textBaseline = "middle";
      c.save(); c.translate(w / 2, h * 0.62); c.rotate(PI / 2); c.fillText(texto, 0, 0); c.restore();
      if (a.sentido !== "qualquer") {
        c.beginPath(); c.moveTo(w / 2, 30); c.lineTo(w / 2 + 60, 120); c.lineTo(w / 2 - 60, 120); c.closePath(); c.fill();
      }
    });
    const ladoSeta = a.sentido === "re" ? -1 : 1; // seta aponta para onde fica o nariz
    const pChao = new T.Mesh(new T.PlaneGeometry(Math.min(2.2, a.larg * 0.8), Math.min(4, a.comp * 0.8)), new T.MeshBasicMaterial({ map: tChao, transparent: true, depthWrite: false }));
    pChao.rotation.x = -PI / 2;
    pChao.rotation.z = ladoSeta > 0 ? -PI / 2 : PI / 2;
    pChao.position.y = 0.02;
    g.add(pChao);
    // coluna de luz
    const altura = F.cena.teto ? F.cena.teto - 0.2 : 3.5;
    const mFeixe = new T.MeshBasicMaterial({ map: tex("feixe"), color: cor, transparent: true, opacity: 0.35, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending });
    // um "cilindro" de 4 lados girado 45° vira uma caixa aberta; depois esticamos até o tamanho da vaga
    const geoFeixe = new T.CylinderGeometry(1, 1, altura, 4, 1, true);
    geoFeixe.rotateY(PI / 4);
    const feixe = new T.Mesh(geoFeixe, mFeixe);
    feixe.scale.set(a.comp / Math.SQRT2, 1, a.larg / Math.SQRT2);
    feixe.position.y = altura / 2;
    g.add(feixe);
    // placa P flutuando
    const sprite = new T.Sprite(new T.SpriteMaterial({ map: texTexto("P", "#ffffff", "#1d5fbf", 128, 128, 96), transparent: true, depthWrite: false }));
    sprite.scale.set(0.9, 0.9, 1);
    sprite.position.y = F.cena.teto ? F.cena.teto - 0.6 : 3.2;
    g.add(sprite);
    return { grupo: g, mFundo, mBorda, mFeixe, sprite, cor };
  }

  // -----------------------------------------------------------------
  //  Cockpit: painel, volante, retrovisores, tela de ré
  // -----------------------------------------------------------------
  function criarCockpit(carro, renderer) {
    const p = carro.perfil, g = new T.Group();
    carro.grupo.add(g);
    const olho = new T.Vector3(-0.15, p.teto - 0.25, -0.37);

    // painel
    const painel = new T.Mesh(fundir([
      caixaGeo(0.5, 0.26, p.W - 0.16, p.xPB - 0.2, p.capo - 0.06, 0),
      caixaGeo(0.25, 0.08, 0.46, p.xPB - 0.3, p.capo + 0.1, -0.37),             // capa do quadro de instrumentos
      caixaGeo(0.35, 0.4, 0.3, p.xPB - 0.55, p.capo - 0.35, 0),                 // console central
    ]), mat("painelInterno"));
    g.add(painel);
    // forros das portas (para não ver o chão através da lataria)
    g.add(new T.Mesh(fundir([
      caixaGeo(p.xPB - p.xVT, p.capo - 0.35, 0.05, (p.xPB + p.xVT) / 2, (p.capo + 0.35) / 2 + 0.03, p.W / 2 - 0.13),
      caixaGeo(p.xPB - p.xVT, p.capo - 0.35, 0.05, (p.xPB + p.xVT) / 2, (p.capo + 0.35) / 2 + 0.03, -p.W / 2 + 0.13),
      caixaGeo(p.xTF - p.xTT, 0.02, p.W - 0.3, (p.xTF + p.xTT) / 2, p.teto - 0.04, 0),     // forro do teto
    ]), mat("painelInterno")));
    // acabamento interno na altura da cintura: por dentro não se vê a lataria pintada
    const x1 = p.xPB - 0.1, y1 = p.capo + 0.05, x2 = p.xVT, y2 = p.yVT + 0.05;   // acima do chanfro (0,03) da lataria
    const acab = [caixaGeo(Math.hypot(x2 - x1, y2 - y1), 0.03, p.W - 0.2, (x1 + x2) / 2, (y1 + y2) / 2, 0, Math.atan2(y2 - y1, x2 - x1))];
    const bancos = [-0.37, 0.37].map((z) => caixaGeo(0.55, 0.12, 0.5, -0.45, p.capo - 0.05, z));
    const encostos = [-0.37, 0.37].map((z) => caixaGeo(0.12, 0.6, 0.5, -0.78, p.capo + 0.2, z, -0.2));
    g.add(new T.Mesh(fundir(acab.concat(bancos, encostos)), mat("interior")));

    // quadro de instrumentos (canvas atualizado a cada quadro)
    const cvQuadro = document.createElement("canvas");
    cvQuadro.width = 512; cvQuadro.height = 200;
    const texQuadro = new T.CanvasTexture(cvQuadro);
    texQuadro.colorSpace = T.SRGBColorSpace;
    const quadro = new T.Mesh(new T.PlaneGeometry(0.4, 0.156), new T.MeshBasicMaterial({ map: texQuadro, toneMapped: false }));
    quadro.position.set(p.xPB - 0.47, p.capo + 0.07, -0.37);   // logo atrás do volante, visível pelo vão de cima
    quadro.lookAt(olho);
    g.add(quadro);

    // volante: montagem (inclinação) → eixo → giro
    const montagem = new T.Group();
    montagem.position.set(p.xPB - 0.62, p.capo + 0.0, -0.37);
    montagem.rotation.z = -0.42;
    const eixo = new T.Group(); eixo.rotation.y = PI / 2; montagem.add(eixo);
    const giro = new T.Group(); eixo.add(giro);
    const mV = mat("volante");
    giro.add(new T.Mesh(new T.TorusGeometry(0.18, 0.022, 10, 36), mV));
    const raios = fundir([caixaGeo(0.17, 0.035, 0.02, 0.09, 0, 0), caixaGeo(0.17, 0.035, 0.02, -0.09, 0, 0), caixaGeo(0.035, 0.17, 0.02, 0, -0.09, 0)]);
    giro.add(new T.Mesh(raios, mV));
    const cubo = new T.Mesh(new T.CylinderGeometry(0.055, 0.06, 0.05, 20), mat("metalEscuro"));
    cubo.rotation.x = PI / 2; giro.add(cubo);
    const marca = new T.Mesh(new T.BoxGeometry(0.03, 0.03, 0.03), new T.MeshBasicMaterial({ color: 0xffc400 })); // marca do "meio-dia" do volante
    marca.position.set(0, 0.18, 0.015); giro.add(marca);
    const coluna = new T.Mesh(new T.CylinderGeometry(0.035, 0.045, 0.3, 10), mat("volante"));
    coluna.rotation.z = PI / 2; coluna.position.set(0.15, 0, 0); montagem.add(coluna);
    g.add(montagem);

    // retrovisores (cada um tem uma câmera que filma para trás)
    const espelhos = [];
    function espelho(largura, altura, pos, camPos, camYaw, fov, resX, resY) {
      const rt = new T.WebGLRenderTarget(resX, resY);
      rt.texture.repeat.set(-1, 1); rt.texture.offset.set(1, 0);   // imagem espelhada
      const malha = new T.Mesh(new T.PlaneGeometry(largura, altura), new T.MeshBasicMaterial({ map: rt.texture }));
      malha.position.copy(pos);
      malha.lookAt(olho);
      g.add(malha);
      const moldura = new T.Mesh(new T.PlaneGeometry(largura + 0.03, altura + 0.03), mat("escuro"));
      moldura.position.copy(pos); moldura.lookAt(olho); moldura.translateZ(-0.005); g.add(moldura);
      const cam = new T.PerspectiveCamera(fov, resX / resY, 0.1, 250);
      cam.rotation.order = "YXZ";
      cam.position.copy(camPos); cam.rotation.y = camYaw;
      carro.grupo.add(cam);
      espelhos.push({ rt, malha, cam });
    }
    espelho(0.28, 0.08, new T.Vector3(p.xPB - 0.42, p.teto - 0.1, 0), new T.Vector3(-0.8, p.teto - 0.18, 0), PI / 2, 30, 512, 146);
    espelho(0.2, 0.13, new T.Vector3(p.xPB - 0.12, p.capo + 0.09, -p.W / 2 - 0.08), new T.Vector3(p.xPB - 0.2, p.capo + 0.09, -p.W / 2 - 0.12), PI / 2 - 0.16, 38, 256, 166);
    espelho(0.2, 0.13, new T.Vector3(p.xPB - 0.12, p.capo + 0.09, p.W / 2 + 0.08), new T.Vector3(p.xPB - 0.2, p.capo + 0.09, p.W / 2 + 0.12), PI / 2 + 0.16, 38, 256, 166);

    // tela central: câmera de ré (liga quando engata R)
    const rtRe = new T.WebGLRenderTarget(320, 200);
    const camRe = new T.PerspectiveCamera(75, 320 / 200, 0.1, 80);
    camRe.rotation.order = "YXZ"; camRe.position.set(-p.L / 2 - 0.05, p.mala - 0.1, 0); camRe.rotation.y = PI / 2; camRe.rotation.x = -0.45;
    carro.grupo.add(camRe);
    const matTela = new T.MeshBasicMaterial({ color: 0x0a0f18 });
    const tela = new T.Mesh(new T.PlaneGeometry(0.22, 0.137), matTela);
    tela.position.set(p.xPB - 0.4, p.capo - 0.05, 0.02);
    tela.lookAt(olho);
    g.add(tela);

    return { grupo: g, olho, giro, cvQuadro, texQuadro, espelhos, rtRe, camRe, tela, matTela, chaveQuadro: "" };
  }

  // Desenha velocímetro, marcha, freio de mão etc. no quadro do painel
  function desenharQuadro(ck, c, kmh, sens) {
    const chave = [Math.round(kmh), c.marcha, c.embreagem, c.freioMao, Math.round(c.dano), Math.round(sens * 10),
      Math.round(c.rpm / 100), Math.round(c.combustivel), c.motorLigado].join("|");
    if (chave === ck.chaveQuadro) return;
    ck.chaveQuadro = chave;
    const g = ck.cvQuadro.getContext("2d"), W = 512, H = 200;
    g.fillStyle = "#05070b"; g.fillRect(0, 0, W, H);
    g.textAlign = "center"; g.textBaseline = "middle";
    // conta-giros analógico (×1000 rpm)
    const cx = 105, cy = 110, r = 80, ini = PI * 0.8, fim = PI * 2.2, MAX = 7;
    g.lineWidth = 6; g.strokeStyle = "#1f2733"; g.beginPath(); g.arc(cx, cy, r, ini, fim); g.stroke();
    g.strokeStyle = "#d01818"; g.beginPath(); g.arc(cx, cy, r, ini + (fim - ini) * (6.5 / MAX), fim); g.stroke();
    g.lineWidth = 2; g.font = "15px Arial";
    for (let v = 0; v <= MAX; v++) {
      const a = ini + (fim - ini) * (v / MAX);
      g.strokeStyle = v >= 7 ? "#ff4040" : "#e9eef5"; g.fillStyle = v >= 7 ? "#ff4040" : "#cfd8e3";
      g.beginPath(); g.moveTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4)); g.lineTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14)); g.stroke();
      g.fillText(v, cx + Math.cos(a) * (r - 27), cy + Math.sin(a) * (r - 27));
    }
    const av = ini + (fim - ini) * Math.min(1, c.rpm / 1000 / MAX);
    g.strokeStyle = "#ff5a1f"; g.lineWidth = 4; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(av) * (r - 10), cy + Math.sin(av) * (r - 10)); g.stroke();
    g.fillStyle = "#ff5a1f"; g.beginPath(); g.arc(cx, cy, 7, 0, 7); g.fill();
    g.fillStyle = "#8fa0b5"; g.font = "12px Arial"; g.fillText("RPM ×1000", cx, cy + 34);
    // velocidade digital
    g.fillStyle = "#ffffff"; g.font = "bold 60px Arial"; g.fillText(Math.round(kmh), 270, 62);
    g.fillStyle = "#8fa0b5"; g.font = "16px Arial"; g.fillText("km/h", 270, 100);
    // marcha engatada, bem grande
    g.fillStyle = c.marcha === "R" ? "#ff5a5a" : c.marcha === "P" ? "#ffb02b" : c.marcha === "N" ? "#29d3ff" : "#7dff9a";
    g.font = "bold 62px Arial"; g.fillText(c.marcha, 395, 66);
    g.fillStyle = "#8fa0b5"; g.font = "13px Arial"; g.fillText("MARCHA", 395, 104);
    // fileira com todas as marchas
    ["P", "R", "N", "1", "2", "3", "4", "5", "6"].forEach((m, i) => {
      const x = 222 + i * 29, y = 132, ativa = m === c.marcha;
      g.fillStyle = ativa ? "#ff8c1a" : "#141b26"; g.fillRect(x - 12, y - 12, 24, 24);
      g.fillStyle = ativa ? "#000" : "#5d6b7d"; g.font = "bold 16px Arial"; g.fillText(m, x, y + 1);
    });
    // combustível (barra vertical)
    const fx = 478, fy0 = 30, fh = 120, nivel = Math.max(0, Math.min(1, c.combustivel / 100));
    g.fillStyle = "#141b26"; g.fillRect(fx - 9, fy0, 18, fh);
    g.fillStyle = nivel < 0.15 ? "#ff2b2b" : nivel < 0.3 ? "#ffb02b" : "#3fd36b";
    g.fillRect(fx - 9, fy0 + fh * (1 - nivel), 18, fh * nivel);
    g.fillStyle = "#8fa0b5"; g.font = "bold 13px Arial"; g.fillText("⛽", fx, fy0 + fh + 14); g.fillText("C", fx, fy0 - 10);
    // luzes de aviso
    g.font = "bold 16px Arial";
    if (c.embreagem) { g.fillStyle = "#29d3ff"; g.fillText("EMBREAGEM", 270, 172); }
    if (c.freioMao) { g.fillStyle = "#ff2b2b"; g.fillText("(!) FREIO DE MÃO", 270, c.embreagem ? 192 : 172); }
    if (!c.motorLigado) { g.fillStyle = "#ff2b2b"; g.fillText("MOTOR DESLIGADO", 395, 172); }
    if (c.dano > 0) { g.fillStyle = c.dano > 60 ? "#ff2b2b" : "#ffb02b"; g.fillText("DANO " + Math.round(c.dano) + "%", 105, 185); }
    if (sens < 1.5) { g.fillStyle = sens < 0.4 ? "#ff2b2b" : "#ffd52b"; g.fillText("SENSOR " + sens.toFixed(1) + " m", 270, 14); }
    ck.texQuadro.needsUpdate = true;
  }

  // -----------------------------------------------------------------
  //  Mundo aberto: a cidade inteira
  // -----------------------------------------------------------------
  function construirMundo(scene, F) {
    const Wd = F.mundo, grupo = new T.Group();
    scene.add(grupo);
    const dummy = new T.Object3D();
    const malha = (geos, material, sombra, recebe) => {
      if (!geos.length) return null;
      const m = new T.Mesh(fundir(geos), material);
      m.castShadow = !!sombra; m.receiveShadow = recebe !== false;
      grupo.add(m);
      return m;
    };
    const plano = (w, h, x, y, z) => { const g = new T.PlaneGeometry(w, h); g.rotateX(-PI / 2); g.translate(x, y, z); return g; };
    const viradoPara = (ang) => Math.atan2(-Math.cos(ang), -Math.sin(ang));   // rotação de um plano para ficar de frente a quem vem no sentido "ang"

    // ---- chão dos quarteirões ----
    const gramas = [], pisos = [];
    for (const d of F.decor) {
      if (d.tipo !== "chao") continue;
      const g = uvMundo(plano(d.x1 - d.x0, d.z1 - d.z0, (d.x0 + d.x1) / 2, 0.008, (d.z0 + d.z1) / 2), 6);
      if (d.tipo2 === "residencial" || d.tipo2 === "praca") gramas.push(g);
      else if (d.tipo2 === "posto") pisos.push(g);
    }
    malha(gramas, mat("grama"));
    malha(pisos, mat("concreto"));

    // ---- obstáculos fixos agrupados por material ----
    const TILE = { calcada: 2, muro: 3, parede: 3, cerca: 1.5 };
    const porMat = { calcada: [], muro: [], parede: [], cerca: [] }, predios = {}, carros = {}, letreiros = [];
    for (const o of F.obstaculos) {
      if (porMat[o.tipo]) porMat[o.tipo].push(uvMundo(caixaGeo(o.comp, o.alt, o.larg, o.x, o.alt / 2, o.z, 0, -o.ang), TILE[o.tipo]));
      else if (o.tipo === "predio") {
        (predios[o.variante] = predios[o.variante] || []).push(uvMundo(caixaGeo(o.comp, o.alt, o.larg, o.x, o.alt / 2, o.z), 12, true));
        if (o.letreiro) letreiros.push(o);
      } else if (o.tipo === "carro") (carros[o.modelo] = carros[o.modelo] || []).push(o);
      else if (o.tipo === "casa") { const c = casa(o, false); c.traverse((m) => { m.castShadow = true; m.receiveShadow = true; }); grupo.add(c); }
      else if (o.tipo === "bomba") {
        const b = new T.Group();
        const base = new T.Mesh(new T.BoxGeometry(o.comp, o.alt, o.larg * 0.35), new T.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.5 }));
        base.position.y = o.alt / 2; base.castShadow = true; b.add(base);
        const ilha = new T.Mesh(new T.BoxGeometry(o.comp + 0.4, 0.2, o.larg), mat("concreto")); ilha.position.y = 0.1; b.add(ilha);
        const visor = new T.Mesh(new T.BoxGeometry(o.comp + 0.02, 0.3, 0.5), new T.MeshStandardMaterial({ color: 0x0b8a3e, emissive: 0x0b8a3e, emissiveIntensity: 0.4 }));
        visor.position.y = o.alt - 0.3; b.add(visor);
        b.position.set(o.x, 0, o.z);
        grupo.add(b);
      } else { const m = criarObstaculo(o, F); if (m) grupo.add(m); }
    }
    // rebaixos de calçada nas entradas
    for (const d of F.decor) if (d.tipo === "rebaixo") porMat.calcada.push(uvMundo(caixaGeo(d.x1 - d.x0, 0.04, d.z1 - d.z0, (d.x0 + d.x1) / 2, 0.02, (d.z0 + d.z1) / 2), 2));
    for (const k in porMat) malha(porMat[k], mat(k), k !== "calcada");
    for (const v in predios) malha(predios[v], new T.MeshStandardMaterial({ map: texFachada(Number(v), false).map, roughness: 0.85 }), true);
    for (const o of letreiros) {
      const tx = texTexto(o.letreiro, "#ffffff", "#c0392b", 1024, 136, 92);
      for (const lado of [-1, 1]) {
        const l = new T.Mesh(new T.PlaneGeometry(Math.min(22, o.comp * 0.7), 2.6), new T.MeshBasicMaterial({ map: tx, toneMapped: false }));
        l.position.set(o.x, Math.min(o.alt - 1.8, 9), o.z + lado * (o.larg / 2 + 0.06));
        if (lado < 0) l.rotation.y = PI;
        grupo.add(l);
      }
    }

    // ---- carros estacionados: uma "instância" por carro (poucas chamadas de desenho) ----
    const matPinturaInst = new T.MeshStandardMaterial({ color: 0xffffff, metalness: 0.35, roughness: 0.35 });
    for (const modelo in carros) {
      const lista = carros[modelo], G = geometriasCarro(modelo), n = lista.length, p = G.p;
      const matrizes = lista.map((o) => { dummy.position.set(o.x, 0, o.z); dummy.rotation.set(0, -o.ang, 0); dummy.updateMatrix(); return dummy.matrix.clone(); });
      const partes = [[G.pintura, matPinturaInst, true], [G.vidro, mat("vidro")], [G.escuro, mat("escuro"), true], [G.farol, mat("farol")],
        [G.lanterna, mat("lanterna")], [G.placa, mat("placa")], [G.interior, mat("interior")]];
      partes.forEach(([geo, material, sombra], k) => {
        const im = new T.InstancedMesh(geo, material, n);
        matrizes.forEach((mt, i) => im.setMatrixAt(i, mt));
        if (k === 0) lista.forEach((o, i) => im.setColorAt(i, new T.Color(o.cor)));
        im.castShadow = !!sombra; im.receiveShadow = k === 0; im.frustumCulled = false;
        grupo.add(im);
      });
      const rodas = new T.InstancedMesh(G.roda, [mat("pneu"), mat("aro"), mat("aro")], n * 4);
      const local = new T.Matrix4(), total = new T.Matrix4();
      let r = 0;
      matrizes.forEach((mt) => {
        for (const x of [p.eixo / 2, -p.eixo / 2]) for (const lado of [1, -1]) {
          local.makeTranslation(x, p.r, lado * (p.W / 2 - 0.13));
          rodas.setMatrixAt(r++, total.multiplyMatrices(mt, local));
        }
      });
      rodas.frustumCulled = false; rodas.castShadow = true;
      grupo.add(rodas);
    }

    // ---- árvores (instâncias) ----
    const arvores = F.decor.filter((d) => d.tipo === "arvore");
    // árvores nas calçadas das avenidas
    for (let k = 0; k < Wd.N - 1; k++) for (const j of [1, 3]) {
      const z = Mundo.CONST.M + j * Wd.B;
      for (let x = Mundo.CONST.M + k * Wd.B + 16; x < Mundo.CONST.M + (k + 1) * Wd.B - 14; x += 18) arvores.push({ x, z: z + Wd.RW / 2 + Wd.CAL - 0.6, s: 0.75 });
    }
    if (arvores.length) {
      const troncos = new T.InstancedMesh(new T.CylinderGeometry(0.12, 0.18, 2.2, 8).translate(0, 1.1, 0), mat("tronco"), arvores.length);
      const copas = new T.InstancedMesh(fundir([new T.IcosahedronGeometry(1.4, 1).translate(0, 3.0, 0), new T.IcosahedronGeometry(1.0, 1).translate(0.5, 3.7, 0.3)]), mat("folhas"), arvores.length);
      arvores.forEach((a, i) => {
        dummy.position.set(a.x, 0, a.z); dummy.rotation.set(0, (i * 1.7) % 6.28, 0); dummy.scale.setScalar(a.s || 0.85 + (i % 3) * 0.12);
        dummy.updateMatrix();
        troncos.setMatrixAt(i, dummy.matrix); copas.setMatrixAt(i, dummy.matrix);
      });
      dummy.scale.setScalar(1);
      for (const im of [troncos, copas]) { im.castShadow = true; im.frustumCulled = false; grupo.add(im); }
    }

    // ---- pintura das ruas ----
    const faixaGeo = (comp, larg, x, z, ang) => { const g = new T.BoxGeometry(comp, 0.01, larg); g.rotateY(-ang); g.translate(x, 0.012, z); return g; };
    const brancas = [], amarelas = [], textosPare = [];
    for (const m of Wd.marcas) {
      if (m.tipo === "centro") {
        const len = Math.hypot(m.x1 - m.x0, m.z1 - m.z0), ux = (m.x1 - m.x0) / len, uz = (m.z1 - m.z0) / len, ang = Math.atan2(uz, ux);
        for (let s = 1; s + 3 < len; s += 6) {
          const cx = m.x0 + ux * (s + 1.5), cz = m.z0 + uz * (s + 1.5);
          for (const o of [-0.12, 0.12]) amarelas.push(faixaGeo(3, 0.1, cx - uz * o, cz + ux * o, ang));
        }
      } else if (m.tipo === "faixaPedestre") {
        const rx = -Math.sin(m.ang), rz = Math.cos(m.ang);
        for (let k = -4; k <= 4; k++) brancas.push(faixaGeo(2.6, 0.5, m.x + rx * k * 1.05, m.z + rz * k * 1.05, m.ang));
      } else if (m.tipo === "linhaParada") brancas.push(faixaGeo(0.45, m.larg, m.x, m.z, m.ang));
      else if (m.tipo === "textoPare") {
        const g = new T.PlaneGeometry(2.8, 1.4); g.rotateX(-PI / 2); g.rotateY(viradoPara(m.ang)); g.translate(m.x, 0.014, m.z);
        textosPare.push(g);
      }
    }
    malha(brancas, mat("linha"));
    malha(amarelas, mat("linhaAmarela"));
    malha(textosPare, new T.MeshStandardMaterial({ map: texTexto("PARE", "#f4f4f4", null, 256, 128, 96), transparent: true, depthWrite: false, roughness: 0.7 }));

    // ---- placas (PARE e velocidade) ----
    const texPare = texturaCanvas(128, 128, (g) => {
      const oct = (r) => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = PI / 8 + (i * PI) / 4; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } g.closePath(); };
      g.fillStyle = "#ffffff"; oct(62); g.fill();
      g.fillStyle = "#c8102e"; oct(56); g.fill();
      g.fillStyle = "#fff"; g.font = "bold 38px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("PARE", 64, 66);
    });
    const texVel = texturaCanvas(128, 128, (g) => {
      g.fillStyle = "#c8102e"; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(64, 64, 48, 0, 7); g.fill();
      g.fillStyle = "#111"; g.font = "bold 50px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("40", 64, 68);
    });
    const placas = { pare: [], velocidade: [] }, hastes = [], costas = [];
    for (const p of Wd.placas) {
      const dx = Math.cos(p.ang), dz = Math.sin(p.ang), phi = viradoPara(p.ang);
      hastes.push(new T.CylinderGeometry(0.04, 0.04, 2.5, 6).translate(p.x, 1.25, p.z));
      const g = new T.PlaneGeometry(0.8, 0.8); g.rotateY(phi); g.translate(p.x - dx * 0.04, 2.4, p.z - dz * 0.04);
      placas[p.tipo].push(g);
      const c = new T.PlaneGeometry(0.74, 0.74); c.rotateY(phi + PI); c.translate(p.x - dx * 0.03, 2.4, p.z - dz * 0.03);
      costas.push(c);
    }
    malha(placas.pare, new T.MeshStandardMaterial({ map: texPare, alphaTest: 0.5, roughness: 0.5 }));
    malha(placas.velocidade, new T.MeshStandardMaterial({ map: texVel, alphaTest: 0.5, roughness: 0.5 }));
    malha(costas, mat("metal"));

    // ---- semáforos (as lâmpadas acendem de verdade conforme o ciclo) ----
    const caixasSem = [], matsSem = {}, cores = { vermelho: 0xff2020, amarelo: 0xffb000, verde: 0x20ff60 };
    const lampada = new T.SphereGeometry(0.11, 12, 8);
    for (const s of Wd.semaforos) {
      const dx = Math.cos(s.ang), dz = Math.sin(s.ang), phi = viradoPara(s.ang);
      hastes.push(new T.CylinderGeometry(0.07, 0.09, 3.0, 8).translate(s.x, 1.5, s.z));
      caixasSem.push(caixaGeo(0.34, 1.0, 0.3, s.x, 3.4, s.z, 0, phi));
      const chave = s.no + "|" + s.eixo;
      if (!matsSem[chave]) {
        matsSem[chave] = { no: Wd.nos[s.no], eixo: s.eixo, mats: {}, estado: "" };
        for (const cor in cores) matsSem[chave].mats[cor] = new T.MeshStandardMaterial({ color: 0x222222, emissive: cores[cor], emissiveIntensity: 0 });
      }
      ["vermelho", "amarelo", "verde"].forEach((cor, k) => {
        const l = new T.Mesh(lampada, matsSem[chave].mats[cor]);
        l.position.set(s.x - dx * 0.16, 3.72 - k * 0.31, s.z - dz * 0.16);
        grupo.add(l);
      });
    }
    malha(caixasSem, mat("escuro"), true);

    // ---- postes de luz nas calçadas ----
    const postes = [], luzes = [];
    const C = Mundo.CONST;
    for (let a = 0; a < C.N; a++) for (let k = 0; k < C.N - 1; k++) {
      const meio = C.M + (k + 0.5) * C.B, linha = C.M + a * C.B, o = C.RW / 2 + 0.9;
      // rua horizontal (poste na calçada de cima, braço para a rua) e vertical (calçada da esquerda)
      for (const [x, z, bx, bz] of [[meio, linha - o, 0, 1], [linha - o, meio, 1, 0]]) {
        postes.push(new T.CylinderGeometry(0.08, 0.12, 6.5, 8).translate(x, 3.25, z));
        postes.push(caixaGeo(0.08 + bx * 1.3, 0.08, 0.08 + bz * 1.3, x + bx * 0.6, 6.4, z + bz * 0.6));
        luzes.push(caixaGeo(0.3 + bx * 0.3, 0.1, 0.3 + bz * 0.3, x + bx * 1.2, 6.3, z + bz * 1.2));
      }
    }
    malha(hastes.concat(postes), mat("metalEscuro"), true);
    malha(luzes, mat("lampada"));

    // ---- posto, praça e placas de estacionamento ----
    for (const d of F.decor) {
      if (d.tipo === "cobertura") {
        const teto = new T.Mesh(new T.BoxGeometry(d.x1 - d.x0, 0.5, d.z1 - d.z0), new T.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.6 }));
        teto.position.set((d.x0 + d.x1) / 2, d.y, (d.z0 + d.z1) / 2); teto.castShadow = true; grupo.add(teto);
        const faixa = new T.Mesh(new T.BoxGeometry(d.x1 - d.x0 + 0.04, 0.3, d.z1 - d.z0 + 0.04), new T.MeshStandardMaterial({ color: 0x0b8a3e }));
        faixa.position.copy(teto.position); grupo.add(faixa);
        const cols = [];
        for (const x of [d.x0 + 1, d.x1 - 1]) for (const z of [d.z0 + 1, d.z1 - 1]) cols.push(caixaGeo(0.4, d.y, 0.4, x, d.y / 2, z));
        malha(cols, mat("metal"), true);
      } else if (d.tipo === "totem") {
        const t = new T.Mesh(new T.BoxGeometry(0.5, 6, 2), new T.MeshStandardMaterial({ color: 0x0b8a3e }));
        t.position.set(d.x, 3, d.z); t.castShadow = true; grupo.add(t);
        const tx = texTexto("POSTO", "#ffffff", "#0b8a3e", 256, 96, 60);
        for (const lado of [-1, 1]) {
          const pl = new T.Mesh(new T.PlaneGeometry(1.8, 0.7), new T.MeshBasicMaterial({ map: tx, toneMapped: false }));
          pl.position.set(d.x + lado * 0.26, 5.2, d.z); pl.rotation.y = (lado * PI) / 2; grupo.add(pl);
        }
      } else if (d.tipo === "placaE") {
        const pl = new T.Mesh(new T.PlaneGeometry(0.7, 0.7), new T.MeshStandardMaterial({ map: tex("placaP") }));
        pl.position.set(d.x, 2.5, d.z - 0.05); pl.rotation.y = PI; grupo.add(pl);
        const h = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 2.5, 6), mat("metal")); h.position.set(d.x, 1.25, d.z); grupo.add(h);
      } else if (d.tipo === "fonte") {
        const borda = new T.Mesh(new T.CylinderGeometry(4, 4.2, 0.6, 32), mat("concreto")); borda.position.set(d.x, 0.3, d.z); borda.castShadow = true; grupo.add(borda);
        const agua = new T.Mesh(new T.CylinderGeometry(3.7, 3.7, 0.05, 32), new T.MeshStandardMaterial({ color: 0x3d8fd6, roughness: 0.1, metalness: 0.2 }));
        agua.position.set(d.x, 0.55, d.z); grupo.add(agua);
        const jato = new T.Mesh(new T.CylinderGeometry(0.25, 0.5, 2.2, 12), new T.MeshStandardMaterial({ color: 0xbfe3ff, transparent: true, opacity: 0.6 }));
        jato.position.set(d.x, 1.6, d.z); grupo.add(jato);
      }
    }

    let ultimo = -1;
    return {
      atualizarSemaforos(t) {
        if (Math.abs(t - ultimo) < 0.1) return;
        ultimo = t;
        for (const k in matsSem) {
          const s = matsSem[k], estado = Mundo.estadoSemaforo(s.no, s.eixo, t);
          if (estado === s.estado) continue;
          s.estado = estado;
          for (const cor in s.mats) s.mats[cor].emissiveIntensity = cor === estado ? 3 : 0;
        }
      },
    };
  }

  // -----------------------------------------------------------------
  //  Montagem da cena inteira
  // -----------------------------------------------------------------
  function criar(container, F, opcoes) {
    const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: !!(opcoes && opcoes.capturavel) });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = F.cena.noite ? 1.15 : 1.0;
    container.appendChild(renderer.domElement);

    const scene = new T.Scene();
    const L = F.limites, W = L.x1 - L.x0, H = L.z1 - L.z0, cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2;
    const coberto = !!F.cena.teto, noite = !!F.cena.noite, sub = !!F.cena.subsolo;

    // céu e neblina
    if (!coberto) {
      const ceu = new T.Mesh(new T.SphereGeometry(380, 32, 16), new T.MeshBasicMaterial({ map: tex(noite ? "ceuNoite" : "ceu"), side: T.BackSide, fog: false, depthWrite: false }));
      ceu.position.set(cx, 0, cz);
      scene.add(ceu);
      scene.fog = noite ? new T.Fog(0x141a2a, 40, 160) : new T.Fog(0xdfe9f2, 90, 260);
      scene.background = new T.Color(noite ? 0x0d1630 : 0xa9cbee);
    } else {
      scene.background = new T.Color(sub ? 0x07080a : 0x15171a);
      scene.fog = sub ? new T.Fog(0x090a0c, 10, F.cena.escuro ? 32 : 45) : new T.Fog(0x15171a, 18, 70);
    }

    // chão
    const mundo = !!F.cena.mundo;
    const chaoFora = new T.Mesh(new T.PlaneGeometry(mundo ? 900 : 600, mundo ? 900 : 600), (F.ambiente === "bairro" || F.ambiente === "garagem" || mundo) ? (() => { const m = mat("grama").clone(); m.map = m.map.clone(); m.map.needsUpdate = true; m.map.repeat.set(120, 120); return m; })() : (() => { const m = mat("asfalto").clone(); m.map = m.map.clone(); m.map.needsUpdate = true; m.map.repeat.set(150, 150); return m; })());
    chaoFora.rotation.x = -PI / 2; chaoFora.position.set(cx, -0.02, cz); chaoFora.receiveShadow = true;
    scene.add(chaoFora);
    const pisoNome = F.cena.piso === "concreto" ? "concreto" : "asfalto";
    const mPiso = mat(pisoNome).clone(); mPiso.map = mPiso.map.clone(); mPiso.map.needsUpdate = true; mPiso.map.repeat.set(W / 4, H / 4);
    const piso = new T.Mesh(new T.PlaneGeometry(W + 1.2, H + 1.2), mPiso);
    piso.rotation.x = -PI / 2; piso.position.set(cx, 0, cz); piso.receiveShadow = true;
    scene.add(piso);
    scene.add(criarLinhas(F));

    // obstáculos fixos
    const estaticos = new T.Group();
    scene.add(estaticos);
    const mundo3D = mundo ? construirMundo(scene, F) : null;
    for (const o of mundo ? [] : F.obstaculos) {
      if (o.tipo === "carro") {
        const c3 = criarCarro3D(o.modelo, o.cor, false);
        c3.grupo.position.set(o.x, 0, o.z); c3.grupo.rotation.y = -o.ang;
        estaticos.add(c3.grupo);
      } else {
        const m = criarObstaculo(o, F);
        if (m) estaticos.add(m);
      }
    }

    // teto (estacionamentos cobertos) e telhado da garagem: escondidos na câmera aérea
    const tetos = new T.Group();
    scene.add(tetos);
    const luzesPonto = [];
    if (coberto) {
      const teto = new T.Mesh(new T.PlaneGeometry(W + 1.2, H + 1.2), mat("concreto"));
      teto.rotation.x = PI / 2; teto.position.set(cx, F.cena.teto, cz);
      tetos.add(teto);
      // luminárias sobre os corredores
      const paineis = [];
      for (let x = 4; x < W - 2; x += 6) for (let z = 3; z < H; z += 8.2) paineis.push([x, z]);
      const geoP = fundir(paineis.map(([x, z]) => caixaGeo(1.4, 0.05, 0.25, x, F.cena.teto - 0.03, z)));
      const matP = mat("lampada").clone();
      if (F.cena.escuro) matP.emissiveIntensity = 0.6;
      tetos.add(new T.Mesh(geoP, matP));
      if (sub) {
        // canos no teto
        const canos = fundir([0.3, 0.55].map((d) => { const c = new T.CylinderGeometry(0.08, 0.08, W, 8); c.rotateZ(PI / 2); c.translate(cx, F.cena.teto - 0.2, 1.2 + d * 2); return c; }));
        tetos.add(new T.Mesh(canos, mat("metal")));
      }
      // placas de saída
      const saida = new T.Mesh(new T.PlaneGeometry(1.2, 0.45), new T.MeshBasicMaterial({ map: tex("saida"), toneMapped: false }));
      saida.position.set(W - 0.05, F.cena.teto - 0.5, cz); saida.rotation.y = -PI / 2; scene.add(saida);
    }
    for (const d of F.decor) {
      if (d.tipo === "telhado") {
        const t = new T.Mesh(new T.BoxGeometry(d.x1 - d.x0 + 0.6, 0.2, d.z1 - d.z0 + 0.6), mat("telhas"));
        t.position.set((d.x0 + d.x1) / 2, d.y + 0.1, (d.z0 + d.z1) / 2); t.castShadow = true; t.receiveShadow = true;
        tetos.add(t);
        const forro = new T.Mesh(new T.PlaneGeometry(d.x1 - d.x0, d.z1 - d.z0), mat("muro"));
        forro.rotation.x = PI / 2; forro.position.set((d.x0 + d.x1) / 2, d.y - 0.01, (d.z0 + d.z1) / 2);
        tetos.add(forro);
      } else if (d.tipo === "portao") {
        const pt = new T.Mesh(new T.BoxGeometry(d.larg, 0.35, 0.12), mat("metal"));
        pt.position.set(d.x, d.y - 0.2, d.z); scene.add(pt);
      } else if (d.tipo === "luzInterna") {
        const l = new T.PointLight(0xfff0d0, noite ? 14 : 6, 9, 2);
        l.position.set(d.x, d.y, d.z); scene.add(l); luzesPonto.push(l);
        const lamp = new T.Mesh(new T.BoxGeometry(0.8, 0.04, 0.2), mat("lampada")); lamp.position.set(d.x, d.y + 0.1, d.z); scene.add(lamp);
      } else if (d.tipo === "shopping") {
        const pr = predio(d.x0, -18, d.x1, d.z - 0.6, 12, 1, noite);
        scene.add(pr);
        const letreiro = new T.Mesh(new T.PlaneGeometry(18, 2.4), new T.MeshBasicMaterial({ map: texTexto("SHOPPING ESTACIONA AÍ", "#ffffff", "#c0392b", 1024, 136, 92), toneMapped: false }));
        letreiro.position.set((d.x0 + d.x1) / 2, 9, d.z - 0.55); scene.add(letreiro);
        const marquise = new T.Mesh(new T.BoxGeometry(14, 0.3, 3), mat("metal"));
        marquise.position.set((d.x0 + d.x1) / 2, 3.6, d.z + 0.4); marquise.castShadow = true; scene.add(marquise);
      } else if (d.tipo === "elevador") {
        const el = new T.Mesh(new T.PlaneGeometry(1.4, 2.4), new T.MeshStandardMaterial({ map: tex("elevador") }));
        el.position.set(d.x + 0.02, 1.2, d.z); el.rotation.y = PI / 2; scene.add(el);
      }
    }

    // ambiente em volta (árvores, casas, postes, placas)
    const decor = new T.Group();
    scene.add(decor);
    const lampadas = [];
    if (F.ambiente === "bairro" || (F.ambiente === "centro" && !F.cena.rua)) {
      for (let x = -6; x <= W + 6; x += 9) {
        decor.add(predio(x - 3.5, -14, x + 3.5, -6, F.ambiente === "centro" ? 14 + (x % 3) * 4 : 6, Math.abs(x) % 5, noite));
        decor.add(predio(x - 3.5, H + 6, x + 3.5, H + 14, F.ambiente === "centro" ? 12 + (x % 4) * 3 : 6, (Math.abs(x) + 2) % 5, noite));
      }
      for (let x = 2; x < W; x += 8) { decor.add(arvore(x, -2.5, 0.9)); decor.add(arvore(x + 3, H + 2.5, 0.9)); }
      for (const [x, z] of [[-1.5, -1.5], [W + 1.5, -1.5], [-1.5, H + 1.5], [W + 1.5, H + 1.5]]) {
        decor.add(poste(x, z, x < 0 ? 0 : PI, 6.5)); lampadas.push([x + (x < 0 ? 1.2 : -1.2), 6.3, z]);
      }
    } else if (F.cena.rua) {
      const r = F.cena.rua;
      for (let x = 6; x < W - 2; x += 12) {
        decor.add(arvore(x, 1.1, 0.8));
        decor.add(poste(x + 6, H - 0.5, -PI / 2, 6.5));
        lampadas.push([x + 6, 6.3, H - 1.7]);
        decor.add(poste(x + 1, 0.5, PI / 2, 6.5));
        lampadas.push([x + 1, 6.3, 1.7]);
      }
      const placa = new T.Mesh(new T.PlaneGeometry(0.6, 0.6), new T.MeshStandardMaterial({ map: tex("placaP") }));
      placa.position.set(F.alvo.x, 2.4, r.z1 + 0.6); decor.add(placa);
      const hastePlaca = new T.Mesh(new T.CylinderGeometry(0.03, 0.03, 2.4, 6), mat("metal"));
      hastePlaca.position.set(F.alvo.x, 1.2, r.z1 + 0.62); decor.add(hastePlaca);
    } else if (F.ambiente === "shopping") {
      for (let z = 4; z < H; z += 7) { decor.add(arvore(-3, z, 1)); decor.add(arvore(W + 3, z, 1)); }
      for (let x = 0; x < W; x += 10) decor.add(arvore(x, H + 3, 1));
      F.obstaculos.filter((o) => o.tipo === "poste").forEach((o) => lampadas.push([o.x + 1.2, 6.3, o.z]));
    } else if (F.ambiente === "garagem") {
      for (let x = 4; x < W; x += 9) decor.add(arvore(x, 21, 0.8));
      for (let x = 8; x < W; x += 16) { decor.add(poste(x, 21.4, -PI / 2, 6.5)); lampadas.push([x, 6.3, 20.2]); }
    }

    // luzes
    const centro = new T.Vector3(cx, 0, cz);
    let sol;
    if (coberto) {
      const escuro = F.cena.escuro;
      scene.add(new T.HemisphereLight(0xdfe6ee, 0x3a3a3a, sub ? (escuro ? 0.25 : 0.45) : 0.7));
      sol = new T.DirectionalLight(0xffffff, sub ? (escuro ? 0.35 : 0.6) : 0.9);
      sol.position.set(cx + 6, 40, cz + 10);
      for (let i = 0; i < 6; i++) {
        const l = new T.PointLight(0xf4f7ff, escuro && i % 2 ? 0 : 10, 13, 2);
        l.position.set(L.x0 + ((i % 3) + 0.5) * (W / 3), F.cena.teto - 0.2, i < 3 ? H * 0.3 : H * 0.72);
        scene.add(l); luzesPonto.push(l);
      }
    } else if (noite) {
      scene.add(new T.HemisphereLight(0x5a6a99, 0x1a1a22, 0.35));
      sol = new T.DirectionalLight(0x9fb3ff, 0.35);
      sol.position.set(cx - 30, 60, cz - 20);
      lampadas.slice(0, 6).forEach(([x, y, z]) => {
        const l = new T.PointLight(0xffd7a0, 70, 30, 2);
        l.position.set(x, y, z); scene.add(l); luzesPonto.push(l);
      });
    } else {
      scene.add(new T.HemisphereLight(0xcfe3ff, 0x6b6256, 1.1));
      sol = new T.DirectionalLight(0xfff1dc, 2.6);
      sol.position.set(cx + 35, 60, cz + 25);
    }
    sol.target.position.copy(centro);
    scene.add(sol, sol.target);
    sol.castShadow = true;
    // no mundo aberto a sombra cobre só a região em volta do jogador (e acompanha o carro)
    const ext = mundo ? 55 : Math.max(W, H) * 0.75 + 6;
    const solOffset = sol.position.clone().sub(centro);
    Object.assign(sol.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 200 });
    sol.shadow.mapSize.set(2048, 2048);
    sol.shadow.bias = -0.0004;
    sol.shadow.normalBias = 0.03;

    // carro do jogador + cockpit
    const jogador = criarCarro3D("sedan", "#f2b705", true);
    scene.add(jogador.grupo);
    const cockpit = criarCockpit(jogador, renderer);
    const farol = new T.SpotLight(0xfff4e0, noite || coberto ? 60 : 0, 45, 0.55, 0.5, 2);
    farol.position.set(2.0, 0.7, 0);
    farol.target.position.set(12, 0, 0);
    jogador.grupo.add(farol, farol.target);

    // vaga-alvo (no mundo aberto muda a cada missão)
    let marcador = null;
    function definirAlvo(a) {
      if (marcador) { scene.remove(marcador.grupo); marcador = null; }
      if (!a) return;
      marcador = criarMarcador(a, F.cena.teto);
      scene.add(marcador.grupo);
    }
    definirAlvo(F.alvo);

    // "trilha" de pontinhos da rota no chão
    const MAX_PONTOS = 90;
    const trilha = new T.InstancedMesh(new T.CircleGeometry(0.16, 12).rotateX(-PI / 2), new T.MeshBasicMaterial({ color: 0x29d3ff, transparent: true, opacity: 0.8, depthWrite: false }), MAX_PONTOS);
    trilha.count = 0;
    trilha.frustumCulled = false;
    scene.add(trilha);

    // móveis (carros andando e pedestres)
    let moveis3D = [];
    function criarMoveis(sim) {
      moveis3D.forEach((m) => scene.remove(m.grupo));
      moveis3D = sim.moveis.map((m) => {
        const obj = m.tipo === "pessoa" ? criarPessoa(m.cor) : criarCarro3D(m.modelo, m.cor, false);
        scene.add(obj.grupo);
        return obj;
      });
    }

    // carros do trânsito (mundo aberto)
    let trafego3D = [];
    function criarTrafego(lista) {
      trafego3D.forEach((o) => scene.remove(o.grupo));
      trafego3D = lista.map((m) => {
        const obj = criarCarro3D(m.modelo, m.cor, "trafego");   // materiais próprios: luz de freio de cada um
        scene.add(obj.grupo);
        return obj;
      });
    }

    // câmeras
    const aspecto = container.clientWidth / container.clientHeight;
    const camInterna = new T.PerspectiveCamera(72, aspecto, 0.05, 600);
    camInterna.rotation.order = "YXZ";
    camInterna.position.copy(cockpit.olho);
    camInterna.rotation.set(-0.12, -PI / 2, 0);
    jogador.grupo.add(camInterna);
    const camExterna = new T.PerspectiveCamera(60, aspecto, 0.1, 600);
    const camAerea = new T.PerspectiveCamera(55, aspecto, 0.1, 600);
    const cameras = { interna: camInterna, externa: camExterna, aerea: camAerea };
    let iniciouCamExterna = false;
    let tremor = 0, quadro = 0;

    function redimensionar() {
      const w = container.clientWidth, h = container.clientHeight;
      renderer.setSize(w, h);
      for (const c of Object.values(cameras)) { c.aspect = w / h; c.updateProjectionMatrix(); }
    }
    window.addEventListener("resize", redimensionar);

    const tmp = new T.Vector3(), alvoCam = new T.Vector3();

    function atualizar(sim, dt, modo, extra) {
      const c = sim.carro;
      // carro do jogador
      jogador.grupo.position.set(c.x, 0, c.z);
      jogador.grupo.rotation.y = -c.ang;
      jogador.pivos.forEach((pv) => (pv.rotation.y = -c.direcao));
      jogador.rodas.forEach((r) => (r.rotation.z = -c.giroRodas));
      jogador.matLanterna.emissiveIntensity = c.freando ? 3 : noite || coberto ? 1.0 : 0.5;
      jogador.matRe.emissiveIntensity = c.marcha === "R" ? 2.5 : 0;
      // volante gira de verdade: ângulo das rodas × relação de direção
      cockpit.giro.rotation.z = (c.direcao / Fisica.CARRO.direcaoMax) * Fisica.MOTOR.giroVolanteMax;
      desenharQuadro(cockpit, c, Math.abs(c.v) * 3.6, extra.sensorMin);

      // móveis
      sim.moveis.forEach((m, i) => {
        const o = moveis3D[i];
        if (!o) return;
        o.grupo.position.set(m.x, 0, m.z);
        o.grupo.rotation.y = -m.ang;
        o.grupo.visible = m.x > L.x0 - 1 && m.x < L.x1 + 1;
        if (m.tipo === "pessoa") {
          const bal = m.parado ? 0 : Math.sin(m.andou * 3.2) * 0.5;
          o.pernas[0].rotation.z = bal; o.pernas[1].rotation.z = -bal;
          o.bracos[0].rotation.z = -bal * 0.8; o.bracos[1].rotation.z = bal * 0.8;
        } else {
          o.rodas.forEach((r) => (r.rotation.z = -m.andou / 0.33));
          o.matLanterna.emissiveIntensity = m.parado ? 2.5 : 0.6;
        }
      });

      // trânsito: posição, rodas, luz de freio; semáforos acendem conforme o ciclo
      if (sim.trafego) {
        sim.trafego.carros.forEach((m, i) => {
          const o = trafego3D[i];
          if (!o) return;
          o.grupo.position.set(m.x, 0, m.z);
          o.grupo.rotation.y = -m.ang;
          o.rodas.forEach((r) => (r.rotation.z = -m.andou / 0.33));
          o.matLanterna.emissiveIntensity = m.freando || m.v < 0.3 ? 3 : 0.6;
        });
        if (mundo3D) mundo3D.atualizarSemaforos(sim.trafego.estado.tempo);
      }
      if (mundo) {
        sol.position.set(c.x + solOffset.x, solOffset.y, c.z + solOffset.z);
        sol.target.position.set(c.x, 0, c.z);
        sol.target.updateMatrixWorld();
      }

      // marcador da vaga muda de cor
      const v = sim.vaga;
      if (marcador) {
        const corAlvo = !v ? 0xffc400 : v.ok ? 0x2ee66b : v.sentidoErrado ? 0xff3b3b : v.dentro ? 0x7fdcff : 0xffc400;
        marcador.mFundo.color.setHex(corAlvo); marcador.mBorda.color.setHex(corAlvo); marcador.mFeixe.color.setHex(corAlvo);
        const perto = v ? Math.min(1, Math.max(0, (v.dist - 2) / 8)) : 1;
        marcador.mFeixe.opacity = 0.08 + 0.3 * perto;
        marcador.sprite.material.opacity = perto;
        marcador.sprite.position.y = (F.cena.teto ? F.cena.teto - 0.6 : 3.2) + Math.sin(performance.now() / 400) * 0.12;
      }

      // trilha da rota
      const rota = extra.rota;
      if (rota && v && v.dist > 5) {
        let n = 0, sobra = 0.8;
        const mtx = new T.Matrix4();
        for (let i = 1; i < rota.length && n < MAX_PONTOS; i++) {
          const a = rota[i - 1], b = rota[i], d = Math.hypot(b.x - a.x, b.z - a.z);
          for (let s = sobra; s < d && n < MAX_PONTOS; s += 1.6) {
            mtx.makeTranslation(a.x + ((b.x - a.x) * s) / d, 0.03, a.z + ((b.z - a.z) * s) / d);
            trilha.setMatrixAt(n++, mtx);
            sobra = s + 1.6 - d;
          }
        }
        trilha.count = n;
        trilha.instanceMatrix.needsUpdate = true;
      } else trilha.count = 0;

      // câmeras
      const fx = Math.cos(c.ang), fz = Math.sin(c.ang);
      tremor = Math.max(0, tremor - dt * 2.5);
      // olhar com o mouse: yaw = para os lados, pitch = para cima/baixo
      const olhar = extra.olhar || { yaw: 0, pitch: 0 };
      camInterna.rotation.y = -PI / 2 - c.direcao * 0.35 - olhar.yaw;
      camInterna.rotation.x = -0.12 + olhar.pitch;
      // ao olhar para o lado, a cabeça se inclina um pouco na direção do vidro
      const inclina = Math.max(-1, Math.min(1, olhar.yaw / 1.5));
      camInterna.position.set(cockpit.olho.x + (Math.random() - 0.5) * tremor * 0.08, cockpit.olho.y + (Math.random() - 0.5) * tremor * 0.08, cockpit.olho.z + inclina * 0.12);
      if (modo === "externa") {
        // câmera em órbita atrás do carro; o mouse gira em volta e muda a altura
        const dist = coberto ? 6.2 : 7.5;
        const elev = Math.max(0.05, Math.min(1.2, (coberto ? 0.2 : 0.38) - olhar.pitch));
        const a = c.ang + olhar.yaw;
        let alto = 1.0 + Math.sin(elev) * dist;
        if (coberto) alto = Math.min(alto, F.cena.teto - 0.35);
        tmp.set(c.x - Math.cos(a) * dist * Math.cos(elev), alto, c.z - Math.sin(a) * dist * Math.cos(elev));
        if (!iniciouCamExterna) { camExterna.position.copy(tmp); iniciouCamExterna = true; }
        camExterna.position.lerp(tmp, 1 - Math.exp(-dt * 6));
        alvoCam.set(c.x + fx * 2, 0.9, c.z + fz * 2);
        camExterna.lookAt(alvoCam);
      } else if (modo === "aerea") {
        const h = mundo ? 26 : 17;
        camAerea.position.set(c.x - fx * 4, h, c.z - fz * 4);
        camAerea.up.set(fx, 0, fz);
        camAerea.lookAt(c.x + fx * 1.5, 0, c.z + fz * 1.5);
      } else iniciouCamExterna = false;
      tetos.visible = modo !== "aerea";
    }

    function renderizar(modo, marcha) {
      quadro++;
      renderer.shadowMap.needsUpdate = true;
      if (modo === "interna") {
        // atualiza um retrovisor por quadro (economiza processamento)
        const vis = cockpit.espelhos.map((e) => e.malha.visible);
        cockpit.espelhos.forEach((e) => (e.malha.visible = false));
        cockpit.tela.visible = false;
        const e = cockpit.espelhos[quadro % 3];
        renderer.setRenderTarget(e.rt);
        renderer.render(scene, e.cam);
        if (marcha === "R" && quadro % 2 === 0) {
          renderer.setRenderTarget(cockpit.rtRe);
          renderer.render(scene, cockpit.camRe);
        }
        cockpit.espelhos.forEach((e2, i) => (e2.malha.visible = vis[i]));
        cockpit.tela.visible = true;
        renderer.setRenderTarget(null);
      }
      // tela central mostra a câmera de ré só em R
      const telaLigada = marcha === "R";
      if (telaLigada && cockpit.matTela.map !== cockpit.rtRe.texture) { cockpit.matTela.map = cockpit.rtRe.texture; cockpit.matTela.color.setHex(0xffffff); cockpit.matTela.needsUpdate = true; }
      if (!telaLigada && cockpit.matTela.map) { cockpit.matTela.map = null; cockpit.matTela.color.setHex(0x0a0f18); cockpit.matTela.needsUpdate = true; }
      renderer.render(scene, cameras[modo]);
    }

    function sacudir(forca) { tremor = Math.min(1, tremor + forca); }

    return {
      renderer, scene, atualizar, renderizar, criarMoveis, criarTrafego, definirAlvo, sacudir, redimensionar, cameras,
      volanteAngulo: () => cockpit.giro.rotation.z,
      info: () => ({ chamadas: renderer.info.render.calls, triangulos: renderer.info.render.triangles, geometrias: renderer.info.memory.geometries, texturas: renderer.info.memory.textures }),
    };
  }

  global.Cena = { criar, PERFIS };
})(window);
