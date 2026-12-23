# Captions from the same script and timeline the film uses, split at sentence ends.
import json, re
T = json.load(open('src/timeline.json'))['cues']; S = json.load(open('audio/script.json'))
def ts(s):
    h, r = divmod(max(0, s), 3600); m, s2 = divmod(r, 60)
    return f'{int(h):02d}:{int(m):02d}:{s2:06.3f}'
rows = []
for l in S:
    c, parts, i = T[l['id']], re.findall(r'[^.!?]+[.!?]+', l['text']), 0
    for p in parts:
        at = c['words'][min(i, len(c['words']) - 1)][1] if i else c['at']
        rows.append([at, c['end'], p.strip()]); i += len(p.split())
for a, b in zip(rows, rows[1:]): a[1] = min(a[1] + 0.6, b[0] - 0.05)
out = ['WEBVTT', '', 'NOTE Deskmind film. Synthetic narration, made on this machine.', '']
for i, (a, b, t) in enumerate(rows, 1): out += [str(i), f'{ts(a)} --> {ts(b)} line:5%', t, '']
open('../public/video/deskmind-launch.vtt', 'w').write('\n'.join(out))
print(len(rows), 'captions')
