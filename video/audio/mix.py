# Original score + sound design, synthesized from scratch with numpy/scipy (no samples, no third-party
# audio), then the Kokoro narration laid on top with ducking. Output: public/mix.wav (48 kHz stereo).
import json, numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly

SR = 48000
T = json.load(open('src/timeline.json'))
C, S = T['cues'], {s['id']: s for s in T['scenes']}
DUR = T['total'] / T['fps']
N = int(DUR * SR) + SR
rng = np.random.default_rng(7)
mus = np.zeros((N, 2)); sfx = np.zeros((N, 2)); vo = np.zeros((N, 2))

def lp(x, f, o=2): return sosfilt(butter(o, f, 'low', fs=SR, output='sos'), x, axis=0)
def hp(x, f, o=2): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x, axis=0)
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], 'band', fs=SR, output='sos'), x, axis=0)
def add(buf, t, sig, gain=1.0, pan=0.0):
    i = int(t * SR)
    if sig.ndim == 1:
        sig = np.stack([sig * np.sqrt(0.5 * (1 - pan)), sig * np.sqrt(0.5 * (1 + pan))], 1)
    j = min(N, i + len(sig))
    if i < 0: sig, i = sig[-i:], 0
    buf[i:j] += sig[: j - i] * gain
def env(n, a, r, curve=3.0):
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(a, 1e-4)) * np.exp(-curve * np.maximum(0, t - a) / max(r, 1e-4))
    return e
def hz(m): return 440 * 2 ** ((m - 69) / 12)

# --- Reverb IR (synthetic, stereo) ---
irn = int(2.8 * SR)
ir = rng.standard_normal((irn, 2)) * np.exp(-np.arange(irn) / SR * 2.2)[:, None]
ir = lp(ir, 6000); ir[: int(0.012 * SR)] *= 0.2; ir /= np.abs(ir).sum(0) ** 0.5 * 4

# --- Pad: warm detuned voices, slow swells; chord per section ---
CH = {  # midi notes
    'Dmaj9': [50, 57, 61, 64, 66], 'Bm9': [47, 54, 57, 61, 62], 'Gmaj7': [43, 50, 54, 59, 62],
    'A6sus': [45, 52, 54, 59, 62], 'Em9': [52, 55, 59, 62, 66], 'Dadd9': [50, 57, 62, 64, 66],
}
drop = C['intro']['end'] + 0.35
prog = [(0, 'Bm9'), (drop, 'Dmaj9'), (S['hindi']['start'], 'Bm9'), (S['langs']['start'], 'Gmaj7'),
        (S['live']['start'], 'Dmaj9'), (S['device']['start'], 'A6sus'), (S['memory']['start'], 'Bm9'),
        (S['blockers']['start'], 'Gmaj7'), (S['drift']['start'], 'Em9'), (S['gaps']['start'], 'A6sus'),
        (S['team']['start'], 'Gmaj7'), (S['end']['start'] + 0.8, 'Dadd9'), (DUR, None)]
def pad_voice(f, n, det):
    t = np.arange(n) / SR
    s = np.zeros(n)
    for d in (-det, 0, det):
        ph = 2 * np.pi * f * (1 + d) * t + rng.uniform(0, 6.28)
        s += np.sin(ph) + 0.28 * np.sin(2 * ph) + 0.12 * np.sin(3 * ph) + 0.05 * np.sin(5 * ph)
    return s / 3
pad = np.zeros((N, 2))
for (t0, ch), (t1, _) in zip(prog, prog[1:]):
    if ch is None: continue
    n = int((t1 - t0 + 1.6) * SR)
    e = np.minimum(1, np.arange(n) / SR / 0.9) * np.clip((t1 - t0 + 1.6 - np.arange(n) / SR) / 1.6, 0, 1)
    for k, m in enumerate(CH[ch]):
        L = pad_voice(hz(m), n, 0.0035); R = pad_voice(hz(m), n, 0.0042)
        g = 0.05 if k else 0.065
        add(pad, t0, np.stack([L, R], 1) * e[:, None], g)
pad = lp(pad, 1700)
pre = np.clip((np.arange(N) / SR) / drop, 0, 1) ** 2 * 0.35  # quiet before the drop
pad *= np.where(np.arange(N) / SR < drop, pre, 1)[:, None]
mus += pad

# --- Pulse: soft bell plucks on 8ths after the drop, 96 bpm, arpeggiating the chord ---
BPM = 96; step = 60 / BPM / 2
def pluck(f, n=int(0.9 * SR)):
    t = np.arange(n) / SR
    s = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * f * 2.01 * t) * np.exp(-t * 9) + 0.15 * np.sin(2 * np.pi * f * 3 * t) * np.exp(-t * 14))
    return s * env(n, 0.004, 0.5, 4)
def chord_at(t):
    cur = prog[0][1]
    for t0, ch in prog:
        if ch and t >= t0: cur = ch
    return CH[cur]
pattern = [0, 2, 3, 4, 2, 3, 1, 4]
t = drop + step * 4; i = 0
pulse = np.zeros((N, 2))
while t < S['end']['start'] + 0.8:
    notes = chord_at(t)
    m = notes[pattern[i % 8] % len(notes)] + 12
    vel = 0.5 + 0.5 * (i % 2 == 0)
    add(pulse, t, pluck(hz(m)), 0.045 * vel, pan=0.35 * np.sin(i * 0.9))
    t += step; i += 1
mus += pulse

# --- Bass: sustained root, sub sine, from the live scene ---
bass = np.zeros(N)
for (t0, ch), (t1, _) in zip(prog, prog[1:]):
    if ch is None or t0 < S['live']['start'] - 0.01 or t0 > S['end']['start']: continue
    n = int((t1 - t0) * SR); tt = np.arange(n) / SR
    f = hz(CH[ch][0] - 12)
    bass[int(t0 * SR): int(t0 * SR) + n] += np.sin(2 * np.pi * f * tt) * np.minimum(1, tt / 0.08) * np.clip((t1 - t0 - tt) / 0.3, 0, 1)
mus += np.stack([bass, bass], 1) * 0.11

# --- Light percussion from the live scene: soft kick on beats, shaker on offbeats ---
def kick():
    n = int(0.35 * SR); tt = np.arange(n) / SR
    f = 48 + 70 * np.exp(-tt * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 9)
def shaker():
    n = int(0.08 * SR)
    return hp(rng.standard_normal(n), 7000) * env(n, 0.005, 0.04, 3)
t = S['live']['start']; b = 0
while t < S['end']['start'] + 0.6:
    if b % 2 == 0: add(mus, t, kick(), 0.16)
    else: add(mus, t, shaker(), 0.03, pan=0.3)
    t += step; b += 1

# --- Riser into the drop, sub drop + impact on the reveal ---
n = int(drop * SR); tt = np.arange(n) / SR
noise = rng.standard_normal(n)
rise = np.zeros(n)
for k in range(12):  # sweeping band
    a, b2 = k * n // 12, (k + 1) * n // 12
    fc = 300 * (14 ** (k / 11))
    rise[a:b2] = bp(noise, fc * 0.7, min(fc * 1.4, 20000))[a:b2]
rise *= (tt / drop) ** 3
tone = np.sin(2 * np.pi * np.cumsum(110 * 2 ** (2 * tt / drop)) / SR) * (tt / drop) ** 4 * 0.4
add(sfx, 0, np.stack([rise + tone, np.roll(rise, 90) + tone], 1), 0.22)
n = int(2.6 * SR); tt = np.arange(n) / SR
sub = np.sin(2 * np.pi * np.cumsum(30 + 34 * np.exp(-tt * 3.2)) / SR) * np.exp(-tt * 1.3) * np.minimum(1, tt / 0.005)
add(sfx, drop, sub, 0.6)
imp = lp(rng.standard_normal(int(0.9 * SR)), 2500) * env(int(0.9 * SR), 0.002, 0.18, 4)
add(sfx, drop, imp, 0.2)
add(sfx, drop, kick(), 0.35)

# --- Whooshes at scene changes ---
def whoosh(len_s=0.7):
    n = int(len_s * SR); tt = np.arange(n) / SR
    x = rng.standard_normal(n); out = np.zeros(n)
    for k in range(10):
        a, b2 = k * n // 10, (k + 1) * n // 10
        fc = 500 + 3500 * np.sin(np.pi * (k + 0.5) / 10)
        out[a:b2] = bp(x, fc * 0.6, fc * 1.5)[a:b2]
    e = np.sin(np.pi * tt / len_s) ** 2
    return out * e
for s in T['scenes'][1:]:
    w = whoosh()
    add(sfx, s['start'] - 0.35, np.stack([w, np.roll(w, 300)], 1), 0.09)

# --- UI pops, glass shimmers ---
def pop(f=1400):
    n = int(0.09 * SR); tt = np.arange(n) / SR
    return np.sin(2 * np.pi * np.cumsum(f * (1 - 0.35 * tt / 0.09)) / SR) * env(n, 0.002, 0.03, 3)
def glass(f=2093):
    n = int(1.8 * SR); tt = np.arange(n) / SR
    s = sum(np.sin(2 * np.pi * f * r * tt) * np.exp(-tt * d) / (k + 1) for k, (r, d) in enumerate([(1, 3), (2.76, 5), (5.4, 8), (1.5, 4)]))
    return s * np.minimum(1, tt / 0.003)
POPS = [C['langs1']['at'], C['langs2']['at'], C['langs3']['at'], C['dev1']['at'], C['dev2']['at'], C['dev3']['at'],
        C['team1']['at'], C['team2']['at'], C['team3']['at'], C['hindi']['end'] + 0.1, C['live2']['at']]
for i, t0 in enumerate(POPS):
    add(sfx, t0, pop(1300 + 120 * (i % 3)), 0.07, pan=0.2 * ((i % 3) - 1))
GLASS = [C['dev4']['at'] + 0.6, C['mem2']['at'], C['blk']['at'] + 1.4, C['drift']['at'] + 0.9, C['gaps']['at'] + 1.2, C['end1']['at']]
for t0 in GLASS:
    add(sfx, t0, glass(), 0.05)

# --- Narration, with the music ducked underneath ---
duck = np.ones(N)
for pid, c in C.items():
    a, sr = sf.read(f"audio/build/{c['file']}")
    a = resample_poly(a, SR, sr)
    a = hp(a, 70)
    add(vo, c['place'], a, 0.95)
    i0, i1 = int((c['at'] - 0.15) * SR), int((c['end'] + 0.25) * SR)
    duck[max(0, i0):i1] = 0.55
duck = lp(duck, 4.0, 1)
wet = fftconvolve(mus + sfx * 0.6, ir, axes=0)[:N]
vow = fftconvolve(vo, ir, axes=0)[:N] * 0.08
mix = (mus * duck[:, None] + wet * 0.55 * duck[:, None] + sfx) * 0.9 + vo + vow
# fade the tail to silence so the loop restarts cleanly
fade = np.clip((DUR - np.arange(N) / SR) / 2.2, 0, 1) ** 2
mix *= fade[:, None]
mix = mix[: int(DUR * SR)]
mix /= np.abs(mix).max() / 0.89
sf.write('audio/build/mix_raw.wav', mix, SR, subtype='PCM_24')
print('drop at', round(drop, 2), 'dur', round(DUR, 2))
