// =====================================================================
//  ÁUDIO — sons gerados na hora (sem arquivos): motor, sensor de
//  estacionamento, batida, troca de marcha, vitória e derrota.
// =====================================================================
(function (global) {
  "use strict";
  let ctx = null, geral = null, motorA = null, motorB = null, filtro = null, ganhoMotor = null;
  let mudo = false, proximoBip = 0;

  function iniciar() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    geral = ctx.createGain(); geral.gain.value = mudo ? 0 : 0.6; geral.connect(ctx.destination);
    filtro = ctx.createBiquadFilter(); filtro.type = "lowpass"; filtro.frequency.value = 400;
    ganhoMotor = ctx.createGain(); ganhoMotor.gain.value = 0;
    motorA = ctx.createOscillator(); motorA.type = "sawtooth"; motorA.frequency.value = 40;
    motorB = ctx.createOscillator(); motorB.type = "square"; motorB.frequency.value = 20;
    const gB = ctx.createGain(); gB.gain.value = 0.4;
    motorA.connect(filtro); motorB.connect(gB); gB.connect(filtro);
    filtro.connect(ganhoMotor); ganhoMotor.connect(geral);
    motorA.start(); motorB.start();
  }

  function motor(c, ativo) {
    if (!ctx) return;
    const agora = ctx.currentTime;
    if (!ativo || c.motorLigado === false) { ganhoMotor.gain.setTargetAtTime(0, agora, 0.1); return; }
    // segue o conta-giros do câmbio manual (850 rpm ≈ giro 0,8)
    const giro = c.rpm !== undefined ? 0.8 + (c.rpm - 850) / 1500
      : 0.8 + Math.abs(c.v) / 3.5 + (c.acelerando ? 0.8 : 0);
    motorA.frequency.setTargetAtTime(26 * giro, agora, 0.08);
    motorB.frequency.setTargetAtTime(13 * giro, agora, 0.08);
    filtro.frequency.setTargetAtTime(280 + giro * 260, agora, 0.08);
    ganhoMotor.gain.setTargetAtTime(0.05 + (c.acelerando ? 0.04 : 0), agora, 0.1);
  }

  function tom(freq, dur, vol, tipo, atraso) {
    if (!ctx) return;
    const t0 = ctx.currentTime + (atraso || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = tipo || "sine"; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(geral);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  // Bip do sensor: quanto mais perto, mais rápido; colado = contínuo
  function sensor(dist, ativo, dt) {
    if (!ctx || !ativo || dist >= 1.5) { proximoBip = 0; return; }
    proximoBip -= dt;
    if (proximoBip <= 0) {
      const colado = dist < 0.3;
      tom(1250, colado ? 0.14 : 0.07, 0.12, "sine");
      proximoBip = colado ? 0.12 : 0.1 + dist * 0.4;
    }
  }

  function batida(forca) {
    if (!ctx) return;
    const dur = 0.35, buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; f.type = "lowpass"; f.frequency.value = 900; g.gain.value = Math.min(1, 0.3 + forca * 0.25);
    src.connect(f); f.connect(g); g.connect(geral); src.start();
    tom(70, 0.25, Math.min(0.8, 0.3 + forca * 0.2), "sine");
  }

  const clique = () => tom(1800, 0.04, 0.08, "square");
  const erro = () => { tom(220, 0.12, 0.12, "square"); tom(180, 0.15, 0.12, "square", 0.12); };
  const sucesso = () => [523, 659, 784, 1046].forEach((f, i) => tom(f, 0.3, 0.18, "triangle", i * 0.12));
  const falha = () => [392, 311, 233].forEach((f, i) => tom(f, 0.35, 0.18, "sawtooth", i * 0.18));

  function alternarMudo() {
    mudo = !mudo;
    if (geral) geral.gain.value = mudo ? 0 : 0.6;
    return mudo;
  }

  global.Audio3D = { iniciar, motor, sensor, batida, clique, erro, sucesso, falha, alternarMudo };
})(window);
