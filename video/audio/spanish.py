# A short Spanish meeting (Kokoro voices) used as the fake microphone for capture/spanish.mjs.
import numpy as np, soundfile as sf
from scipy.signal import resample_poly
from kokoro_onnx import Kokoro
k = Kokoro('models/kokoro-v1.0.onnx', 'models/voices-v1.0.bin')
out = []
for v, t in [('ef_dora', 'Marta va a enviar la propuesta al cliente el lunes.'), ('em_alex', 'Marco tiene que reservar la sala antes del viernes.'),
             ('ef_dora', 'Hemos decidido lanzar la nueva versión en enero.')]:
    s, sr = k.create(t, voice=v, speed=0.95, lang='es')
    out += [s, np.zeros(int(sr * 0.9), dtype=s.dtype)]
a = np.concatenate(out + [np.zeros(sr * 60, dtype=out[0].dtype)])
sf.write('capture/raw/spanish48.wav', resample_poly(a, 2, 1), 48000, subtype='PCM_16')
print(len(a) / sr)
