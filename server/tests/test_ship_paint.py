"""The parts of blender/ships/paint.py that need no Blender: hull-number layout and side mapping."""
import importlib.util
from pathlib import Path

import pytest

_spec = importlib.util.spec_from_file_location(
    "ship_paint", Path(__file__).resolve().parents[2] / "blender" / "ships" / "paint.py")
paint = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(paint)


def test_number_layout_is_the_height_asked_for_and_centred():
    segs, width = paint.layout("82", 2.0)
    us = [u for seg in segs for u, _ in seg]
    vs = [v for seg in segs for _, v in seg]
    assert min(vs) == pytest.approx(-1.0) and max(vs) == pytest.approx(1.0)
    assert min(us) == pytest.approx(-width / 2) and max(us) == pytest.approx(width / 2)


def test_number_reads_left_to_right_on_both_sides():
    # "L" has its upright on the reader's left. Reading the port side, the bow is on your left.
    segs, _ = paint.layout("L", 1.0)
    upright = next(s for s in segs if s[0][0] == s[1][0])
    u = upright[0][0]
    assert u < 0
    assert paint.side_x(10.0, u, 1) > 10.0      # port
    assert paint.side_x(10.0, u, -1) < 10.0     # starboard


def test_every_allowed_character_has_a_shape():
    for ch in paint.CHARS.replace(" ", ""):
        assert paint.layout(ch, 1.0)[0], ch
