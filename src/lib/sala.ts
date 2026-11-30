// Conexión con la sala: WebSocket con reconexión, reloj sincronizado con el servidor y eventos efímeros.
import { useEffect, useSyncExternalStore } from 'react';
import { PROTOCOLO, type EstadoPublico, type Evento, type MsgCliente, type MsgServidor } from '../../shared/types';
import { aplicarTemaDeSala } from './temas';
import { claveDispositivo } from './util';

export type Conexion = 'conectando' | 'ok' | 'reconectando' | 'sin_sala' | 'expulsado' | 'dormida';

/** Código con que el servidor cierra cuando la sala se durmió (una hora sin cambios). */
const CIERRE_DORMIDA = 4001;
/** Latido para que la conexión no se corte: lo contesta Cloudflare sin despertar a la sala. */
const LATIDO = 30_000;
/** Pings con hora al conectar (despiertan a la sala, por eso solo unos pocos): sincronizan el reloj. */
const SINCRONIA = [0, 400, 1000, 2000, 3500];
/** Tras tanto tiempo sin poder conectar se deja de insistir (cada intento es una petición a Cloudflare). */
const RENDIRSE = 10 * 60 * 1000;

/** El servidor pidió recargar (página de antes de una publicación). Una vez por minuto como mucho, por si acaso. */
export function recargarPagina() {
  try {
    const antes = Number(sessionStorage.getItem('recargo') ?? 0);
    if (Date.now() - antes < 60_000) return;
    sessionStorage.setItem('recargo', String(Date.now()));
  } catch {
    /* sin almacenamiento */
  }
  location.reload();
}

/** Lo mínimo que tiene que tener el estado de cualquier juego (subasta o impostor). */
export interface EstadoBase {
  ajustes: { tema: string };
  anfitrionId: string | null;
}

export interface VistaSala<E extends EstadoBase = EstadoPublico> {
  conexion: Conexion;
  estado: E | null;
  tu: string | null;
  anfitrion: boolean;
  error: { codigo: string; texto: string; n: number } | null;
}

type OyenteEvento<E = EstadoPublico> = (ev: Evento, estado: E) => void;

export class Sala<E extends EstadoBase = EstadoPublico, C = MsgCliente> {
  vista: VistaSala<E> = { conexion: 'conectando', estado: null, tu: null, anfitrion: false, error: null };
  /** Por qué se durmió: una hora sin cambios en la sala, o diez minutos sin poder conectar. */
  motivo: 'siesta' | 'sin_red' = 'siesta';
  private fallandoDesde = 0;
  /** Diferencia entre el reloj del servidor y el local (ms). */
  desfase = 0;
  private ws: WebSocket | null = null;
  private oyentes = new Set<() => void>();
  private oyentesEv = new Set<OyenteEvento<E>>();
  private intentos = 0;
  private cerrada = false;
  private latido: ReturnType<typeof setInterval> | null = null;
  private sincronia: ReturnType<typeof setTimeout>[] = [];
  private mejorIda = Infinity;
  private errores = 0;

  constructor(
    public codigo: string,
    public rol: 'jugador' | 'escenario',
  ) {
    this.conectar();
    document.addEventListener('visibilitychange', this.alVolver);
    window.addEventListener('online', this.alVolver);
  }

  private alVolver = () => {
    // El celular se desbloqueó o volvió la red: reconectar ya, sin esperar el reintento.
    if (document.visibilityState === 'visible' && !this.cerrada && (!this.ws || this.ws.readyState > 1)) {
      this.intentos = 0;
      this.conectar();
    }
  };

  private poner(parcial: Partial<VistaSala<E>>) {
    this.vista = { ...this.vista, ...parcial };
    this.oyentes.forEach((f) => f());
  }

  private conectar() {
    if (this.cerrada) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${proto}://${location.host}/api/salas/${this.codigo}/ws`);
    } catch {
      return this.reintentar();
    }
    this.ws = ws;
    ws.onopen = () => {
      this.intentos = 0;
      this.fallandoDesde = 0;
      this.mejorIda = Infinity;
      this.mandar({ t: 'hola', clave: claveDispositivo(), rol: this.rol, v: PROTOCOLO });
      this.pararLatido();
      this.sincronia = SINCRONIA.map((ms) => setTimeout(() => this.ping(), ms));
      this.latido = setInterval(() => ws.readyState === 1 && ws.send('ping'), LATIDO);
    };
    ws.onmessage = (ev) => {
      let msg: MsgServidor | { t: 'estado'; s: E; ev: Evento[]; ahora: number };
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.t === 'pong') {
        const ahora = Date.now();
        const ida = (ahora - msg.t0) / 2;
        // Se queda con la medición de menor latencia: es la más precisa.
        if (ida <= this.mejorIda + 15) {
          this.mejorIda = Math.min(this.mejorIda, ida);
          this.desfase = msg.ahora + ida - ahora;
        }
      } else if (msg.t === 'recargar') {
        this.cerrada = true;
        recargarPagina();
      } else if (msg.t === 'bienvenida') {
        this.poner({ tu: msg.tu, anfitrion: msg.anfitrion, conexion: 'ok' });
      } else if (msg.t === 'estado') {
        aplicarTemaDeSala(msg.s.ajustes.tema);
        const s = msg.s as E;
        this.poner({ estado: s, conexion: 'ok', anfitrion: !!this.vista.tu && s.anfitrionId === this.vista.tu });
        for (const e of msg.ev) this.oyentesEv.forEach((f) => f(e, s));
      } else if (msg.t === 'error') {
        if (msg.codigo === 'expulsado') {
          this.cerrada = true;
          this.poner({ conexion: 'expulsado' });
          ws.close();
        } else this.poner({ error: { codigo: msg.codigo, texto: msg.texto, n: ++this.errores } });
      }
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.pararLatido();
      if (ev.code === CIERRE_DORMIDA) {
        // Una hora sin cambios: el servidor cerró para no gastar. Se vuelve con un toque (despertar()).
        this.cerrada = true;
        this.motivo = 'siesta';
        return this.poner({ conexion: 'dormida' });
      }
      if (ev.code === 4000) {
        // Otra pestaña del mismo dispositivo tomó el lugar.
        this.cerrada = true;
        return this.poner({ conexion: 'sin_sala' });
      }
      this.reintentar();
    };
    ws.onerror = () => {
      /* onclose se encarga */
    };
  }

  private async reintentar() {
    if (this.cerrada) return;
    this.intentos++;
    this.fallandoDesde ||= Date.now();
    if (this.vista.estado && Date.now() - this.fallandoDesde > RENDIRSE) {
      // Diez minutos sin poder conectar (sin red, o Cloudflare no responde): se deja de insistir hasta que toquen.
      this.cerrada = true;
      this.motivo = 'sin_red';
      return this.poner({ conexion: 'dormida' });
    }
    this.poner({ conexion: this.vista.estado ? 'reconectando' : 'conectando' });
    // Si la sala ya no existe, no tiene sentido insistir.
    if (this.intentos >= 2) {
      try {
        const r = await fetch(`/api/salas/${this.codigo}`);
        const d = (await r.json()) as { existe: boolean };
        if (!d.existe) {
          this.cerrada = true;
          return this.poner({ conexion: 'sin_sala' });
        }
      } catch {
        /* sin red: se sigue intentando */
      }
    }
    // Rápido al principio; si sigue fallando, cada 30 s.
    setTimeout(() => this.conectar(), this.intentos > 15 ? 30_000 : Math.min(4000, 300 * 2 ** Math.min(this.intentos, 4)));
  }

  private pararLatido() {
    if (this.latido) clearInterval(this.latido);
    this.latido = null;
    this.sincronia.forEach(clearTimeout);
    this.sincronia = [];
  }

  /** Vuelve a una sala dormida (el toque en "Volver a la sala"). */
  despertar() {
    if (this.vista.conexion !== 'dormida') return;
    this.cerrada = false;
    this.intentos = 0;
    this.fallandoDesde = 0;
    this.poner({ conexion: 'reconectando' });
    this.conectar();
  }

  private ping() {
    this.mandar({ t: 'ping', t0: Date.now() });
  }

  private mandar(msg: unknown) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  enviar(msg: C) {
    this.mandar(msg);
  }

  ahora() {
    return Date.now() + this.desfase;
  }

  suscribir = (f: () => void) => {
    this.oyentes.add(f);
    return () => {
      this.oyentes.delete(f);
    };
  };

  alEvento(f: OyenteEvento<E>) {
    this.oyentesEv.add(f);
    return () => {
      this.oyentesEv.delete(f);
    };
  }

  cerrar() {
    this.cerrada = true;
    this.pararLatido();
    document.removeEventListener('visibilitychange', this.alVolver);
    window.removeEventListener('online', this.alVolver);
    this.ws?.close();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const salas = new Map<string, { sala: Sala<any, any>; usos: number }>();

/** Hook: se conecta a una sala (una sola conexión por código+rol aunque varios componentes la usen). */
export function useSala<E extends EstadoBase = EstadoPublico, C = MsgCliente>(codigo: string, rol: 'jugador' | 'escenario'): [Sala<E, C>, VistaSala<E>] {
  const k = `${codigo}:${rol}`;
  let entrada = salas.get(k);
  if (!entrada) {
    entrada = { sala: new Sala<E, C>(codigo, rol), usos: 0 };
    salas.set(k, entrada);
  }
  const sala = entrada.sala as Sala<E, C>;
  useEffect(() => {
    const e = salas.get(k)!;
    e.usos++;
    return () => {
      e.usos--;
      // Se cierra con demora para sobrevivir al doble montaje de desarrollo y a transiciones.
      setTimeout(() => {
        if (e.usos <= 0 && salas.get(k) === e) {
          e.sala.cerrar();
          salas.delete(k);
        }
      }, 400);
    };
  }, [k]);
  const vista = useSyncExternalStore(sala.suscribir, () => sala.vista);
  return [sala, vista];
}

export function useEventos<E extends EstadoBase>(sala: Sala<E, unknown>, f: OyenteEvento<E>) {
  useEffect(() => sala.alEvento(f), [sala, f]);
}
