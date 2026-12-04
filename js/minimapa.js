// =====================================================================
//  MINIMAPA — mapa visto de cima no canto da tela, atualizado ao vivo:
//  ruas/piso, obstáculos, vaga-alvo, rota, outros veículos e o carro.
// =====================================================================
(function (global) {
  "use strict";

  const CORES = {
    carro: "#7b8694", muro: "#4b5563", parede: "#4b5563", limite: "#1b2028", calcada: "#6d6a64",
    cerca: "#2e5a2a", casa: "#5b4a3c", pilar: "#a3a9b1", cone: "#ff7a1a", carrinho: "#b8c0c8",
    barreira: "#e04848", lixeira: "#3f8f4a", prateleira: "#8a7350", bicicleta: "#d62d20", poste: "#9aa3ad",
  };

  // ---------------- mundo aberto: mapa que acompanha o carro ----------------
  function criarMundo(canvas, fase, obstaculos) {
    const W = canvas.width, H = canvas.height, Wd = fase.mundo, S = Wd.S;
    const E = 2;                                   // pixels por metro no mapa de fundo
    const fundo = document.createElement("canvas");
    fundo.width = fundo.height = Math.ceil(S * E);
    const g = fundo.getContext("2d");
    const ret = (x0, z0, x1, z1, cor) => { g.fillStyle = cor; g.fillRect(x0 * E, z0 * E, (x1 - x0) * E, (z1 - z0) * E); };
    function caixaEm(ctx, o, cor, e, dx, dz) {
      const cs = Fisica.cantos(o.x, o.z, o.ang || 0, o.comp, o.larg);
      ctx.beginPath();
      cs.forEach((p, i) => (i ? ctx.lineTo(p.x * e - dx, p.z * e - dz) : ctx.moveTo(p.x * e - dx, p.z * e - dz)));
      ctx.closePath(); ctx.fillStyle = cor; ctx.fill();
    }
    ret(0, 0, S, S, "#26402a");
    // ruas
    const a0 = Wd.nos[0].x - Wd.RW / 2, a1 = Wd.nos[Wd.nos.length - 1].x + Wd.RW / 2;
    for (const n of Wd.nos) if (n.i === 0) ret(a0, n.z - Wd.RW / 2, a1, n.z + Wd.RW / 2, "#3a3f47");
    for (const n of Wd.nos) if (n.j === 0) ret(n.x - Wd.RW / 2, a0, n.x + Wd.RW / 2, a1, "#3a3f47");
    const corChao = { residencial: "#35552f", praca: "#3d6b35", estacionamento: "#30353d", shopping: "#30353d", comercial: "#30353d", posto: "#4a4f57" };
    for (const q of Wd.quadras) ret(q.x0, q.z0, q.x1, q.z1, corChao[q.tipo]);
    for (const p of Wd.postos) ret(p.x0, p.z0, p.x1, p.z1, "#1f7a45");
    for (const v of fase.vagas) {
      const cs = Fisica.cantos(v.x, v.z, v.ang, v.comp, v.larg);
      g.beginPath(); cs.forEach((p, i) => (i ? g.lineTo(p.x * E, p.z * E) : g.moveTo(p.x * E, p.z * E))); g.closePath();
      g.strokeStyle = "rgba(255,255,255,0.25)"; g.lineWidth = 1; g.stroke();
    }
    for (const o of obstaculos) {
      const cor = o.tipo === "carro" ? o.cor : o.tipo === "predio" ? "#59616d" : o.tipo === "bomba" ? "#1f9a55" : CORES[o.tipo] || "#666";
      caixaEm(g, o, cor, E, 0, 0);
    }
    // faixa central e placas de PARE
    g.strokeStyle = "rgba(242,194,0,0.6)"; g.lineWidth = 1; g.setLineDash([4, 4]);
    for (const m of Wd.marcas) if (m.tipo === "centro") { g.beginPath(); g.moveTo(m.x0 * E, m.z0 * E); g.lineTo(m.x1 * E, m.z1 * E); g.stroke(); }
    g.setLineDash([]);
    for (const m of Wd.marcas) if (m.tipo === "linhaParada") {
      const rx = -Math.sin(m.ang), rz = Math.cos(m.ang);
      g.strokeStyle = "#ffffff"; g.lineWidth = 2; g.beginPath();
      g.moveTo((m.x - rx * m.larg / 2) * E, (m.z - rz * m.larg / 2) * E); g.lineTo((m.x + rx * m.larg / 2) * E, (m.z + rz * m.larg / 2) * E); g.stroke();
    }
    for (const p of Wd.placas) if (p.tipo === "pare") {
      g.fillStyle = "#e0102e"; g.beginPath(); g.arc(p.x * E, p.z * E, 3.2, 0, 7); g.fill();
    }
    g.fillStyle = "#fff"; g.font = "bold 14px Arial"; g.textAlign = "center"; g.textBaseline = "middle";
    for (const p of Wd.postos) g.fillText("⛽ POSTO", ((p.x0 + p.x1) / 2) * E, ((p.z0 + p.z1) / 2) * E);

    const ZOOM = 1.6;   // pixels por metro na tela
    return {
      desenhar(sim, rota, t) {
        const ctx = canvas.getContext("2d"), c = sim.carro;
        const ox = c.x * ZOOM - W / 2, oz = c.z * ZOOM - H / 2;   // canto do mapa visível (em pixels de tela)
        const P = (x, z) => [x * ZOOM - ox, z * ZOOM - oz];
        ctx.fillStyle = "#0b1017"; ctx.fillRect(0, 0, W, H);
        const k = E / ZOOM;
        ctx.drawImage(fundo, ox * k, oz * k, W * k, H * k, 0, 0, W, H);

        // semáforos com a cor atual
        if (sim.trafego) for (const s of Wd.semaforos) {
          const [x, z] = P(s.x, s.z);
          if (x < -5 || z < -5 || x > W + 5 || z > H + 5) continue;
          const est = sim.trafego.semaforo(Wd.nos[s.no], s.eixo);
          ctx.fillStyle = est === "verde" ? "#20ff60" : est === "amarelo" ? "#ffb000" : "#ff2020";
          ctx.beginPath(); ctx.arc(x, z, 3.5, 0, 7); ctx.fill();
        }
        // rota
        if (rota && rota.length > 1) {
          ctx.setLineDash([5, 4]); ctx.strokeStyle = "#29d3ff"; ctx.lineWidth = 3; ctx.lineCap = "round";
          ctx.beginPath(); rota.forEach((p, i) => { const [x, z] = P(p.x, p.z); i ? ctx.lineTo(x, z) : ctx.moveTo(x, z); }); ctx.stroke();
          ctx.setLineDash([]);
        }
        // vaga da missão (ou seta na borda, se estiver fora do mapa)
        const a = fase.alvo;
        if (a) {
          const [x, z] = P(a.x, a.z), pulso = 0.5 + 0.5 * Math.sin(t * 5);
          if (x > 8 && z > 8 && x < W - 8 && z < H - 8) {
            caixaEm(ctx, a, "rgba(255,196,0," + (0.45 + 0.45 * pulso) + ")", ZOOM, ox, oz);
          } else {
            const ang = Math.atan2(z - H / 2, x - W / 2), r = Math.min(W, H) / 2 - 12;
            ctx.save(); ctx.translate(W / 2 + Math.cos(ang) * r, H / 2 + Math.sin(ang) * r); ctx.rotate(ang);
            ctx.fillStyle = "#ffc400"; ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
            ctx.restore();
          }
        }
        // trânsito e pedestres
        if (sim.trafego) for (const m of sim.trafego.carros) caixaEm(ctx, m, "#e3e8ef", ZOOM, ox, oz);
        for (const m of sim.moveis) {
          const [x, z] = P(m.x, m.z);
          ctx.fillStyle = "#ff4d6d"; ctx.beginPath(); ctx.arc(x, z, 2.5, 0, 7); ctx.fill();
        }
        // jogador
        ctx.fillStyle = "rgba(255,255,255,0.10)";
        ctx.beginPath(); ctx.moveTo(W / 2, H / 2); ctx.arc(W / 2, H / 2, 50, c.ang - 0.6, c.ang + 0.6); ctx.closePath(); ctx.fill();
        caixaEm(ctx, { x: c.x, z: c.z, ang: c.ang, comp: Fisica.CARRO.comp, larg: Fisica.CARRO.larg }, "#f2b705", ZOOM, ox, oz);
        ctx.save(); ctx.translate(W / 2 + Math.cos(c.ang) * 7, H / 2 + Math.sin(c.ang) * 7); ctx.rotate(c.ang);
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-3, -4.5); ctx.lineTo(-3, 4.5); ctx.closePath(); ctx.fill();
        ctx.restore();
        ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.font = "bold 11px Arial"; ctx.textAlign = "center";
        ctx.fillText("N ▲", W - 18, 14);
      },
    };
  }

  function criar(canvas, fase, obstaculos) {
    if (fase.mundo) return criarMundo(canvas, fase, obstaculos);
    const W = canvas.width, H = canvas.height, L = fase.limites, pad = 10;
    const mw = L.x1 - L.x0, mh = L.z1 - L.z0;
    const esc = Math.min((W - 2 * pad) / mw, (H - 2 * pad) / mh);
    const ox = (W - mw * esc) / 2 - L.x0 * esc, oz = (H - mh * esc) / 2 - L.z0 * esc;
    const px = (x) => ox + x * esc, pz = (z) => oz + z * esc;

    function caixa(ctx, o, preenchimento, contorno, largLinha) {
      const cs = Fisica.cantos(o.x, o.z, o.ang || 0, o.comp, o.larg);
      ctx.beginPath();
      cs.forEach((p, i) => (i ? ctx.lineTo(px(p.x), pz(p.z)) : ctx.moveTo(px(p.x), pz(p.z))));
      ctx.closePath();
      if (preenchimento) { ctx.fillStyle = preenchimento; ctx.fill(); }
      if (contorno) { ctx.strokeStyle = contorno; ctx.lineWidth = largLinha || 1; ctx.stroke(); }
    }

    // camada fixa desenhada uma vez só
    const fundo = document.createElement("canvas");
    fundo.width = W; fundo.height = H;
    const g = fundo.getContext("2d");
    g.fillStyle = "#0b1017"; g.fillRect(0, 0, W, H);
    g.fillStyle = fase.cena.piso === "concreto" ? "#3b4048" : "#2d323a";
    g.fillRect(px(L.x0), pz(L.z0), mw * esc, mh * esc);
    for (const v of fase.vagas) caixa(g, v, null, "rgba(255,255,255,0.22)");
    for (const o of obstaculos) {
      const cor = o.tipo === "carro" ? o.cor : CORES[o.tipo] || "#666";
      caixa(g, o, cor, o.tipo === "carro" ? "rgba(0,0,0,0.5)" : null);
      if (o.tipo === "carro") caixa(g, o, "rgba(11,16,23,0.35)");
    }

    return {
      desenhar(sim, rota, t) {
        const ctx = canvas.getContext("2d");
        ctx.drawImage(fundo, 0, 0);
        const a = fase.alvo;
        const pulso = 0.5 + 0.5 * Math.sin(t * 5);
        const ok = sim.vaga && sim.vaga.ok;
        caixa(ctx, a, ok ? "rgba(46,230,107," + (0.4 + 0.4 * pulso) + ")" : "rgba(255,196,0," + (0.3 + 0.45 * pulso) + ")", ok ? "#2ee66b" : "#ffc400", 2);

        if (rota && rota.length > 1) {
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = "#29d3ff"; ctx.lineWidth = 2.5; ctx.lineCap = "round";
          ctx.beginPath();
          rota.forEach((p, i) => (i ? ctx.lineTo(px(p.x), pz(p.z)) : ctx.moveTo(px(p.x), pz(p.z))));
          ctx.stroke();
          ctx.setLineDash([]);
        }

        for (const m of sim.moveis) {
          if (m.x < L.x0 || m.x > L.x1) continue;
          if (m.tipo === "pessoa") {
            ctx.fillStyle = "#ff4d6d"; ctx.beginPath(); ctx.arc(px(m.x), pz(m.z), 3, 0, 7); ctx.fill();
          } else caixa(ctx, m, "#e3e8ef", "#ff4d6d", 1.5);
        }

        // jogador: cone de visão + carro + seta da frente
        const c = sim.carro;
        const cx = px(c.x), cz = pz(c.z);
        ctx.fillStyle = "rgba(255,255,255,0.10)";
        ctx.beginPath(); ctx.moveTo(cx, cz); ctx.arc(cx, cz, 46, c.ang - 0.6, c.ang + 0.6); ctx.closePath(); ctx.fill();
        caixa(ctx, { x: c.x, z: c.z, ang: c.ang, comp: Fisica.CARRO.comp, larg: Fisica.CARRO.larg }, "#f2b705", "#ffffff", 1.5);
        const f = Fisica.CARRO.comp / 2 + 1.2;
        const sx = px(c.x + Math.cos(c.ang) * f), sz = pz(c.z + Math.sin(c.ang) * f);
        ctx.fillStyle = "#ffffff";
        ctx.save(); ctx.translate(sx, sz); ctx.rotate(c.ang);
        ctx.beginPath(); ctx.moveTo(5, 0); ctx.lineTo(-3, -4); ctx.lineTo(-3, 4); ctx.closePath(); ctx.fill();
        ctx.restore();

        // norte
        ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.font = "bold 11px Arial"; ctx.textAlign = "center";
        ctx.fillText("N ▲", W - 18, 14);
      },
    };
  }

  global.Minimapa = { criar };
})(window);
