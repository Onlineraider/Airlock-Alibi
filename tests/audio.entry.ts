// Test page: renders every piece and room sound offline and measures it.
import { AudioEngine } from '../client/audio';
import { PIECES, PLACES, type TrackId } from '../client/music';
import { ROOMS } from '../shared/map';

async function measure(what: { track: TrackId; level?: number } | { room: string }, seconds: number) {
  const buf = await AudioEngine.render(what, seconds);
  let peak = 0, sum = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    for (const v of buf.getChannelData(c)) {
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
      n++;
    }
  }
  return { peak, rms: Math.sqrt(sum / n) };
}

(window as unknown as { test: unknown }).test = {
  tracks: Object.keys(PIECES),
  places: Object.keys(PLACES),
  rooms: [...ROOMS.map((r) => r.id), 'hall'],
  measure,
};
