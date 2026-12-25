# The published narration: Chatterbox (MIT, resemble-ai/chatterbox) on this machine, in its own
# environment (pip install chatterbox-tts). The reference clip is spoken by the Kokoro voice, so no real
# person's voice is copied. Usage: python audio/voice.py ref.wav  -> audio/build/vo_<id>.wav
import json, sys, torch, soundfile as sf
from chatterbox.tts import ChatterboxTTS
m = ChatterboxTTS.from_pretrained(device='mps')
for l in json.load(open('audio/script.json')):
    if 'voice' in l: continue  # another speaker: audio/vo.py <id>
    torch.manual_seed(l.get('seed', 11))
    w = m.generate(l['text'], audio_prompt_path=sys.argv[1], exaggeration=0.55, cfg_weight=0.4, temperature=0.7)
    sf.write(f"audio/build/vo_{l['id']}.wav", w.squeeze().cpu().numpy(), m.sr)
