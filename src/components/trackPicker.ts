/**
 * Elegir varias canciones de una vez, con buscador. Lo usa "Agregar canciones"
 * dentro de una lista: sin esto había que abrir el menú de cada canción.
 */

import { audioEngine } from '../services/audioEngine';
import { mountOverlay } from './dialogs';
import { escapeHtml, escapeAttr, normalize, pluralTracks } from '../utils/text';
import { qs, qsa } from '../utils/dom';
import type { Track } from '../types';

/** Filas que se pintan por vez: una biblioteca grande trabaría la hoja. */
const PAGE = 100;

const icons = {
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  note: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
};

/** @returns las claves elegidas, en el orden en que se tocaron, o null si se canceló */
export function showTrackPicker(title: string, tracks: Track[]): Promise<string[] | null> {
  return new Promise<string[] | null>((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'action-sheet-overlay';
    overlay.innerHTML = `
      <div class="action-sheet">
        <div class="queue-head">
          <div>
            <div class="action-sheet-title">Agregar canciones</div>
            <div class="action-sheet-sub">${escapeHtml(title)}</div>
          </div>
          <button type="button" class="queue-clear" data-role="all"></button>
        </div>
        <input type="text" class="musik-dialog-input" aria-label="Buscar canciones para agregar" placeholder="Buscar canción, artista o álbum..." autocomplete="off">
        <div class="queue-list picker-list"></div>
        <button type="button" class="picker-confirm" data-role="ok"></button>
        <button type="button" class="action-sheet-item action-cancel">Cancelar</button>
      </div>
    `;

    const { close } = mountOverlay(overlay, resolve as (result: unknown) => void);
    const listEl = qs(overlay, '.picker-list');
    const input = qs<HTMLInputElement>(overlay, '.musik-dialog-input');
    const allBtn = qs<HTMLButtonElement>(overlay, '[data-role="all"]');
    const okBtn = qs<HTMLButtonElement>(overlay, '[data-role="ok"]');

    // Un Set recuerda el orden en que se agregaron las cosas.
    const chosen = new Set<string>();
    let matches = tracks;
    let shown = PAGE;

    const allChosen = () => matches.length > 0 && matches.every((t) => chosen.has(t.key));

    function paintState() {
      for (const row of qsa(listEl, '[data-key]')) {
        const selected = chosen.has(row.dataset.key ?? '');
        row.classList.toggle('selected', selected);
        row.setAttribute('aria-pressed', String(selected));
      }
      allBtn.textContent = allChosen() ? 'Ninguna' : 'Todas';
      allBtn.classList.toggle('hidden', matches.length === 0);
      okBtn.disabled = chosen.size === 0;
      okBtn.textContent = chosen.size ? `Agregar ${pluralTracks(chosen.size)}` : 'Elegí canciones';
    }

    function paintList() {
      listEl.innerHTML = matches.length
        ? matches
            .slice(0, shown)
            .map(
              (t) => `
          <button type="button" class="queue-item picker-item" data-key="${escapeAttr(t.key)}">
            <div class="queue-artwork">${
              t.artworkUrl
                ? `<img src="${escapeAttr(t.artworkUrl)}" alt="" loading="lazy">`
                : icons.note
            }</div>
            <div class="queue-info">
              <div class="queue-title">${escapeHtml(t.title)}</div>
              <div class="queue-artist">${escapeHtml(t.artist)} · ${audioEngine.formatTime(t.duration || 0)}</div>
            </div>
            <span class="picker-check">${icons.check}</span>
          </button>`
            )
            .join('') +
          (matches.length > shown
            ? '<button type="button" class="action-sheet-item action-cancel" data-more>Mostrar más</button>'
            : '')
        : '<div class="queue-empty">No hay resultados.</div>';

      for (const row of qsa(listEl, '[data-key]')) {
        row.addEventListener('click', () => {
          const key = row.dataset.key;
          if (!key) return;
          if (!chosen.delete(key)) chosen.add(key);
          paintState();
        });
      }
      listEl.querySelector('[data-more]')?.addEventListener('click', () => {
        const { scrollTop } = listEl;
        shown += PAGE;
        paintList();
        listEl.scrollTop = scrollTop;
      });
      paintState();
    }

    input.addEventListener('input', () => {
      const q = normalize(input.value.trim());
      matches = q
        ? tracks.filter((t) => [t.title, t.artist, t.album].some((v) => normalize(v).includes(q)))
        : tracks;
      shown = PAGE;
      listEl.scrollTop = 0;
      paintList();
    });

    allBtn.addEventListener('click', () => {
      const clear = allChosen();
      for (const t of matches) {
        if (clear) chosen.delete(t.key);
        else chosen.add(t.key);
      }
      paintState();
    });

    qs(overlay, '.action-sheet > .action-cancel').addEventListener('click', () => close(null));
    okBtn.addEventListener('click', () => close([...chosen]));

    paintList();
  });
}
