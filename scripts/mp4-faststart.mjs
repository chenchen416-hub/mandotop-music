import fs from 'node:fs';

const CONTAINER_BOXES = new Set([
  'moov',
  'trak',
  'mdia',
  'minf',
  'stbl',
  'edts',
  'dinf',
  'udta',
]);

function readTopLevelBoxes(buf) {
  const boxes = [];
  let offset = 0;
  while (offset + 8 <= buf.length) {
    let size = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > buf.length) break;
      size = Number(buf.readBigUInt64BE(offset + 8));
      headerSize = 16;
    } else if (size === 0) {
      size = buf.length - offset;
    }
    if (size < headerSize || offset + size > buf.length) break;
    boxes.push({ type, offset, size, headerSize });
    offset += size;
  }
  return boxes;
}

function walkMoovAndPatch(buf, start, end, delta, info) {
  let pos = start;
  while (pos + 8 <= end) {
    let size = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    let headerSize = 8;
    if (size === 1) {
      if (pos + 16 > end) break;
      size = Number(buf.readBigUInt64BE(pos + 8));
      headerSize = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < headerSize || pos + size > end) break;

    const dataStart = pos + headerSize;
    const boxEnd = pos + size;

    if (type === 'mvhd' && dataStart + 20 <= boxEnd) {
      const version = buf[dataStart];
      if (version === 0 && dataStart + 20 <= boxEnd) {
        const timescale = buf.readUInt32BE(dataStart + 12);
        const duration = buf.readUInt32BE(dataStart + 16);
        if (timescale > 0 && duration > 0) {
          info.durationSec = Math.round(duration / timescale);
        }
      } else if (version === 1 && dataStart + 32 <= boxEnd) {
        const timescale = buf.readUInt32BE(dataStart + 20);
        const duration = Number(buf.readBigUInt64BE(dataStart + 24));
        if (timescale > 0 && duration > 0) {
          info.durationSec = Math.round(duration / timescale);
        }
      }
    } else if (type === 'stco' && delta !== 0 && dataStart + 8 <= boxEnd) {
      const count = buf.readUInt32BE(dataStart + 4);
      let entryPos = dataStart + 8;
      for (let i = 0; i < count && entryPos + 4 <= boxEnd; i++) {
        const oldVal = buf.readUInt32BE(entryPos);
        const nextVal = oldVal + delta;
        if (nextVal > 0xffffffff) {
          throw new Error('stco 32-bit overflow during faststart relocation');
        }
        buf.writeUInt32BE(nextVal, entryPos);
        entryPos += 4;
      }
      info.patchedChunks += count;
    } else if (type === 'co64' && delta !== 0 && dataStart + 8 <= boxEnd) {
      const count = buf.readUInt32BE(dataStart + 4);
      let entryPos = dataStart + 8;
      for (let i = 0; i < count && entryPos + 8 <= boxEnd; i++) {
        const oldVal = buf.readBigUInt64BE(entryPos);
        buf.writeBigUInt64BE(oldVal + BigInt(delta), entryPos);
        entryPos += 8;
      }
      info.patchedChunks += count;
    } else if (CONTAINER_BOXES.has(type)) {
      walkMoovAndPatch(buf, dataStart, boxEnd, delta, info);
    }

    pos = boxEnd;
  }
}

/**
 * Relocates the MP4 `moov` box before `mdat` (faststart) so iOS Safari streams
 * immediately over 5G with Range 206 seeking, and extracts duration from `mvhd`.
 */
export function optimizeMp4FaststartBuffer(inputBuf) {
  const boxes = readTopLevelBoxes(inputBuf);
  const moov = boxes.find((b) => b.type === 'moov');
  const mdat = boxes.find((b) => b.type === 'mdat');
  const info = {
    relocated: false,
    patchedChunks: 0,
    durationSec: undefined,
  };

  if (!moov) {
    return { buffer: inputBuf, ...info };
  }

  // Already faststart (moov precedes mdat) — only extract duration
  if (!mdat || moov.offset < mdat.offset) {
    const moovCopy = Buffer.from(inputBuf.subarray(moov.offset, moov.offset + moov.size));
    walkMoovAndPatch(moovCopy, moov.headerSize, moovCopy.length, 0, info);
    return { buffer: inputBuf, ...info };
  }

  // Relocate moov immediately before the first mdat (preserving ftyp & any leading boxes)
  const moovBuf = Buffer.from(inputBuf.subarray(moov.offset, moov.offset + moov.size));
  walkMoovAndPatch(moovBuf, moov.headerSize, moovBuf.length, moov.size, info);

  const chunks = [];
  for (const box of boxes) {
    if (box === moov) continue;
    if (box === mdat) {
      chunks.push(moovBuf);
    }
    chunks.push(inputBuf.subarray(box.offset, box.offset + box.size));
  }

  info.relocated = true;
  return {
    buffer: Buffer.concat(chunks),
    ...info,
  };
}

export function optimizeMp4FaststartFile(filePath) {
  const inputBuf = fs.readFileSync(filePath);
  const res = optimizeMp4FaststartBuffer(inputBuf);
  if (res.relocated) {
    const tmp = `${filePath}.fast`;
    fs.writeFileSync(tmp, res.buffer);
    fs.renameSync(tmp, filePath);
  }
  return {
    relocated: res.relocated,
    patchedChunks: res.patchedChunks,
    durationSec: res.durationSec,
  };
}
