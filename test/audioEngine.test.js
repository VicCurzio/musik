import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../src/services/audioEngine';

/**
 * The queue logic (scope + shuffle + repeat + up-next + removal remapping) is
 * the most tangled part of the app and the easiest to break silently, so it is
 * tested without touching real media: play/pause are stubbed to record which
 * track the engine decided on.
 */

function makeTracks(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `id-${i}`,
    key: `${100 + i}:track-${i}.mp3`,
    relativePath: '',
    file: new Blob(['x']),
    objectUrl: null,
    title: `Track ${i}`,
    artist: 'Artista',
    album: 'Álbum',
    duration: 100,
    artworkUrl: null,
    addedAt: i,
  }));
}

/** @returns {AudioEngine} */
function makeEngine(count = 5) {
  const engine = new AudioEngine();

  // Stub the media layer: we only care about *which* track gets chosen.
  engine.play = vi.fn(function (index) {
    if (typeof index === 'number') this.currentIndex = index;
    this.isPlaying = true;
  });
  engine.pause = vi.fn(function () {
    this.isPlaying = false;
  });

  engine.tracks = makeTracks(count);
  return engine;
}

describe('next / previous', () => {
  let engine;

  beforeEach(() => {
    engine = makeEngine();
  });

  it('advances through the whole library by default', () => {
    engine.currentIndex = 0;
    engine.next();
    expect(engine.currentIndex).toBe(1);
  });

  it('stops at the end when repeat is off', () => {
    engine.currentIndex = 4;
    engine.next();
    expect(engine.pause).toHaveBeenCalled();
    expect(engine.currentIndex).toBe(4);
  });

  it('wraps around when repeat is "all"', () => {
    engine.setRepeat('all');
    engine.currentIndex = 4;
    engine.next();
    expect(engine.currentIndex).toBe(0);
  });

  it('restarts the same track when repeat is "one"', () => {
    engine.setRepeat('one');
    engine.currentIndex = 2;
    engine.next();
    expect(engine.currentIndex).toBe(2);
    expect(engine.audio.currentTime).toBe(0);
  });

  it('stays inside the playback scope', () => {
    engine.setPlaybackScope([1, 3]);
    engine.currentIndex = 1;
    engine.next();
    expect(engine.currentIndex).toBe(3);
  });

  it('goes back to the previous track only near the start of a song', () => {
    engine.currentIndex = 2;
    engine.audio.currentTime = 0;
    engine.previous();
    expect(engine.currentIndex).toBe(1);
  });
});

describe('up next queue', () => {
  it('plays queued tracks before continuing with the scope', () => {
    const engine = makeEngine();
    engine.currentIndex = 0;
    engine.queueNext(4);

    engine.next();
    expect(engine.currentIndex).toBe(4);

    // Queue consumed: back to normal order from where we are.
    expect(engine.upNext).toEqual([]);
  });

  it('keeps the manual order when several tracks are queued', () => {
    const engine = makeEngine();
    engine.queueLast(3);
    engine.queueLast(2);
    expect(engine.upNext).toEqual([3, 2]);

    engine.moveInUpNext(0, 1);
    expect(engine.upNext).toEqual([2, 3]);

    engine.removeFromUpNext(0);
    expect(engine.upNext).toEqual([3]);
  });

  it('never queues the same track twice with queueLast', () => {
    const engine = makeEngine();
    engine.queueLast(1);
    engine.queueLast(1);
    expect(engine.upNext).toEqual([1]);
  });
});

describe('removeTrackByKey', () => {
  it('shifts every index that pointed past the removed track', () => {
    const engine = makeEngine();
    engine.setPlaybackScope([1, 2, 3]);
    engine.queueLast(4);
    engine.currentIndex = 3;

    engine.removeTrackByKey(engine.tracks[1].key);

    expect(engine.tracks).toHaveLength(4);
    expect(engine.playbackScope).toEqual([1, 2]);
    expect(engine.upNext).toEqual([3]);
    expect(engine.currentIndex).toBe(2);
  });

  it('drops the removed track from the scope instead of pointing at its neighbour', () => {
    const engine = makeEngine();
    engine.setPlaybackScope([0, 2, 4]);
    engine.removeTrackByKey(engine.tracks[2].key);
    expect(engine.playbackScope).toEqual([0, 3]);
  });

  it('reports false for a key that is not in the library', () => {
    const engine = makeEngine();
    expect(engine.removeTrackByKey('nope')).toBe(false);
    expect(engine.tracks).toHaveLength(5);
  });
});

describe('shuffle', () => {
  it('covers every track in the scope exactly once', () => {
    const engine = makeEngine(20);
    engine.currentIndex = 7;
    engine.toggleShuffle();

    expect(engine.shuffleOrder[0]).toBe(7);
    expect(new Set(engine.shuffleOrder).size).toBe(20);
  });

  it('is limited to the current scope', () => {
    const engine = makeEngine(10);
    engine.setPlaybackScope([2, 4, 6]);
    engine.toggleShuffle();
    expect([...engine.shuffleOrder].sort((a, b) => a - b)).toEqual([2, 4, 6]);
  });
});

describe('playlist scope', () => {
  it('returns to the list after a queued song from outside it', () => {
    const engine = makeEngine();
    engine.playScope([0, 2, 4], 0, 'lista');
    engine.queueNext(3);
    engine.next();
    expect(engine.currentIndex).toBe(3);
    engine.next();
    expect(engine.currentIndex).toBe(2);
  });

  it('does not skip songs after a queued one from the same list', () => {
    const engine = makeEngine();
    engine.playScope([0, 1, 2, 3], 0, 'lista');
    engine.queueNext(3);
    engine.next();
    engine.next();
    expect(engine.currentIndex).toBe(1);
  });

  it('continues with the list when the playing song is deleted', () => {
    const engine = makeEngine();
    engine.playScope([4, 2, 0], 2, 'lista');
    const expected = engine.tracks[0];
    engine.removeTrackByKey(engine.tracks[2].key);
    expect(engine.getCurrentTrack()).toBe(expected);
  });

  it('follows the new order when the playing playlist is edited', () => {
    const engine = makeEngine();
    engine.playScope([0, 2, 4], 2, 'lista');
    engine.updatePlaylistScope('lista', [2, 0, 4]);
    engine.next();
    expect(engine.currentIndex).toBe(0);
  });

  it('ignores edits to a playlist that is not playing', () => {
    const engine = makeEngine();
    engine.playScope([0, 2, 4], 2, 'lista');
    engine.updatePlaylistScope('otra', [1, 3]);
    expect(engine.playbackScope).toEqual([0, 2, 4]);
  });

  it('continues with the list when the current song is taken out of it', () => {
    const engine = makeEngine();
    engine.playScope([0, 2, 4], 2, 'lista');
    engine.updatePlaylistScope('lista', [0, 4]);
    engine.next();
    expect(engine.currentIndex).toBe(4);
  });

  it('shuffles from the chosen song so none is skipped', () => {
    const engine = makeEngine(20);
    engine.toggleShuffle();
    engine.playScope([3, 5, 7, 9], 7, 'lista');
    expect(engine.shuffleOrder[0]).toBe(7);
    expect(engine.shuffleOrder).toHaveLength(4);
  });
});

describe('broken files', () => {
  it('skips to the next song, even when repeating one', () => {
    const engine = makeEngine();
    engine.playScope([0, 2, 4], 0);
    engine.setRepeat('one');
    engine._onLoadFailed();
    expect(engine.currentIndex).toBe(2);
  });

  it('gives up when no song in the list can be played', () => {
    const engine = makeEngine();
    engine.setRepeat('all');
    engine.playScope([1, 3], 1);
    engine._onLoadFailed();
    engine._loadFailed = false; // what play() does
    engine._onLoadFailed();
    expect(engine.isPlaying).toBe(false);
  });
});

describe('EQ presets', () => {
  it('reports the matching preset and falls back to custom', () => {
    const engine = makeEngine();
    engine.applyEqPreset('bass');
    expect(engine.getMatchingPreset()).toBe('bass');

    engine.setEqBand(0, 11);
    expect(engine.getMatchingPreset()).toBe('custom');

    engine.applyEqPreset('flat');
    expect(engine.getMatchingPreset()).toBe('flat');
  });

  it('clamps band gains to the supported range', () => {
    const engine = makeEngine();
    engine.setEqBand(0, 99);
    expect(engine.eqBands[0]).toBe(12);
    engine.setEqBand(0, -99);
    expect(engine.eqBands[0]).toBe(-12);
  });
});

describe('formatTime', () => {
  it('formats seconds as m:ss and survives garbage input', () => {
    expect(AudioEngine.formatTime(0)).toBe('0:00');
    expect(AudioEngine.formatTime(65)).toBe('1:05');
    expect(AudioEngine.formatTime(3600)).toBe('60:00');
    expect(AudioEngine.formatTime(NaN)).toBe('0:00');
    expect(AudioEngine.formatTime(-5)).toBe('0:00');
  });
});

describe('playback rate', () => {
  it('stays within a sane range', () => {
    const engine = makeEngine();
    engine.setPlaybackRate(5);
    expect(engine.playbackRate).toBe(2);
    engine.setPlaybackRate(0.1);
    expect(engine.playbackRate).toBe(0.5);
  });
});

describe('audio URLs', () => {
  let live;

  beforeEach(() => {
    live = new Set();
    let count = 0;
    URL.createObjectURL = () => {
      const url = `blob:${++count}`;
      live.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => live.delete(url);
    HTMLMediaElement.prototype.load = vi.fn();
    HTMLMediaElement.prototype.play = vi.fn(async () => {});
  });

  function makeRealEngine() {
    const engine = new AudioEngine();
    engine.eqEnabled = false;
    engine.fadeEnabled = false;
    engine.tracks = makeTracks(3);
    return engine;
  }

  it('keeps only the URL of the current song', async () => {
    const engine = makeRealEngine();
    engine.cue(0);
    await engine.play(1);
    await engine.play(2);
    expect([...live]).toEqual([engine.audio.src]);
  });

  it('plays a song again after its URL was let go', async () => {
    const engine = makeRealEngine();
    await engine.play(0);
    await engine.play(1);
    await engine.play(0);
    expect(live.has(engine.audio.src)).toBe(true);
    await engine.play(0);
    expect(live.has(engine.audio.src)).toBe(true);
  });
});
