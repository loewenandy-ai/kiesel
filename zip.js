// Öffnet den Health-Export als Datenstrom, ohne ihn ganz in den Speicher zu laden.

const view = async (file, a, b) => new DataView(await file.slice(a, b).arrayBuffer());

/** Liefert { stream, size } der eigentlichen Export-XML aus einer ZIP- oder XML-Datei. */
export async function openHealthFile(file) {
  if (file.size < 30) throw new Error('Die Datei ist leer oder unvollständig.');
  const head = await view(file, 0, 4);
  if (head.getUint32(0, true) !== 0x04034b50) {
    const start = await file.slice(0, 4096).text();
    if (!/<\?xml|<HealthData/.test(start)) throw new Error('Das ist weder eine ZIP- noch eine XML-Datei aus Apple Health.');
    return { stream: file.stream(), size: file.size };
  }
  const entries = await readDirectory(file);
  const xml = entries.filter(e => /\.xml$/i.test(e.name) && !/cda/i.test(e.name)).sort((a, b) => b.size - a.size)[0];
  if (!xml) throw new Error('In der ZIP-Datei fehlt die Export-XML von Apple Health.');
  const lh = await view(file, xml.offset, xml.offset + 30);
  if (lh.getUint32(0, true) !== 0x04034b50) throw new Error('Die ZIP-Datei ist beschädigt.');
  const from = xml.offset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
  const part = file.slice(from, from + xml.packed);
  if (xml.method === 0) return { stream: part.stream(), size: xml.size };
  if (xml.method !== 8) throw new Error('Diese ZIP-Komprimierung wird nicht unterstützt.');
  if (typeof DecompressionStream === 'undefined') throw new Error('Dafür ist iOS 16.4 oder neuer nötig. Alternative: die ZIP in der Dateien-App antippen und die XML auswählen.');
  return { stream: part.stream().pipeThrough(new DecompressionStream('deflate-raw')), size: xml.size };
}

async function readDirectory(file) {
  const tail = Math.min(file.size, 65557 + 20), base = file.size - tail;
  const v = await view(file, base, file.size);
  let p = -1;
  for (let i = tail - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { p = i; break; }
  if (p < 0) throw new Error('Die ZIP-Datei ist unvollständig. Bitte den Export erneut erstellen.');
  let count = v.getUint16(p + 10, true), size = v.getUint32(p + 12, true), off = v.getUint32(p + 16, true);
  if ((off === 0xffffffff || size === 0xffffffff || count === 0xffff) && p >= 20 && v.getUint32(p - 20, true) === 0x07064b50) {
    const z = Number(v.getBigUint64(p - 12, true)), e = await view(file, z, z + 56);
    count = Number(e.getBigUint64(32, true)); size = Number(e.getBigUint64(40, true)); off = Number(e.getBigUint64(48, true));
  }
  const d = await view(file, off, off + size), out = [], dec = new TextDecoder();
  for (let i = 0, q = 0; i < count && q + 46 <= size; i++) {
    if (d.getUint32(q, true) !== 0x02014b50) throw new Error('Das Inhaltsverzeichnis der ZIP-Datei ist beschädigt.');
    const nl = d.getUint16(q + 28, true), xl = d.getUint16(q + 30, true), cl = d.getUint16(q + 32, true);
    const e = {
      method: d.getUint16(q + 10, true), packed: d.getUint32(q + 20, true), size: d.getUint32(q + 24, true), offset: d.getUint32(q + 42, true),
      name: dec.decode(new Uint8Array(d.buffer, q + 46, nl)),
    };
    // ZIP64-Zusatzfeld für Dateien über 4 GB
    for (let x = q + 46 + nl, end = x + xl; x + 4 <= end;) {
      const id = d.getUint16(x, true), len = d.getUint16(x + 2, true);
      if (id === 1) {
        let y = x + 4;
        for (const k of ['size', 'packed', 'offset']) if (e[k] === 0xffffffff) { e[k] = Number(d.getBigUint64(y, true)); y += 8; }
      }
      x += 4 + len;
    }
    out.push(e);
    q += 46 + nl + xl + cl;
  }
  return out;
}
