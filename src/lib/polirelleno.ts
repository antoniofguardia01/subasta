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
export {};
