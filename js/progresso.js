// =====================================================================
//  PROGRESSO — guarda estrelas, recordes e fases liberadas no navegador
//  (localStorage), para continuar de onde parou.
// =====================================================================
(function (global) {
  "use strict";
  const CHAVE = "estacionaAi3d.progresso";

  function carregar() {
    try {
      const d = JSON.parse(localStorage.getItem(CHAVE));
      if (d && d.estrelas) return d;
    } catch (e) { /* sem acesso ao armazenamento: começa do zero */ }
    return { estrelas: {}, recordes: {}, liberada: 1 };
  }

  function salvar(d) {
    try { localStorage.setItem(CHAVE, JSON.stringify(d)); } catch (e) { /* ignora */ }
  }

  // Registra o resultado de uma fase concluída e libera a próxima
  function registrar(id, estrelas, pontos) {
    const d = carregar();
    const novoRecorde = !d.recordes[id] || pontos > d.recordes[id];
    d.estrelas[id] = Math.max(d.estrelas[id] || 0, estrelas);
    d.recordes[id] = Math.max(d.recordes[id] || 0, pontos);
    d.liberada = Math.max(d.liberada, id + 1);
    salvar(d);
    return { dados: d, novoRecorde };
  }

  function estaLiberada(id) { return id <= carregar().liberada; }

  function totalEstrelas() {
    const d = carregar();
    return Object.values(d.estrelas).reduce((s, e) => s + e, 0);
  }

  function zerar() { try { localStorage.removeItem(CHAVE); } catch (e) { /* ignora */ } }

  global.Progresso = { carregar, registrar, estaLiberada, totalEstrelas, zerar };
})(typeof window !== "undefined" ? window : globalThis);
