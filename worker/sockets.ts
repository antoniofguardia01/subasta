// Conexiones "hibernables": el Durable Object solo cuenta tiempo cuando llega un mensaje.
// Entre mensajes Cloudflare lo puede dormir; los datos de cada conexión viajan pegados al socket
// (serializeAttachment) y la partida se recupera del almacenamiento al despertar.

export interface Conexion {
  clave: string;
  rol: 'jugador' | 'escenario';
  pid: string | null;
  /** Se cerró porque la sala se durmió: no cuenta como "se fue" (no lo sacan del lobby). */
  dormida?: boolean;
}

import { PROTOCOLO } from '../shared/types';
export { PROTOCOLO };

/** Corta una conexión de una página vieja: los clientes viejos dejan de reintentar con el código 4000. */
export function cortarVieja(ws: WebSocket) {
  try {
    ws.send(JSON.stringify({ t: 'recargar' }));
    ws.close(4000, 'version');
  } catch {
    /* ya cerrado */
  }
}

/** Una hora sin ningún cambio en la sala → se cierran las conexiones ("sala dormida"). */
export const SIESTA = 60 * 60 * 1000;
/** Sin nadie conectado durante este tiempo, la sala se borra del todo. */
export const VIDA_SIN_GENTE = 6 * 60 * 60 * 1000;
/** Código de cierre que el cliente entiende como "la sala se durmió, toca para volver". */
export const CIERRE_DORMIDA = 4001;

export function datosDe(ws: WebSocket): Conexion | null {
  try {
    return (ws.deserializeAttachment() as Conexion | null) ?? null;
  } catch {
    return null;
  }
}

/** Conexiones que ya se presentaron ('hola'), salvo `excepto` (la que se está cerrando). */
export function conectados(state: DurableObjectState, excepto?: WebSocket): [WebSocket, Conexion][] {
  const res: [WebSocket, Conexion][] = [];
  for (const ws of state.getWebSockets()) {
    if (ws === excepto) continue;
    const c = datosDe(ws);
    if (c && !c.dormida) res.push([ws, c]);
  }
  return res;
}

/** Cierra todas las conexiones avisando que la sala se durmió. */
export function cerrarDormida(state: DurableObjectState) {
  for (const ws of state.getWebSockets()) {
    const c = datosDe(ws);
    try {
      if (c) ws.serializeAttachment({ ...c, dormida: true });
      ws.close(CIERRE_DORMIDA, 'dormida');
    } catch {
      /* ya cerrado */
    }
  }
}
