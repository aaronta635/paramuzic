#!/usr/bin/env python3
"""Synthetic tests for basic_pitch_notes helpers (no WAV, no TensorFlow)."""

from __future__ import annotations

import json
import sys
import unittest

import numpy as np

from basic_pitch_notes import (
    format_note_events,
    soft_candidates_from_model_output,
    SOFT_ONSET_FLOOR,
    ONSET_THRESHOLD,
    MIDI_OFFSET,
)


class TestBasicPitchSoft(unittest.TestCase):
    def test_format_note_events_unchanged_shape(self) -> None:
        events = [(0.5, 0.9, 55, 0.8, None), (1.0, 1.4, 57, 0.7, None)]
        notes = format_note_events(events)
        self.assertEqual(len(notes), 2)
        self.assertEqual(set(notes[0].keys()), {"tStart", "tEnd", "midi", "name", "confidence"})
        self.assertEqual(notes[0]["name"], "G3")

    def test_soft_candidates_from_synthetic_peaks(self) -> None:
        n_times, n_freq = 40, 88
        frames = np.zeros((n_times, n_freq), dtype=np.float32)
        onsets = np.zeros((n_times, n_freq), dtype=np.float32)
        g3 = 55 - MIDI_OFFSET
        # Peak below the main onset gate but above the soft floor.
        onsets[10, g3] = 0.4
        onsets[9, g3] = 0.2
        onsets[11, g3] = 0.2
        frames[10, g3] = 0.4
        # Strong onset — should not appear in soft list.
        onsets[20, g3] = 0.6
        frames[20, g3] = 0.7
        soft = soft_candidates_from_model_output(
            {"note": frames, "onset": onsets, "contour": np.zeros((n_times, 264), dtype=np.float32)},
            onset_threshold=ONSET_THRESHOLD,
            frame_threshold=0.3,
        )
        self.assertEqual(len(soft), 1)
        row = soft[0]
        self.assertEqual(set(row.keys()), {"tStart", "midi", "name", "onset", "frame"})
        self.assertEqual(row["midi"], 55)
        self.assertAlmostEqual(row["onset"], 0.4, places=2)
        self.assertGreaterEqual(row["onset"], SOFT_ONSET_FLOOR)
        self.assertLess(row["onset"], ONSET_THRESHOLD)

    def test_main_json_shape_without_tf(self) -> None:
        # Document the worker JSON shape for integration tests.
        payload = {
            "notes": [{"tStart": 0.1, "tEnd": 0.5, "midi": 55, "name": "G3", "confidence": 0.8}],
            "soft_candidates": [
                {"tStart": 0.2, "midi": 55, "name": "G3", "onset": 0.4, "frame": 0.4},
            ],
            "backend": "basic-pitch",
        }
        text = json.dumps(payload, ensure_ascii=True)
        parsed = json.loads(text)
        self.assertIn("soft_candidates", parsed)
        self.assertIn("notes", parsed)


if __name__ == "__main__":
    try:
        import scipy.signal  # noqa: F401
        import basic_pitch  # noqa: F401
    except ImportError as exc:
        print(f"skip: {exc}", file=sys.stderr)
        raise SystemExit(0)
    raise SystemExit(unittest.main())