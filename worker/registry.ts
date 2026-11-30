// Registro de TVs: emparejamiento sin teclado. La identidad vive en el navegador de la TV;
// acá solo están las TVs conectadas y sus códigos de 4 letras, pegados a cada conexión
// (serializeAttachment). Las conexiones son hibernables: una TV en Modo TV no gasta mientras espera.

import { PROTOCOLO, cortarVieja } from './sockets';

interface Tele {
  tvId: string;
  nombre: string;
  codigo: string;
  expira: number;
  sala: string | null;
}

const LETRAS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
const VIDA_CODIGO = 10 * 60 * 1000;

export class RegistryDO implements DurableObject {
  constructor(
    private state: DurableObjectState,
    private env: unknown,
  ) {
    // El latido de las TVs ("ping") se contesta sin despertar al registro.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** TVs conectadas, con su socket (salvo `excepto`). */
  private teles(excepto?: WebSocket): [WebSocket, Tele][] {
    const res: [WebSocket, Tele][] = [];
    for (const ws of this.state.getWebSockets()) {
      if (ws === excepto) continue;
      try {
        const t = ws.deserializeAttachment() as Tele | null;
        if (t?.tvId) res.push([ws, t]);
      } catch {
        /* sin datos */
      }
    }
    return res;
  }

  private buscar(tvId: string): [WebSocket, Tele] | undefined {
    return this.teles().find(([, t]) => t.tvId === tvId);
  }

  private nuevoCodigo(): string {
    const usados = new Set(this.teles().map(([, t]) => t.codigo));
    for (;;) {
      const b = crypto.getRandomValues(new Uint8Array(4));
      const c = [...b].map((n) => LETRAS[n % LETRAS.length]).join('');
      if (!usados.has(c)) return c;
    }
  }

  private enviar(ws: WebSocket, msg: unknown) {
    try {
      ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  private cambiar(ws: WebSocket, t: Tele, cambios: Partial<Tele>) {
    Object.assign(t, cambios);
    try {
      ws.serializeAttachment(t);
    } catch {
      /* ya cerrada */
    }
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const ruta = url.pathname;

    if (ruta === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('se esperaba websocket', { status: 426 });
      const tvId = (url.searchParams.get('tv') ?? '').slice(0, 64);
      if (tvId.length < 8) return new Response('falta identidad', { status: 400 });
      const vieja = Number(url.searchParams.get('v') ?? 0) < PROTOCOLO;
      const previa = this.buscar(tvId);
      if (previa) {
        try {
          previa[0].serializeAttachment(null);
          previa[0].close(4000, 'reemplazada');
        } catch {
          /* ya cerrada */
        }
      }
      const par = new WebSocketPair();
      const ws = par[1];
      this.state.acceptWebSocket(ws);
      // Página de antes de la última publicación: se corta (con 4000 deja de reintentar) para que recarguen.
      // El cierre no llega si se hace antes de responder: se marca y se corta en su próximo mensaje (su latido).
      if (vieja) {
        ws.serializeAttachment({ vieja: true });
        try {
          ws.send(JSON.stringify({ t: 'recargar' }));
        } catch {
          /* ya cerrada */
        }
        return new Response(null, { status: 101, webSocket: par[0] });
      }
      const tele: Tele = {
        tvId,
        nombre: (url.searchParams.get('nombre') ?? 'TV').slice(0, 24),
        codigo: this.nuevoCodigo(),
        expira: Date.now() + VIDA_CODIGO,
        sala: null,
      };
      ws.serializeAttachment(tele);
      this.enviar(ws, { t: 'codigo', codigo: tele.codigo, expira: tele.expira });
      return new Response(null, { status: 101, webSocket: par[0] });
    }

    if (req.method === 'POST') {
      const cuerpo = (await req.json().catch(() => ({}))) as { codigo?: string; tvId?: string; sala?: string; nombre?: string };
      if (ruta === '/vincular') {
        const codigo = String(cuerpo.codigo ?? '').toUpperCase().replace(/[^A-Z]/g, '');
        const par = this.teles().find(([, t]) => t.codigo === codigo && Date.now() <= t.expira);
        if (!par) return Response.json({ ok: false, error: 'codigo' }, { status: 404 });
        const [ws, tele] = par;
        this.cambiar(ws, tele, { sala: cuerpo.sala ?? null });
        this.enviar(ws, { t: 'ir', sala: cuerpo.sala });
        return Response.json({ ok: true, tvId: tele.tvId, nombre: tele.nombre });
      }
      if (ruta === '/llamar') {
        const par = this.buscar(String(cuerpo.tvId ?? ''));
        if (!par) return Response.json({ ok: false, error: 'apagada' }, { status: 404 });
        const [ws, tele] = par;
        this.cambiar(ws, tele, { sala: cuerpo.sala ?? null });
        this.enviar(ws, { t: 'ir', sala: cuerpo.sala });
        return Response.json({ ok: true, tvId: tele.tvId, nombre: tele.nombre });
      }
      if (ruta === '/nombre') {
        const par = this.buscar(String(cuerpo.tvId ?? ''));
        const nombre = String(cuerpo.nombre ?? '').slice(0, 24);
        if (par && nombre) {
          this.cambiar(par[0], par[1], { nombre });
          this.enviar(par[0], { t: 'nombre', nombre });
        }
        return Response.json({ ok: !!par });
      }
      if (ruta === '/soltar') {
        const par = this.buscar(String(cuerpo.tvId ?? ''));
        if (par) this.enviar(par[0], { t: 'soltar' });
        return Response.json({ ok: true });
      }
    }

    if (ruta === '/estado') {
      const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
      const todas = this.teles();
      return Response.json({
        teles: ids.map((id) => {
          const t = todas.find(([, x]) => x.tvId === id)?.[1];
          return { tvId: id, enLinea: !!t, nombre: t?.nombre, sala: t?.sala ?? null };
        }),
      });
    }

    return new Response('no encontrado', { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, datos: string | ArrayBuffer) {
    let tele: Tele | null = null;
    try {
      tele = ws.deserializeAttachment() as Tele | null;
    } catch {
      /* sin datos */
    }
    if (!tele) return;
    if ((tele as { vieja?: boolean }).vieja) return cortarVieja(ws);
    try {
      const m = JSON.parse(String(datos)) as { t: string; nombre?: string; sala?: string | null };
      // 'codigo': la TV pide uno nuevo cuando vence el que muestra. 'ping' con JSON: TVs con la versión anterior.
      if (m.t === 'codigo' || m.t === 'ping') {
        if (Date.now() > tele.expira) {
          this.cambiar(ws, tele, { codigo: this.nuevoCodigo(), expira: Date.now() + VIDA_CODIGO });
          this.enviar(ws, { t: 'codigo', codigo: tele.codigo, expira: tele.expira });
        } else if (m.t === 'codigo') this.enviar(ws, { t: 'codigo', codigo: tele.codigo, expira: tele.expira });
        else this.enviar(ws, { t: 'pong' });
      } else if (m.t === 'nombre' && m.nombre) this.cambiar(ws, tele, { nombre: m.nombre.slice(0, 24) });
      else if (m.t === 'en') this.cambiar(ws, tele, { sala: m.sala ?? null });
    } catch {
      /* mensaje inválido */
    }
  }

  async webSocketClose(ws: WebSocket) {
    try {
      ws.serializeAttachment(null);
    } catch {
      /* ya cerrada */
    }
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }
}
