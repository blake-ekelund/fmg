/**
 * A short two-note "ding", synthesized with the Web Audio API so there is no
 * sound file to ship or load.
 *
 * Browsers refuse to play audio on a page the person hasn't interacted with
 * yet, so `armDing()` is called once on mount: it creates the audio context on
 * the first click or key press. Until then `playDing()` is silently a no-op —
 * there is no way around that from a web page.
 */

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

let ctx: AudioContext | null = null;
let armed = false;

function ensureContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Start listening for the first interaction so later dings are allowed to play. */
export function armDing(): void {
  if (armed || typeof window === "undefined") return;
  armed = true;
  const unlock = () => {
    const c = ensureContext();
    if (c && c.state === "suspended") void c.resume().catch(() => {});
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

function note(c: AudioContext, freq: number, at: number, length: number, volume: number) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(c.destination);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

/** Play the ding. Returns false when the browser wouldn't allow it. */
export async function playDing(): Promise<boolean> {
  const c = ctx;
  if (!c) return false;
  try {
    if (c.state === "suspended") await c.resume();
    if (c.state !== "running") return false;
    const t = c.currentTime + 0.02;
    note(c, 880, t, 0.45, 0.22);
    note(c, 1318.5, t + 0.16, 0.7, 0.2);
    return true;
  } catch {
    return false;
  }
}
