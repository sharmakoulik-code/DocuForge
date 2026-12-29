from __future__ import annotations

from docuforge.volume_identity import volume_id_from_guid


def test_windows_volume_id_is_stable_across_guid_format_case() -> None:
    upper = volume_id_from_guid(r"\\?\Volume{ABCDEF01-2345-6789-ABCD-EF0123456789}\\")
    lower = volume_id_from_guid(r"\\?\volume{abcdef01-2345-6789-abcd-ef0123456789}")
    assert upper == lower
    assert upper.startswith("windows-guid-")
    assert len(upper) == len("windows-guid-") + 32
