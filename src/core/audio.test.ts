import { test } from 'node:test';
import * as assert from 'node:assert';
import { toWhisperWav, wavHeader } from './audio';

test('downsamples 48k stereo to 16k mono', () => {
  const frames = 4800; // 100 ms
  const pcm = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) { pcm.writeInt16LE(1000, i * 4); pcm.writeInt16LE(3000, i * 4 + 2); }
  const out = toWhisperWav(Buffer.concat([wavHeader(pcm.length, 48000, 2), pcm]));
  assert.equal(out.readUInt32LE(24), 16000);
  assert.equal(out.readUInt16LE(22), 1);
  assert.equal((out.length - 44) / 2, 1600);
  assert.equal(out.readInt16LE(44), 2000);
});
