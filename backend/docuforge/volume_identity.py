from __future__ import annotations

import hashlib
import os
from pathlib import Path


def volume_id_from_guid(guid: str) -> str:
    normalized = guid.strip().rstrip("\\").casefold()
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:32]
    return f"windows-guid-{digest}"


def _windows_mount_root(path: Path | str) -> str | None:
    anchor = Path(path).anchor
    if len(anchor) >= 2 and anchor[1] == ":":
        return f"{anchor[0].upper()}:\\"
    return None


def current_windows_volume_id(path: Path | str) -> str | None:
    """Return an ID derived from the stable Windows volume GUID, not its drive letter."""
    if os.name != "nt":
        return None
    mount = _windows_mount_root(path)
    if mount is None:
        return None

    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    function = kernel32.GetVolumeNameForVolumeMountPointW
    function.argtypes = [wintypes.LPCWSTR, wintypes.LPWSTR, wintypes.DWORD]
    function.restype = wintypes.BOOL
    buffer = ctypes.create_unicode_buffer(1024)
    if not function(mount, buffer, len(buffer)):
        return None
    return volume_id_from_guid(buffer.value)


def windows_logical_mounts() -> list[str]:
    if os.name != "nt":
        return []

    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    function = kernel32.GetLogicalDriveStringsW
    function.argtypes = [wintypes.DWORD, wintypes.LPWSTR]
    function.restype = wintypes.DWORD
    length = function(0, None)
    if length == 0:
        return []
    buffer = ctypes.create_unicode_buffer(length + 1)
    written = function(len(buffer), buffer)
    if written == 0:
        return []
    return [item for item in buffer[:written].split("\0") if item]


def find_windows_mount_for_id(volume_id: str) -> Path | None:
    if not volume_id.startswith("windows-guid-"):
        return None
    for mount in windows_logical_mounts():
        if current_windows_volume_id(mount) == volume_id:
            return Path(mount)
    return None
