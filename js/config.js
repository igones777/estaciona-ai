// =====================================================================
//  CONFIG — teclas de cada comando e opções do mouse, salvas no
//  navegador (continuam valendo quando fechar e abrir o jogo).
// =====================================================================
(function (global) {
  "use strict";
  const CHAVE = "estacionaAi3d.config";

  const ACOES = [
    { id: "acelerar",   nome: "Acelerar",                          padrao: "ArrowUp" },
    { id: "frear",      nome: "Frear",                             padrao: "ArrowDown" },
    { id: "esquerda",   nome: "Virar à esquerda",                  padrao: "ArrowLeft" },
    { id: "direita",    nome: "Virar à direita",                   padrao: "ArrowRight" },
    { id: "embreagem",  nome: "Embreagem (segurar)",               padrao: "KeyQ" },
    { id: "subir",      nome: "Subir marcha (com embreagem)",      padrao: "KeyE" },
    { id: "reduzir",    nome: "Reduzir marcha (com embreagem)",    padrao: "KeyW" },
    { id: "re",         nome: "Marcha à ré (com embreagem)",       padrao: "KeyR" },
    { id: "estacionar", nome: "Estacionamento (P)",                padrao: "KeyP" },
    { id: "freioMao",   nome: "Freio de mão",                      padrao: "Space" },
    { id: "camera",     nome: "Trocar câmera",                     padrao: "KeyC" },
    { id: "reiniciar",  nome: "Reiniciar fase / voltar ao início", padrao: "Backspace" },
    { id: "pausar",     nome: "Pausar",                            padrao: "Escape" },
    { id: "som",        nome: "Ligar/desligar som",                padrao: "KeyM" },
    { id: "missao",     nome: "Nova missão (mundo aberto)",        padrao: "KeyN" },
  ];
  const MOUSE_PADRAO = { sensibilidade: 1.0, inverterY: false, recentrar: true };

  function padrao() {
    const teclas = {};
    ACOES.forEach((a) => (teclas[a.id] = a.padrao));
    return { teclas, mouse: Object.assign({}, MOUSE_PADRAO) };
  }

  function carregar() {
    const cfg = padrao();
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE));
      if (salvo && salvo.teclas) Object.assign(cfg.teclas, salvo.teclas);
      if (salvo && salvo.mouse) Object.assign(cfg.mouse, salvo.mouse);
    } catch (e) { /* sem armazenamento: usa o padrão */ }
    return cfg;
  }

  function salvar(cfg) {
    try { localStorage.setItem(CHAVE, JSON.stringify(cfg)); } catch (e) { /* ignora */ }
  }

  // Troca a tecla de um comando. Se outra ação já usava essa tecla,
  // as duas trocam de lugar (assim nenhuma tecla fica com dois comandos).
  function definirTecla(cfg, acao, codigo) {
    const antiga = cfg.teclas[acao];
    let trocou = null;
    for (const a of ACOES) {
      if (a.id !== acao && cfg.teclas[a.id] === codigo) { cfg.teclas[a.id] = antiga; trocou = a.id; }
    }
    cfg.teclas[acao] = codigo;
    salvar(cfg);
    return trocou;
  }

  function restaurar(cfg) {
    const p = padrao();
    cfg.teclas = p.teclas;
    cfg.mouse = p.mouse;
    salvar(cfg);
    return cfg;
  }

  function acaoDaTecla(cfg, codigo) {
    for (const a of ACOES) if (cfg.teclas[a.id] === codigo) return a.id;
    return null;
  }

  const NOMES = {
    ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Space: "Espaço", Backspace: "Backspace",
    Escape: "Esc", Enter: "Enter", Tab: "Tab", ShiftLeft: "Shift esq.", ShiftRight: "Shift dir.",
    ControlLeft: "Ctrl esq.", ControlRight: "Ctrl dir.", AltLeft: "Alt", AltRight: "AltGr", CapsLock: "Caps Lock",
  };
  function nomeTecla(codigo) {
    if (!codigo) return "—";
    if (NOMES[codigo]) return NOMES[codigo];
    if (/^Key[A-Z]$/.test(codigo)) return codigo.slice(3);
    if (/^Digit\d$/.test(codigo)) return codigo.slice(5);
    if (/^Numpad/.test(codigo)) return "Num " + codigo.slice(6);
    return codigo;
  }

  // Troca {acao} nos textos pelo nome da tecla configurada, ex.: "{embreagem}" → "Q"
  function textoComTeclas(cfg, texto) {
    return texto.replace(/\{(\w+)\}/g, (m, id) => (cfg.teclas[id] ? nomeTecla(cfg.teclas[id]) : m));
  }

  global.Config = { ACOES, MOUSE_PADRAO, padrao, carregar, salvar, definirTecla, restaurar, acaoDaTecla, nomeTecla, textoComTeclas };
})(typeof window !== "undefined" ? window : globalThis);
