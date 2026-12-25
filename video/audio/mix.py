# Original soft score and mouse sounds, synthesized from scratch with numpy/scipy (no samples, no
# third-party audio), with the narration on top. Output: audio/build/mix_raw.wav (48 kHz stereo).
import json, numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly
SR = 48000
T = json.load(open('src/timeline.json')); C = T['cues']
DUR = T['total'] / T['fps']; N = int(DUR * SR) + SR
rng = np.random.default_rng(5)
mus, sfx, vo = np.zeros((N, 2)), np.zeros((N, 2)), np.zeros((N, 2))
flt = lambda x, f, kind, o=2: sosfilt(butter(o, f, kind, fs=SR, output='sos'), x, axis=0)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
def add(buf, t, sig, gain=1.0, pan=0.0):
    i = max(0, int(t * SR)); j = min(N, i + len(sig))
    if sig.ndim == 1: sig = np.stack([sig * np.sqrt(0.5 * (1 - pan)), sig * np.sqrt(0.5 * (1 + pan))], 1)
    if j > i: buf[i:j] += sig[: j - i] * gain
word = lambda l, w: next(t for x, t in C[l]['words'] if x.startswith(w))

# Chords, two bars each at 84 bpm: warm major sevenths
beat = 60 / 84; bar = beat * 4
CH = [[41, 53, 57, 60, 64], [45, 52, 55, 60, 64], [38, 53, 57, 60, 65], [43, 53, 58, 60, 65], [41, 53, 57, 60, 64], [48, 52, 55, 59, 64], [46, 53, 57, 62, 65], [43, 53, 58, 62, 65]]
def pad(f, n):
    t = np.arange(n) / SR; s = np.zeros(n)
    for d in (-0.003, 0, 0.0035):
        ph = 2 * np.pi * f * (1 + d) * t + rng.uniform(0, 6.28)
        s += np.sin(ph) + 0.22 * np.sin(2 * ph) + 0.06 * np.sin(3 * ph)
    return s / 3
def keys(f, vel, n=int(2.4 * SR)):  # a soft felt piano: gentle hammer, quick upper partials
    t = np.arange(n) / SR
    s = sum(a * np.sin(2 * np.pi * f * k * (1 + 0.0003 * k * k) * t) * np.exp(-t * (1.5 + 1.3 * k)) for k, a in ((1, 1), (2, 0.4), (3, 0.16), (4, 0.07)))
    thump = flt(rng.standard_normal(n), 500, 'low') * np.exp(-t * 60) * 0.25
    return (s + thump) * np.minimum(1, t / 0.006) * vel
start = C['ask']['at'] - 0.4  # the band comes in after the hello
t, i = 0.0, 0
while t < DUR:
    ch = CH[i % 8]; n = int((bar * 2 + 1.5) * SR); x = np.arange(n) / SR
    e = np.minimum(1, x / 1.2) * np.clip((bar * 2 + 1.5 - x) / 1.5, 0, 1)
    for k, m in enumerate(ch): add(mus, t, np.stack([pad(hz(m), n), pad(hz(m), n)], 1) * e[:, None], 0.05 if k else 0.075)
    t += bar * 2; i += 1
mus = flt(mus, 1500, 'low')
pat = [(0, 1, .9), (1, 3, .55), (1.5, 4, .6), (2.5, 2, .5), (3, 3, .6), (4, 1, .8), (5, 4, .55), (5.5, 3, .5), (6.5, 2, .55), (7, 4, .45)]
t, i = 0.0, 0
while t < DUR - 4:
    for b, k, v in pat:
        at = t + b * beat + rng.normal(0, 0.006)
        if at >= start: add(mus, at, keys(hz(CH[i % 8][k] + 12), v * rng.uniform(0.85, 1)), 0.075, pan=0.3 * np.sin(b * 1.7))
    t += bar * 2; i += 1
# a very light pulse once the product is on screen
lo, hi = C['how']['at'] - 0.6, C['end']['at'] - 0.7
t = np.ceil(lo / beat) * beat; b = int(round(t / beat))
while t < hi:
    n = int(0.3 * SR); x = np.arange(n) / SR
    if b % 2 == 0: add(mus, t, np.sin(2 * np.pi * np.cumsum(46 + 34 * np.exp(-x * 32)) / SR) * np.exp(-x * 11), 0.13)
    n = int(0.05 * SR); x = np.arange(n) / SR
    add(mus, t + beat / 2, flt(rng.standard_normal(n), 7500, 'high') * np.exp(-x * 90), 0.018, pan=0.25)
    t += beat; b += 1
# hello and goodbye: one warm chord each
for t0 in (C['hi']['at'] - 0.1, C['end']['at'] - 0.3):
    for k, m in enumerate([53, 57, 60, 64, 69, 72]): add(mus, t0 + k * 0.045, keys(hz(m), 0.8), 0.11, pan=(k - 2.5) / 6)

# Mouse clicks and pen strokes where the film shows them
def click():
    n = int(0.05 * SR); x = np.arange(n) / SR
    return flt(rng.standard_normal(n), [1500, 6000], 'band') * (np.exp(-x * 260) + 0.45 * np.exp(-np.abs(x - 0.028) * 420))
def pen(d):
    n = int(d * SR); x = np.arange(n) / n
    return flt(rng.standard_normal(n), [1800, 5200], 'band') * np.sin(np.pi * x) ** 0.7 * (0.75 + 0.25 * np.sin(2 * np.pi * 9 * x))
def air(d=0.9):
    n = int(d * SR); x = np.arange(n) / n
    return flt(rng.standard_normal(n), [250, 1400], 'band') * np.sin(np.pi * x) ** 2
for t0 in (word('how', 'record') + .1, word('how', 'talk') + .15, word('stop', 'stop') + .2, word('stop', 'one') + .15, word('keep', 'keep') - .15, word('plan', 'meeting') + .05, word('plan', 'opens') - .1, word('aws', 'tasks') + .1):
    add(sfx, t0, click(), 0.5)
for t0, d in ((word('ask', "who's") + .6, .7), (word('ans', 'written') + .1, .7), (word('live', "who's"), .5), (word('live', 'when') + .1, .6), (word('stop', 'check'), .5), (word('stop', 'check') + .6, .5),
              (word('board', 'fix'), .6), (word('lang', 'hindi'), .8), (word('lang', 'understands') - .1, .8), (word('es', 'propuesta'), .7), (word('keep', 'task') - .1, .7), (word('keep', 'keep') + .3, .7), (word('gaps', 'who') - .05, .5), (word('drift', 'then') - .55, .7), (word('drift', 'saying') - .35, .7),
              (word('plan', 'opens') + .65, .65), (word('priv', 'never') - .1, .9), (word('aws', 'amplify') - .4, .7), (word('end', 'keeps') + .2, .7)):
    add(sfx, t0, pen(d), 0.035)
for k in ('ask', 'how', 'lang', 'es', 'keep', 'gaps', 'drift', 'plan', 'priv', 'aws', 'end'): add(sfx, C[k]['at'] - 0.65, air(), 0.06)

# Room, narration, ducking
irn = int(2.2 * SR); ir = rng.standard_normal((irn, 2)) * np.exp(-np.arange(irn) / SR * 2.6)[:, None]
ir = flt(ir, 5000, 'low'); ir /= np.sqrt((ir ** 2).sum(0)) * 1.0
duck = np.ones(N)
for c in C.values():
    a, sr = sf.read(f"audio/build/{c['file']}"); a = flt(resample_poly(a, SR, sr), 75, 'high')
    loud = np.sqrt(np.mean(a[np.abs(a) > 0.02] ** 2)); add(vo, c['place'], a * (0.13 / loud), 1.0)
    duck[max(0, int((c['at'] - 0.25) * SR)): int((c['end'] + 0.3) * SR)] = 0.42
duck = flt(duck - 1, 2.2, 'low', 1) + 1
wet = np.stack([fftconvolve(mus[:, k] + 0.4 * sfx[:, k], ir[:, k])[:N] for k in (0, 1)], 1)
bed = (mus + 0.35 * wet) * duck[:, None]
bed *= 0.05 / np.sqrt(np.mean(bed ** 2))
out = (bed + sfx * 0.5 + vo)[: int(DUR * SR)]
x = np.arange(len(out)) / SR
out *= (np.minimum(1, x / 0.6) * np.clip((DUR - x) / 1.8, 0, 1) ** 1.3)[:, None]
out *= 0.89 / np.abs(out).max()
sf.write('audio/build/mix_raw.wav', out, SR, subtype='PCM_24'); print('mix', round(DUR, 1), 's')
