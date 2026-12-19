# Lays the narration phrases on a timeline and writes src/timeline.json, the single source of
# timing for the Remotion scenes (visual cues) and the audio mixer (VO placement, SFX hits).
import json, numpy as np, soundfile as sf
FPS = 30
# scene id, lead-in (s), [(phrase, pause before it in s)], tail (s)
SCENES = [
    ('intro', 0.7, [('intro', 0)], 3.0),
    ('speak', 0.25, [('speak', 0)], 0.55),
    ('hindi', 0.2, [('hindi', 0)], 0.75),
    ('langs', 0.2, [('langs1', 0), ('langs2', 0.25), ('langs3', 0.3)], 0.8),
    ('live', 0.5, [('live1', 0), ('live2', 0.35)], 0.75),
    ('device', 0.3, [('dev1', 0), ('dev2', 0.12), ('dev3', 0.12), ('dev4', 0.4)], 0.8),
    ('memory', 0.3, [('mem1', 0), ('mem2', 0.3)], 0.9),
    ('blockers', 0.3, [('blk', 0)], 0.9),
    ('drift', 0.3, [('drift', 0)], 1.0),
    ('gaps', 0.3, [('gaps', 0)], 1.0),
    ('team', 0.3, [('team1', 0), ('team2', 0.15), ('team3', 0.15)], 0.9),
    ('end', 0.8, [('end1', 0), ('end2', 0.45), ('end3', 0.3)], 3.4),
]
def onset_offset(path):
    a, sr = sf.read(path)
    idx = np.where(np.abs(a) > 0.02)[0]
    return idx[0] / sr, idx[-1] / sr, len(a) / sr
t = 0.0
scenes, cues = [], {}
for sid, lead, phrases, tail in SCENES:
    start = t
    t += lead
    for pid, gap in phrases:
        t += gap
        on, off, dur = onset_offset(f'audio/build/vo_{pid}.wav')
        cues[pid] = {'file': f'vo_{pid}.wav', 'place': round(t - on, 3), 'at': round(t, 3), 'end': round(t + off - on, 3)}
        t += off - on
    t += tail
    scenes.append({'id': sid, 'start': round(start, 3), 'end': round(t, 3)})
for s in scenes:
    s['from'] = round(s['start'] * FPS)
    s['dur'] = round(s['end'] * FPS) - s['from']
total = round(t * FPS)
json.dump({'fps': FPS, 'total': total, 'scenes': scenes, 'cues': cues}, open('src/timeline.json', 'w'), indent=1)
print('total', round(t, 2), 's'); [print(s['id'], s['start'], s['end']) for s in scenes]
