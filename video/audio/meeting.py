# A short spoken meeting (Kokoro voices) used as the fake microphone for the record-dialog capture.
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
k = Kokoro('models/kokoro-v1.0.onnx', 'models/voices-v1.0.bin')
L = [('am_michael', 'Okay, quick sync before the launch.'),
     ('af_bella', 'Maya: I will send the pricing deck to Acorn by Friday.'),
     ('bm_george', 'Someone should look at the onboarding emails.'),
     ('am_michael', 'We decided to ship the new onboarding in January.'),
     ('af_bella', 'We also need to fix the CSV import crash.'),
     ('bm_george', 'Tomas will record the product demo.')]
out = []
for v, t in L:
    s, sr = k.create(t.replace('Maya: ', ''), voice=v, speed=1.0, lang='en-us')
    out += [s, np.zeros(int(sr * 0.6), dtype=s.dtype)]
a = np.concatenate(out + [np.zeros(sr * 20, dtype=out[0].dtype)])
sf.write('capture/raw/meeting.wav', a, sr, subtype='PCM_16')
print(len(a) / sr)
