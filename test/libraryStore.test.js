// @vitest-environment node
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let store;

/** The store keeps its connection: loading it again is what reopening the app does. */
async function reopen() {
  vi.resetModules();
  store = await import('../src/services/libraryStore');
}

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  await reopen();
});

function track(key) {
  return { id: `id-${key}`, key, title: key, artist: 'A', album: 'B', file: new Blob(['audio']) };
}

const storedKeys = async () => (await store.loadAllTracks()).map((t) => t.key).sort();

describe('stored library', () => {
  it('keeps the songs when the app is reopened', async () => {
    await store.persistTracks([track('1:a.mp3'), track('2:b.mp3')]);
    await reopen();
    expect(await storedKeys()).toEqual(['1:a.mp3', '2:b.mp3']);
  });

  it('keeps the batches already saved when a later one fails', async () => {
    await store.persistTracks([track('1:a.mp3')]);
    const repeated = { ...track('1:a.mp3'), id: 'other' };
    await expect(store.persistTracks([track('2:b.mp3'), repeated])).rejects.toThrow();
    expect(await storedKeys()).toEqual(['1:a.mp3']);
  });

  it('still saves for someone who had the old "remember library" switch off', async () => {
    await store.saveSettings({ persistLibrary: false });
    await store.persistTracks([track('1:a.mp3')]);
    expect(await storedKeys()).toEqual(['1:a.mp3']);
  });
});

describe('backup', () => {
  it('reconnects lists and favourites with songs imported another way', async () => {
    const list = await store.createPlaylist('Rock');
    await store.addTrackKeysToPlaylist(list.id, ['1:Rock/a.mp3', '2:Rock/b.mp3']);
    await store.toggleFavorite('1:Rock/a.mp3');
    const backup = JSON.parse(JSON.stringify(await store.exportBackup()));

    globalThis.indexedDB = new IDBFactory();
    await reopen();
    await store.importBackup(backup);
    await store.relinkTrackKeys(['1:a.mp3']);

    const [restored] = await store.getPlaylists();
    // The one that has not been imported yet waits with its original key.
    expect(restored.trackKeys).toEqual(['1:a.mp3', '2:Rock/b.mp3']);
    expect(await store.getFavoriteKeys()).toEqual(['1:a.mp3']);
  });

  it('rejects a file that is not a backup', async () => {
    await expect(store.importBackup({ app: 'otra' })).rejects.toThrow();
  });
});
