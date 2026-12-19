# Captions from the same timeline the film and mix use.
import json
T = json.load(open('src/timeline.json')); C = T['cues']
def ts(s):
    h, r = divmod(max(0, s), 3600); m, s2 = divmod(r, 60)
    return f'{int(h):02d}:{int(m):02d}:{s2:06.3f}'
GROUPS = [
    (['intro'], 'Introducing Deskmind.'),
    (['speak'], 'Talk the way your team really talks.'),
    (['hindi'], 'मैं शुक्रवार तक डेक भेज दूंगी।\n(I’ll send the deck by Friday.)'),
    (['langs1', 'langs2', 'langs3'], 'English. Hindi. Or a little of both.'),
    (['live1'], 'Deskmind turns every word into tasks and decisions.'),
    (['live2'], 'Live. While you talk.'),
    (['dev1', 'dev2', 'dev3'], 'Owners. Due dates. Priorities.'),
    (['dev4'], 'And all of it stays on your device.'),
    (['mem1', 'mem2'], 'It remembers who promised what. And who slipped.'),
    (['blk'], 'It sees what’s blocking what, and lights up the critical path.'),
    (['drift'], 'When a decision quietly changes, you’ll know.'),
    (['gaps'], 'And before you hang up, it asks what’s still missing.'),
    (['team1', 'team2', 'team3'], 'One board. Your whole team. Always in sync.'),
    (['end1', 'end2', 'end3'], 'Deskmind. Meetings become tasks while you talk.\nOn your device.'),
]
out = ['WEBVTT', '', 'NOTE Deskmind launch film. Narration by Kokoro-82M (on-device TTS).', '']
for i, (ids, text) in enumerate(GROUPS, 1):
    a, b = C[ids[0]]['at'] - 0.1, C[ids[-1]]['end'] + 0.5
    if i < len(GROUPS):
        b = min(b, C[GROUPS[i][0][0]]['at'] - 0.15)
    out += [str(i), f'{ts(a)} --> {ts(b)} line:78%', text, '']
open('../public/video/deskmind-launch.vtt', 'w').write('\n'.join(out))
print('\n'.join(out[:12]))
