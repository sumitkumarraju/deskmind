# A short spoken meeting (Kokoro voices) used as the fake microphone for the film's live recording.
import numpy as np, soundfile as sf
from scipy.signal import resample_poly
from kokoro_onnx import Kokoro
k = Kokoro('models/kokoro-v1.0.onnx', 'models/voices-v1.0.bin')
L = [('am_michael', 'Priya will send the pricing deck to Acorn by Monday.'),
     ('af_bella', 'Tomas will fix the import crash before Wednesday.'),
     ('bm_george', 'Marco will book the venue for the offsite by next Friday.'),
     ('am_michael', 'We decided to ship the new onboarding in January.'),
     ('af_bella', 'Amara will draft the onboarding emails by Tuesday.')]
out = []
for v, t in L:
    s, sr = k.create(t, voice=v, speed=0.95, lang='en-us')
    out += [s, np.zeros(int(sr * 1.3), dtype=s.dtype)]
a = np.concatenate(out + [np.zeros(sr * 40, dtype=out[0].dtype)])
sf.write('capture/raw/meeting48.wav', resample_poly(a, 2, 1), 48000, subtype='PCM_16')
print(len(a) / sr)
