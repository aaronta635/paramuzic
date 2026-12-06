#!/usr/bin/env python3
"""Extract note events from a WAV with Spotify Basic Pitch. Off unless the worker calls this."""

from __future__ import annotations

import io
import json
import sys
from contextlib import redirect_stderr, redirect_stdout
from typing import Any, Dict, List, Sequence, Tuple

ONSET_THRESHOLD = 0.5
FRAME_THRESHOLD = 0.3
MINIMUM_NOTE_LENGTH_MS = 127.70
SOFT_ONSET_FLOOR = 0.30
MIDI_OFFSET = 21


def midi_name(midi: float) -> str:
    names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    rounded = int(round(midi))
    return f"{names[rounded % 12]}{(rounded // 12) - 1}"


def format_note_events(
    note_events: Sequence[Tuple[float, float, int, float, Any]],
) -> List[Dict[str, Any]]:
    notes: List[Dict[str, Any]] = []
    for event in note_events or []:
        if isinstance(event, dict):
            start = float(event.get("start_time_s") or event.get("start") or 0)
            end = float(event.get("end_time_s") or event.get("end") or start)
            pitch = float(event.get("pitch_midi") or event.get("pitch") or 0)
            amplitude = float(event.get("amplitude") or event.get("velocity") or 1)
        else:
            start = float(event[0])
            end = float(event[1]) if len(event) > 1 else start
            pitch = float(event[2]) if len(event) > 2 else 0.0
            amplitude = 1.0
            if len(event) > 3:
                try:
                    amplitude = float(event[3])
                except (TypeError, ValueError):
                    amplitude = 1.0
        if end - start < 0.08:
            continue
        if amplitude < 0.25:
            continue
        notes.append(
            {
                "tStart": round(start, 3),
                "tEnd": round(end, 3),
                "midi": round(pitch, 2),
                "name": midi_name(pitch),
                "confidence": round(amplitude, 3),
            }
        )
    notes.sort(key=lambda row: row["tStart"])
    return notes


def soft_candidates_from_model_output(
    model_output: Dict[str, Any],
    onset_threshold: float = ONSET_THRESHOLD,
    frame_threshold: float = FRAME_THRESHOLD,
) -> List[Dict[str, Any]]:
    """Onset peaks below the main gate — used to rescue softly played repeats in compare only."""
    import numpy as np
    import scipy.signal
    import basic_pitch.note_creation as infer

    frames = model_output["note"]
    onsets = model_output["onset"]
    onsets, frames = infer.constrain_frequency(onsets, frames, None, None)
    onsets = infer.get_infered_onsets(onsets, frames)
    peak_mask = np.zeros(onsets.shape)
    peaks = scipy.signal.argrelmax(onsets, axis=0)
    peak_mask[peaks] = onsets[peaks]
    times = infer.model_frames_to_time(frames.shape[0])

    soft: List[Dict[str, Any]] = []
    onset_idx = np.where(
        (peak_mask >= SOFT_ONSET_FLOOR)
        & (peak_mask < onset_threshold)
    )
    for frame_idx, freq_idx in zip(onset_idx[0], onset_idx[1]):
        onset_val = float(peak_mask[frame_idx, freq_idx])
        frame_val = float(frames[frame_idx, freq_idx])
        midi = int(freq_idx + MIDI_OFFSET)
        soft.append(
            {
                "tStart": round(float(times[frame_idx]), 3),
                "midi": midi,
                "name": midi_name(midi),
                "onset": round(onset_val, 3),
                "frame": round(frame_val, 3),
            }
        )
    soft.sort(key=lambda row: row["tStart"])
    return soft


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: basic_pitch_notes.py <wav>", file=sys.stderr)
        return 2
    wav_path = sys.argv[1]
    try:
        from basic_pitch.inference import predict  # type: ignore
    except ImportError as exc:
        print(json.dumps({"error_code": "not_installed", "notes": []}))
        print(f"basic-pitch not installed: {exc}", file=sys.stderr)
        return 0

    try:
        sink = io.StringIO()
        with redirect_stdout(sink), redirect_stderr(sink):
            model_output, _midi, note_events = predict(
                wav_path,
                onset_threshold=ONSET_THRESHOLD,
                frame_threshold=FRAME_THRESHOLD,
                minimum_note_length=MINIMUM_NOTE_LENGTH_MS,
            )
    except Exception as exc:  # noqa: BLE001 — return JSON so the worker can keep compare
        print(json.dumps({"error_code": "extract_failed", "notes": []}))
        print(str(exc), file=sys.stderr)
        return 0

    notes = format_note_events(note_events)[:96]
    soft = soft_candidates_from_model_output(model_output)[:96]
    payload = {
        "notes": notes,
        "soft_candidates": soft,
        "backend": "basic-pitch",
    }
    print(json.dumps(payload, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())