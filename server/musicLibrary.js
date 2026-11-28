import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MUSIC_DIR = path.join(__dirname, 'uploads', 'music');

const TRACK_SPECS = [
  {
    id: 'midnight-horizon',
    title: 'Midnight Horizon',
    artist: 'NEXIS Lo-Fi Collective',
    genre: 'Lo-Fi Chill',
    chords: [
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 392.0],
      [164.81, 196.0, 246.94, 329.63],
    ],
    bpm: 84,
    colorA: '#312e81',
    colorB: '#0891b2',
  },
  {
    id: 'neon-rain',
    title: 'Neon Rain',
    artist: 'Synthwave Pulse',
    genre: 'Synthwave',
    chords: [
      [130.81, 196.0, 261.63, 311.13],
      [116.54, 174.61, 233.08, 293.66],
      [103.83, 155.56, 207.65, 261.63],
      [98.0, 146.83, 196.0, 246.94],
    ],
    bpm: 100,
    colorA: '#4c1d95',
    colorB: '#ec4899',
  },
  {
    id: 'solar-drift',
    title: 'Solar Drift',
    artist: 'Ambient Horizons',
    genre: 'Ambient',
    chords: [
      [261.63, 329.63, 392.0, 493.88],
      [293.66, 349.23, 440.0, 523.25],
      [220.0, 261.63, 329.63, 392.0],
      [196.0, 246.94, 293.66, 392.0],
    ],
    bpm: 76,
    colorA: '#064e3b',
    colorB: '#0ea5e9',
  },
  {
    id: 'velvet-code',
    title: 'Velvet Code',
    artist: 'Deep Focus Beats',
    genre: 'Electronic',
    chords: [
      [146.83, 220.0, 261.63, 349.23],
      [164.81, 246.94, 293.66, 392.0],
      [130.81, 196.0, 246.94, 329.63],
      [146.83, 220.0, 261.63, 329.63],
    ],
    bpm: 92,
    colorA: '#1e1b4b',
    colorB: '#6366f1',
  },
  {
    id: 'golden-hour',
    title: 'Golden Hour Drive',
    artist: 'Indie Acoustic Lab',
    genre: 'Indie Chill',
    chords: [
      [196.0, 246.94, 293.66, 369.99],
      [164.81, 196.0, 246.94, 329.63],
      [130.81, 164.81, 196.0, 246.94],
      [146.83, 185.0, 220.0, 293.66],
    ],
    bpm: 88,
    colorA: '#7c2d12',
    colorB: '#f59e0b',
  },
  {
    id: 'cyber-bloom',
    title: 'Cyber Bloom',
    artist: 'Future Bass Collective',
    genre: 'Future Chill',
    chords: [
      [174.61, 220.0, 261.63, 349.23],
      [196.0, 246.94, 293.66, 392.0],
      [164.81, 196.0, 246.94, 329.63],
      [220.0, 261.63, 329.63, 440.0],
    ],
    bpm: 96,
    colorA: '#831843',
    colorB: '#06b6d4',
  },
];

function writeWavChordLoop(filePath, spec) {
  const sampleRate = 22050;
  const durationSec = 8;
  const numSamples = sampleRate * durationSec;
  const buffer = Buffer.alloc(44 + numSamples * 2);

  // WAV PCM Header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);

  const chordDur = durationSec / spec.chords.length;
  const beatDur = 60 / spec.bpm;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.min(spec.chords.length - 1, Math.floor(t / chordDur));
    const localT = t - chordIdx * chordDur;
    const env = Math.min(1, localT / 0.12) * Math.min(1, (chordDur - localT) / 0.18);
    const chord = spec.chords[chordIdx];

    let sample = 0;
    for (let n = 0; n < chord.length; n++) {
      const freq = chord[n];
      sample += Math.sin(2 * Math.PI * freq * t) * (n === 0 ? 0.35 : 0.18);
    }

    // Soft rhythmic pulse on beat
    const beatPos = (t % beatDur) / beatDur;
    const pulse = Math.exp(-beatPos * 6) * 0.22;
    sample = (sample * env + Math.sin(2 * Math.PI * (chord[0] * 0.5) * t) * pulse) * 0.45;

    // Fade edges of whole loop smoothly
    const loopFade = Math.min(1, t / 0.08, (durationSec - t) / 0.08);
    const intVal = Math.max(-32767, Math.min(32767, Math.round(sample * loopFade * 32767)));
    buffer.writeInt16LE(intVal, 44 + i * 2);
  }

  fs.writeFileSync(filePath, buffer);
}

function writeCoverSvg(filePath, spec) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${spec.colorA}"/>
      <stop offset="100%" stop-color="${spec.colorB}"/>
    </linearGradient>
  </defs>
  <rect width="240" height="240" rx="28" fill="url(#g)"/>
  <circle cx="120" cy="112" r="48" fill="rgba(0,0,0,0.28)" stroke="rgba(255,255,255,0.4)" stroke-width="3"/>
  <circle cx="120" cy="112" r="14" fill="#ffffff"/>
  <text x="120" y="200" font-family="system-ui, sans-serif" font-size="16" font-weight="700" fill="#ffffff" text-anchor="middle">${spec.genre}</text>
</svg>`;
  fs.writeFileSync(filePath, svg, 'utf8');
}

export function ensureBuiltInMusicAssets() {
  fs.mkdirSync(MUSIC_DIR, { recursive: true });
  for (const spec of TRACK_SPECS) {
    const wavPath = path.join(MUSIC_DIR, `${spec.id}.wav`);
    const coverPath = path.join(MUSIC_DIR, `${spec.id}.svg`);
    if (!fs.existsSync(wavPath)) writeWavChordLoop(wavPath, spec);
    if (!fs.existsSync(coverPath)) writeCoverSvg(coverPath, spec);
  }
}

export function getBuiltInTracks() {
  ensureBuiltInMusicAssets();
  return TRACK_SPECS.map((spec) => ({
    id: spec.id,
    title: spec.title,
    artist: spec.artist,
    genre: spec.genre,
    source: 'nexis_free',
    previewUrl: `/uploads/music/${spec.id}.wav`,
    coverUrl: `/uploads/music/${spec.id}.svg`,
    embedUrl: '',
    externalUrl: '',
    durationSec: 8,
  }));
}
