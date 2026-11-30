// Tipos compartidos entre el motor, el servidor (Durable Object) y el cliente.

export type Pos = 'POR' | 'LD' | 'DFC' | 'LI' | 'MCD' | 'MC' | 'MCO' | 'ED' | 'DC' | 'EI';
export type Rareza = 'comun' | 'plata' | 'oro' | 'prime' | 'leyenda' | 'troll';

/** Formación fija 4-3-3: los 11 huecos. El orden de las rondas lo da `AJUSTES_DEFECTO.orden` (el delantero centro va último). */
export const FORMACION: Pos[] = ['POR', 'LD', 'DFC', 'DFC', 'LI', 'MCD', 'MC', 'MCO', 'ED', 'DC', 'EI'];

export const POS_NOMBRE: Record<Pos, string> = {
  POR: 'Arquero',
  LD: 'Lateral derecho',
  DFC: 'Defensor central',
  LI: 'Lateral izquierdo',
  MCD: 'Volante de marca',
  MC: 'Mediocampista',
  MCO: 'Enganche',
  ED: 'Extremo derecho',
  DC: 'Centrodelantero',
  EI: 'Extremo izquierdo',
};

export interface Jugador {
  id: string;
  nombre: string;
  apellido: string;
  pos: Pos;
  pais: string;
  rating: number;
  rareza: Exclude<Rareza, 'troll'>;
  precioMinimo: number;
  /** Banda de precio [mínimo, máximo] para sortearlo en cada partida. Si falta, se calcula alrededor de `precioMinimo` (ver `rangoPrecio`). */
  precioRango?: [number, number];
  /** Etiqueta corta bajo el nombre, estilo "2026 PRIME WC". */
  etiqueta: string;
  /** Dato curioso o chiste que acompaña la revelación. */
  dato: string;
  /** Rutas de foto (variantes). Se elige una al azar por partida. */
  fotos: string[];
}

export interface Troll {
  id: string;
  nombre: string;
  descripcion: string;
  precioMinimo: number;
  rating: number;
  foto: string;
  activo: boolean;
  /** La foto no tiene fondo transparente: se muestra dentro de un óvalo. */
  opaca?: boolean;
  /** true mientras no tenga nombre/descripción puestos por el admin. */
  pendiente?: boolean;
  /** Dónde está la cara en la foto: [centro x, centro y, ancho de la cara, ancho/alto de la imagen], todo en fracciones. Sirve para encuadrar el avatar. */
  rostro?: [number, number, number, number];
  /** Ajuste de la foto dentro de la carta al revelarse: [desplazamiento x %, desplazamiento y %, escala] sobre la caja de la figura. */
  carta?: [number, number, number];
}

export interface Ajustes {
  presupuesto: number;
  incremento: number;
  segundos: number;
  /** Cartas extra por ronda sobre la cantidad de participantes (0–2). */
  extra: number;
  skips: number;
  trollsMin: number;
  trollsMax: number;
  /** La cantidad de trolls por ronda se ajusta sola a la cantidad de participantes (ver rangoTrolls). */
  trollsAuto: boolean;
  /** Los trolls salen con un precio creíble de futbolista, para que no se delaten por baratos. */
  trollsCamuflados: boolean;
  ultimaOportunidad: number;
  /** Si nadie oferta y no sobran cartas, alguien se la lleva (última oportunidad + ruleta). */
  forzar: boolean;
  /** Orden de rondas: índices de FORMACION. */
  orden: number[];
  /** Picante del ticker: 1 suave, 2 normal, 3 sin filtro. */
  intensidad: 1 | 2 | 3;
  /** Escenario (fondo + paleta) de la sala. */
  tema: string;
  /** Modo tragos: cada troll que te toca es un trago, y el siguiente suma uno más (1, 2, 3…). */
  tragos: boolean;
}

export const AJUSTES_DEFECTO: Ajustes = {
  presupuesto: 1000,
  incremento: 1,
  segundos: 5,
  extra: 1,
  skips: 2,
  trollsMin: 1,
  trollsMax: 2,
  trollsAuto: true,
  trollsCamuflados: true,
  ultimaOportunidad: 10,
  forzar: true,
  orden: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 9],
  intensidad: 3, // fijo: las burlas siempre van sin filtro (ya no se puede elegir)
  tema: 'estadio',
  tragos: false,
};

/** Carta ya sorteada dentro de un mazo (solo servidor: contiene la identidad). */
export interface Carta {
  uid: string;
  tipo: 'jugador' | 'troll';
  refId: string;
  /** Hueco de la formación que cubre (índice en FORMACION). */
  hueco: number;
  pos: Pos;
  nombre: string;
  apellido: string;
  pais: string;
  rating: number;
  rareza: Rareza;
  etiqueta: string;
  dato: string;
  precioMinimo: number;
  foto: string;
  /** Token opaco con el que el cliente pide la imagen sin conocer la identidad. */
  token: string;
  /** Disfraz de un troll: foto de un futbolista real cuya silueta se muestra hasta la revelación. */
  fotoSilueta?: string;
  tokenSilueta?: string;
  marco?: boolean;
  ajuste?: [number, number, number];
}

export interface RondaMazo {
  hueco: number;
  pos: Pos;
  cartas: Carta[];
  /** Fotos de 3 futbolistas de esa posición que NO salen en la partida (para el cartel de ronda). */
  muestra?: string[];
}

export interface Mazo {
  semilla: number;
  rondas: RondaMazo[];
}

// ───────────────────────── Estado público (lo que ven los clientes) ─────────────────────────

export type Fase =
  | 'lobby'
  | 'intro' // barajando + cuenta regresiva
  | 'ronda' // cartel de ronda
  | 'presenta' // entra la silueta y aparece el precio
  | 'puja' // contador corriendo
  | 'ultima' // última oportunidad
  | 'ruleta'
  | 'martillo' // desenlace: vendido / pasa / salteada / obligado
  | 'revela' // silueta → jugador
  | 'finronda'
  | 'final';

export type Desenlace = 'vendido' | 'pasa' | 'salteada' | 'obligado' | 'ruleta';

/** Identidad de una carta, visible solo desde la revelación. */
export interface CartaVista {
  uid: string;
  tipo: 'jugador' | 'troll';
  nombre: string;
  apellido: string;
  pais: string;
  rating: number;
  rareza: Rareza;
  etiqueta: string;
  dato: string;
  precioMinimo: number;
  img: string;
  pos: Pos;
  hueco: number;
  marco?: boolean;
  /** Ajuste de la foto (solo trolls): [x %, y %, escala]. */
  ajuste?: [number, number, number];
}

export interface FichaEquipo extends CartaVista {
  pagado: number;
}

export interface JugadorSala {
  id: string;
  nombre: string;
  avatar: string;
  color: string;
  conectado: boolean;
  saldo: number;
  skips: number;
  /** Lo que debe guardar para completar su equipo. */
  reserva: number;
  /** Tope de oferta en la carta actual (saldo − reserva). */
  tope: number;
  equipo: (FichaEquipo | null)[];
  gastado: number;
  /** Modo tragos: trolls que le tocaron y tragos acumulados. */
  trolls: number;
  tragos: number;
}

export type EstadoCartaRonda = 'espera' | 'actual' | 'vendida' | 'pasada' | 'salteada' | 'sobrante';

export interface CartaRondaVista {
  estado: EstadoCartaRonda;
  compradorId?: string;
  rareza?: Rareza;
  nombre?: string;
  img?: string;
  precio?: number;
}

export interface RondaVista {
  indice: number; // 0-based
  total: number;
  hueco: number;
  pos: Pos;
  cartas: CartaRondaVista[];
  /** Participantes que aún no compraron en esta ronda. */
  pendientes: string[];
  /** Cuántas cartas se pueden descartar todavía (restantes − pendientes). */
  sobran: number;
  muestra?: string[];
}

export interface OfertaVista {
  pid: string;
  precio: number;
  t: number;
}

export interface CartaActualVista {
  uid: string;
  img: string;
  pos: Pos;
  precioMinimo: number;
  precio: number;
  liderId: string | null;
  ofertas: OfertaVista[];
  /** Momento (reloj del servidor) en que vence la fase actual. */
  vence: number;
  /** Duración total de la fase actual, para dibujar el anillo. */
  duracion: number;
  desenlace?: Desenlace;
  compradorId?: string;
  pagado?: number;
  salteadaPor?: string;
  ruleta?: { candidatos: string[]; ganador: string; liquidacion: boolean };
  /** Modo tragos: cuántos tragos toma el comprador por este troll (1, 2, 3…) y el total que lleva. */
  tragos?: number;
  tragosTotal?: number;
  /** Presente desde la fase 'revela'. */
  revelada?: CartaVista;
}

export interface Historial {
  ronda: number;
  desenlace: Desenlace;
  carta: CartaVista;
  compradorId?: string;
  precio?: number;
  t: number;
  tragos?: number;
}

export interface Premio {
  clave: string;
  titulo: string;
  detalle: string;
  pid: string;
}

/** Puesto en la tabla final: menos trolls es mejor; si empatan, gana quien gastó menos. Sin puntajes ni medias. */
export interface PuestoFinal {
  pid: string;
  trolls: number;
  gastado: number;
  /** Fichas que consiguió (11 si completó el equipo). */
  fichas: number;
  tragos: number;
}

/** Votación opcional del mejor equipo (la abre el anfitrión en la pantalla final). */
export interface VotoFinalVista {
  abierta: boolean;
  /** Quiénes ya votaron (no a quién). */
  votaron: string[];
  /** Al cerrarse: votos por participante y el ganador (empate: el mejor ubicado en la tabla). */
  conteo: Record<string, number> | null;
  ganador: string | null;
}

export interface MensajeTicker {
  id: number;
  texto: string;
  tipo: 'auto' | 'manual' | 'sistema';
  fijo?: boolean;
}

export interface EstadoPublico {
  codigo: string;
  fase: Fase;
  pausa: boolean;
  /** Si está en pausa, ms que le quedaban a la fase. */
  pausaResto?: number;
  ajustes: Ajustes;
  anfitrionId: string | null;
  jugadores: JugadorSala[];
  ronda: RondaVista | null;
  carta: CartaActualVista | null;
  /** Imagen de la carta siguiente, para precargar. */
  proximaImg?: string;
  historial: Historial[];
  ticker: MensajeTicker[];
  /** Vencimiento de fases sin carta (intro, ronda, finronda). */
  vence: number;
  duracion: number;
  semilla?: number;
  final?: { puestos: PuestoFinal[]; premios: Premio[] };
  /** Cartas que nadie llegó a ver en la ronda recién terminada. */
  sobrantes?: CartaVista[];
  trollsDisponibles: number;
  /** Panel que el anfitrión está mostrando a todos (TV y celulares). */
  panel: 'equipos' | 'saldos' | null;
  /** Resultados: equipo elegido por el anfitrión (null = rotación automática cada 15 s desde finalDesde). */
  finalVista: string | null;
  finalDesde: number;
  votoFinal: VotoFinalVista | null;
}

// ───────────────────────── Eventos efímeros (disparan animaciones) ─────────────────────────

export type MotivoRechazo = 'superado' | 'tarde' | 'sin_saldo' | 'ya_compraste' | 'ya_lideras' | 'pausa' | 'no_sobran' | 'sin_skips' | 'hay_ofertas';

export type Evento =
  | { e: 'oferta'; pid: string; precio: number }
  | { e: 'rechazo'; pid: string; motivo: MotivoRechazo }
  | { e: 'entra'; pid: string }
  | { e: 'sale'; pid: string }
  | { e: 'ticker'; msg: MensajeTicker }
  | { e: 'expulsado'; pid: string };

// ───────────────────────── Protocolo WebSocket ─────────────────────────

export type MsgCliente =
  | { t: 'hola'; clave: string; rol: 'jugador' | 'escenario'; v?: number }
  | { t: 'entrar'; nombre: string; avatar: string }
  | { t: 'ajustes'; ajustes: Partial<Ajustes> }
  | { t: 'empezar' }
  | { t: 'ofertar'; uid: string; monto?: number }
  | { t: 'saltear'; uid: string }
  | { t: 'pausa'; on: boolean }
  | { t: 'panel'; on: boolean; cual?: 'equipos' | 'saldos' }
  | { t: 'expulsar'; pid: string }
  | { t: 'anfitrion'; pid: string }
  | { t: 'revancha' }
  | { t: 'salir' }
  | { t: 'verEquipo'; pid: string | null }
  | { t: 'votacionFinal'; on: boolean }
  | { t: 'votoFinal'; pid: string }
  | { t: 'terminar' }
  | { t: 'ping'; t0: number };

export type MsgServidor =
  | { t: 'bienvenida'; tu: string | null; anfitrion: boolean; ahora: number }
  | { t: 'recargar' }
  | { t: 'estado'; s: EstadoPublico; ev: Evento[]; ahora: number }
  | { t: 'pong'; t0: number; ahora: number }
  | { t: 'error'; codigo: string; texto: string };

export const MAX_PARTICIPANTES = 10;
export const COLORES_EQUIPO = ['#ff5a3c', '#2f8bff', '#ffd400', '#19d38a', '#ff66c4', '#ff9d1c', '#7de3ff', '#c8f03c', '#b79cff', '#f4efe2'];

/**
 * Trolls por ronda según la cantidad de participantes (aleatorio dentro del rango):
 * 3 → 1 · 4–5 → 1–2 · 6 → 1–3 · 7 → 2–3 · 8–9 → 2–4 · 10 → 3–5.
 */
export function rangoTrolls(participantes: number): { min: number; max: number } {
  const min = Math.max(1, Math.floor((participantes - 1) / 3));
  const max = Math.max(min, Math.floor(participantes / 2));
  return { min, max };
}

/**
 * Versión del protocolo de los clientes. Una página abierta desde antes de una publicación que
 * cambie la forma de conectarse (p. ej. una TV que quedó prendida) se corta: si no, con su latido
 * viejo mantendría la sala despierta todo el día. Los clientes nuevos la mandan en 'hola' / `?v=`.
 */
export const PROTOCOLO = 2;
