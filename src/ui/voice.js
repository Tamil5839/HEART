// Optional spoken lines, made by the device itself. Off until asked for.
export class Voice {
  constructor(memory) { this.memory = memory; }
  get on() { return Boolean(this.memory.data.settings.voice) && 'speechSynthesis' in window; }
  set on(v) { this.memory.data.settings.voice = v; this.memory.save(); if (!v) this.stop(); }
  say(text) {
    if (!this.on || !text) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/\bKH\b/g, 'K H').replace(/\bKR\b/g, 'K R'));
    u.voice = speechSynthesis.getVoices().find((v) => v.lang === 'en-IN') || null; u.lang = 'en-IN'; u.rate = 1.05;
    speechSynthesis.speak(u);
  }
  stop() { if ('speechSynthesis' in window) speechSynthesis.cancel(); }
}
