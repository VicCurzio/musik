import { beforeEach, describe, expect, it, vi } from 'vitest';

const instances = [];

vi.mock('@ffmpeg/util', () => ({ toBlobURL: async (url) => url }));
vi.mock('@ffmpeg/ffmpeg', () => ({
  FFmpeg: class {
    constructor() {
      instances.push(this);
      this.terminate = vi.fn();
    }
    on() {}
    async load() {}
    async writeFile() {}
    async exec() {
      return 0;
    }
    async readFile() {
      return new Uint8Array([1]);
    }
    async deleteFile() {}
  },
}));

import { releaseTranscoder, transcodeWma } from '../src/services/transcoder';

const wma = { name: 'a.wma', arrayBuffer: async () => new ArrayBuffer(1) };

describe('releaseTranscoder', () => {
  beforeEach(() => {
    releaseTranscoder();
    instances.length = 0;
  });

  it('closes ffmpeg, and the next WMA gets a new one', async () => {
    await transcodeWma(wma);
    await transcodeWma(wma);
    expect(instances).toHaveLength(1);

    releaseTranscoder();
    expect(instances[0].terminate).toHaveBeenCalledTimes(1);

    await transcodeWma(wma);
    expect(instances).toHaveLength(2);
  });
});
