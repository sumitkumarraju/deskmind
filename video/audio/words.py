# Listens back to every narration line on this machine (faster-whisper): checks that the voice said
# the script, and stores when each word starts, so marks and clicks land on the word.
import json, re, unicodedata
import soundfile as sf
from scipy.signal import resample_poly
from faster_whisper import WhisperModel
m = WhisperModel('small', device='cpu', compute_type='int8')
plain = lambda s: unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
norm = lambda s: re.sub(r"[^a-z' ]", '', plain(s.lower().replace('’', "'").replace('-', ' '))).split()
out, bad = {}, []
for l in json.load(open('audio/script.json')):
    a, sr = sf.read(f"audio/build/vo_{l['id']}.wav", dtype='float32')
    seg, _ = m.transcribe(resample_poly(a, 16000, sr).astype('float32'), language=l.get('lang', 'en'), word_timestamps=True, initial_prompt='Deskmind, AWS Amplify, Hindi.')
    ws = [w for s in seg for w in s.words]
    out[l['id']] = [{'w': w.word.strip(), 's': round(w.start, 3), 'e': round(w.end, 3)} for w in ws]
    heard, want = norm(' '.join(w.word for w in ws)), norm(l['text'])
    print('ok ' if heard == want else 'DIFF', l['id'], '' if heard == want else ' '.join(heard))
json.dump(out, open('audio/build/words.json', 'w'), indent=1)
