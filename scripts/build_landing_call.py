"""Build the landing page's sample call: audio, waveform, word timings and findings.

Everything the page shows about this call comes from here. The findings are the
real output of the policy engine for core/data/landing_call.json, and
tests/test_landing_call.py fails if the generated file drifts from the engine.

The voices are computer-generated with Kokoro-82M (Apache-2.0), run offline.
This script is only needed when the call changes. It wants its own environment:

    pip install kokoro-onnx soundfile faster-whisper   # plus ffmpeg on PATH
    python scripts/build_landing_call.py voices --work /tmp/call --kokoro kokoro-v1.0.onnx --voices voices-v1.0.bin
    python scripts/build_landing_call.py timings --work /tmp/call

The last step uses the project environment and refreshes only rules and findings:

    python scripts/build_landing_call.py findings
"""

import argparse
import asyncio
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
SOURCE = ROOT / 'core/data/landing_call.json'
OUTPUT = ROOT / 'frontend/src/data/landing-call.json'
AUDIO = ROOT / 'frontend/public/landing/call.mp3'
RATE = 24000
PEAKS_PER_SECOND = 20
VOICES = {'Agent': ('af_heart', 1.06), 'Customer': ('am_michael', 1.08)}
LEAD_IN, TAIL = 0.35, 0.7
# Seconds of silence before each speaker answers.
REPLY_GAP = {'Agent': 0.75, 'Customer': 0.45}


def assessment() -> dict:
    from core.policy_assessment import assess_policies
    from core.reliability import PolicyRule
    from core.speakers import parse_speaker_turns

    source = json.loads(SOURCE.read_text())
    transcript = '\n'.join(f'{speaker}: {text}' for speaker, text in source['turns'])
    rules = [PolicyRule(**rule) for rule in source['rules']]
    report = asyncio.run(assess_policies(parse_speaker_turns(transcript), rules))
    return {'rules': source['rules'], 'findings': [finding.model_dump() for finding in report.findings]}


def synthesize(kokoro, turns: list, work: Path):
    """Return the mixed call, one track per speaker, and each turn's start and end."""
    import numpy as np
    import soundfile as sf

    clips = []
    for index, (speaker, text) in enumerate(turns):
        voice, speed = VOICES[speaker]
        audio, rate = kokoro.create(text, voice=voice, speed=speed, lang='en-us')
        assert rate == RATE
        loud = np.flatnonzero(np.abs(audio) > 0.01)
        audio = audio[max(0, loud[0] - 480):loud[-1] + 1200]
        if speaker == 'Customer':  # The caller is on the phone.
            sf.write(work / 'in.wav', audio, RATE)
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', work / 'in.wav', '-af',
                            'highpass=f=260,lowpass=f=3700', work / 'out.wav'], check=True)
            audio, _ = sf.read(work / 'out.wav', dtype='float32')
        clips.append(audio * (0.085 / np.sqrt(np.mean(audio ** 2))))
        print(f'{index + 1}/{len(turns)} {speaker} {len(audio) / RATE:.2f}s', flush=True)
    timings, cursor = [], LEAD_IN
    for (speaker, _), clip in zip(turns, clips):
        cursor += REPLY_GAP[speaker] if timings else 0
        timings.append((cursor, cursor + len(clip) / RATE))
        cursor = timings[-1][1]
    tracks = {name: np.zeros(int((cursor + TAIL) * RATE), dtype='float32') for name in VOICES}
    for (speaker, _), clip, (start, _) in zip(turns, clips, timings):
        at = int(start * RATE)
        tracks[speaker][at:at + len(clip)] = clip
    return sum(tracks.values()), tracks, timings


def peaks(track) -> list[float]:
    import numpy as np

    size = RATE // PEAKS_PER_SECOND
    return [float(np.sqrt(np.mean(track[at:at + size] ** 2))) for at in range(0, len(track), size)]


def word_timings(path: Path, turns: list, timings: list) -> tuple[list[list[dict]], list[dict]]:
    """Time each written word by listening to the finished audio, turn by turn.

    Also returns the words the recognizer got wrong. The page shows them as a real
    example of a transcript that disagrees with what was said.
    """
    import soundfile as sf
    from faster_whisper import WhisperModel

    rate = 16000  # What the recognizer expects.
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', path, '-ar', str(rate),
                    path.with_name('16k.wav')], check=True)
    audio, _ = sf.read(path.with_name('16k.wav'), dtype='float32')
    model = WhisperModel('small', device='cpu', compute_type='int8')
    clean = lambda word: re.sub(r"[^a-z0-9']", '', word.lower())  # noqa: E731
    result, misheard = [], []
    for index, ((_, text), (start, end)) in enumerate(zip(turns, timings)):
        offset = max(0, start - .1)
        clip = audio[int(offset * rate):int((end + .1) * rate)]
        segments, _ = model.transcribe(clip, language='en', word_timestamps=True, beam_size=5)
        heard = [word for segment in segments for word in segment.words]
        words = text.split()
        wrong = [(word, item.word.strip()) for word, item in zip(words, heard) if clean(word) != clean(item.word)]
        if len(heard) != len(words) or len(wrong) > 1:
            raise SystemExit(f'Heard {[word.word for word in heard]!r}, expected {words!r}')
        misheard += [{'turn': index, 'said': said, 'heard': instead} for said, instead in wrong]
        result.append([{'text': word, 'start': round(max(start, offset + item.start), 2),
                        'end': round(min(end, offset + item.end), 2)} for word, item in zip(words, heard)])
    return result, misheard


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('step', choices=['voices', 'timings', 'findings'])
    parser.add_argument('--work', type=Path, help='folder that keeps the audio between steps')
    parser.add_argument('--kokoro')
    parser.add_argument('--voices')
    args = parser.parse_args()
    turns = json.loads(SOURCE.read_text())['turns']
    if args.step == 'voices':
        import kokoro_onnx
        import soundfile as sf

        mixed, tracks, timings = synthesize(kokoro_onnx.Kokoro(args.kokoro, args.voices), turns, args.work)
        sf.write(args.work / 'call.wav', mixed, RATE)
        AUDIO.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', args.work / 'call.wav', '-af',
                        'loudnorm=I=-17:TP=-1.5:LRA=11', '-ar', str(RATE), '-ac', '1', '-b:a', '64k',
                        '-map_metadata', '-1', AUDIO], check=True)
        levels = {speaker: peaks(track) for speaker, track in tracks.items()}
        top = max(max(values) for values in levels.values())
        (args.work / 'call.json').write_text(json.dumps({
            'timings': timings, 'duration': round(len(mixed) / RATE, 2),
            'peaks': {'agent' if speaker == 'Agent' else 'caller': [round(value / top, 2) for value in values]
                      for speaker, values in levels.items()},
        }))
    elif args.step == 'timings':
        built = json.loads((args.work / 'call.json').read_text())
        words, misheard = word_timings(args.work / 'call.wav', turns, built['timings'])
        write({
            'audio': '/landing/call.mp3', 'duration': built['duration'],
            'peaksPerSecond': PEAKS_PER_SECOND, 'peaks': built['peaks'],
            'turns': [{'speaker': 'agent' if speaker == 'Agent' else 'caller', 'text': text,
                       'start': round(start, 2), 'end': round(end, 2), 'words': spoken}
                      for (speaker, text), (start, end), spoken in zip(turns, built['timings'], words)],
            'misheard': misheard, 'recognizer': 'Whisper small',
        })
    else:
        write(json.loads(OUTPUT.read_text()) | assessment())


def write(data: dict):
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
