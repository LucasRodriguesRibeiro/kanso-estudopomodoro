/**
 * Kanso SoundEngine — Web Audio API procedural ambient soundscapes & alarms.
 * Zero external audio files required; works 100% offline.
 */
(function (global) {
  'use strict';

  const SOUND_CATALOG = [
    {
      id: 'rain',
      name: 'Chuva Suave',
      desc: 'Pingos contínuos na janela',
      icon: '🌧️',
      defaultVolume: 0.55,
    },
    {
      id: 'fire',
      name: 'Lareira',
      desc: 'Calor suave e estalos de madeira',
      icon: '🔥',
      defaultVolume: 0.45,
    },
    {
      id: 'brown',
      name: 'Ruído Marrom',
      desc: 'Frequência grave p/ foco profundo',
      icon: '🌊',
      defaultVolume: 0.4,
    },
    {
      id: 'wind',
      name: 'Vento na Floresta',
      desc: 'Brisa orgânica entre árvores',
      icon: '🍃',
      defaultVolume: 0.4,
    },
    {
      id: 'ocean',
      name: 'Ondas do Mar',
      desc: 'Ritmo calmo de vai-e-vem',
      icon: '🐚',
      defaultVolume: 0.48,
    },
    {
      id: 'binaural',
      name: 'Ondas Alpha',
      desc: 'Binaural 10 Hz (use fones)',
      icon: '🎧',
      defaultVolume: 0.28,
    },
  ];

  const SOUND_PRESETS = {
    'rainy-night': { rain: 0.6, brown: 0.25 },
    'cozy-cabin': { fire: 0.58, rain: 0.35 },
    'deep-focus': { brown: 0.5, binaural: 0.28 },
    'ocean-breeze': { ocean: 0.58, wind: 0.22 },
    'forest-zen': { wind: 0.45, rain: 0.22, binaural: 0.2 },
  };

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.ambientBus = null;
      this.alarmBus = null;
      this.analyser = null;

      this.masterVolume = 0.75;
      this.alarmVolume = 0.8;
      this.muted = false;
      this.ambientSuspendedByTimer = false;

      // Map<soundId, { active, volume, nodes, timers }>
      this.channels = new Map();
      SOUND_CATALOG.forEach((item) => {
        this.channels.set(item.id, {
          active: false,
          volume: item.defaultVolume,
          instance: null,
        });
      });

      this._buffers = {};
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.ambientBus = this.ctx.createGain();
        this.alarmBus = this.ctx.createGain();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 64;
        this.analyser.smoothingTimeConstant = 0.82;

        this.ambientBus.connect(this.analyser);
        this.analyser.connect(this.masterGain);
        this.alarmBus.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this._applyMasterGain();
        this._applyAmbientBusGain();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _applyMasterGain() {
      if (!this.ctx || !this.masterGain) return;
      const target = this.muted ? 0 : this.masterVolume;
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, 0.04);
    }

    _applyAmbientBusGain() {
      if (!this.ctx || !this.ambientBus) return;
      const target = this.ambientSuspendedByTimer ? 0 : 1;
      const now = this.ctx.currentTime;
      this.ambientBus.gain.cancelScheduledValues(now);
      this.ambientBus.gain.setTargetAtTime(target, now, 0.25);
    }

    setMasterVolume(vol01) {
      this.masterVolume = Math.max(0, Math.min(1, vol01));
      this._applyMasterGain();
    }

    setAlarmVolume(vol01) {
      this.alarmVolume = Math.max(0, Math.min(1, vol01));
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      this._applyMasterGain();
    }

    setAmbientSuspended(suspended) {
      this.ambientSuspendedByTimer = Boolean(suspended);
      this._applyAmbientBusGain();
    }

    hasActiveAmbient() {
      for (const ch of this.channels.values()) {
        if (ch.active) return true;
      }
      return false;
    }

    getChannelState(id) {
      const ch = this.channels.get(id);
      return ch ? { active: ch.active, volume: ch.volume } : null;
    }

    setChannelVolume(id, vol01) {
      const ch = this.channels.get(id);
      if (!ch) return;
      ch.volume = Math.max(0, Math.min(1, vol01));
      if (ch.instance && this.ctx) {
        const now = this.ctx.currentTime;
        ch.instance.gain.gain.cancelScheduledValues(now);
        ch.instance.gain.gain.setTargetAtTime(ch.volume * ch.instance.scale, now, 0.05);
      }
    }

    toggleChannel(id, forceState) {
      const ch = this.channels.get(id);
      if (!ch) return false;
      const next = typeof forceState === 'boolean' ? forceState : !ch.active;
      if (next === ch.active) return ch.active;

      if (next) {
        this.ensureContext();
        ch.instance = this._createAmbientChannel(id, ch.volume);
        ch.active = true;
      } else {
        this._destroyAmbientChannel(ch);
        ch.active = false;
      }
      return ch.active;
    }

    stopAllAmbient() {
      for (const [id, ch] of this.channels.entries()) {
        if (ch.active) {
          this._destroyAmbientChannel(ch);
          ch.active = false;
        }
      }
    }

    applyPreset(presetKey) {
      const preset = SOUND_PRESETS[presetKey];
      if (!preset) return;
      this.ensureContext();
      for (const item of SOUND_CATALOG) {
        const vol = preset[item.id];
        if (typeof vol === 'number' && vol > 0) {
          this.setChannelVolume(item.id, vol);
          this.toggleChannel(item.id, true);
        } else {
          this.toggleChannel(item.id, false);
        }
      }
    }

    getVisualizerData(targetArray) {
      if (!this.analyser || this.muted || this.ambientSuspendedByTimer || !this.hasActiveAmbient()) {
        targetArray.fill(0);
        return false;
      }
      this.analyser.getByteFrequencyData(targetArray);
      return true;
    }

    /* ---------------- Noise Buffer Generators ---------------- */

    _getNoiseBuffer(type) {
      if (this._buffers[type]) return this._buffers[type];
      const ctx = this.ctx;
      const duration = 5;
      const length = ctx.sampleRate * duration;
      const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

      for (let channel = 0; channel < 2; channel++) {
        const out = buffer.getChannelData(channel);
        if (type === 'white') {
          for (let i = 0; i < length; i++) {
            out[i] = Math.random() * 2 - 1;
          }
        } else if (type === 'pink') {
          let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
          for (let i = 0; i < length; i++) {
            const white = Math.random() * 2 - 1;
            b0 = 0.99886 * b0 + white * 0.0555179;
            b1 = 0.99332 * b1 + white * 0.0750759;
            b2 = 0.96900 * b2 + white * 0.1538520;
            b3 = 0.86650 * b3 + white * 0.3104856;
            b4 = 0.55000 * b4 + white * 0.5329522;
            b5 = -0.7616 * b5 - white * 0.0168980;
            out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
            b6 = white * 0.115926;
          }
        } else if (type === 'brown') {
          let last = 0;
          for (let i = 0; i < length; i++) {
            const white = Math.random() * 2 - 1;
            out[i] = (last + 0.02 * white) / 1.02;
            last = out[i];
            out[i] *= 3.2;
          }
        }
      }
      this._buffers[type] = buffer;
      return buffer;
    }

    _loopBuffer(type) {
      const src = this.ctx.createBufferSource();
      src.buffer = this._getNoiseBuffer(type);
      src.loop = true;
      return src;
    }

    /* ---------------- Ambient Channel Synthesizers ---------------- */

    _createAmbientChannel(id, volume) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const outGain = ctx.createGain();
      const stoppers = [];
      const intervals = [];
      let scale = 0.6;

      outGain.gain.setValueAtTime(0.0001, now);
      outGain.connect(this.ambientBus);

      if (id === 'rain') {
        scale = 0.52;
        // Steady rain bed (filtered pink noise)
        const bed = this._loopBuffer('pink');
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 320;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 3200;

        // Soft distant patter layer
        const patter = this._loopBuffer('white');
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1800;
        bp.Q.value = 0.7;
        const patterGain = ctx.createGain();
        patterGain.gain.value = 0.18;

        // Subtle intensity swell LFO
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.07;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 450;
        lfo.connect(lfoGain);
        lfoGain.connect(lp.frequency);

        bed.connect(hp);
        hp.connect(lp);
        lp.connect(outGain);

        patter.connect(bp);
        bp.connect(patterGain);
        patterGain.connect(outGain);

        bed.start();
        patter.start();
        lfo.start();
        stoppers.push(() => {
          bed.stop();
          patter.stop();
          lfo.stop();
        });
      } else if (id === 'fire') {
        scale = 0.65;
        // Warm low rumble
        const rumble = this._loopBuffer('brown');
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 260;

        const rumbleGain = ctx.createGain();
        rumbleGain.gain.value = 0.75;

        // Flickering modulation
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.35;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.18;
        lfo.connect(lfoGain);
        lfoGain.connect(rumbleGain.gain);

        rumble.connect(lp);
        lp.connect(rumbleGain);
        rumbleGain.connect(outGain);

        rumble.start();
        lfo.start();
        stoppers.push(() => {
          rumble.stop();
          lfo.stop();
        });

        // Subtle organic wood crackles
        const crackleTimer = setInterval(() => {
          if (!this.ctx || this.ctx.state !== 'running') return;
          if (Math.random() > 0.45) return;
          const t = ctx.currentTime;
          const dur = 0.012 + Math.random() * 0.025;
          const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < data.length; i++) {
            const env = Math.exp((-i / data.length) * 6);
            data[i] = (Math.random() * 2 - 1) * env;
          }
          const pop = ctx.createBufferSource();
          pop.buffer = buf;
          const filt = ctx.createBiquadFilter();
          filt.type = 'bandpass';
          filt.frequency.value = 1400 + Math.random() * 2600;
          filt.Q.value = 1.6;
          const g = ctx.createGain();
          g.gain.value = 0.18 + Math.random() * 0.32;

          pop.connect(filt);
          filt.connect(g);
          g.connect(outGain);
          pop.start(t);
        }, 190);
        intervals.push(crackleTimer);
      } else if (id === 'brown') {
        scale = 0.58;
        const src = this._loopBuffer('brown');
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 480;
        src.connect(lp);
        lp.connect(outGain);
        src.start();
        stoppers.push(() => src.stop());
      } else if (id === 'wind') {
        scale = 0.55;
        const src = this._loopBuffer('pink');
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 520;
        bp.Q.value = 2.6;

        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.09;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 260;
        lfo.connect(lfoGain);
        lfoGain.connect(bp.frequency);

        const ampLfo = ctx.createOscillator();
        ampLfo.frequency.value = 0.055;
        const ampNode = ctx.createGain();
        ampNode.gain.value = 0.72;
        const ampDepth = ctx.createGain();
        ampDepth.gain.value = 0.25;
        ampLfo.connect(ampDepth);
        ampDepth.connect(ampNode.gain);

        src.connect(bp);
        bp.connect(ampNode);
        ampNode.connect(outGain);

        src.start();
        lfo.start();
        ampLfo.start();
        stoppers.push(() => {
          src.stop();
          lfo.stop();
          ampLfo.stop();
        });
      } else if (id === 'ocean') {
        scale = 0.58;
        const src = this._loopBuffer('pink');
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 950;

        // Wave surge cycle (~11 seconds per wave)
        const waveGain = ctx.createGain();
        waveGain.gain.value = 0.55;

        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.09;
        const gainDepth = ctx.createGain();
        gainDepth.gain.value = 0.42;
        lfo.connect(gainDepth);
        gainDepth.connect(waveGain.gain);

        const freqDepth = ctx.createGain();
        freqDepth.gain.value = 520;
        lfo.connect(freqDepth);
        freqDepth.connect(lp.frequency);

        src.connect(lp);
        lp.connect(waveGain);
        waveGain.connect(outGain);

        src.start();
        lfo.start();
        stoppers.push(() => {
          src.stop();
          lfo.stop();
        });
      } else if (id === 'binaural') {
        scale = 0.2;
        // Alpha wave binaural beat (200Hz left, 210Hz right => 10Hz alpha focus)
        const oscL = ctx.createOscillator();
        const oscR = ctx.createOscillator();
        oscL.type = 'sine';
        oscR.type = 'sine';
        oscL.frequency.value = 200;
        oscR.frequency.value = 210;

        const merger = ctx.createChannelMerger(2);
        const padGain = ctx.createGain();
        padGain.gain.value = 0.85;

        oscL.connect(merger, 0, 0);
        oscR.connect(merger, 0, 1);
        merger.connect(padGain);
        padGain.connect(outGain);

        oscL.start();
        oscR.start();
        stoppers.push(() => {
          oscL.stop();
          oscR.stop();
        });
      }

      // Smooth fade-in
      outGain.gain.setTargetAtTime(volume * scale, now, 0.25);

      return { gain: outGain, scale, stoppers, intervals };
    }

    _destroyAmbientChannel(ch) {
      if (!ch.instance || !this.ctx) return;
      const inst = ch.instance;
      ch.instance = null;

      inst.intervals.forEach((id) => clearInterval(id));
      const now = this.ctx.currentTime;
      try {
        inst.gain.gain.cancelScheduledValues(now);
        inst.gain.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch (_) {}

      setTimeout(() => {
        inst.stoppers.forEach((fn) => {
          try { fn(); } catch (_) {}
        });
        try { inst.gain.disconnect(); } catch (_) {}
      }, 420);
    }

    /* ---------------- Tactile Mechanical Tick ---------------- */

    playTick(isStrong = false) {
      if (this.muted) return;
      const ctx = this.ensureContext();
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isStrong ? 980 : 760, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.018);

      const level = (isStrong ? 0.065 : 0.045) * this.masterVolume;
      gain.gain.setValueAtTime(level, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

      osc.connect(gain);
      gain.connect(this.alarmBus);
      osc.start(now);
      osc.stop(now + 0.028);
    }

    /* ---------------- Musical Alarm Synthesizers ---------------- */

    playAlarm(preset = 'zen-bell') {
      const ctx = this.ensureContext();
      const now = ctx.currentTime;
      const vol = Math.max(0.05, this.alarmVolume) * 0.55;

      if (preset === 'zen-bell') {
        // Tibetan singing bowl resonant partials
        const partials = [
          { freq: 396, amp: 1.0, decay: 3.4 },
          { freq: 792.8, amp: 0.42, decay: 2.5 },
          { freq: 1189, amp: 0.22, decay: 1.9 },
          { freq: 1590, amp: 0.12, decay: 1.4 },
        ];
        [0, 1.35].forEach((offset, strikeIdx) => {
          const strikeScale = strikeIdx === 0 ? 1 : 0.65;
          partials.forEach((p) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(p.freq, now + offset);
            g.gain.setValueAtTime(0.0001, now + offset);
            g.gain.linearRampToValueAtTime(vol * p.amp * strikeScale * 0.45, now + offset + 0.025);
            g.gain.exponentialRampToValueAtTime(0.0001, now + offset + p.decay);
            osc.connect(g);
            g.connect(this.alarmBus);
            osc.start(now + offset);
            osc.stop(now + offset + p.decay + 0.05);
          });
        });
      } else if (preset === 'lofi-chord') {
        // Warm Fmaj9 electric piano arpeggio
        const notes = [349.23, 440.0, 523.25, 659.25, 783.99];
        notes.forEach((freq, i) => {
          const t = now + i * 0.11;
          const osc = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          const filter = ctx.createBiquadFilter();
          const g = ctx.createGain();

          osc.type = 'triangle';
          osc2.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          osc2.frequency.setValueAtTime(freq * 2, t);

          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(1600, t);
          filter.frequency.exponentialRampToValueAtTime(520, t + 1.8);

          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(vol * 0.34, t + 0.03);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 2.1);

          osc.connect(filter);
          osc2.connect(filter);
          filter.connect(g);
          g.connect(this.alarmBus);

          osc.start(t);
          osc2.start(t);
          osc.stop(t + 2.2);
          osc2.stop(t + 2.2);
        });
      } else if (preset === 'wind-chime') {
        // Crystalline pentatonic chime cascade
        const notes = [523.25, 659.25, 783.99, 1046.5, 1174.66, 1567.98];
        notes.forEach((freq, i) => {
          const t = now + i * 0.14;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);

          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(vol * 0.32, t + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);

          osc.connect(g);
          g.connect(this.alarmBus);
          osc.start(t);
          osc.stop(t + 1.55);
        });
      } else {
        // Soft digital pulse
        [0, 0.24, 0.58, 0.82].forEach((offset, i) => {
          const t = now + offset;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(i % 2 === 0 ? 740 : 987.77, t);

          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(vol * 0.35, t + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);

          osc.connect(g);
          g.connect(this.alarmBus);
          osc.start(t);
          osc.stop(t + 0.22);
        });
      }
    }
  }

  global.KansoAudio = {
    SoundEngine,
    SOUND_CATALOG,
    SOUND_PRESETS,
  };
})(window);
