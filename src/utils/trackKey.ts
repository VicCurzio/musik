import type { FileLike, Track } from '../types';

/**
 * Stable identity for a track across imports and IndexedDB.
 *
 * Path (or file name) alone is not unique: two different "01 - Intro.mp3"
 * imported loose from different folders would collide and the second one would
 * be silently dropped as a duplicate. The byte size disambiguates them while
 * staying stable for the same file.
 */
export function getTrackKey(file: FileLike): string {
  const path = file.webkitRelativePath || file.name;
  const size = Number(file.size) || 0;
  return `${size}:${path}`;
}

/** Key format used before the size prefix was introduced. */
export function getLegacyTrackKey(file: FileLike): string {
  return file.webkitRelativePath || file.name;
}

/** Rebuild a key from a stored record (which has no File object). */
export function buildTrackKey(path: string, size: number | string | null | undefined): string {
  return `${Number(size) || 0}:${path}`;
}

/** Strip the size prefix — what the user thinks of as the path. */
export function keyToPath(key: string): string {
  const i = String(key).indexOf(':');
  return i === -1 ? String(key) : String(key).slice(i + 1);
}

/** Size and file name: what survives when the same file is imported another way. */
function fileIdentity(key: string): string {
  const path = keyToPath(key);
  return `${key.slice(0, key.length - path.length)}${path.slice(path.lastIndexOf('/') + 1)}`;
}

/** Library keys grouped by size and file name, for findMatchingKey. */
export function indexKeys(keys: Iterable<string>): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const key of keys) {
    const id = fileIdentity(key);
    const group = index.get(id);
    if (group) group.push(key);
    else index.set(id, [key]);
  }
  return index;
}

/**
 * The library key of the same file imported another way: loose, or from a
 * folder further up or down. One path has to be the tail of the other, so equal
 * names in different folders are not confused. If several fit, none is chosen.
 */
export function findMatchingKey(key: string, index: Map<string, string[]>): string | null {
  const path = `/${keyToPath(key)}`;
  const matches = (index.get(fileIdentity(key)) ?? []).filter((candidate) => {
    const other = `/${keyToPath(candidate)}`;
    return path.endsWith(other) || other.endsWith(path);
  });
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

/** Top-level folder name, e.g. "Rock" from "Rock/song.mp3" */
export function getTopLevelFolder(relativePath: string | null | undefined): string | null {
  if (!relativePath || !relativePath.includes('/')) return null;
  // Con `noUncheckedIndexedAccess`, un índice de array puede ser undefined para
  // TypeScript. Acá no lo es (ya se comprobó que hay una barra), pero el
  // fallback es más barato que discutirlo con el compilador.
  return relativePath.split('/')[0] ?? null;
}

/** All tracks under a top-level folder (includes nested subfolders). */
export function trackBelongsToFolder(
  track: Pick<Track, 'relativePath'>,
  folderName: string | null | undefined
): boolean {
  if (!track.relativePath || !folderName) return false;
  return (
    track.relativePath.startsWith(`${folderName}/`) ||
    getTopLevelFolder(track.relativePath) === folderName
  );
}
