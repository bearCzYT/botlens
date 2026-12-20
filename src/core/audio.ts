import * as fs from 'fs';

/** WAV header for the recorder's format (PCM s16le). */
export function wavHeader(dataBytes: number, rate = 48000, channels = 2): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dataBytes, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(dataBytes, 40);
  return h;
}

/**
 * Recovers a WAV whose header was never finalised (app crash): the data length is
 * derived from the file size. Returns the number of audio bytes.
 */
export function repairWav(file: string): number {
  const size = fs.statSync(file).size;
  const dataBytes = Math.max(0, size - 44) - (Math.max(0, size - 44) % 4);
  const fd = fs.openSync(file, 'r+');
  try { fs.writeSync(fd, wavHeader(dataBytes), 0, 44, 0); } finally { fs.closeSync(fd); }
  return dataBytes;
}
