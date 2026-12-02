"""Turn a WebVTT description file into a spoken audio-description track and mux it into the video.

For each NAME given: reads text/NAME.vtt next to NAME.mp4, speaks every cue with Piper, places each clip at
its cue start (sped up to at most 1.2x if it would run into the next cue; longer overruns are reported),
mixes the clips into one track and writes NAME-ad.mp4 (video stream copied, AAC audio added).
Prints one line per video with the cue count and any overrun, so a person can review timing.
"""
import json, re, subprocess, sys, wave, os, tempfile

VOICE = '/voices/en_US-lessac-medium.onnx'

def ts(s):
    h, m, rest = s.split(':'); return int(h) * 3600 + int(m) * 60 + float(rest)

def cues(path):
    out = []
    for block in open(path, encoding='utf-8').read().split('\n\n'):
        m = re.search(r'(\d\d:\d\d:\d\d\.\d+)\s*-->\s*(\d\d:\d\d:\d\d\.\d+)[^\n]*\n(.+)', block, re.S)
        if m: out.append((ts(m.group(1)), ts(m.group(2)), ' '.join(m.group(3).split())))
    return out

def dur(wav):
    with wave.open(wav) as w: return w.getnframes() / w.getframerate()

def main(root, names):
    for name in names:
        src = os.path.join(root, f'{name}.mp4')
        if name == 'tour' and not os.path.exists(src): src = os.path.join(root, 'tour.mp4')
        cs = cues(os.path.join(root, 'text', f'{name}.vtt'))
        tmp = tempfile.mkdtemp()
        inputs, filters, notes = [], [], []
        for i, (a, b, text) in enumerate(cs):
            wav = os.path.join(tmp, f'c{i}.wav')
            say = text.replace('“', '"').replace('”', '"').replace('·', ',').replace('…', '.')
            subprocess.run(['piper', '--model', VOICE, '--output_file', wav, '--sentence_silence', '0.15'], input=say.encode(), check=True, capture_output=True)
            room = (cs[i + 1][0] if i + 1 < len(cs) else b + 2) - a - 0.15
            d = dur(wav); tempo = 1.0
            if d > room: tempo = min(1.2, d / room)
            if d / tempo > room + 0.05: notes.append(f'cue {i + 1} overruns by {d / tempo - room:.1f}s')
            inputs += ['-i', wav]
            f = f'[{i + 1}:a]' + (f'atempo={tempo:.3f},' if tempo > 1.0 else '') + f'adelay={int(a * 1000)}|{int(a * 1000)}[d{i}]'
            filters.append(f)
        mix = ''.join(f'[d{i}]' for i in range(len(cs))) + f'amix=inputs={len(cs)}:normalize=0,apad[aout]'
        out = os.path.join(root, f'{name}-ad.mp4')
        cmd = ['ffmpeg', '-v', 'error', '-y', '-i', src, *inputs, '-filter_complex', ';'.join(filters + [mix]),
               '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart',
               '-metadata:s:a:0', 'language=eng', '-metadata:s:a:0', 'title=Audio description', out]
        subprocess.run(cmd, check=True)
        print(json.dumps({'video': name, 'cues': len(cs), 'out': os.path.basename(out), 'overruns': notes}))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
