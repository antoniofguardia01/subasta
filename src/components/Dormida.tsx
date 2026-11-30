// Cartel de "sala dormida": tras una hora sin cambios el servidor cierra las conexiones para no gastar.
// La partida queda guardada; con un toque (o OK en la tele) se vuelve exactamente adonde estaba.
import { useEffect, useRef } from 'react';

function Luna() {
  return (
    <svg className="dormida-luna" viewBox="0 0 120 100" aria-hidden>
      <path className="dormida-luna-cara" d="M58 14a38 38 0 1 0 34 56A32 32 0 0 1 58 14z" />
      <circle className="dormida-luna-crater" cx="44" cy="62" r="5" />
      <circle className="dormida-luna-crater" cx="56" cy="78" r="3.2" />
      {/* Tres "z" dibujadas, cada una flota a su ritmo */}
      <polyline className="dormida-z" style={{ animationDelay: '0s' }} points="76,40 88,40 76,52 88,52" />
      <polyline className="dormida-z" style={{ animationDelay: '0.7s' }} points="90,22 99,22 90,31 99,31" />
      <polyline className="dormida-z" style={{ animationDelay: '1.4s' }} points="101,8 108,8 101,15 108,15" />
    </svg>
  );
}

const TEXTOS = {
  siesta: ['La sala se durmió', 'Nadie tocó nada en una hora y la apagamos para no gastar. Todo quedó guardado tal cual.'],
  sin_red: ['Se perdió la conexión', 'Hace rato que no logramos conectar con la sala. Todo quedó guardado: toca para intentar de nuevo.'],
} as const;

export function Dormida({ on, alVolver, motivo = 'siesta' }: { on: boolean; alVolver: () => void; motivo?: keyof typeof TEXTOS }) {
  const [titulo, texto] = TEXTOS[motivo];
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (on) boton.current?.focus({ preventScroll: true });
  }, [on]);
  return (
    <div className="dormida" data-on={on ? '1' : '0'} aria-hidden={!on} onClick={on ? alVolver : undefined}>
      <div className="dormida-caja" role="dialog" aria-label={titulo}>
        <Luna />
        <b>{titulo}</b>
        <span>{texto}</span>
        <button className="btn btn--acento" ref={boton} tabIndex={on ? 0 : -1} onClick={(e) => (e.stopPropagation(), alVolver())}>
          Volver a la sala
        </button>
      </div>
    </div>
  );
}
