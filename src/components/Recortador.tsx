// Recortador de fondo para el panel: recorte automático (modelo u2netp en el navegador) + pincel para
// borrar y recuperar a mano, zoom, deshacer y fondo de prueba. Devuelve la imagen recortada (WebP con
// transparencia) y el rectángulo usado, para reubicar la cara del avatar.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconoCerrar } from './Iconos';

export interface Recorte {
  imagen: string;
  /** Rectángulo recortado, en fracciones de la foto de partida (x, y, ancho, alto). */
  caja: [number, number, number, number];
  /** Proporción ancho/alto del resultado. */
  ar: number;
}

type Modo = 'borrar' | 'recuperar' | 'mover';
const LADO = 1400; // tamaño de trabajo (lado mayor)
const FONDOS = [
  { id: 'cuadros', nombre: 'Cuadros' },
  { id: 'verde', nombre: 'Verde' },
  { id: 'negro', nombre: 'Negro' },
  { id: 'blanco', nombre: 'Blanco' },
];

// ── Modelo (se carga una sola vez y solo si se usa) ──
let sesion: Promise<{ correr: (c: HTMLCanvasElement) => Promise<Float32Array> }> | null = null;
function modelo() {
  sesion ??= (async () => {
    const ort = await import('onnxruntime-web/wasm');
    ort.env.wasm.numThreads = 1;
    const s = await ort.InferenceSession.create('/modelos/u2netp.onnx', { executionProviders: ['wasm'] });
    return {
      async correr(fuente: HTMLCanvasElement) {
        // Igual que rembg: 320×320, dividido por el máximo y normalizado como ImageNet.
        const N = 320;
        const c = document.createElement('canvas');
        c.width = c.height = N;
        const x = c.getContext('2d')!;
        x.drawImage(fuente, 0, 0, N, N);
        const d = x.getImageData(0, 0, N, N).data;
        let max = 1;
        for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2]);
        const media = [0.485, 0.456, 0.406];
        const desv = [0.229, 0.224, 0.225];
        const t = new Float32Array(3 * N * N);
        for (let i = 0, p = 0; i < d.length; i += 4, p++) for (let k = 0; k < 3; k++) t[k * N * N + p] = (d[i + k] / max - media[k]) / desv[k];
        const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, N, N]) });
        const o = r[s.outputNames[0]].data as Float32Array;
        let mi = Infinity;
        let ma = -Infinity;
        for (const v of o) (mi = Math.min(mi, v)), (ma = Math.max(ma, v));
        const out = new Float32Array(o.length);
        for (let i = 0; i < o.length; i++) out[i] = (o[i] - mi) / (ma - mi || 1);
        return out;
      },
    };
  })();
  sesion.catch(() => (sesion = null));
  return sesion;
}

export function Recortador({ fuente, titulo, guardar, cerrar }: { fuente: string; titulo: string; guardar: (r: Recorte) => Promise<void>; cerrar: () => void }) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const marco = useRef<HTMLDivElement>(null);
  const base = useRef<ImageData | null>(null); // colores (opacos)
  const mascara = useRef<Uint8ClampedArray | null>(null); // alfa 0–255
  const historia = useRef<Uint8ClampedArray[]>([]);
  const rehacer = useRef<Uint8ClampedArray[]>([]);
  const [tam, setTam] = useState<[number, number]>([0, 0]);
  const [modo, setModo] = useState<Modo>('borrar');
  const [pincel, setPincel] = useState(40);
  const [suave, setSuave] = useState(true);
  const [fantasma, setFantasma] = useState(true);
  const [fondo, setFondo] = useState('cuadros');
  const [zoom, setZoom] = useState(1);
  const [desp, setDesp] = useState<[number, number]>([0, 0]);
  const [estado, setEstado] = useState('Cargando la foto…');
  const [ocupado, setOcupado] = useState(false);
  const [, setVersion] = useState(0);
  const cursor = useRef<HTMLDivElement>(null);
  const [caja, setCaja] = useState<[number, number]>([0, 0]);
  useEffect(() => {
    const el = marco.current;
    if (!el) return;
    const medir = () => setCaja([el.clientWidth - 40, el.clientHeight - 40]);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Carga ──
  useEffect(() => {
    let vivo = true;
    (async () => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = fuente;
      await img.decode();
      if (!vivo) return;
      const k = Math.min(1, LADO / Math.max(img.naturalWidth, img.naturalHeight));
      const W = Math.round(img.naturalWidth * k);
      const H = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const x = c.getContext('2d')!;
      x.drawImage(img, 0, 0, W, H);
      const d = x.getImageData(0, 0, W, H);
      const m = new Uint8ClampedArray(W * H);
      for (let i = 0; i < m.length; i++) {
        m[i] = d.data[i * 4 + 3];
        d.data[i * 4 + 3] = 255;
      }
      base.current = d;
      mascara.current = m;
      setTam([W, H]);
      const transparente = m.some((a) => a < 250);
      setEstado(transparente ? 'Esta foto ya está recortada: repásala con el pincel.' : 'Toca "Recorte automático" o borra el fondo con el pincel.');
    })().catch(() => setEstado('No pude abrir la foto.'));
    return () => {
      vivo = false;
    };
  }, [fuente]);

  // ── Dibujo ──
  const pintar = () => {
    const c = lienzo.current;
    const d = base.current;
    const m = mascara.current;
    if (!c || !d || !m) return;
    const [W, H] = [d.width, d.height];
    if (c.width !== W) (c.width = W), (c.height = H);
    const x = c.getContext('2d')!;
    const out = x.createImageData(W, H);
    const fa = fantasma && modo === 'recuperar' ? 0.28 : 0;
    for (let i = 0, j = 0; i < m.length; i++, j += 4) {
      out.data[j] = d.data[j];
      out.data[j + 1] = d.data[j + 1];
      out.data[j + 2] = d.data[j + 2];
      const a = m[i];
      out.data[j + 3] = fa ? Math.max(a, 255 * fa) : a;
    }
    x.putImageData(out, 0, 0);
  };
  useEffect(pintar);

  const guardarHistoria = () => {
    if (!mascara.current) return;
    historia.current.push(mascara.current.slice());
    if (historia.current.length > 20) historia.current.shift();
    rehacer.current = [];
  };
  const deshacer = () => {
    const prev = historia.current.pop();
    if (!prev || !mascara.current) return;
    rehacer.current.push(mascara.current);
    mascara.current = prev;
    setVersion((v) => v + 1);
  };
  const volver = () => {
    const sig = rehacer.current.pop();
    if (!sig || !mascara.current) return;
    historia.current.push(mascara.current);
    mascara.current = sig;
    setVersion((v) => v + 1);
  };

  // ── Pincel ──
  const sello = (cx: number, cy: number, r: number, valor: number) => {
    const m = mascara.current!;
    const [W, H] = tam;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(H - 1, Math.ceil(cy + r));
    const duro = suave ? 0.55 : 0.92;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const dd = Math.hypot(x - cx, y - cy) / r;
        if (dd > 1) continue;
        const f = dd < duro ? 1 : 1 - (dd - duro) / (1 - duro);
        const i = y * W + x;
        m[i] = valor ? Math.max(m[i], 255 * f) : Math.min(m[i], 255 * (1 - f));
      }
  };
  const aImagen = (e: { clientX: number; clientY: number }) => {
    const r = lienzo.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * tam[0], ((e.clientY - r.top) / r.height) * tam[1]] as const;
  };
  const arrastre = useRef<{ ultimo: readonly [number, number]; px: number; py: number; d0: [number, number] } | null>(null);
  const escala = () => (lienzo.current ? lienzo.current.getBoundingClientRect().width / tam[0] : 1);
  const abajo = (e: React.PointerEvent) => {
    if (!mascara.current) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = aImagen(e);
    const mover = modo === 'mover' || e.button === 1 || e.button === 2;
    arrastre.current = { ultimo: p, px: e.clientX, py: e.clientY, d0: desp };
    if (mover) return;
    guardarHistoria();
    sello(p[0], p[1], pincel, modo === 'recuperar' ? 1 : 0);
    pintar();
  };
  const mueve = (e: React.PointerEvent) => {
    // Círculo del pincel bajo el puntero
    const cu = cursor.current;
    if (cu && marco.current) {
      const r = marco.current.getBoundingClientRect();
      const d = pincel * 2 * escala();
      cu.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px;opacity:${modo === 'mover' ? 0 : 1}`;
    }
    const a = arrastre.current;
    if (!a) return;
    if (modo === 'mover' || e.buttons === 4 || e.buttons === 2) {
      setDesp([a.d0[0] + e.clientX - a.px, a.d0[1] + e.clientY - a.py]);
      return;
    }
    const p = aImagen(e);
    const paso = Math.max(1, pincel / 4);
    const dist = Math.hypot(p[0] - a.ultimo[0], p[1] - a.ultimo[1]);
    for (let s = paso; s <= dist; s += paso) {
      const t = s / dist;
      sello(a.ultimo[0] + (p[0] - a.ultimo[0]) * t, a.ultimo[1] + (p[1] - a.ultimo[1]) * t, pincel, modo === 'recuperar' ? 1 : 0);
    }
    a.ultimo = p;
    pintar();
  };
  const arriba = () => {
    arrastre.current = null;
  };
  const rueda = (e: React.WheelEvent) => {
    const z = Math.max(0.5, Math.min(8, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    setZoom(z);
  };

  // ── Atajos de teclado ──
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') (e.preventDefault(), e.shiftKey ? volver() : deshacer());
      else if (e.key === 'b') setModo('borrar');
      else if (e.key === 'r') setModo('recuperar');
      else if (e.key === 'm') setModo('mover');
      else if (e.key === '[') setPincel((p) => Math.max(3, Math.round(p / 1.2)));
      else if (e.key === ']') setPincel((p) => Math.min(250, Math.round(p * 1.2)));
      else if (e.key === 'Escape') cerrar();
    };
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  });

  // ── Acciones ──
  const automatico = async () => {
    if (!base.current || !mascara.current) return;
    setOcupado(true);
    setEstado('Cargando el recortador automático (la primera vez tarda unos segundos)…');
    try {
      const m = await modelo();
      setEstado('Buscando a la persona…');
      const [W, H] = tam;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      c.getContext('2d')!.putImageData(base.current, 0, 0);
      const pred = await m.correr(c);
      // Agranda la máscara de 320×320 al tamaño de la foto (interpolación del navegador).
      const N = 320;
      const pc = document.createElement('canvas');
      pc.width = pc.height = N;
      const px = pc.getContext('2d')!;
      const id = px.createImageData(N, N);
      for (let i = 0; i < pred.length; i++) id.data[i * 4 + 3] = Math.round(pred[i] * 255);
      px.putImageData(id, 0, 0);
      const gc = document.createElement('canvas');
      gc.width = W;
      gc.height = H;
      const gx = gc.getContext('2d')!;
      gx.imageSmoothingQuality = 'high';
      gx.drawImage(pc, 0, 0, W, H);
      const g = gx.getImageData(0, 0, W, H).data;
      guardarHistoria();
      const mm = mascara.current;
      for (let i = 0; i < mm.length; i++) {
        // Un poco de contraste en el borde para que no quede un halo gris.
        const a = g[i * 4 + 3] / 255;
        mm[i] = Math.round(255 * Math.min(1, Math.max(0, (a - 0.25) / 0.5)));
      }
      setVersion((v) => v + 1);
      setEstado('Listo. Repasa los bordes: "Borrar" saca lo que sobra, "Recuperar" devuelve lo que se comió.');
    } catch {
      setEstado('No pude cargar el recortador automático. Puedes recortar con el pincel igual.');
    }
    setOcupado(false);
  };

  const limpiarManchas = () => {
    const m = mascara.current;
    if (!m) return;
    const [W, H] = tam;
    const etiqueta = new Int32Array(W * H).fill(-1);
    const tamanos: number[] = [];
    const cola = new Int32Array(W * H);
    for (let i = 0; i < m.length; i++) {
      if (m[i] < 64 || etiqueta[i] >= 0) continue;
      const n = tamanos.length;
      let a = 0;
      let b = 0;
      cola[b++] = i;
      etiqueta[i] = n;
      while (a < b) {
        const p = cola[a++];
        const x = p % W;
        const vec = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W];
        for (const q of vec)
          if (q >= 0 && q < m.length && etiqueta[q] < 0 && m[q] >= 64) {
            etiqueta[q] = n;
            cola[b++] = q;
          }
      }
      tamanos.push(b);
    }
    if (!tamanos.length) return;
    const mayor = Math.max(...tamanos);
    guardarHistoria();
    let quitadas = 0;
    for (let i = 0; i < m.length; i++) {
      const e = etiqueta[i];
      if (e >= 0 && tamanos[e] < mayor * 0.04) {
        m[i] = 0;
        quitadas++;
      }
    }
    setVersion((v) => v + 1);
    setEstado(quitadas ? 'Listo: saqué las manchas sueltas.' : 'No había manchas sueltas.');
  };

  const todo = (valor: number) => {
    if (!mascara.current) return;
    guardarHistoria();
    mascara.current.fill(valor);
    setVersion((v) => v + 1);
  };

  const listo = async () => {
    const d = base.current;
    const m = mascara.current;
    if (!d || !m) return;
    const [W, H] = tam;
    let x0 = W;
    let y0 = H;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (m[y * W + x] > 12) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    if (x1 < 0) return setEstado('Borraste todo: no queda nada para guardar.');
    const cw = x1 - x0 + 1;
    const ch = y1 - y0 + 1;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const x = c.getContext('2d')!;
    const out = x.createImageData(W, H);
    for (let i = 0, j = 0; i < m.length; i++, j += 4) {
      out.data[j] = d.data[j];
      out.data[j + 1] = d.data[j + 1];
      out.data[j + 2] = d.data[j + 2];
      out.data[j + 3] = m[i];
    }
    x.putImageData(out, 0, 0);
    const k = Math.min(1, 1100 / Math.max(cw, ch));
    const f = document.createElement('canvas');
    f.width = Math.round(cw * k);
    f.height = Math.round(ch * k);
    f.getContext('2d')!.drawImage(c, x0, y0, cw, ch, 0, 0, f.width, f.height);
    let calidad = 0.9;
    let imagen = f.toDataURL('image/webp', calidad);
    while (imagen.length > 2_300_000 && calidad > 0.5) imagen = f.toDataURL('image/webp', (calidad -= 0.1));
    setOcupado(true);
    setEstado('Guardando…');
    try {
      await guardar({ imagen, caja: [x0 / W, y0 / H, cw / W, ch / H], ar: cw / ch });
    } catch {
      setEstado('No se pudo guardar. Prueba de nuevo.');
      setOcupado(false);
    }
  };

  const [W, H] = tam;
  const k = W && caja[0] > 0 ? Math.min(caja[0] / W, caja[1] / H) : 0;
  return createPortal(
    <div className="rec" role="dialog" aria-label={`Recortar fondo de ${titulo}`}>
      <div className="rec-barra">
        <b>Recortar fondo · {titulo}</b>
        <span className="rec-estado">{estado}</span>
        <button className="rec-cerrar" onClick={cerrar} aria-label="Cerrar">
          <IconoCerrar />
        </button>
      </div>
      <div className="rec-cuerpo">
        <aside className="rec-herr">
          <button className="btn btn--acento rec-auto" disabled={ocupado || !W} onClick={() => void automatico()}>
            Recorte automático
          </button>
          <div className="rec-grupo">
            <span>Herramienta</span>
            <div className="rec-seg">
              {(['borrar', 'recuperar', 'mover'] as Modo[]).map((m) => (
                <button key={m} data-on={modo === m ? '1' : '0'} onClick={() => setModo(m)}>
                  {m === 'borrar' ? 'Borrar (B)' : m === 'recuperar' ? 'Recuperar (R)' : 'Mover (M)'}
                </button>
              ))}
            </div>
          </div>
          <label className="rec-grupo">
            <span>Tamaño del pincel · {pincel}px</span>
            <input type="range" min={3} max={250} value={pincel} onChange={(e) => setPincel(+e.target.value)} />
          </label>
          <label className="rec-check">
            <input type="checkbox" checked={suave} onChange={(e) => setSuave(e.target.checked)} /> Borde suave
          </label>
          <label className="rec-check">
            <input type="checkbox" checked={fantasma} onChange={(e) => setFantasma(e.target.checked)} /> Ver lo borrado al recuperar
          </label>
          <div className="rec-grupo">
            <span>Fondo de prueba</span>
            <div className="rec-seg">
              {FONDOS.map((f) => (
                <button key={f.id} data-on={fondo === f.id ? '1' : '0'} onClick={() => setFondo(f.id)}>
                  {f.nombre}
                </button>
              ))}
            </div>
          </div>
          <div className="rec-grupo">
            <span>Zoom · {Math.round(zoom * 100)}%</span>
            <div className="rec-seg">
              <button onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))}>−</button>
              <button onClick={() => (setZoom(1), setDesp([0, 0]))}>Ajustar</button>
              <button onClick={() => setZoom((z) => Math.min(8, z * 1.25))}>+</button>
            </div>
          </div>
          <div className="rec-seg">
            <button onClick={deshacer} disabled={!historia.current.length}>
              Deshacer
            </button>
            <button onClick={volver} disabled={!rehacer.current.length}>
              Rehacer
            </button>
          </div>
          <div className="rec-seg">
            <button onClick={limpiarManchas}>Quitar manchas sueltas</button>
          </div>
          <div className="rec-seg">
            <button onClick={() => todo(255)}>Empezar de cero</button>
            <button onClick={() => todo(0)}>Borrar todo</button>
          </div>
          <p className="rec-ayuda">
            Rueda del mouse: zoom. Clic derecho y arrastrar: mover. Teclas [ y ]: tamaño del pincel. Ctrl+Z: deshacer.
          </p>
          <button className="btn btn--acento rec-guardar" disabled={ocupado || !W} onClick={() => void listo()}>
            Guardar recorte
          </button>
        </aside>
        <div className="rec-marco" ref={marco} data-fondo={fondo} onWheel={rueda} onContextMenu={(e) => e.preventDefault()}>
          {W > 0 && (
            <div className="rec-hoja" style={{ width: W * k, height: H * k, transform: `translate(${desp[0]}px, ${desp[1]}px) scale(${zoom})` }}>
              <canvas ref={lienzo} data-modo={modo} onPointerDown={abajo} onPointerMove={mueve} onPointerUp={arriba} onPointerCancel={arriba} onPointerLeave={() => cursor.current && (cursor.current.style.opacity = '0')} />
            </div>
          )}
          <div className="rec-cursor" ref={cursor} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
