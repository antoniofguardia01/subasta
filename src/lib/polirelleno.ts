// Rellenos mínimos para navegadores de teles viejas (LG webOS 5–6 ≈ Chrome 68–79).
// La sintaxis moderna la traduce el build (target chrome68); acá van las funciones que faltan.
/* eslint-disable @typescript-eslint/no-explicit-any */
const g = window as any;
if (!g.queueMicrotask) g.queueMicrotask = (f: () => void) => void Promise.resolve().then(f);
if (!(Object as any).fromEntries)
  (Object as any).fromEntries = (it: Iterable<[PropertyKey, unknown]>) => {
    const o: Record<PropertyKey, unknown> = {};
    for (const [k, v] of it) o[k as string] = v;
    return o;
  };
if (!(Promise as any).allSettled)
  (Promise as any).allSettled = (ps: Iterable<unknown>) =>
    Promise.all([...ps].map((p) => Promise.resolve(p).then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }))));
if (!g.globalThis) g.globalThis = g;
// crypto.randomUUID llegó en Chrome 92: sin esto el Modo TV quedaba en blanco en las LG (identidad de la tele).
if (g.crypto && !g.crypto.randomUUID)
  g.crypto.randomUUID = () => {
    const b = g.crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (n: number) => (n + 256).toString(16).slice(1)).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
export {};
