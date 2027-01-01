export async function extractDocxText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readU16 = (offset: number) => view.getUint16(offset, true);
  const readU32 = (offset: number) => view.getUint32(offset, true);

  let endRecord = -1;
  const searchStart = Math.max(0, bytes.length - 65_557);
  for (let offset = bytes.length - 22; offset >= searchStart; offset -= 1) {
    if (readU32(offset) === 0x06054b50) {
      endRecord = offset;
      break;
    }
  }
  if (endRecord < 0) throw new Error('This is not a valid DOCX/ZIP document.');

  const entryCount = readU16(endRecord + 10);
  const centralDirectoryOffset = readU32(endRecord + 16);
  let cursor = centralDirectoryOffset;
  let documentEntry: { method: number; compressedSize: number; localOffset: number } | undefined;

  for (let index = 0; index < entryCount; index += 1) {
    if (readU32(cursor) !== 0x02014b50) throw new Error('The DOCX archive directory is invalid.');
    const method = readU16(cursor + 10);
    const compressedSize = readU32(cursor + 20);
    const nameLength = readU16(cursor + 28);
    const extraLength = readU16(cursor + 30);
    const commentLength = readU16(cursor + 32);
    const localOffset = readU32(cursor + 42);
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (name === 'word/document.xml') {
      documentEntry = { method, compressedSize, localOffset };
      break;
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  if (!documentEntry) throw new Error('The DOCX file does not contain the main Word document.');
  const local = documentEntry.localOffset;
  if (readU32(local) !== 0x04034b50) throw new Error('The DOCX document entry is damaged.');
  const localNameLength = readU16(local + 26);
  const localExtraLength = readU16(local + 28);
  const dataStart = local + 30 + localNameLength + localExtraLength;
  const compressed = bytes.subarray(dataStart, dataStart + documentEntry.compressedSize);
  let xmlBytes: Uint8Array;

  if (documentEntry.method === 0) {
    xmlBytes = compressed;
  } else if (documentEntry.method === 8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser does not support DOCX decompression.');
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 5 * 1024 * 1024) {
          await reader.cancel();
          throw new Error('The expanded Word document is too large to process safely.');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    xmlBytes = new Uint8Array(total);
    let position = 0;
    for (const chunk of chunks) {
      xmlBytes.set(chunk, position);
      position += chunk.byteLength;
    }
  } else {
    throw new Error('This DOCX uses an unsupported ZIP compression method.');
  }

  const xml = new DOMParser().parseFromString(new TextDecoder().decode(xmlBytes), 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('The Word document XML could not be read.');
  const paragraphs = Array.from(xml.getElementsByTagNameNS('*', 'p'));
  const lines: string[] = [];
  let paragraphNumber = 0;
  let extractedLength = 0;
  for (const paragraph of paragraphs) {
    const parts: string[] = [];
    for (const node of Array.from(paragraph.getElementsByTagNameNS('*', '*'))) {
      if (node.localName === 't') parts.push(node.textContent || '');
      else if (node.localName === 'tab') parts.push('\t');
      else if (node.localName === 'br' || node.localName === 'cr') parts.push(' ');
    }
    const text = parts.join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    paragraphNumber += 1;
    extractedLength += text.length;
    if (extractedLength > 50_000) {
      throw new Error('This document contains more than 50,000 extracted characters. Split it into smaller sections.');
    }
    lines.push('Paragraph ' + paragraphNumber, text);
  }
  if (!paragraphNumber) throw new Error('No readable paragraph text was found in this Word document.');
  return lines.join('\n');
}
