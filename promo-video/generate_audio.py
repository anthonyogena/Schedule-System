import asyncio
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

import edge_tts

VOICE = "en-US-AndrewNeural"
TOTAL_DURATION = 48.0

ROOT = Path(__file__).resolve().parent
AUDIO_DIR = ROOT / "public" / "audio"

SEGMENTS = [
    (
        0.3,
        5.4,
        "Still building university timetables with spreadsheets and endless revisions? Meet Planora.",
    ),
    (
        6.2,
        7.4,
        "Faculty set their weekly availability and subject preferences in seconds.",
    ),
    (
        14.2,
        8.4,
        "Department heads match qualified professors, including cross-department servicing, with full curriculum coverage.",
    ),
    (
        23.2,
        9.4,
        "Then Planora's multi-algorithm CSP engine schedules fifty-three professors, one hundred five sections, and sixty-two rooms, conflict-free.",
    ),
    (
        33.2,
        8.4,
        "Inspect every section, professor, and room across a unified Monday-to-Saturday timetable.",
    ),
    (
        42.2,
        5.4,
        "Planora. Zero conflicts. Hours saved. Total academic control.",
    ),
]


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "json",
            str(path),
        ],
        text=True,
    )
    return float(json.loads(out)["format"]["duration"])


async def synthesize_segments(tmp_dir: Path) -> list[tuple[float, float, Path]]:
    rendered: list[tuple[float, float, Path]] = []
    for idx, (start_sec, max_dur, text) in enumerate(SEGMENTS):
        raw_path = tmp_dir / f"seg_{idx}.mp3"
        communicate = edge_tts.Communicate(text, voice=VOICE)
        await communicate.save(str(raw_path))
        dur = probe_duration(raw_path)
        print(f"[audio] Segment {idx + 1}: {dur:.2f}s (window {max_dur:.2f}s @ {start_sec:.1f}s)")
        rendered.append((start_sec, max_dur, raw_path))
    return rendered


def build_tracks(segments: list[tuple[float, float, Path]]) -> None:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    voiceover_out = AUDIO_DIR / "voiceover.mp3"
    mix_out = AUDIO_DIR / "mix.mp3"

    cmd = ["ffmpeg", "-y", "-f", "lavfi", "-i", f"anullsrc=r=48000:cl=stereo:d={TOTAL_DURATION}"]
    filter_parts = ["[0:a]aformat=sample_rates=48000:channel_layouts=stereo[base]"]
    mix_labels = ["[base]"]

    for idx, (start_sec, max_dur, path) in enumerate(segments, start=1):
        cmd.extend(["-i", str(path)])
        dur = probe_duration(path)
        delay_ms = int(round(start_sec * 1000))
        tempo_filter = ""
        if dur > max_dur:
            speed = min(1.35, max(1.01, dur / max_dur))
            tempo_filter = f"atempo={speed:.4f},"
        label = f"[s{idx}]"
        filter_parts.append(
            f"[{idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,"
            f"{tempo_filter}adelay={delay_ms}|{delay_ms}{label}"
        )
        mix_labels.append(label)

    filter_parts.append(
        f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=first:normalize=0,"
        f"alimiter=limit=0.95[vo]"
    )
    cmd.extend(
        [
            "-filter_complex",
            ";".join(filter_parts),
            "-map",
            "[vo]",
            "-t",
            f"{TOTAL_DURATION}",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            str(voiceover_out),
        ]
    )
    subprocess.run(cmd, check=True)
    print(f"[audio] Wrote {voiceover_out} ({probe_duration(voiceover_out):.2f}s)")

    # Synthesize a warm -24 dB Cmaj9 ambient pad and mix under voiceover.mp3
    pad_expr = (
        "aevalsrc="
        "0.22*sin(2*PI*130.81*t)+0.18*sin(2*PI*196.00*t)+0.16*sin(2*PI*293.66*t)+"
        "0.14*sin(2*PI*329.63*t)+0.10*sin(2*PI*493.88*t)"
        f":s=48000:c=stereo:d={TOTAL_DURATION}"
    )
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(voiceover_out),
            "-f",
            "lavfi",
            "-i",
            pad_expr,
            "-filter_complex",
            (
                "[1:a]lowpass=f=680,highpass=f=85,"
                f"afade=t=in:st=0:d=1.8,afade=t=out:st={TOTAL_DURATION - 2.2}:d=2.2,"
                "volume=-24dB[pad];"
                "[0:a][pad]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.96[out]"
            ),
            "-map",
            "[out]",
            "-t",
            f"{TOTAL_DURATION}",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            str(mix_out),
        ],
        check=True,
    )
    print(f"[audio] Wrote {mix_out} ({probe_duration(mix_out):.2f}s)")


def main() -> None:
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise RuntimeError("ffmpeg and ffprobe must be installed on PATH.")

    with tempfile.TemporaryDirectory(prefix="planora_audio_") as tmp:
        segments = asyncio.run(synthesize_segments(Path(tmp)))
        build_tracks(segments)


if __name__ == "__main__":
    main()
