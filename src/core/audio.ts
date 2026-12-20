/** Header-less helpers for the recorder's WAV format (48 kHz, stereo, s16le). */

export function wavHeader(dataBytes: number, rate: number, channels: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dataBytes, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(dataBytes, 40);
  return h;
}

/** 48 kHz stereo s16 WAV -> 16 kHz mono s16 WAV (what Whisper wants; ~1/6 the size). */
export function toWhisperWav(wav: Buffer): Buffer {
  const pcm = wav.subarray(44);
  const frames = Math.floor(pcm.length / 4);
  const outFrames = Math.floor(frames / 3);
  const out = Buffer.alloc(outFrames * 2);
  for (let i = 0; i < outFrames; i++) {
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      const o = (i * 3 + k) * 4;
      sum += pcm.readInt16LE(o) + pcm.readInt16LE(o + 2);
    }
    out.writeInt16LE(Math.round(sum / 6), i * 2);
  }
  return Buffer.concat([wavHeader(out.length, 16000, 1), out]);
}
