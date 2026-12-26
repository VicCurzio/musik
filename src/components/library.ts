import { audioEngine } from '../services/audioEngine';
import { parseMetadata } from '../services/metadataParser';
import { isWmaFile, releaseTranscoder, transcodeWma } from '../services/transcoder';
import {
  persistTracks,
  getPlaylists,
  createPlaylist,
  renamePlaylist,
  deletePlaylist,
  addTrackKeyToPlaylist,
  addTrackKeysToPlaylist,
  removeTrackKeyFromPlaylist,
  moveTrackKeyInPlaylist,
  placeTrackKeyInPlaylist,
  removeTrack,
  updateTrackMeta,
  getFavoriteKeys,
  toggleFavorite,
  getSettings,
  saveSettings,
  requestPersistentStorage,
  relinkTrackKeys,
  wasStorageWarningShown,
  setStorageWarningShown,
  updateTrackPath,
} from '../services/libraryStore';
import { updateTrackGain } from '../services/libraryStore';
import {
  buildDemoTracks,
  slugsToKeys,
  DEMO_PLAYLIST,
  DEMO_FAVORITE_SLUGS,
  DEMO_TRACK_COUNT,
  DEMO_TRACK_KEYS,
} from '../services/demoTracks';
import { collectSidecars, basePathOf, folderOf } from '../services/lyrics';
import { enqueueLoudnessAnalysis } from '../services/loudness';
import {
  SMART_LISTS,
  buildSmartList,
  forgetTrack,
  getPlayCount,
  applyResumeSeek,
} from '../services/stats';
import { findMatchingKey, getTrackKey, indexKeys, getTopLevelFolder, trackBelongsToFolder } from '../utils/trackKey';
import { normalize, compareText, escapeHtml, escapeAttr, pluralTracks } from '../utils/text';
import { overlayRoot } from '../utils/overlayRoot';
import { showSheet, showConfirm, showPrompt, showForm, closeAllOverlays } from './dialogs';
import { showTrackPicker } from './trackPicker';
import { showToast } from '../main';
import { closestFrom, qs, qsa, qsOrNull } from '../utils/dom';
import type { Playlist, SortMode, Track } from '../types';
import type { SheetItem } from './dialogs';

const CHUNK_SIZE = 60;
/** What identifies a row after the list is painted again. */
const ROW_IDS = ['data-id', 'data-playlist', 'data-group', 'data-folder', 'data-smart'];
/** Songs saved at a time while importing: what is saved survives an interruption. */
const IMPORT_BATCH = 25;

const TABS = [
  { id: 'all', label: 'Todas' },
  { id: 'favorites', label: 'Favoritos' },
  { id: 'lists', label: 'Mis listas' },
  { id: 'smart', label: 'Automáticas' },
  { id: 'artists', label: 'Artistas' },
  { id: 'albums', label: 'Álbumes' },
  { id: 'genres', label: 'Géneros' },
  { id: 'folders', label: 'Carpetas' },
];

/** Extra automatic lists that need the whole library, not a single field. */
const EXTRA_SMART_LISTS = {
  duplicates: { name: 'Posibles duplicadas', hint: 'Mismo título y artista' },
};

/** El orden elegido llega como texto desde la hoja de opciones. */
function isSortMode(value: string): value is SortMode {
  return value === 'title' || value === 'artist' || value === 'album' || value === 'recent';
}

const SORTS: Record<SortMode, string> = {
  title: 'Título',
  artist: 'Artista',
  album: 'Álbum',
  recent: 'Agregadas recientemente',
};

/** Dónde está parado el usuario dentro de la biblioteca. */
interface LibraryRoute {
  type: 'root' | 'folder' | 'playlist' | 'artist' | 'album' | 'genre' | 'smart';
  tab: string;
  value: string | null;
}

let containerRef: HTMLElement | null = null;
let overlayRef: HTMLElement | null = null;
let searchQuery = '';
/** What was typed on the tabs, kept for when the user comes back from a folder or list. */
let rootQuery = '';
let sortMode: SortMode = 'title';
let playlistsCache: Playlist[] = [];
let favoriteKeys = new Set<string>();

let route: LibraryRoute = { type: 'root', tab: 'all', value: null };

/** Tracks currently on screen, used for surgical "now playing" updates. */
let renderedTracks: Track[] = [];
/** The stored library could not be read: it is not empty, it is out of reach. */
let libraryUnavailable = false;
/** One import at a time: two at once would save the same song twice. */
let importing = false;
let chunkObserver: IntersectionObserver | null = null;

const svgs = {
  folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
  list: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`,
  more: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>`,
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>`,
  play: `<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"/></svg>`,
  note: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  sparkles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/></svg>`,
  heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1L12 21l7.7-7.6 1.1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>`,
  heartFilled: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1L12 21l7.7-7.6 1.1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>`,
  artist: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  album: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>`,
  grip: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="9" x2="19" y2="9"/><line x1="5" y1="15" x2="19" y2="15"/></svg>`,
  sort: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="18" x2="9" y2="18"/></svg>`,
  genre: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
};

/** What to call a group when the tag is missing. */
const GROUP_FALLBACK: Record<string, string> = {
  artist: 'Artista desconocido',
  album: 'Álbum desconocido',
  genre: 'Sin género',
};

// ---------------------------------------------------------------------------
// Mount
// ---------------------------------------------------------------------------

/**
 * @param {HTMLElement} container
 * @param {string[]} params — from the hash: ['folder', 'Rock'], ['tab', 'albums'], …
 */
function createImportOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'import-overlay';
  overlay.innerHTML = `
    <div class="import-progress">
      <div class="spinner"></div>
      <div class="import-text">Procesando archivos...</div>
      <div class="import-detail">Preparando tu música</div>
    </div>
  `;
  overlayRoot().appendChild(overlay);
  return overlay;
}

/** Called at startup when the database cannot be read. */
export function markLibraryUnavailable(): void {
  libraryUnavailable = true;
}

export function isLibraryUnavailable(): boolean {
  return libraryUnavailable;
}

/**
 * Import files that did not come from the picker: opened with Musik from the
 * file manager, or shared into the app. Works even if the library view is not
 * the one on screen.
 * @param {File[]|FileList} files
 */
export async function importExternalFiles(files: File[] | FileList): Promise<void> {
  const ownOverlay = !overlayRef;
  const overlay = overlayRef || createImportOverlay();

  try {
    await handleImport(files, overlay);
  } finally {
    if (ownOverlay) overlay.remove();
  }
}

export function renderLibrary(container: HTMLElement, params: string[] = []): void {
  containerRef = container;
  route = parseRoute(params);

  const overlay = createImportOverlay();
  overlayRef = overlay;

  const isRoot = route.type === 'root';
  // "rock" finds the Rock folder, but would then hide every song inside it.
  searchQuery = isRoot ? rootQuery : '';

  const libraryView = document.createElement('div');
  libraryView.className = 'library-view fade-in';
  libraryView.innerHTML = `
    <div class="library-header">
      <h1>Biblioteca</h1>
      <div class="subtitle" id="track-count">${pluralTracks(audioEngine.tracks.length)}</div>
    </div>

    ${
      isRoot
        ? `
    <div class="import-row">
      <button type="button" data-picks="filePicker" class="btn-import btn-import-secondary">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        Archivos
      </button>
      <button type="button" data-picks="folderPicker" class="btn-import">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
        Carpeta
      </button>
      <input type="file" id="filePicker" class="hidden-input" accept="audio/*,image/*,.mp3,.wma,.wav,.ogg,.flac,.m4a,.aac,.lrc" multiple>
      <input type="file" id="folderPicker" class="hidden-input" webkitdirectory directory multiple>
    </div>`
        : ''
    }

    <div class="search-row">
      <div class="search-bar library-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="searchInput" aria-label="Buscar en la biblioteca" placeholder="Buscar canción, artista o álbum...">
      </div>
      <button type="button" class="btn-sort" id="btnSort" aria-label="Ordenar">${svgs.sort}</button>
    </div>

    ${
      isRoot
        ? `<div class="library-tabs" id="libraryTabs">
            ${TABS.map(
              (t) =>
                `<button type="button" class="library-tab${
                  t.id === route.tab ? ' active' : ''
                }" aria-pressed="${t.id === route.tab}" data-tab="${t.id}">${t.label}</button>`
            ).join('')}
          </div>`
        : ''
    }

    <div id="libraryBreadcrumb" class="library-breadcrumb hidden"></div>
    <div class="track-list" id="trackList"></div>
  `;

  container.appendChild(libraryView);

  if (isRoot) {
    // Los dos selectores de archivo se limpian despues de usarlos: si no,
    // elegir la misma carpeta dos veces seguidas no dispara el evento.
    for (const id of ['#filePicker', '#folderPicker']) {
      qs<HTMLInputElement>(libraryView, id).addEventListener('change', (e) => {
        const picker = e.currentTarget as HTMLInputElement;
        if (picker.files) void handleImport(picker.files, overlay);
        picker.value = '';
      });
    }

    // Buttons and not labels: a label cannot be reached with the keyboard.
    for (const btn of qsa(libraryView, '[data-picks]')) {
      btn.addEventListener('click', () => qs(libraryView, `#${btn.dataset.picks}`).click());
    }

    for (const btn of qsa(libraryView, '.library-tab')) {
      btn.addEventListener('click', () => {
        // replace: tapping through tabs should not fill up the back stack
        window.__musikNavigate('library', ['tab', btn.dataset.tab], { replace: true });
      });
    }
  }

  const searchInput = qs<HTMLInputElement>(libraryView, '#searchInput');
  searchInput.value = searchQuery;
  searchInput.addEventListener('input', (e) => {
    searchQuery = (e.currentTarget as HTMLInputElement).value;
    if (isRoot) rootQuery = searchQuery;
    renderContent();
  });

  qs(libraryView, '#btnSort').addEventListener('click', openSortMenu);

  audioEngine.on('queueChange', onQueueChange);
  audioEngine.on('trackChange', onPlaybackChange);
  audioEngine.on('stateChange', onPlaybackChange);

  loadState()
    .catch((err) => {
      console.error('No se pudo leer la biblioteca:', err);
      markLibraryUnavailable();
    })
    .then(() => renderContent());
}

function parseRoute(params: string[]): LibraryRoute {
  const [head, value] = params;

  if (head === 'tab') {
    const tab = value && TABS.some((t) => t.id === value) ? value : 'all';
    return { type: 'root', tab, value: null };
  }
  const valor = value ?? null;
  if (head === 'folder') return { type: 'folder', tab: 'folders', value: valor };
  if (head === 'playlist') return { type: 'playlist', tab: 'lists', value: valor };
  if (head === 'artist') return { type: 'artist', tab: 'artists', value: valor };
  if (head === 'album') return { type: 'album', tab: 'albums', value: valor };
  if (head === 'genre') return { type: 'genre', tab: 'genres', value: valor };
  if (head === 'smart') return { type: 'smart', tab: 'smart', value: valor };

  return { type: 'root', tab: 'all', value: null };
}

async function loadState() {
  const [playlists, favorites, settings] = await Promise.all([
    getPlaylists(),
    getFavoriteKeys(),
    getSettings(),
  ]);
  playlistsCache = playlists;
  favoriteKeys = new Set(favorites);
  sortMode = settings.sortMode || 'title';

  // Every playlist edit goes through here: if it is the one playing, what comes
  // next has to match what is on screen.
  const playing = playlists.find((p) => p.id === audioEngine.scopePlaylistId);
  if (playing) {
    audioEngine.updatePlaylistScope(playing.id, audioEngine.getIndicesByKeys(playing.trackKeys));
  }
}

// A track was added or removed: the list itself changed.
function onQueueChange() {
  renderContent();
}

// Only the playing/paused state changed: patch the DOM instead of rebuilding
// the whole list (which used to reset the scroll position on every tap).
function onPlaybackChange() {
  updatePlayingState();
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

function isAudioFile(file: File): boolean {
  const n = file.name.toLowerCase();
  return /\.(mp3|wav|ogg|flac|m4a|aac|wma)$/i.test(n) || file.type.startsWith('audio/');
}

export async function handleImport(
  fileList: File[] | FileList,
  overlay: HTMLElement
): Promise<void> {
  if (libraryUnavailable) {
    showToast('No pudimos abrir tu biblioteca: reintentá antes de importar', 'error');
    return;
  }
  if (importing) {
    showToast('Esperá a que termine la importación en curso', 'error');
    return;
  }

  const all: File[] = Array.from(fileList);
  const files = all.filter(isAudioFile);

  if (!files.length) {
    showToast('No se encontraron archivos de audio', 'error');
    return;
  }

  importing = true;
  overlay.classList.add('visible');
  try {
    await importFiles(all, files, overlay);
    await relinkTrackKeys(audioEngine.tracks.map((t) => t.key));
  } catch (err) {
    console.error('Error importando:', err);
    showToast('No se pudo completar la importación', 'error');
  } finally {
    // Whatever happens, never leave the spinner covering the app.
    importing = false;
    releaseTranscoder();
    overlay.classList.remove('visible');
    // The screen it belonged to is gone (the user went back meanwhile).
    if (overlay !== overlayRef) overlay.remove();
  }

  await loadState();
  renderContent();
}

async function importFiles(all: File[], files: File[], overlay: HTMLElement): Promise<void> {
  const textEl = qs(overlay, '.import-text');
  const detailEl = qs(overlay, '.import-detail');

  // Anything that came along with the songs: .lrc lyrics and folder covers.
  textEl.textContent = 'Revisando la carpeta...';
  detailEl.textContent = 'Letras y carátulas';
  const { lyricsByBase, coverByFolder } = await collectSidecars(all.filter((f) => !isAudioFile(f)));

  const newTracks: Track[] = [];
  let failed = 0;
  const existingKeys = new Set(audioEngine.tracks.map((t) => t.key));
  const existingIndex = indexKeys(existingKeys);
  let processed = 0;
  let batch: Track[] = [];
  let savedCount = 0;
  let saved = true;

  const flush = async () => {
    if (!batch.length) return;
    const tracks = batch;
    batch = [];
    newTracks.push(...tracks);
    audioEngine.addTracks(tracks);
    if (!saved) return;
    try {
      await persistTracks(tracks);
      savedCount += tracks.length;
    } catch (err) {
      // Usually a full phone: they play now, but will be gone on the next open.
      console.error('No se pudieron guardar las canciones:', err);
      saved = false;
    }
  };

  for (const file of files) {
    processed++;
    textEl.textContent = `Procesando ${processed} de ${files.length}...`;
    detailEl.textContent = file.webkitRelativePath || file.name;

    const key = getTrackKey(file);
    if (existingKeys.has(key)) continue;

    // The same file, imported before some other way.
    const matchingKey = findMatchingKey(key, existingIndex);
    if (matchingKey) {
      const known = audioEngine.tracks.find((t) => t.key === matchingKey);
      if (known && !known.relativePath && file.webkitRelativePath) {
        await updateTrackPath(known.id, file.webkitRelativePath);
        known.relativePath = file.webkitRelativePath;
      }
      continue;
    }

    let blob: Blob = file;
    if (isWmaFile(file)) {
      detailEl.textContent = `Transcodificando: ${file.name}`;
      try {
        const wav = await transcodeWma(file, (prog: number) => {
          detailEl.textContent = `WMA ${prog}% — ${file.name}`;
        });
        // With its real name, or sharing it would send a WAV called .mp3
        blob = new File([wav], file.name.replace(/\.wma$/i, '') + '.wav', { type: wav.type });
      } catch (err) {
        console.error('WMA transcode error', err);
        failed++;
        continue;
      }
    }

    const meta = await parseMetadata(file);

    // No embedded art? Fall back to the cover image sitting in the folder.
    let { artworkBlob, artworkUrl } = meta;
    if (!artworkBlob) {
      const cover = coverByFolder.get(folderOf(file));
      if (cover) {
        artworkBlob = cover;
        artworkUrl = URL.createObjectURL(cover);
      }
    }

    batch.push({
      id: crypto.randomUUID(),
      key,
      relativePath: file.webkitRelativePath || '',
      file: blob,
      objectUrl: null,
      title: meta.title,
      artist: meta.artist,
      album: meta.album,
      genre: meta.genre,
      year: meta.year,
      trackNo: meta.trackNo,
      discNo: meta.discNo,
      duration: meta.duration,
      artworkUrl,
      artworkBlob,
      lyrics: lyricsByBase.get(basePathOf(file)) || null,
      addedAt: Date.now(),
    });
    existingKeys.add(key);
    if (batch.length >= IMPORT_BATCH) await flush();
  }
  await flush();

  if (newTracks.length) {
    const isProtected = await requestPersistentStorage();
    const warnUnprotected = !isProtected && !(await wasStorageWarningShown());

    // Levelling runs afterwards, in the background: it decodes each file, which
    // is far too slow to keep the import spinner up for.
    enqueueLoudnessAnalysis(newTracks, async (track, result) => {
      await updateTrackGain(track.id, result.gainDb);
    });

    if (!saved) {
      showToast(
        `Se guardaron ${savedCount} de ${newTracks.length}: revisá si queda espacio. El resto suena hasta cerrar la app`,
        'error'
      );
      return;
    }

    if (warnUnprotected) await setStorageWarningShown();

    const withLyrics = newTracks.filter((t) => t.lyrics).length;
    showToast(
      `${pluralTracks(newTracks.length)} agregada${newTracks.length === 1 ? '' : 's'}` +
        (withLyrics ? ` · ${withLyrics} con letra` : '') +
        (failed ? ` · ${failed} sin poder leer` : '') +
        (warnUnprotected
          ? '. El navegador podría borrarlas si falta espacio: instalá la app o activá la protección en Ajustes'
          : '')
    );
  } else if (failed) {
    showToast(`No se pudo leer ${pluralTracks(failed)}`, 'error');
  } else {
    showToast('No hay canciones nuevas (ya estaban importadas)', 'error');
  }
}

/**
 * Deja la playlist y los favoritos de ejemplo armados, para que las pestañas
 * "Mis listas" y "Favoritos" tengan algo que mostrar. Idempotente: si la
 * playlist ya existe no se duplica.
 */
async function seedDemoExtras() {
  const playlists = await getPlaylists();
  if (!playlists.some((p) => p.name === DEMO_PLAYLIST.name)) {
    const playlist = await createPlaylist(DEMO_PLAYLIST.name);
    for (const key of slugsToKeys(DEMO_PLAYLIST.slugs)) {
      await addTrackKeyToPlaylist(playlist.id, key);
    }
  }

  const favorites = await getFavoriteKeys();
  for (const key of slugsToKeys(DEMO_FAVORITE_SLUGS)) {
    if (!favorites.includes(key)) await toggleFavorite(key);
  }
}

/**
 * Sintetiza y agrega la biblioteca de ejemplo. Funciona aunque la vista de
 * biblioteca no esté montada (la usa el arranque con `?demo=1`).
 * @param {{silent?: boolean}} [options] — `silent` evita el toast, para el arranque automático
 * @returns {Promise<number>} cuántas pistas se agregaron
 */
export async function loadDemoLibrary({ silent = false } = {}) {
  if (libraryUnavailable || importing) return 0;

  const existingKeys = new Set(audioEngine.tracks.map((t) => t.key));
  if (DEMO_TRACK_KEYS.every((key) => existingKeys.has(key))) {
    if (!silent) showToast('Las canciones de ejemplo ya están en tu biblioteca', 'error');
    return 0;
  }

  const ownOverlay = !overlayRef;
  const overlay = overlayRef || createImportOverlay();

  importing = true;
  overlay.classList.add('visible');
  const textEl = qs(overlay, '.import-text');
  const detailEl = qs(overlay, '.import-detail');
  textEl.textContent = 'Creando canciones de ejemplo...';
  detailEl.textContent = `0 de ${DEMO_TRACK_COUNT}`;

  try {
    const demoTracks = await buildDemoTracks(
      ({ done, total, title }) => {
        detailEl.textContent = title ? `${title} — ${done + 1} de ${total}` : `${done} de ${total}`;
      },
      { skipKeys: existingKeys }
    );

    if (!demoTracks.length) return 0;

    audioEngine.addTracks(demoTracks);
    await persistTracks(demoTracks);
    await seedDemoExtras();
    enqueueLoudnessAnalysis(demoTracks, async (track, result) => {
      await updateTrackGain(track.id, result.gainDb);
    });

    if (!silent) {
      showToast(`${pluralTracks(demoTracks.length)} de ejemplo agregada${demoTracks.length === 1 ? '' : 's'}`);
    }
    return demoTracks.length;
  } catch (err) {
    console.error('Error creando las canciones de ejemplo:', err);
    showToast('No se pudieron crear las canciones de ejemplo', 'error');
    return 0;
  } finally {
    importing = false;
    overlay.classList.remove('visible');
    if (ownOverlay || overlay !== overlayRef) overlay.remove();
    if (containerRef) {
      await loadState();
      renderContent();
    }
  }
}

async function handleLoadDemoTracks() {
  await loadDemoLibrary();
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/** Repaint, leaving the keyboard focus on the same row it was on. */
function renderContent() {
  if (!containerRef) return;

  const focused = document.activeElement;
  if (!focused || !qsOrNull(containerRef, '#trackList')?.contains(focused)) {
    paintContent();
    return;
  }

  const row = focused.closest<HTMLElement>('.track-item, .folder-item');
  const attribute = row?.getAttributeNames().find((name) => ROW_IDS.includes(name));
  const rowSelector =
    row && attribute ? `[${attribute}="${CSS.escape(row.getAttribute(attribute) ?? '')}"] ` : '';
  const selector = focused.id ? `#${focused.id}` : `${rowSelector}.${focused.classList[0]}`;

  paintContent();
  const target = rowSelector || focused.id ? qsOrNull(containerRef, selector) : null;
  (target ?? document.getElementById('view-container'))?.focus({ preventScroll: true });
}

function paintContent() {
  if (!containerRef) return;

  updateTrackCount();
  renderBreadcrumb();

  const listEl = qsOrNull(containerRef, '#trackList');
  if (!listEl) return;

  disconnectChunkObserver();

  if (libraryUnavailable) {
    listEl.innerHTML = `
      <div class="empty-library">
        <div class="empty-icon">${svgs.note}</div>
        <h2>No pudimos abrir tu biblioteca</h2>
        <p>No borramos nada: el navegador no nos dejó leerla. Probá de nuevo o cerrá y volvé a abrir la app.</p>
        <button type="button" class="btn-demo-primary" id="btnRetryLibrary">Reintentar</button>
      </div>
    `;
    qs(listEl, '#btnRetryLibrary').addEventListener('click', () => window.location.reload());
    return;
  }

  if (route.type === 'root') {
    renderRootTab(listEl);
    return;
  }

  if (route.type === 'playlist') {
    renderPlaylistTracks(listEl, route.value);
    return;
  }

  const tracks = currentScopeTracks();
  if (!tracks.length && route.type === 'smart') {
    renderEmptySmartList(listEl);
    return;
  }

  renderTrackItems(listEl, tracks);
}

function renderRootTab(listEl: HTMLElement) {
  switch (route.tab) {
    case 'favorites':
      renderFavorites(listEl);
      break;
    case 'smart':
      renderSmartLists(listEl);
      break;
    case 'artists':
      renderGroupList(listEl, 'artist', svgs.artist, 'Sin artistas', 'Importa música con etiquetas para verla agrupada por artista.');
      break;
    case 'albums':
      renderGroupList(listEl, 'album', svgs.album, 'Sin álbumes', 'Importa música con etiquetas para verla agrupada por álbum.');
      break;
    case 'genres':
      renderGroupList(listEl, 'genre', svgs.genre, 'Sin géneros', 'Tus archivos no traen la etiqueta de género, o todavía no importaste nada.');
      break;
    case 'folders':
      renderFolderList(listEl);
      break;
    case 'lists':
      renderPlaylistList(listEl);
      break;
    default:
      renderAllTracks(listEl);
  }
}

function noResultsHtml(): string {
  return `<div class="empty-library"><p>No hay resultados para "${escapeHtml(searchQuery)}"</p></div>`;
}

function matchesSearch(name: string): boolean {
  return !searchQuery.trim() || normalize(name).includes(normalize(searchQuery.trim()));
}

function renderEmptySmartList(listEl: HTMLElement) {
  const meta = smartListMeta(route.value);
  listEl.innerHTML = `
    <div class="empty-library">
      <div class="empty-icon">${svgs.sparkles}</div>
      <h2>${escapeHtml(meta?.name || 'Lista vacía')}</h2>
      <p>Todavía no hay canciones que entren en esta lista.</p>
    </div>
  `;
}

/** The automatic lists: no setup, they fill themselves from your listening. */
function renderSmartLists(listEl: HTMLElement) {
  const entries = [
    ...Object.entries(SMART_LISTS),
    ...Object.entries(EXTRA_SMART_LISTS),
  ].filter(([, meta]) => matchesSearch(meta.name));

  if (!entries.length) {
    listEl.innerHTML = noResultsHtml();
    return;
  }

  listEl.innerHTML = entries
    .map(([id, meta]) => {
      const count = smartListTracks(id).length;
      return `
      <div class="folder-item" data-smart="${escapeAttr(id)}">
        <div class="folder-icon smart-icon">${svgs.sparkles}</div>
        <button type="button" class="folder-info row-open">
          <span class="folder-name">${escapeHtml(meta.name)}</span>
          <span class="folder-count">${count ? pluralTracks(count) : meta.hint}</span>
        </button>
        <button type="button" class="folder-play-btn" data-smart-play="${escapeAttr(
          id
        )}" aria-label="Reproducir">${svgs.play}</button>
      </div>`;
    })
    .join('');

  qsa(listEl, '[data-smart]').forEach((item) => {
    item.addEventListener('click', (e) => {
      if (closestFrom(e, '.folder-play-btn')) return;
      window.__musikNavigate('library', ['smart', item.dataset.smart]);
    });
  });

  qsa(listEl, '[data-smart-play]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const tracks = smartListTracks(btn.dataset.smartPlay ?? '');
      const indices = tracks.map((t) => audioEngine.findIndexByKey(t.key)).filter((i) => i !== -1);
      if (!indices.length) {
        showToast('Esa lista está vacía', 'error');
        return;
      }
      audioEngine.playScope(indices);
      window.__musikNavigate('player');
    });
  });
}

/** Metadatos de una lista automatica, sea de las normales o de las extra. */
function smartListMeta(id: string | null): { name: string; hint: string } | undefined {
  if (!id) return undefined;
  return SMART_LISTS[id] || (EXTRA_SMART_LISTS as Record<string, { name: string; hint: string }>)[id];
}

function smartListTracks(id: string): Track[] {
  if (id === 'duplicates') return findDuplicates(audioEngine.tracks);
  return buildSmartList(id, audioEngine.tracks);
}

/**
 * Songs that look like the same recording imported twice. Grouped by title +
 * artist so the user can listen and delete the copy they do not want.
 */
function findDuplicates(tracks: Track[]): Track[] {
  const groups = new Map();

  for (const track of tracks) {
    const signature = `${normalize(track.title)}|${normalize(track.artist)}`;
    if (!groups.has(signature)) groups.set(signature, []);
    groups.get(signature).push(track);
  }

  const result = [];
  for (const group of groups.values()) {
    if (group.length > 1) result.push(...group);
  }
  return result.sort((a, b) => compareText(a.title, b.title));
}

function updateTrackCount() {
  const countEl = containerRef && qsOrNull(containerRef, '#track-count');
  if (countEl) countEl.textContent = pluralTracks(audioEngine.tracks.length);
}

function renderBreadcrumb() {
  const el = containerRef && qsOrNull(containerRef, '#libraryBreadcrumb');
  if (!el) return;

  if (route.type === 'root') {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }

  const smartMeta = smartListMeta(route.value);
  const titles: Record<string, string> = {
    folder: route.value ?? '',
    artist: route.value ?? '',
    album: route.value ?? '',
    genre: route.value ?? '',
    smart: smartMeta?.name || 'Lista automática',
    playlist: playlistsCache.find((pl) => pl.id === route.value)?.name || 'Lista',
  };

  el.classList.remove('hidden');
  el.innerHTML = `
    <button type="button" class="breadcrumb-back" id="breadcrumbBack" aria-label="Volver">${svgs.back}</button>
    <span class="breadcrumb-title">${escapeHtml(titles[route.type] ?? '')}</span>
    <button type="button" class="btn-play-scope" id="btnPlayScope">${svgs.play} Reproducir</button>
  `;

  qs(el, '#breadcrumbBack').addEventListener('click', () => history.back());
  qs(el, '#btnPlayScope').addEventListener('click', () => playCurrentScope());
}

function playCurrentScope() {
  const tracks = currentScopeTracks();
  const indices = tracks.map((t) => audioEngine.findIndexByKey(t.key)).filter((i) => i !== -1);
  if (!indices.length) {
    showToast('No hay canciones disponibles', 'error');
    return;
  }
  audioEngine.playScope(indices, undefined, route.type === 'playlist' ? route.value : null);
  window.__musikNavigate('player');
}

/** The tracks the current drill-down represents, in display order. */
function currentScopeTracks() {
  switch (route.type) {
    case 'folder':
      return applySort(audioEngine.tracks.filter((t) => trackBelongsToFolder(t, route.value)));
    case 'artist':
      return applySort(audioEngine.tracks.filter((t) => t.artist === route.value));
    case 'album':
      // An album is the one place where the file order is wrong: it must run
      // in disc/track order, not alphabetically.
      return sortByTrackNumber(audioEngine.tracks.filter((t) => t.album === route.value));
    case 'genre':
      return applySort(audioEngine.tracks.filter((t) => (t.genre || 'Sin género') === route.value));
    case 'smart':
      return route.value ? smartListTracks(route.value) : [];
    case 'playlist': {
      const pl = playlistsCache.find((p) => p.id === route.value);
      if (!pl) return [];
      return pl.trackKeys
        .map((k) => audioEngine.tracks.find((track) => track.key === k))
        .filter((track): track is Track => track !== undefined);
    }
    default:
      return applySort(audioEngine.tracks);
  }
}

function renderAllTracks(listEl: HTMLElement) {
  if (audioEngine.tracks.length === 0) {
    listEl.innerHTML = `
      <div class="empty-library">
        <div class="empty-icon">${svgs.note}</div>
        <h2>Escuchá Musik ahora</h2>
        <p>Nueve canciones de ejemplo, con álbumes, carpetas y una lista ya armada. Se sintetizan en tu navegador: no se descarga ni un archivo.</p>
        <button type="button" class="btn-demo-primary" id="btnLoadDemo">${svgs.sparkles} Probar la demo</button>
        <p class="empty-hint">¿Tenés tu música acá? Importá <strong>Archivos</strong> o una <strong>Carpeta</strong> con los botones de arriba: queda guardada en el dispositivo y no hace falta reimportar.</p>
      </div>
    `;
    qs(listEl, '#btnLoadDemo').addEventListener('click', handleLoadDemoTracks);
    return;
  }

  renderTrackItems(listEl, applySort(audioEngine.tracks));
}

function renderFavorites(listEl: HTMLElement) {
  const tracks = applySort(audioEngine.tracks.filter((t) => favoriteKeys.has(t.key)));

  if (!tracks.length) {
    listEl.innerHTML = `
      <div class="empty-library">
        <div class="empty-icon">${svgs.heart}</div>
        <h2>Sin favoritos</h2>
        <p>Tocá el menú ⋮ de una canción y marcala como favorita para tenerla siempre a mano.</p>
      </div>
    `;
    return;
  }

  renderTrackItems(listEl, tracks);
}

/**
 * Group by a track field (artist / album) and list the groups.
 */
/** Los campos por los que se puede agrupar la biblioteca. */
type GroupField = 'artist' | 'album' | 'genre';

function renderGroupList(
  listEl: HTMLElement,
  field: GroupField,
  icon: string,
  emptyTitle: string,
  emptyText: string
): void {
  const groups = new Map();

  for (const track of audioEngine.tracks) {
    const name = track[field] || GROUP_FALLBACK[field] || 'Desconocido';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(track);
  }

  const filtered = [...groups.entries()].filter(([name]) => matchesSearch(name));

  if (!filtered.length && groups.size) {
    listEl.innerHTML = noResultsHtml();
    return;
  }

  if (!filtered.length) {
    listEl.innerHTML = `
      <div class="empty-library">
        <div class="empty-icon">${icon}</div>
        <h2>${escapeHtml(emptyTitle)}</h2>
        <p>${escapeHtml(emptyText)}</p>
      </div>
    `;
    return;
  }

  filtered.sort((a, b) => compareText(a[0], b[0]));

  listEl.innerHTML = filtered
    .map(
      ([name, tracks]) => `
    <div class="folder-item" data-group="${escapeAttr(name)}">
      <div class="folder-icon${field === 'album' ? ' album-icon' : ' artist-icon'}">${icon}</div>
      <button type="button" class="folder-info row-open">
        <span class="folder-name">${escapeHtml(name)}</span>
        <span class="folder-count">${pluralTracks(tracks.length)}</span>
      </button>
      <button type="button" class="folder-play-btn" data-group-play="${escapeAttr(
        name
      )}" aria-label="Reproducir">${svgs.play}</button>
    </div>`
    )
    .join('');

  qsa(listEl, '.folder-item').forEach((item) => {
    item.addEventListener('click', (e) => {
      if (closestFrom(e, '.folder-play-btn')) return;
      window.__musikNavigate('library', [field, item.dataset.group]);
    });
  });

  qsa(listEl, '[data-group-play]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const name = btn.dataset.groupPlay;
      const indices = audioEngine.tracks
        .map((t, i) => ((t[field] || GROUP_FALLBACK[field] || 'Desconocido') === name ? i : -1))
        .filter((i) => i >= 0);
      if (!indices.length) return;
      audioEngine.playScope(indices);
      window.__musikNavigate('player');
    });
  });
}

function renderFolderList(listEl: HTMLElement) {
  const folders = new Map();

  for (const track of audioEngine.tracks) {
    const name = getTopLevelFolder(track.relativePath);
    if (!name) continue;
    if (!folders.has(name)) folders.set(name, []);
    folders.get(name).push(track);
  }

  const filtered = [...folders.entries()].filter(([name]) => matchesSearch(name));

  if (!filtered.length && folders.size) {
    listEl.innerHTML = noResultsHtml();
    return;
  }

  if (!filtered.length) {
    listEl.innerHTML = `
      <div class="empty-library">
        <div class="empty-icon">${svgs.folder}</div>
        <h2>Sin carpetas</h2>
        <p>Usa <strong>Carpeta</strong> para importar tu música organizada (ej. Rock, Cumbia).</p>
      </div>
    `;
    return;
  }

  filtered.sort((a, b) => compareText(a[0], b[0]));

  listEl.innerHTML = filtered
    .map(
      ([name, tracks]) => `
    <div class="folder-item" data-folder="${escapeAttr(name)}">
      <div class="folder-icon">${svgs.folder}</div>
      <button type="button" class="folder-info row-open">
        <span class="folder-name">${escapeHtml(name)}</span>
        <span class="folder-count">${pluralTracks(tracks.length)}</span>
      </button>
      <button type="button" class="folder-play-btn" data-folder-play="${escapeAttr(
        name
      )}" aria-label="Reproducir">${svgs.play}</button>
    </div>`
    )
    .join('');

  qsa(listEl, '.folder-item').forEach((item) => {
    item.addEventListener('click', (e) => {
      if (closestFrom(e, '.folder-play-btn')) return;
      window.__musikNavigate('library', ['folder', item.dataset.folder]);
    });
  });

  qsa(listEl, '[data-folder-play]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const name = btn.dataset.folderPlay;
      const indices = audioEngine.tracks
        .map((t, i) => (trackBelongsToFolder(t, name) ? i : -1))
        .filter((i) => i >= 0);
      if (!indices.length) return;
      audioEngine.playScope(indices);
      window.__musikNavigate('player');
    });
  });
}

function renderPlaylistList(listEl: HTMLElement) {
  const createRow = `
    <button type="button" class="btn-create-playlist" id="btnCreatePlaylist">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      Nueva lista
    </button>
  `;

  if (!playlistsCache.length) {
    listEl.innerHTML =
      createRow +
      `
      <div class="empty-library">
        <div class="empty-icon">${svgs.list}</div>
        <h2>Sin listas</h2>
        <p>Crea una lista (Rock, Cumbia…) y añade canciones desde el menú ⋮.</p>
      </div>
    `;
    bindCreatePlaylist(listEl);
    return;
  }

  const visible = playlistsCache.filter((pl) => matchesSearch(pl.name));
  if (!visible.length) {
    listEl.innerHTML = createRow + noResultsHtml();
    bindCreatePlaylist(listEl);
    return;
  }

  listEl.innerHTML =
    createRow +
    visible
      .map((pl) => {
        const count = pl.trackKeys.filter((k) => audioEngine.findIndexByKey(k) !== -1).length;
        const total = pl.trackKeys.length;
        return `
      <div class="folder-item playlist-item" data-playlist="${escapeAttr(pl.id)}">
        <div class="folder-icon playlist-icon">${svgs.list}</div>
        <button type="button" class="folder-info row-open">
          <span class="folder-name">${escapeHtml(pl.name)}</span>
          <span class="folder-count">${count}${
          total > count ? ` / ${total}` : ''
        } disponible${count === 1 ? '' : 's'}</span>
        </button>
        <button type="button" class="folder-menu-btn" data-pl-menu="${escapeAttr(
          pl.id
        )}" aria-label="Opciones">${svgs.more}</button>
      </div>`;
      })
      .join('');

  bindCreatePlaylist(listEl);

  qsa(listEl, '.playlist-item').forEach((item) => {
    item.addEventListener('click', (e) => {
      if (closestFrom(e, '.folder-menu-btn')) return;
      window.__musikNavigate('library', ['playlist', item.dataset.playlist]);
    });
  });

  qsa(listEl, '[data-pl-menu]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.plMenu;
      if (id) void openPlaylistMenu(id);
    });
  });
}

function bindCreatePlaylist(listEl: HTMLElement): void {
  const btn = listEl.querySelector('#btnCreatePlaylist');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const name = await showPrompt({
      title: 'Nueva lista',
      placeholder: 'Ej. Cumbia, Para cocinar…',
      confirmLabel: 'Crear',
    });
    if (!name) return;
    const playlist = await createPlaylist(name);
    showToast(`Lista "${name}" creada`);
    // Straight into it: an empty list is there to be filled.
    window.__musikNavigate('library', ['playlist', playlist.id]);
  });
}

async function openPlaylistMenu(playlistId: string): Promise<void> {
  const pl = playlistsCache.find((p) => p.id === playlistId);
  if (!pl) return;

  const action = await showSheet({
    title: pl.name,
    subtitle: `${pl.trackKeys.length} canción${pl.trackKeys.length === 1 ? '' : 'es'}`,
    items: [
      { label: 'Reproducir', value: 'play' },
      { label: 'Renombrar', value: 'rename' },
      { label: 'Eliminar lista', value: 'delete', danger: true },
    ],
  });

  if (action === 'play') {
    const indices = audioEngine.getIndicesByKeys(pl.trackKeys);
    if (!indices.length) {
      showToast('Ninguna canción de esta lista está disponible', 'error');
      return;
    }
    audioEngine.playScope(indices, undefined, playlistId);
    window.__musikNavigate('player');
    return;
  }

  if (action === 'rename') {
    const name = await showPrompt({ title: 'Renombrar lista', value: pl.name });
    if (!name) return;
    await renamePlaylist(playlistId, name);
    await loadState();
    renderContent();
    showToast('Lista renombrada');
    return;
  }

  if (action === 'delete') {
    const ok = await showConfirm({
      title: 'Eliminar lista',
      message: `Se elimina "${pl.name}". Las canciones siguen en tu biblioteca.`,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    await deletePlaylist(playlistId);
    await loadState();
    renderContent();
    showToast('Lista eliminada');
  }
}

function renderPlaylistTracks(listEl: HTMLElement, playlistId: string | null): void {
  const pl = playlistsCache.find((p) => p.id === playlistId);
  if (!pl) {
    listEl.innerHTML = `<div class="empty-library"><p>Esta lista ya no existe.</p></div>`;
    return;
  }

  const tracks = pl.trackKeys
    .map((key) => audioEngine.tracks.find((track) => track.key === key))
    .filter((track): track is Track => track !== undefined);

  if (!tracks.length) {
    listEl.innerHTML = `
      <div class="empty-library">
        <p>Esta lista está vacía o las canciones aún no están importadas.</p>
        <p class="empty-hint">Tocá "Agregar canciones" para elegir varias de una vez.</p>
      </div>
    `;
  } else {
    renderTrackItems(listEl, tracks, { playlistId });
  }

  listEl.insertAdjacentHTML(
    'afterbegin',
    `<button type="button" class="btn-create-playlist" id="btnAddTracks">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      Agregar canciones
    </button>`
  );
  qs(listEl, '#btnAddTracks').addEventListener('click', () => void addTracksToPlaylist(pl));
}

/** Pick several songs from the library and append them to the list. */
async function addTracksToPlaylist(pl: Playlist): Promise<void> {
  const current = playlistsCache.find((p) => p.id === pl.id) ?? pl;
  const already = new Set(current.trackKeys);
  const available = applySort(audioEngine.tracks.filter((t) => !already.has(t.key)));

  if (!available.length) {
    showToast(
      audioEngine.tracks.length ? 'Ya están todas en la lista' : 'Primero importá canciones',
      'error'
    );
    return;
  }

  const keys = await showTrackPicker(current.name, available);
  if (!keys?.length) return;

  await addTrackKeysToPlaylist(pl.id, keys);
  await loadState();
  renderContent();
  showToast(`${pluralTracks(keys.length)} en "${current.name}"`);
}

// ---------------------------------------------------------------------------
// Track list (chunked rendering + surgical playing state)
// ---------------------------------------------------------------------------

/** Disc, then track number, then title for anything untagged. */
function sortByTrackNumber(tracks: Track[]): Track[] {
  return [...tracks].sort((a, b) => {
    const discA = a.discNo || 1;
    const discB = b.discNo || 1;
    if (discA !== discB) return discA - discB;

    const noA = a.trackNo ?? Number.MAX_SAFE_INTEGER;
    const noB = b.trackNo ?? Number.MAX_SAFE_INTEGER;
    if (noA !== noB) return noA - noB;

    return compareText(a.title, b.title);
  });
}

function applySort(tracks: Track[]): Track[] {
  const copy = [...tracks];
  switch (sortMode) {
    case 'artist':
      return copy.sort(
        (a, b) => compareText(a.artist, b.artist) || compareText(a.title, b.title)
      );
    case 'album':
      return copy.sort((a, b) => compareText(a.album, b.album) || compareText(a.title, b.title));
    case 'recent':
      return copy.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    default:
      return copy.sort((a, b) => compareText(a.title, b.title));
  }
}

function filterBySearch(tracks: Track[]): Track[] {
  if (!searchQuery.trim()) return tracks;
  const q = normalize(searchQuery);
  return tracks.filter(
    (t) =>
      normalize(t.title).includes(q) ||
      normalize(t.artist).includes(q) ||
      normalize(t.album).includes(q)
  );
}

function trackItemHtml(track: Track, index: number, sortable = false): string {
  const current = audioEngine.getCurrentTrack();
  const isCurrent = current && current.id === track.id;
  const eqHtml = isCurrent
    ? `<div class="mini-eq ${audioEngine.isPlaying ? 'active' : ''}"><span></span><span></span><span></span></div>`
    : '';
  const artwork = track.artworkUrl
    ? `<img src="${escapeAttr(track.artworkUrl)}" alt="" loading="lazy">`
    : `<div class="artwork-placeholder">${svgs.note}</div>`;
  const fav = favoriteKeys.has(track.key)
    ? `<span class="track-fav">${svgs.heartFilled}</span>`
    : '';

  return `
    <div class="track-item ${isCurrent ? 'playing' : ''}" data-id="${escapeAttr(
    track.id
  )}" data-pos="${index}">
      ${sortable ? `<div class="track-drag-handle" aria-hidden="true">${svgs.grip}</div>` : ''}
      <div class="track-artwork">${artwork}${eqHtml}</div>
      <button type="button" class="track-info row-open">
        <span class="track-title">${escapeHtml(track.title)}${fav}</span>
        <span class="track-artist">${escapeHtml(track.artist)}</span>
      </button>
      <div class="track-duration">${audioEngine.formatTime(track.duration || 0)}</div>
      <button type="button" class="track-menu-btn" data-track-id="${escapeAttr(
        track.id
      )}" aria-label="Opciones de ${escapeAttr(track.title)}">${svgs.more}</button>
    </div>`;
}

/**
 * Render a list of tracks. Long lists are painted in chunks as the user
 * scrolls, so a 2000-song library does not build 2000 DOM nodes up front.
 * @param {HTMLElement} listEl
 * @param {object[]} tracks
 * @param {{playlistId?: string}} [context]
 */
/** De dónde salió la lista que se está mostrando, para el menú de cada canción. */
interface ListContext {
  playlistId?: string | null;
  scope?: string;
}

function renderTrackItems(listEl: HTMLElement, tracks: Track[], context: ListContext = {}): void {
  const filtered = filterBySearch(tracks);
  renderedTracks = filtered;

  if (!filtered.length) {
    listEl.innerHTML = searchQuery
      ? noResultsHtml()
      : `<div class="empty-library"><p>No hay canciones acá.</p></div>`;
    return;
  }

  const sortable = isSortable(context);
  listEl.innerHTML =
    filtered
      .slice(0, CHUNK_SIZE)
      .map((t, i) => trackItemHtml(t, i, sortable))
      .join('') +
    (filtered.length > CHUNK_SIZE ? '<div class="list-sentinel" id="listSentinel"></div>' : '');

  bindTrackItems(listEl, context);

  if (filtered.length > CHUNK_SIZE) {
    observeChunks(listEl, filtered, context);
  }
}

/** Only a whole playlist can be reordered: in search results there are gaps. */
function isSortable(context: ListContext): boolean {
  return !!context.playlistId && !searchQuery.trim();
}

function observeChunks(listEl: HTMLElement, tracks: Track[], context: ListContext): void {
  let painted = CHUNK_SIZE;
  const sentinel = listEl.querySelector('#listSentinel');
  if (!sentinel) return;

  chunkObserver = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;

      const next = tracks.slice(painted, painted + CHUNK_SIZE);
      if (!next.length) {
        disconnectChunkObserver();
        sentinel.remove();
        return;
      }

      const html = next.map((t, i) => trackItemHtml(t, painted + i, isSortable(context))).join('');
      sentinel.insertAdjacentHTML('beforebegin', html);
      painted += next.length;

      bindTrackItems(listEl, context);
      if (painted >= tracks.length) {
        disconnectChunkObserver();
        sentinel.remove();
      }
    },
    { root: document.getElementById('view-container'), rootMargin: '400px' }
  );

  chunkObserver.observe(sentinel);
}

function disconnectChunkObserver() {
  chunkObserver?.disconnect();
  chunkObserver = null;
}

function bindTrackItems(listEl: HTMLElement, context: ListContext): void {
  qsa(listEl, '.track-item:not([data-bound])').forEach((item) => {
    item.dataset.bound = '1';

    item.addEventListener('click', (e) => {
      if (closestFrom(e, '.track-menu-btn, .track-drag-handle')) return;
      playFromList(Number(item.dataset.pos));
    });

    item.querySelector('.track-menu-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const track = renderedTracks.find((t) => t.id === item.dataset.id);
      if (track) openTrackMenu(track, context);
    });

    const handle = item.querySelector<HTMLElement>('.track-drag-handle');
    if (handle && context.playlistId) {
      bindDragHandle(listEl, item, handle, context.playlistId);
    }
  });
}

/** How close to the edge of the screen the finger has to be to scroll. */
const DRAG_EDGE_PX = 90;
const DRAG_SCROLL_STEP = 8;

/** Drag a song by its handle to another place in the playlist. */
function bindDragHandle(
  listEl: HTMLElement,
  item: HTMLElement,
  handle: HTMLElement,
  playlistId: string
): void {
  handle.addEventListener('pointerdown', (down) => {
    if (down.button !== 0 || listEl.querySelector('.track-item.dragging')) return;
    down.preventDefault();
    handle.setPointerCapture(down.pointerId);
    item.classList.add('dragging');

    const scroller = document.getElementById('view-container');
    let y = down.clientY;
    let frame = 0;

    // The neighbours move, never the dragged row: taking it out of the DOM
    // would drop the pointer capture.
    const settle = () => {
      for (;;) {
        const prev = item.previousElementSibling;
        const next = item.nextElementSibling;
        if (prev?.matches('.track-item') && y < middleOf(prev)) item.after(prev);
        else if (next?.matches('.track-item') && y > middleOf(next)) item.before(next);
        else return;
      }
    };

    const tick = () => {
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        const step =
          y < box.top + DRAG_EDGE_PX
            ? -DRAG_SCROLL_STEP
            : y > box.bottom - DRAG_EDGE_PX
              ? DRAG_SCROLL_STEP
              : 0;
        if (step) {
          scroller.scrollBy({ top: step, behavior: 'instant' });
          settle();
        }
      }
      frame = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      y = e.clientY;
      settle();
    };

    // Also covers pointerup and pointercancel: both release the capture.
    const onEnd = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', onMove);
      item.classList.remove('dragging');
      if (item.isConnected) void saveDraggedOrder(listEl, item, playlistId);
    };

    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('lostpointercapture', onEnd, { once: true });
    frame = requestAnimationFrame(tick);
  });
}

function middleOf(el: Element): number {
  const { top, height } = el.getBoundingClientRect();
  return top + height / 2;
}

/** Persist where the row was dropped, without repainting (it would lose the scroll). */
async function saveDraggedOrder(
  listEl: HTMLElement,
  item: HTMLElement,
  playlistId: string
): Promise<void> {
  const rows = qsa(listEl, '.track-item');
  const from = Number(item.dataset.pos);
  const to = rows.indexOf(item);
  if (to === from) return;

  const [track] = renderedTracks.splice(from, 1);
  if (!track) return;
  renderedTracks.splice(to, 0, track);
  rows.forEach((row, i) => (row.dataset.pos = String(i)));

  const previous = to > 0 ? renderedTracks[to - 1] : undefined;
  try {
    await placeTrackKeyInPlaylist(playlistId, track.key, previous?.key ?? null);
    await loadState();
  } catch (err) {
    console.error('No se pudo guardar el orden de la lista:', err);
    showToast('No se pudo guardar el orden', 'error');
    renderContent();
  }
}

/** Play the tapped song, scoping playback to the list it was tapped in. */
function playFromList(position: number): void {
  const track = renderedTracks[position];
  if (!track) return;

  const indices = renderedTracks
    .map((t) => audioEngine.findIndexByKey(t.key))
    .filter((i) => i !== -1);
  const startIndex = audioEngine.findIndexByKey(track.key);
  if (startIndex === -1) return;

  // Always scope to the visible list so playback follows the order on screen
  // (sorted by artist, filtered by search, inside a playlist…).
  // A search inside a playlist plays only the results, so it is not tied to it.
  const playlistId = route.type === 'playlist' && !searchQuery.trim() ? route.value : null;
  audioEngine.playScope(indices, startIndex, playlistId);

  const resumedAt = applyResumeSeek(track);
  if (resumedAt) showToast(`Continuando desde ${audioEngine.formatTime(resumedAt)}`);

  window.__musikNavigate('player');
}

/** Patch only what changed when play/pause or the current song changes. */
function updatePlayingState() {
  if (!containerRef) return;
  const listEl = qsOrNull(containerRef, '#trackList');
  if (!listEl) return;

  const current = audioEngine.getCurrentTrack();

  qsa(listEl, '.track-item').forEach((item) => {
    const isCurrent = !!current && item.dataset.id === current.id;
    const wasCurrent = item.classList.contains('playing');

    if (isCurrent !== wasCurrent) {
      item.classList.toggle('playing', isCurrent);
      const artwork = item.querySelector('.track-artwork');
      const existing = artwork?.querySelector('.mini-eq');
      if (isCurrent && !existing && artwork) {
        artwork.insertAdjacentHTML(
          'beforeend',
          '<div class="mini-eq"><span></span><span></span><span></span></div>'
        );
      } else if (!isCurrent && existing) {
        existing.remove();
      }
    }

    if (isCurrent) {
      item.querySelector('.mini-eq')?.classList.toggle('active', audioEngine.isPlaying);
    }
  });
}

// ---------------------------------------------------------------------------
// Track menu
// ---------------------------------------------------------------------------

async function openTrackMenu(track: Track, context: ListContext = {}): Promise<void> {
  const isFavorite = favoriteKeys.has(track.key);
  const inPlaylist = !!context.playlistId;

  const items: SheetItem[] = [
    { label: 'Reproducir', value: 'play' },
    { label: 'Reproducir a continuación', value: 'next' },
    { label: 'Agregar al final de la cola', value: 'queue' },
    { label: isFavorite ? 'Quitar de favoritos' : 'Marcar como favorita', value: 'fav' },
    { label: 'Añadir a lista…', value: 'addToList' },
    { label: 'Editar información', value: 'edit' },
  ];

  if (inPlaylist) {
    items.push(
      { label: 'Subir en la lista', value: 'moveUp' },
      { label: 'Bajar en la lista', value: 'moveDown' },
      { label: 'Quitar de esta lista', value: 'removeFromList' }
    );
  }

  items.push({
    label: 'Eliminar de la biblioteca',
    value: 'delete',
    danger: true,
    hint: 'No borra el archivo del teléfono',
  });

  const plays = getPlayCount(track.key);
  const subtitle = plays
    ? `${track.artist} · ${plays} reproducci${plays === 1 ? 'ón' : 'ones'}`
    : track.artist;

  const action = await showSheet({ title: track.title, subtitle, items });
  if (!action) return;

  const index = audioEngine.findIndexByKey(track.key);

  switch (action) {
    case 'play':
      // Same as tapping the song: keep playing the list it was opened from.
      playFromList(renderedTracks.findIndex((t) => t.key === track.key));
      break;

    case 'next':
      if (index !== -1) {
        audioEngine.queueNext(index);
        showToast('Se reproduce a continuación');
      }
      break;

    case 'queue':
      if (index !== -1) {
        audioEngine.queueLast(index);
        showToast('Agregada a la cola');
      }
      break;

    case 'fav': {
      const nowFavorite = await toggleFavorite(track.key);
      if (nowFavorite) favoriteKeys.add(track.key);
      else favoriteKeys.delete(track.key);
      showToast(nowFavorite ? 'Agregada a favoritos' : 'Quitada de favoritos');
      renderContent();
      break;
    }

    case 'addToList':
      await showPlaylistPicker(track);
      break;

    case 'edit':
      await editTrackMeta(track);
      break;

    case 'moveUp':
    case 'moveDown':
      if (!context.playlistId) break;
      await moveTrackKeyInPlaylist(context.playlistId, track.key, action === 'moveUp' ? -1 : 1);
      await loadState();
      renderContent();
      break;

    case 'removeFromList':
      if (!context.playlistId) break;
      await removeTrackKeyFromPlaylist(context.playlistId, track.key);
      await loadState();
      renderContent();
      showToast('Quitada de la lista');
      break;

    case 'delete':
      await deleteTrack(track);
      break;
  }
}

async function deleteTrack(track: Track): Promise<void> {
  const ok = await showConfirm({
    title: 'Eliminar de la biblioteca',
    message: `Se elimina "${track.title}" de Musik. El archivo original en tu teléfono no se toca.`,
    confirmLabel: 'Eliminar',
    danger: true,
  });
  if (!ok) return;

  await removeTrack(track.id, track.key);
  audioEngine.removeTrackByKey(track.key);
  favoriteKeys.delete(track.key);
  forgetTrack(track.key);
  await loadState();
  renderContent();
  showToast('Canción eliminada de Musik');
}

async function editTrackMeta(track: Track): Promise<void> {
  const result = await showForm({
    title: 'Editar información',
    fields: [
      { name: 'title', label: 'Título', value: track.title },
      { name: 'artist', label: 'Artista', value: track.artist },
      { name: 'album', label: 'Álbum', value: track.album },
    ],
  });
  if (!result) return;

  track.title = result.title || track.title;
  track.artist = result.artist || 'Artista desconocido';
  track.album = result.album || 'Álbum desconocido';

  await updateTrackMeta(track.id, {
    title: track.title,
    artist: track.artist,
    album: track.album,
  });

  renderContent();
  showToast('Información actualizada');
}

async function showPlaylistPicker(track: Track): Promise<void> {
  if (!playlistsCache.length) {
    const name = await showPrompt({
      title: 'Crea tu primera lista',
      placeholder: 'Nombre de la lista',
      confirmLabel: 'Crear',
    });
    if (!name) return;
    await createPlaylist(name);
    await loadState();
  }

  const items: SheetItem[] = playlistsCache.map((pl) => ({
    label: pl.name,
    value: pl.id,
    hint: pl.trackKeys.includes(track.key) ? 'ya está' : undefined,
  }));
  items.push({ label: '+ Nueva lista', value: '__new__' });

  const choice = await showSheet({ title: 'Añadir a lista', subtitle: track.title, items });
  if (!choice) return;

  if (choice === '__new__') {
    const name = await showPrompt({ title: 'Nueva lista', confirmLabel: 'Crear' });
    if (!name) return;
    const pl = await createPlaylist(name);
    await addTrackKeyToPlaylist(pl.id, track.key);
    await loadState();
    showToast(`Añadida a "${name}"`);
    renderContent();
    return;
  }

  await addTrackKeyToPlaylist(choice, track.key);
  const pl = playlistsCache.find((p) => p.id === choice);
  await loadState();
  showToast(`Añadida a "${pl?.name || 'lista'}"`);
  renderContent();
}

async function openSortMenu() {
  const choice = await showSheet({
    title: 'Ordenar por',
    items: Object.entries(SORTS).map(([value, label]) => ({
      label,
      value,
      checked: value === sortMode,
    })),
  });
  if (!choice) return;

  if (!isSortMode(choice)) return;
  sortMode = choice;
  await saveSettings({ sortMode: choice });
  renderContent();
}

// ---------------------------------------------------------------------------
// Teardown
// ---------------------------------------------------------------------------

export function destroyLibrary() {
  audioEngine.off('queueChange', onQueueChange);
  audioEngine.off('trackChange', onPlaybackChange);
  audioEngine.off('stateChange', onPlaybackChange);

  disconnectChunkObserver();
  renderedTracks = [];
  containerRef = null;

  // An import in progress keeps its progress on screen, and removes it itself.
  if (!importing) qsa(document, '.import-overlay').forEach((el) => el.remove());
  overlayRef = null;
  closeAllOverlays();
}
