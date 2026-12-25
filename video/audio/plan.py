# Lays the narration on a timeline, with the time of every spoken word (audio/build/words.json from
# audio/words.py), and writes src/timeline.json: the single source of timing for film, mix and captions.
import json, re, numpy as np, soundfile as sf
FPS = 30
# line, pause before it (s)
PLAN = [('hi', 0.9), ('ask', 1.1), ('ans', 0.7), ('how', 1.0), ('live', 0.8), ('stop', 0.9), ('board', 0.8), ('lang', 1.0), ('more', 0.7), ('es', 0.7), ('keep', 0.8), ('gaps', 0.9),
        ('drift', 0.9), ('plan', 0.9), ('priv', 1.0), ('aws', 0.9), ('end', 1.3), ('comp', 0.8)]
TAIL = 3.2
words = json.load(open('audio/build/words.json'))
t, cues = 0.0, {}
for pid, gap in PLAN:
    a, sr = sf.read(f'audio/build/vo_{pid}.wav')
    loud = np.where(np.abs(a) > 0.02)[0]
    on, off = loud[0] / sr, loud[-1] / sr
    t += gap
    place = t - on
    cues[pid] = {'file': f'vo_{pid}.wav', 'place': round(place, 3), 'at': round(t, 3), 'end': round(place + off, 3),
                 'words': [[re.sub(r'[^a-z\']', '', w['w'].lower()), round(place + w['s'], 3)] for w in words[pid]]}
    t = place + off
total = round((t + TAIL) * FPS)
json.dump({'fps': FPS, 'total': total, 'cues': cues}, open('src/timeline.json', 'w'), indent=1)
print('total', round(total / FPS, 2), 's')
for k, c in cues.items(): print(k, c['at'], c['end'], ' '.join(w for w, _ in c['words']))
