// =====================================================================
//  ROTA — encontra o caminho até a vaga (algoritmo A*) para o minimapa.
//  O mapa vira uma grade de quadradinhos; quadradinhos perto demais de
//  um obstáculo (onde o carro não cabe) ficam bloqueados.
// =====================================================================
(function (global) {
  "use strict";

  function criarGrade(fase, obstaculos, celula, margem) {
    celula = celula || 0.25;
    margem = margem === undefined ? 0.95 : margem;   // meia largura do carro + folga
    const L = fase.limites;
    const cols = Math.ceil((L.x1 - L.x0) / celula), lins = Math.ceil((L.z1 - L.z0) / celula);
    const bloq = new Uint8Array(cols * lins);
    for (const o of obstaculos) {
      const r = o.raio + margem;
      const c0 = Math.max(0, Math.floor((o.x - r - L.x0) / celula)), c1 = Math.min(cols - 1, Math.floor((o.x + r - L.x0) / celula));
      const l0 = Math.max(0, Math.floor((o.z - r - L.z0) / celula)), l1 = Math.min(lins - 1, Math.floor((o.z + r - L.z0) / celula));
      for (let l = l0; l <= l1; l++) {
        for (let c = c0; c <= c1; c++) {
          const i = l * cols + c;
          if (bloq[i]) continue;
          const x = L.x0 + (c + 0.5) * celula, z = L.z0 + (l + 0.5) * celula;
          if (Fisica.distPontoCaixa(x, z, o) < margem) bloq[i] = 1;
        }
      }
    }
    return { cols, lins, celula, bloq, x0: L.x0, z0: L.z0 };
  }

  function celulaDe(g, x, z) {
    const c = Math.min(g.cols - 1, Math.max(0, Math.floor((x - g.x0) / g.celula)));
    const l = Math.min(g.lins - 1, Math.max(0, Math.floor((z - g.z0) / g.celula)));
    return l * g.cols + c;
  }
  function centro(g, i) {
    return { x: g.x0 + ((i % g.cols) + 0.5) * g.celula, z: g.z0 + (Math.floor(i / g.cols) + 0.5) * g.celula };
  }

  // Se o ponto estiver bloqueado, procura o quadradinho livre mais próximo
  function livreMaisProximo(g, i, raio) {
    if (!g.bloq[i]) return i;
    const c0 = i % g.cols, l0 = Math.floor(i / g.cols);
    for (let r = 1; r <= raio; r++) {
      let melhor = -1, melhorD = Infinity;
      for (let dl = -r; dl <= r; dl++) {
        for (let dc = -r; dc <= r; dc++) {
          if (Math.max(Math.abs(dl), Math.abs(dc)) !== r) continue;
          const c = c0 + dc, l = l0 + dl;
          if (c < 0 || l < 0 || c >= g.cols || l >= g.lins) continue;
          const j = l * g.cols + c;
          if (!g.bloq[j] && dc * dc + dl * dl < melhorD) { melhorD = dc * dc + dl * dl; melhor = j; }
        }
      }
      if (melhor >= 0) return melhor;
    }
    return -1;
  }

  // Fila de prioridade simples (heap binário)
  function Heap() { this.a = []; }
  Heap.prototype.push = function (no, p) {
    const a = this.a; a.push([p, no]);
    let i = a.length - 1;
    while (i > 0) { const pai = (i - 1) >> 1; if (a[pai][0] <= a[i][0]) break; [a[pai], a[i]] = [a[i], a[pai]]; i = pai; }
  };
  Heap.prototype.pop = function () {
    const a = this.a, topo = a[0], ult = a.pop();
    if (a.length) {
      a[0] = ult;
      let i = 0;
      for (;;) {
        const e = 2 * i + 1, d = e + 1;
        let m = i;
        if (e < a.length && a[e][0] < a[m][0]) m = e;
        if (d < a.length && a[d][0] < a[m][0]) m = d;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return topo[1];
  };

  function visivel(g, a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), passos = Math.ceil(d / (g.celula * 0.5));
    for (let k = 1; k < passos; k++) {
      const t = k / passos;
      if (g.bloq[celulaDe(g, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)]) return false;
    }
    return true;
  }

  // A*: devolve uma lista de pontos {x, z} ou null se não houver caminho
  function buscar(g, de, para) {
    const ini = livreMaisProximo(g, celulaDe(g, de.x, de.z), 16);
    const fim = livreMaisProximo(g, celulaDe(g, para.x, para.z), 16);
    if (ini < 0 || fim < 0) return null;
    const n = g.cols * g.lins;
    const custo = new Float32Array(n).fill(Infinity);
    const veio = new Int32Array(n).fill(-1);
    const fechado = new Uint8Array(n);
    const fc = fim % g.cols, fl = Math.floor(fim / g.cols);
    const h = (i) => { const dc = Math.abs((i % g.cols) - fc), dl = Math.abs(Math.floor(i / g.cols) - fl); return (dc + dl + (Math.SQRT2 - 2) * Math.min(dc, dl)); };
    const heap = new Heap();
    custo[ini] = 0; heap.push(ini, h(ini));
    const viz = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
    let achou = false;
    while (heap.a.length) {
      const i = heap.pop();
      if (fechado[i]) continue;
      if (i === fim) { achou = true; break; }
      fechado[i] = 1;
      const c = i % g.cols, l = Math.floor(i / g.cols);
      for (const [dc, dl, k] of viz) {
        const nc = c + dc, nl = l + dl;
        if (nc < 0 || nl < 0 || nc >= g.cols || nl >= g.lins) continue;
        const j = nl * g.cols + nc;
        if (g.bloq[j] || fechado[j]) continue;
        if (dc && dl && (g.bloq[l * g.cols + nc] || g.bloq[nl * g.cols + c])) continue; // não corta quina
        const novo = custo[i] + k;
        if (novo < custo[j]) { custo[j] = novo; veio[j] = i; heap.push(j, novo + h(j)); }
      }
    }
    if (!achou) return null;
    const bruto = [];
    for (let i = fim; i !== -1; i = veio[i]) bruto.push(centro(g, i));
    bruto.reverse();
    // suaviza: pula pontos que dá para ver em linha reta
    const suave = [bruto[0]];
    let k = 0;
    while (k < bruto.length - 1) {
      let j = bruto.length - 1;
      while (j > k + 1 && !visivel(g, bruto[k], bruto[j])) j--;
      suave.push(bruto[j]);
      k = j;
    }
    return suave;
  }

  // Rota completa: carro → entrada da vaga → centro da vaga
  function rotaAteVaga(g, carro, alvo) {
    const distVaga = Math.hypot(carro.x - alvo.x, carro.z - alvo.z);
    if (distVaga < 7) return [{ x: carro.x, z: carro.z }, { x: alvo.x, z: alvo.z }];
    const caminho = buscar(g, carro, alvo.entrada);
    if (!caminho) return null;
    caminho[0] = { x: carro.x, z: carro.z };
    caminho.push({ x: alvo.x, z: alvo.z });
    return caminho;
  }

  function comprimento(pontos) {
    let d = 0;
    for (let i = 1; i < pontos.length; i++) d += Math.hypot(pontos[i].x - pontos[i - 1].x, pontos[i].z - pontos[i - 1].z);
    return d;
  }

  global.Rota = { criarGrade, buscar, rotaAteVaga, comprimento, celulaDe };
})(typeof window !== "undefined" ? window : globalThis);
