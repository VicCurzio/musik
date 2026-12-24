/**
 * Los atajos de una sola tecla (Espacio, flechas, N, P, S, R) se pueden apagar:
 * a quien dicta o usa un teclado adaptado se le disparan solos (WCAG 2.1.4).
 *
 * Vive en memoria, además de en las preferencias, porque se consulta en cada
 * tecla y no puede esperar a IndexedDB.
 */
let enabled = true;

export function setShortcutsEnabled(value: boolean): void {
  enabled = value;
}

export function areShortcutsEnabled(): boolean {
  return enabled;
}

const SEEK_STEP = 10;
const SEEK_PAGE = 30;

/** A qué segundo lleva una tecla con el foco en la barra de la canción. Null: no es suya. */
export function seekTargetForKey(key: string, currentTime: number, duration: number): number | null {
  const targets: Record<string, number> = {
    ArrowRight: currentTime + SEEK_STEP,
    ArrowUp: currentTime + SEEK_STEP,
    ArrowLeft: currentTime - SEEK_STEP,
    ArrowDown: currentTime - SEEK_STEP,
    PageUp: currentTime + SEEK_PAGE,
    PageDown: currentTime - SEEK_PAGE,
    Home: 0,
    End: duration,
  };
  const target = targets[key];
  return target === undefined ? null : Math.max(0, Math.min(duration, target));
}
