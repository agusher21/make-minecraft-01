// Every sound is synthesised at run time with WebAudio: a thud for placing, a
// tick for mining, a rising chime for a sunstone, and a low creak that climbs
// with the island's lean. No audio file is loaded or fetched.

export function createSound() {
  let ctx = null;
  let master = null;
  let noise = null;
  let creakOsc = null;
  let creakGain = null;
  let creakFilter = null;
  let stepCount = 0;
  let enabled = true;

  function ensure() {
    if (typeof window === 'undefined') return null;
    if (!ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);

      const length = Math.floor(ctx.sampleRate * 0.5);
      noise = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noise.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < length; i += 1) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
      }
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, endFreq, duration, type, gain, delay = 0) {
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function hiss(duration, gain, cutoff, delay = 0) {
    const c = ensure();
    if (!c || !noise) return;
    const t0 = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = noise;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = cutoff;
    filter.Q.value = 0.9;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  return {
    unlock() {
      ensure();
    },
    get enabled() {
      return enabled;
    },
    setEnabled(value) {
      enabled = value;
      if (master) master.gain.value = value ? 0.5 : 0;
    },
    mine() {
      if (!enabled) return;
      hiss(0.09, 0.16, 2200);
      tone(180, 120, 0.09, 'triangle', 0.05);
    },
    place() {
      if (!enabled) return;
      tone(120, 58, 0.16, 'sine', 0.28);
      hiss(0.07, 0.08, 700);
    },
    jump() {
      if (!enabled) return;
      tone(300, 420, 0.09, 'sine', 0.05);
    },
    land() {
      if (!enabled) return;
      tone(90, 50, 0.12, 'sine', 0.14);
    },
    /** A soft scuff on each stride, so walking has a rhythm you can hear. */
    step() {
      if (!enabled) return;
      stepCount += 1;
      hiss(0.05, 0.045, 1050 + (stepCount % 3) * 90);
      tone(120, 90, 0.05, 'sine', 0.03);
    },
    chime() {
      if (!enabled) return;
      tone(880, 880, 0.22, 'sine', 0.16);
      tone(1320, 1320, 0.26, 'sine', 0.11, 0.06);
      tone(1760, 1760, 0.32, 'sine', 0.08, 0.13);
    },
    denied() {
      if (!enabled) return;
      tone(220, 150, 0.18, 'square', 0.05);
    },
    win() {
      if (!enabled) return;
      const notes = [523, 659, 784, 1047, 1319];
      notes.forEach((f, i) => tone(f, f, 0.5, 'sine', 0.12, i * 0.14));
      tone(261, 261, 1.4, 'triangle', 0.09, 0.1);
    },
    capsize() {
      if (!enabled) return;
      tone(160, 30, 2.2, 'sawtooth', 0.16);
      hiss(2.4, 0.12, 260);
    },
    /** A creak that follows the lean: called every frame with 0..1 severity. */
    setCreak(severity) {
      const c = ensure();
      if (!c) return;
      if (!creakOsc) {
        creakOsc = c.createOscillator();
        creakOsc.type = 'sawtooth';
        creakOsc.frequency.value = 54;
        creakFilter = c.createBiquadFilter();
        creakFilter.type = 'lowpass';
        creakFilter.frequency.value = 180;
        creakGain = c.createGain();
        creakGain.gain.value = 0;
        creakOsc.connect(creakFilter);
        creakFilter.connect(creakGain);
        creakGain.connect(master);
        creakOsc.start();
      }
      const amount = enabled ? Math.max(0, Math.min(1, severity)) : 0;
      const now = c.currentTime;
      creakGain.gain.setTargetAtTime(amount * 0.09, now, 0.08);
      creakOsc.frequency.setTargetAtTime(48 + amount * 46, now, 0.1);
      creakFilter.frequency.setTargetAtTime(160 + amount * 520, now, 0.1);
    },
  };
}
