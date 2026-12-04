// =====================================================================
//  ESTACIONA AÍ! — lógica do jogo
// =====================================================================

// ---------- 1. Pegando os elementos da página ----------
const canvas = document.getElementById("tela");
const ctx = canvas.getContext("2d");          // "pincel" para desenhar no canvas
const elFase = document.getElementById("fase");
const elTempo = document.getElementById("tempo");
const elDica = document.getElementById("dica");
const aviso = document.getElementById("aviso");
const avisoTitulo = document.getElementById("avisoTitulo");
const avisoTexto = document.getElementById("avisoTexto");
const botao1 = document.getElementById("botao1");
const botao2 = document.getElementById("botao2");

// ---------- 2. Configurações ----------
const CARRO = { comprimento: 70, largura: 36 };

const FISICA = {
  aceleracao: 260,   // quanto a velocidade aumenta por segundo
  freio: 520,        // freio é mais forte que acelerar
  atrito: 220,       // o carro vai parando sozinho se soltar as teclas
  maxFrente: 200,    // velocidade máxima pra frente (pixels por segundo)
  maxRe: 110,        // velocidade máxima de ré
  entreEixos: 45,    // distância entre as rodas da frente e de trás
  giroMax: 0.6,      // quanto as rodas da frente viram (em radianos)
};

const TEMPO_PARA_ESTACIONAR = 0.7; // segundos parado na vaga para vencer

const CORES = ["#e74c3c", "#3498db", "#9b59b6", "#1abc9c", "#e67e22", "#ecf0f1", "#34495e", "#2ecc71"];

// Paredes em volta do estacionamento: retângulos {x, y, w (largura), h (altura)}
const BORDAS = [
  { x: 0,   y: 0,   w: 900, h: 20 },
  { x: 0,   y: 580, w: 900, h: 20 },
  { x: 0,   y: 0,   w: 20,  h: 600 },
  { x: 880, y: 0,   w: 20,  h: 600 },
];

// ---------- 3. Montando as fases ----------

// Cria uma fileira de vagas lado a lado
function fileira(quantidade, xInicial, y, largura, altura) {
  const vagas = [];
  for (let i = 0; i < quantidade; i++) {
    vagas.push({ x: xInicial + i * largura, y: y, w: largura, h: altura });
  }
  return vagas;
}

// Cria um carro estacionado no meio de uma vaga
function carroNaVaga(vaga, numero) {
  const deitado = vaga.w > vaga.h;   // vaga mais larga que alta = carro "deitado"
  const w = deitado ? 72 : 38;
  const h = deitado ? 38 : 72;
  return {
    x: vaga.x + (vaga.w - w) / 2,
    y: vaga.y + (vaga.h - h) / 2,
    w: w,
    h: h,
    cor: CORES[numero % CORES.length],
    virado: numero % 2 === 0,        // alguns estacionados de frente, outros de ré
  };
}

// Junta tudo numa fase: vagas, carros parados, paredes, vaga-alvo, posição inicial
function criarFase(fileiras, obstaculosExtras, inicio, toleranciaGraus, dica) {
  const fase = {
    vagas: [],
    estacionados: [],
    paredes: BORDAS.concat(obstaculosExtras),
    alvo: null,
    inicio: inicio,
    tolerancia: toleranciaGraus * Math.PI / 180,  // converte graus para radianos
    dica: dica,
  };
  let contador = 0;
  for (const f of fileiras) {
    const livres = f.livres || [];
    f.vagas.forEach((vaga, i) => {
      fase.vagas.push(vaga);
      if (i === f.alvo) fase.alvo = vaga;
      else if (!livres.includes(i)) fase.estacionados.push(carroNaVaga(vaga, contador++));
    });
  }
  return fase;
}

const FASES = [
  // Fase 1: vagas largas, alguns espaços livres, tolerância de 15°
  criarFase(
    [{ vagas: fileira(8, 130, 20, 80, 120), alvo: 4, livres: [1, 6] }],
    [],
    { x: 200, y: 470, angulo: -Math.PI / 2 },
    15,
    "Fase 1: entre de frente na vaga amarela."
  ),
  // Fase 2: vagas apertadas, estacionamento lotado dos dois lados, 10°
  criarFase(
    [
      { vagas: fileira(10, 100, 20, 65, 115), alvo: 6 },
      { vagas: fileira(10, 100, 465, 65, 115), livres: [2, 7] },
    ],
    [],
    { x: 70, y: 290, angulo: 0 },
    10,
    "Fase 2: vagas apertadas! Faça a curva com calma."
  ),
  // Fase 3: baliza (vaga paralela à parede) com pilares no caminho, 8°
  criarFase(
    [
      { vagas: fileira(7, 40, 20, 120, 60), alvo: 3 },
      { vagas: fileira(11, 60, 470, 70, 110), livres: [4] },
    ],
    [
      { x: 230, y: 290, w: 40, h: 40 },
      { x: 430, y: 290, w: 40, h: 40 },
      { x: 630, y: 290, w: 40, h: 40 },
    ],
    { x: 90, y: 200, angulo: 0 },
    8,
    "Fase 3: baliza! Passe um pouco da vaga e entre de ré."
  ),
];

// ---------- 4. Estado do jogo (o que muda enquanto joga) ----------
let faseAtual = 0;
let carro = null;          // { x, y, angulo, velocidade }
let estado = "jogando";    // "jogando" | "bateu" | "venceu" | "fim"
let tempoFase = 0;
let tempoTotal = 0;
let cronometroLigado = false;
let tempoParado = 0;       // quanto tempo o carro já está parado certinho na vaga
let encaixado = false;     // carro dentro da vaga e alinhado?

const teclas = {};         // quais teclas estão apertadas agora

// ---------- 5. Teclado ----------
document.addEventListener("keydown", (e) => {
  if (e.key.startsWith("Arrow")) e.preventDefault(); // impede a página de rolar
  teclas[e.key] = true;

  if ((e.key === "r" || e.key === "R") && estado === "jogando") iniciarFase(faseAtual);
  if (e.key === "Enter" && !aviso.classList.contains("escondido") && botao1.onclick) {
    e.preventDefault(); // evita que o Enter "clique" no botão duas vezes
    botao1.onclick();
  }
});
document.addEventListener("keyup", (e) => { teclas[e.key] = false; });

// ---------- 6. Começar / terminar fases ----------
function iniciarFase(numero) {
  faseAtual = numero;
  const fase = FASES[numero];
  carro = { x: fase.inicio.x, y: fase.inicio.y, angulo: fase.inicio.angulo, velocidade: 0 };
  tempoFase = 0;
  cronometroLigado = false;  // o cronômetro só começa quando você mexer o carro
  tempoParado = 0;
  encaixado = false;
  estado = "jogando";
  elFase.textContent = numero + 1;
  elDica.textContent = fase.dica;
  esconderAviso();
}

function bater() {
  estado = "bateu";
  carro.velocidade = 0;
  mostrarAviso("💥 Bateu!", "A fase vai recomeçar...", null, null);
  setTimeout(() => iniciarFase(faseAtual), 1500);
}

function vencerFase() {
  tempoTotal += tempoFase;
  const ultima = faseAtual === FASES.length - 1;

  if (ultima) {
    estado = "fim";
    mostrarAviso(
      "🏆 Você venceu!",
      "Tempo total: " + formatarTempo(tempoTotal),
      { texto: "Jogar de novo", acao: () => { tempoTotal = 0; iniciarFase(0); } },
      { texto: "Início", acao: () => { window.location.href = "index.html"; } }
    );
  } else {
    estado = "venceu";
    mostrarAviso(
      "✅ Estacionou!",
      "Fase " + (faseAtual + 1) + " concluída em " + formatarTempo(tempoFase),
      { texto: "Próxima fase →", acao: () => iniciarFase(faseAtual + 1) },
      null
    );
  }
}

// ---------- 7. Aviso por cima do jogo ----------
function configurarBotao(botao, opcao) {
  if (opcao) {
    botao.textContent = opcao.texto;
    botao.onclick = opcao.acao;
    botao.classList.remove("escondido");
  } else {
    botao.onclick = null;
    botao.classList.add("escondido");
  }
}

function mostrarAviso(titulo, texto, opcao1, opcao2) {
  avisoTitulo.textContent = titulo;
  avisoTexto.textContent = texto;
  configurarBotao(botao1, opcao1);
  configurarBotao(botao2, opcao2);
  aviso.classList.remove("escondido");
}

function esconderAviso() {
  aviso.classList.add("escondido");
}

// ---------- 8. Geometria: cantos e colisões ----------

// Os 4 cantos do carro do jogador, considerando que ele pode estar girado
function cantosDoCarro(c) {
  const cos = Math.cos(c.angulo);
  const sin = Math.sin(c.angulo);
  const meioC = CARRO.comprimento / 2;
  const meioL = CARRO.largura / 2;
  return [[-meioC, -meioL], [meioC, -meioL], [meioC, meioL], [-meioC, meioL]].map(([a, b]) => ({
    x: c.x + a * cos - b * sin,
    y: c.y + a * sin + b * cos,
  }));
}

// Os 4 cantos de um retângulo reto (parede ou carro estacionado)
function cantosDoRetangulo(r) {
  return [
    { x: r.x,       y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x,       y: r.y + r.h },
  ];
}

// Teste dos Eixos Separadores (SAT): duas formas NÃO se tocam se existir
// alguma direção em que as "sombras" delas não se sobrepõem.
function colidem(formaA, formaB) {
  for (const forma of [formaA, formaB]) {
    for (let i = 0; i < forma.length; i++) {
      const p1 = forma[i];
      const p2 = forma[(i + 1) % forma.length];
      const eixo = { x: -(p2.y - p1.y), y: p2.x - p1.x };

      const sombraA = projetar(formaA, eixo);
      const sombraB = projetar(formaB, eixo);
      if (sombraA.max < sombraB.min || sombraB.max < sombraA.min) return false;
    }
  }
  return true;
}

function projetar(forma, eixo) {
  let min = Infinity, max = -Infinity;
  for (const p of forma) {
    const valor = p.x * eixo.x + p.y * eixo.y;
    min = Math.min(min, valor);
    max = Math.max(max, valor);
  }
  return { min, max };
}

function pontoDentro(p, r) {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

// Quanto o carro está "torto" em relação à vaga (0 = perfeitamente alinhado).
// Aceita o carro de frente ou de ré, por isso usamos meia-volta (PI).
function desalinhamento(angulo, vagaDeitada) {
  const base = vagaDeitada ? 0 : Math.PI / 2;
  const d = (((angulo - base) % Math.PI) + Math.PI) % Math.PI;
  return Math.min(d, Math.PI - d);
}

// ---------- 9. Atualizar o jogo (roda ~60 vezes por segundo) ----------
function atualizar(dt) {
  if (estado !== "jogando") return;

  const frente = teclas["ArrowUp"];
  const re = teclas["ArrowDown"];
  const direita = teclas["ArrowRight"];
  const esquerda = teclas["ArrowLeft"];

  if (frente || re || direita || esquerda) cronometroLigado = true;
  if (cronometroLigado) tempoFase += dt;

  // --- Velocidade ---
  let v = carro.velocidade;
  if (frente) {
    v += (v < 0 ? FISICA.freio : FISICA.aceleracao) * dt;
  } else if (re) {
    v -= (v > 0 ? FISICA.freio : FISICA.aceleracao) * dt;
  } else {
    const perda = FISICA.atrito * dt;
    v = Math.abs(v) <= perda ? 0 : v - Math.sign(v) * perda;
  }
  v = Math.max(-FISICA.maxRe, Math.min(FISICA.maxFrente, v));
  carro.velocidade = v;

  // --- Direção (modelo de bicicleta: só gira se o carro estiver andando) ---
  const volante = (direita ? 1 : 0) - (esquerda ? 1 : 0);
  carro.angulo += (v / FISICA.entreEixos) * Math.tan(FISICA.giroMax * volante) * dt;

  // --- Movimento ---
  carro.x += Math.cos(carro.angulo) * v * dt;
  carro.y += Math.sin(carro.angulo) * v * dt;

  // --- Bateu em alguma coisa? ---
  const fase = FASES[faseAtual];
  const formaCarro = cantosDoCarro(carro);
  const obstaculos = fase.paredes.concat(fase.estacionados);
  for (const obs of obstaculos) {
    if (colidem(formaCarro, cantosDoRetangulo(obs))) {
      bater();
      return;
    }
  }

  // --- Estacionou certinho? ---
  const alvo = fase.alvo;
  const dentro = formaCarro.every((p) => pontoDentro(p, alvo));
  const alinhado = desalinhamento(carro.angulo, alvo.w > alvo.h) <= fase.tolerancia;
  encaixado = dentro && alinhado;

  if (encaixado && Math.abs(v) < 5) {
    tempoParado += dt;
    if (tempoParado >= TEMPO_PARA_ESTACIONAR) vencerFase();
  } else {
    tempoParado = 0;
  }
}

// ---------- 10. Desenhar tudo ----------
function retanguloArredondado(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Desenha um carro visto de cima. (x, y) é o centro; angulo é para onde a frente aponta.
function desenharCarro(x, y, angulo, cor, ehJogador, deRe) {
  const C = CARRO.comprimento, L = CARRO.largura;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angulo);

  // sombra
  ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
  retanguloArredondado(-C / 2 + 3, -L / 2 + 4, C, L, 8);
  ctx.fill();

  // carroceria
  ctx.fillStyle = cor;
  retanguloArredondado(-C / 2, -L / 2, C, L, 8);
  ctx.fill();
  if (ehJogador) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // teto (um pouco mais claro)
  ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
  ctx.fillRect(-C / 2 + 18, -L / 2 + 5, 26, L - 10);

  // vidros: para-brisa na frente (+x) e vidro traseiro atrás (-x)
  ctx.fillStyle = "rgba(20, 30, 45, 0.85)";
  retanguloArredondado(C / 2 - 26, -L / 2 + 4, 11, L - 8, 3);
  ctx.fill();
  retanguloArredondado(-C / 2 + 7, -L / 2 + 5, 9, L - 10, 3);
  ctx.fill();

  // faróis (frente)
  ctx.fillStyle = "#fff7c2";
  ctx.fillRect(C / 2 - 4, -L / 2 + 3, 4, 7);
  ctx.fillRect(C / 2 - 4, L / 2 - 10, 4, 7);

  // lanternas (trás): brancas quando está dando ré
  ctx.fillStyle = deRe ? "#ffffff" : "#c0392b";
  ctx.fillRect(-C / 2, -L / 2 + 3, 3, 7);
  ctx.fillRect(-C / 2, L / 2 - 10, 3, 7);

  ctx.restore();
}

function desenhar() {
  const fase = FASES[faseAtual];

  // asfalto
  ctx.fillStyle = "#3a3f47";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // linhas das vagas
  ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
  ctx.lineWidth = 3;
  for (const v of fase.vagas) ctx.strokeRect(v.x, v.y, v.w, v.h);

  // vaga-alvo: amarela, ou verde quando o carro está encaixado
  const a = fase.alvo;
  const corAlvo = encaixado ? "46, 204, 113" : "241, 196, 15";
  ctx.fillStyle = "rgba(" + corAlvo + ", 0.22)";
  ctx.fillRect(a.x, a.y, a.w, a.h);
  ctx.setLineDash([10, 6]);
  ctx.strokeStyle = "rgb(" + corAlvo + ")";
  ctx.lineWidth = 4;
  ctx.strokeRect(a.x + 2, a.y + 2, a.w - 4, a.h - 4);
  ctx.setLineDash([]);
  ctx.fillStyle = "rgba(" + corAlvo + ", 0.8)";
  ctx.font = "bold 30px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("P", a.x + a.w / 2, a.y + a.h / 2);

  // barrinha de progresso enquanto o carro fica parado na vaga
  if (tempoParado > 0) {
    const progresso = Math.min(1, tempoParado / TEMPO_PARA_ESTACIONAR);
    ctx.fillStyle = "#2ecc71";
    ctx.fillRect(a.x, a.y + a.h + 6, a.w * progresso, 6);
  }

  // paredes e pilares
  for (const p of fase.paredes) {
    ctx.fillStyle = "#59616d";
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.strokeStyle = "#2b3038";
    ctx.lineWidth = 2;
    ctx.strokeRect(p.x, p.y, p.w, p.h);
  }

  // carros estacionados
  for (const e of fase.estacionados) {
    const deitado = e.w > e.h;
    const angulo = deitado ? (e.virado ? Math.PI : 0) : (e.virado ? Math.PI / 2 : -Math.PI / 2);
    desenharCarro(e.x + e.w / 2, e.y + e.h / 2, angulo, e.cor, false, false);
  }

  // carro do jogador
  desenharCarro(carro.x, carro.y, carro.angulo, "#f1c40f", true, carro.velocidade < 0);
}

// ---------- 11. Cronômetro ----------
function formatarTempo(segundos) {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  return min + ":" + seg.toFixed(1).padStart(4, "0");
}

// ---------- 12. O "loop" do jogo ----------
let ultimoInstante = performance.now();

function loop(agora) {
  const dt = Math.min((agora - ultimoInstante) / 1000, 0.05); // segundos desde o último quadro
  ultimoInstante = agora;

  atualizar(dt);
  desenhar();
  elTempo.textContent = formatarTempo(tempoFase);

  requestAnimationFrame(loop); // pede para rodar de novo no próximo quadro
}

iniciarFase(0);
requestAnimationFrame(loop);
