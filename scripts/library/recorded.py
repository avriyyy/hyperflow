"""Sounds and music made from recordings, added over the ones sounds.mjs makes.

recorded.py KEYS BANK FILM OUT
  KEYS  folder with 48 kHz wav files of the Freesound recordings named in NOTICE, as <sound>_<user>.wav
  BANK  pickle of notes: {instrument: [(pitch, samples, rate, name)]} from VCSL and VSCO 2 CE
  FILM  wav of the music of the coming soon film
  OUT   public/library
"""
import json, os, pickle, re, subprocess, sys, tempfile, wave
import numpy as np

KEYS, BANK, FILM, OUT = sys.argv[1:5]
SR = 48000
FF = os.environ.get('FFMPEG', os.path.expanduser('~/.local/bin/ffmpeg'))
rng = np.random.default_rng(11)
made = []


def read(path):
    w = wave.open(path)
    x = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(float).reshape(-1, w.getnchannels()) / 32768
    return x if x.shape[1] == 2 else np.repeat(x, 2, 1)


def band(x, lo=0, hi=20000):
    n = len(x) + 2048
    q = np.fft.rfftfreq(n, 1 / SR)
    g = 1 / np.sqrt(1 + (q / hi) ** 4)
    if lo:
        g *= 1 - 1 / np.sqrt(1 + (q / lo) ** 4)
    return np.fft.irfft(np.fft.rfft(x, n, axis=0) * g[:, None], n, axis=0)[: len(x)]


def keep(title, group, tags, x, mono=True, **more):
    kind = 'music' if group == 'Music' else 'sound'
    name = kind + '-' + re.sub(r'[^a-z0-9]+', '-', title.lower())
    if kind == 'sound':
        x = x / np.abs(x).max() * 0.8
    file = 'sounds/' + name + '.mp3'
    with tempfile.NamedTemporaryFile(suffix='.wav') as t:
        w = wave.open(t.name, 'wb')
        w.setnchannels(2), w.setsampwidth(2), w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()), w.close()
        gain = []
        if kind == 'music':
            said = subprocess.run([FF, '-hide_banner', '-i', t.name, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], capture_output=True, text=True).stderr
            m = json.loads(said[said.rindex('{'):])
            gain = ['-af', 'volume=%.2fdB' % min(-16 - float(m['input_i']), -1.5 - float(m['input_tp']))]
        subprocess.run([FF, '-y', '-v', 'error', '-i', t.name, *gain, '-ac', '1' if mono else '2', '-ar', '44100', '-map_metadata', '-1',
                        '-c:a', 'libmp3lame', '-b:a', '96k' if mono else '128k', os.path.join(OUT, file)], check=True)
    a = np.abs(x).max(1)
    tops = [p.max() for p in np.array_split(a, 48)]
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    made.append(dict(id=name, type=kind, title=title, group=group, tags=tags.split(), file=file, seconds=round(len(x) / SR, 4),
                     wave=''.join(digits[round(35 * v / max(tops))] for v in tops), source='versilian' if kind == 'music' else 'freesound', **more))


# ---- hands ----
def begin(x):
    """From just before the first note: a film may wait for it, a player must not."""
    return x[max(0, int(np.argmax(np.abs(x).max(1) > 0.003)) - int(0.01 * SR)):]


def onsets(x, gap, least):
    h = 96
    e = np.sqrt((x[: len(x) // h * h].mean(1).reshape(-1, h) ** 2).mean(1))
    floor, found, i = np.percentile(e, 20), [], 4
    while i < len(e) - 5:
        if e[i] > max(least, 7 * floor) and e[i] > 3 * e[max(0, i - 5): i - 1].max():
            found.append(i * h)
            i += int(gap * SR / h)
        else:
            i += 1
    return found


def cut(x, i, before, length, tail):
    a = max(0, i - int(before * SR))
    y = x[a: a + int(length * SR)].copy()
    y[:48] *= np.linspace(0, 1, 48)[: len(y), None]
    k = int(tail * SR)
    y[-k:] *= np.linspace(1, 0, k)[:, None]
    return y / np.abs(y).max()


def lay(seconds, parts):
    out = np.zeros((int(seconds * SR), 2))
    for y, t, g in parts:
        i = int(t * SR)
        n = min(len(y), len(out) - i)
        out[i: i + n] += y[:n] * g
    k = int(0.03 * SR)
    out[-k:] *= np.linspace(1, 0, k)[:, None]
    return out


keys = band(read(KEYS + '/565645_6652872.wav'), 110)
on = onsets(keys, 0.45, 0.006)
loud = [np.abs(keys[i: i + 4800]).max() for i in on]
taps = [cut(keys, i, 0.004, 0.24, 0.07) for i, v in zip(on, loud) if v >= np.median(loud) * 0.7 and i + 12000 < len(keys)]
bright = lambda y: (np.abs(np.fft.rfft(y.mean(1))) * np.fft.rfftfreq(len(y), 1 / SR)).sum() / np.abs(np.fft.rfft(y.mean(1))).sum()
taps.sort(key=bright)
space, usual = taps[0], taps[2:-3]


def typing(text, pace):
    # People are quicker inside a word than between two, and never hit a key the same way twice.
    t, last, parts = 0.01, -1, []
    for i, c in enumerate(text):
        k = int(rng.choice([k for k in range(len(usual)) if k != last]))
        last = k
        parts.append((space if c == ' ' else usual[k], t, rng.uniform(0.6, 1)))
        t += pace * (rng.uniform(0.75, 1.3) + (0.5 if c == ' ' else 0) + (0.9 if c == ',' else 0))
    return lay(t + 0.2, parts)


T = 'Typing and devices'
keep('Laptop typing', T, 'keyboard computer keys typing mengetik papan ketik', typing('launch plan', 0.108))
keep('Laptop typing long', T, 'keyboard computer keys typing mengetik papan ketik panjang', typing('one place for all of it, made with you', 0.112))
keep('Laptop typing fast', T, 'keyboard computer keys typing mengetik papan ketik cepat', typing('you ask, it makes, you change', 0.078))
keep('Key press', T, 'keyboard key tap single tombol ketik satu', lay(0.24, [(usual[len(usual) // 2], 0.005, 1)]))
keep('Space bar', T, 'keyboard key space enter tombol spasi', lay(0.25, [(space, 0.005, 1)]))
mouse = band(read(KEYS + '/855467_18789903.wav'), 140)
hits = onsets(mouse, 0.05, 0.01)
a, b = next((a, b) for a, b in zip(hits, hits[1:]) if 0.05 * SR < b - a < 0.3 * SR)
down, up = cut(mouse, a, 0.003, 0.06, 0.02), cut(mouse, b, 0.003, 0.07, 0.03)
press = lambda t, hold=0.085: [(down, t, 1), (up, t + hold, 0.6)]
keep('Mouse click', T, 'mouse button click tetikus klik', lay(0.19, press(0.005)))
keep('Mouse double click', T, 'mouse button double tetikus klik ganda', lay(0.36, press(0.005, 0.07) + press(0.17, 0.075)))
page = band(read(KEYS + '/807469_17362843.wav'), 200, 11000)
c = int(np.convolve(np.abs(page).mean(1), np.ones(2400) / 2400, 'same').argmax())
turn = cut(page, c, 0.22, 0.7, 0.3)
turn[: int(0.1 * SR)] *= np.linspace(0, 1, int(0.1 * SR))[:, None] ** 2
keep('Page turn', T, 'paper sheet flip book kertas halaman buku', turn)

# ---- instruments ----
bank = pickle.load(open(BANK, 'rb'))


def tone(kind, m, seconds, attack=0.003, release=0.25, skip=0.0):
    p, x, sr, _ = min(bank[kind], key=lambda v: abs(v[0] - m) + (0.01 if v[0] > m else 0))
    step = 2 ** ((m - p) / 12) * sr / SR
    n = int(min(seconds + release, (len(x) - 2) / step / SR - skip) * SR)
    q = (np.arange(n) + skip * SR) * step
    i = q.astype(int)
    f = (q - i)[:, None]
    t = np.arange(n) / SR
    return (x[i] * (1 - f) + x[i + 1] * f) * (np.minimum(1, t / attack) * np.clip((n / SR - t) / release, 0, 1) ** 1.6)[:, None]


class Hall:
    """A loop: what rings past the end is heard again at the start, so the seam cannot be heard."""

    def __init__(self, bpm, beats, bars):
        self.beat, self.bar = 60 / bpm, beats * 60 / bpm
        self.n = int(round(self.bar * bars * SR))
        self.dry, self.room = np.zeros((self.n, 2)), np.zeros((self.n, 2))

    def at(self, bar, beat=1.0):
        return bar * self.bar + (beat - 1) * self.beat

    def put(self, y, t, g, pan, wet):
        y = y * g * 1.414 * np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)])
        i = (int(round(t * SR)) + np.arange(len(y))) % self.n
        np.add.at(self.dry, i, y), np.add.at(self.room, i, y * wet)

    def piano(self, m, bar, beat, beats, v, wet=0.36, pan=None):
        y = tone('loud' if v > 0.8 and m >= 57 else 'piano', m, beats * self.beat + 0.3, release=0.5)
        y = band(y / (np.abs(y[: SR // 5]).max() or 1), 0, 1500 + 3800 * v ** 1.3)
        self.put(y, self.at(bar, beat) + max(0, rng.normal(0.004, 0.005)), 0.16 * v, (m - 64) / 60 if pan is None else pan, wet)

    def harp(self, m, bar, beat, v, pan=0.2):
        y = tone('harp', m, 2.6, release=0.7)
        self.put(band(y / (np.abs(y[: SR // 4]).max() or 1), 0, 7000), self.at(bar, beat) + max(0, rng.normal(0.004, 0.004)), 0.14 * v, pan, 0.55)

    def bow(self, kind, m, bar, beats, v, swell=0.0):
        y = tone(kind, m, beats * self.beat + 0.2, 0.42, 0.7, 0.12)
        x = np.linspace(0, 1, len(y))[:, None]
        y = y / (np.abs(y).max() or 1) * ((1 - abs(swell)) + abs(swell) * (x if swell > 0 else 1 - x))
        self.put(band(y, 90, 2600 + 3000 * v), self.at(bar) - 0.14, 0.075 * v, {'cello': 0.35, 'viola': 0.1, 'violin': -0.35}[kind], 0.62)

    def master(self):
        n = int(2.9 * SR)
        t, q = np.arange(n) / SR, np.fft.rfftfreq(n, 1 / SR)
        wet = np.zeros_like(self.dry)
        for c in (0, 1):
            F = np.fft.rfft(rng.standard_normal(n))
            ir = sum(np.fft.irfft(F * ((q >= lo) & (q < hi)), n) * np.exp(-t * d) for lo, hi, d in ((60, 350, 1.9), (350, 1800, 2.3), (1800, 4500, 3.4), (4500, 9500, 6)))
            ir *= np.minimum(1, t / 0.018)
            wet[:, c] = np.fft.irfft(np.fft.rfft(self.room[:, c]) * np.fft.rfft(ir / np.sqrt((ir ** 2).sum()), self.n), self.n)
        x = self.dry + wet * 0.95
        x = x / np.abs(x).max()
        return np.tanh(x * 1.2) / np.tanh(1.2) * 0.85


def candlelight():
    # A slow waltz in B minor that finds its way to D.
    h = Hall(92, 3, 12)
    low = [(35, 54, 59, 62), (43, 55, 59, 62), (38, 54, 57, 62), (45, 52, 57, 61), (35, 54, 59, 62), (40, 55, 59, 64), (42, 54, 58, 61), (35, 54, 59, 62),
           (43, 55, 59, 62), (45, 55, 57, 61), (38, 54, 57, 62), (42, 52, 58, 61)]
    tune = {0: [(1, 78, 2), (3, 76, 1)], 1: [(1, 74, 2), (3, 71, 1)], 2: [(1, 73, 1), (2, 74, 1), (3, 78, 1)], 3: [(1, 76, 3)], 4: [(1, 78, 2), (3, 81, 1)], 5: [(1, 79, 1.5), (2.5, 78, .5), (3, 76, 1)],
            6: [(1, 78, 1), (2, 76, 1), (3, 73, 1)], 7: [(1, 74, 3)], 8: [(1, 83, 2), (3, 81, 1)], 9: [(1, 79, 1), (2, 78, 1), (3, 76, 1)], 10: [(1, 78, 2), (3, 74, 1)], 11: [(1, 76, 1), (2, 73, 2)]}
    for b, (bass, *chord) in enumerate(low):
        v = 0.5 + 0.03 * min(b, 9)
        h.piano(bass, b, 1, 3, v)
        for k in (2, 3):
            for m in chord:
                h.piano(m, b, k, 1, v * (0.55 if k == 2 else 0.48))
        for beat, m, d in tune[b]:
            h.piano(m, b, beat, d + 0.6, 0.66 + (0.06 if beat == 1 else 0) + (0.08 if b in (8, 9) else 0), 0.45)
        if b >= 4:
            h.bow('cello', bass + 12, b, 3, 0.6 + 0.05 * (b - 4))
            h.bow('viola', chord[0], b, 3, 0.5)
        if b >= 8:
            h.bow('violin', chord[2] + 12, b, 3, 0.55)
    return h.master(), 92


def morning():
    # Harp in broken chords, strings that hardly move under it.
    h = Hall(72, 4, 8)
    rows = [(41, 48, 57, 60, 64, 67, 72, 67), (43, 50, 57, 59, 62, 67, 71, 67), (40, 47, 55, 59, 62, 67, 71, 67), (45, 52, 55, 60, 64, 67, 72, 67),
            (41, 48, 57, 60, 64, 69, 76, 69), (43, 50, 55, 59, 65, 67, 74, 67), (48, 55, 59, 64, 67, 71, 74, 71), (48, 55, 58, 64, 67, 69, 72, 67)]
    for b, row in enumerate(rows):
        for k, m in enumerate(row):
            h.harp(m, b, 1 + k / 2, 0.72 if k == 0 else 0.42 + 0.05 * (k == 6), -0.25 + k * 0.07)
        h.bow('cello', row[0] if row[0] >= 43 else row[0] + 12, b, 4, 0.7)
        h.bow('viola', row[3], b, 4, 0.55)
        h.bow('violin', row[6], b, 4, 0.42 + 0.04 * b, 0.25)
    for b, beat, m, d in ((0, 3, 84, 2), (1, 1, 83, 2), (1, 3, 79, 2), (2, 2, 78 + 1, 1), (2, 3, 83, 2), (3, 1, 84, 3), (4, 3, 88, 2), (5, 1, 86, 2), (5, 3, 83, 2), (6, 1, 83, 2), (6, 3, 79, 1), (6, 4, 81, 1), (7, 1, 84, 3)):
        h.piano(m, b, beat, d + 1, 0.5, 0.6)
    return h.master(), 72


def doors():
    # A piano figure that stays, while the chords open up around it.
    h = Hall(96, 4, 10)
    chords = [(38, 57, 66), (38, 57, 66), (43, 59, 66), (43, 59, 67), (47, 57, 66), (47, 59, 66), (43, 59, 67), (45, 57, 64), (43, 59, 71), (45, 61, 69)]
    for b, (bass, mid, top) in enumerate(chords):
        v = 0.4 + 0.045 * b
        figure = {8: (79, 71, 83, 71, 81, 71, 83, 71), 9: (76, 69, 81, 69, 79, 69, 73, 69)}.get(b, (74, 69, 78, 69, 76, 69, 78, 69))
        for k, m in enumerate(figure):
            h.piano(m, b, 1 + k / 2, 0.8, v * (1 if k in (0, 3, 6) else 0.68), 0.45, -0.15 + 0.3 * (k % 2))
        h.piano(bass, b, 1, 4, v + 0.12)
        h.piano(bass + 12, b, 3, 2, v)
        if b >= 2:
            h.bow('cello', bass if bass >= 43 else bass + 12, b, 4, 0.55 + 0.07 * b)
            h.bow('viola', mid, b, 4, 0.5 + 0.05 * b)
        if b >= 4:
            h.bow('violin', top, b, 4, 0.4 + 0.07 * b, 0.3 if b > 7 else 0)
        if b in (4, 6, 8):
            for k, m in enumerate((62, 66, 69, 74, 78, 81)):
                h.harp(m + (2 if b == 8 else 0) * (m in (69, 81)), b, 1 + k * 0.08, 0.6 + 0.05 * k, -0.3 + 0.12 * k)
    return h.master(), 96


E = 'music loop bed underscore instrumental musik elegant classy piano strings acoustic elegan mewah '
for title, make, tags in (('Candlelight', candlelight, 'waltz romantic slow cello dansa romantis'), ('Glass morning', morning, 'harp calm soft light harpa tenang'), ('Open doors', doors, 'build hopeful launch reveal harapan peluncuran')):
    x, bpm = make()
    keep(title, 'Music', E + tags, x, False, bpm=bpm, mood='Elegant')
keep('Unbroken line', 'Music', E.replace('loop ', '') + 'waltz launch reveal intro peluncuran', begin(read(FILM)), False, bpm=92, mood='Elegant')

path = OUT + '/sounds.json'
old = json.load(open(path))
titles = {m['title'] for m in made}
gone = [x for x in old if x['title'] in titles and x['id'] not in {m['id'] for m in made}]
# A made up keyboard next to a real one only disappoints.
gone += [x for x in old if x['title'] == 'Mechanical typing']
for x in gone:
    os.remove(os.path.join(OUT, x['file']))
rest = [x for x in old if x['title'] not in titles and x not in gone]
first = next(i for i, x in enumerate(rest) if x['type'] == 'music')
music = [m for m in made if m['type'] == 'music']
others = [m for m in made if m['type'] != 'music']
place = next((i for i, x in enumerate(rest) if x['group'] == T), len(rest))
out = rest[:place] + others + rest[place:]
out = out[:first] + music + out[first:] if first <= place else out[: first + len(others)] + music + out[first + len(others):]
json.dump(out, open(path, 'w'), separators=(',', ':'))
print(len(made), 'recorded', [(m['title'], m['seconds']) for m in made])
