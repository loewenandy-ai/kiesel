// Liest den Health-Export im Hintergrund, damit die Oberfläche bedienbar bleibt.
import { Collector, HealthXmlScanner } from './core.js';
import { openHealthFile } from './zip.js';

self.onmessage = async ({ data: file }) => {
  try {
    const { stream, size } = await openHealthFile(file);
    const c = new Collector(), scan = new HealthXmlScanner(c), dec = new TextDecoder(), rd = stream.getReader();
    let read = 0, sent = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      read += value.length;
      scan.push(dec.decode(value, { stream: true }));
      if (read - sent > 4e6) { sent = read; self.postMessage({ progress: size ? Math.min(1, read / size) : 0 }); }
    }
    scan.push(dec.decode());
    scan.end();
    if (!scan.records) throw new Error('In der Datei wurden keine Health-Einträge gefunden.');
    self.postMessage({ days: c.finish(), count: c.count, latest: c.latest });
  } catch (e) {
    self.postMessage({ error: e?.message || 'Die Datei konnte nicht gelesen werden.' });
  }
};
