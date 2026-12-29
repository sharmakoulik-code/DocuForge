from __future__ import annotations

import json
import socket
import threading
import time
from pathlib import Path

import pytest

from docuforge.config import AppSettings
from docuforge.schemas import UserSettingsPatch
from docuforge.services.settings import RevisionConflictError, SettingsService
from docuforge.services.system import SystemService
from docuforge.supervisor import port_in_use


def test_storage_selection_writes_identity_marker(test_app, monkeypatch, tmp_path: Path) -> None:
    mount = tmp_path / "volume"
    mount.mkdir()
    system: SystemService = test_app.client.app.state.context.system
    volume = {
        "volume_id": "test-volume-001",
        "label": "External SSD",
        "mount_point": str(mount),
        "filesystem": "NTFS",
        "device": "TEST",
        "total_bytes": 256_000_000_000,
        "free_bytes": 200_000_000_000,
        "used_percent": 21.8,
        "is_external": True,
        "is_removable": True,
        "identity_confidence": "test",
        "writable": True,
    }
    monkeypatch.setattr(system, "volumes", lambda: [volume])
    selected = system.select_volume("test-volume-001", "DocuForgeData")
    marker = mount / "DocuForgeData" / ".docuforge-volume.json"
    assert selected["online"] is True
    assert selected["root"].endswith("projects")
    marker_value = json.loads(marker.read_text(encoding="utf-8"))
    assert marker_value["volume_id"] == "test-volume-001"

    settings_without_override = AppSettings(
        repo_root=Path.cwd(),
        data_root=test_app.settings.data_root,
        allowed_hosts=("testserver",),
        test_mode=True,
    )
    guarded = SettingsService(test_app.client.app.state.context.database, settings_without_override)
    assert guarded.storage_configuration()["online"] is True
    marker_value["marker_id"] = "different-drive-marker"
    marker.write_text(json.dumps(marker_value), encoding="utf-8")
    assert guarded.storage_configuration()["online"] is False
    assert guarded.managed_projects_root() is None


def test_internal_volume_requires_explicit_confirmation(
    test_app, monkeypatch, tmp_path: Path
) -> None:
    mount = tmp_path / "internal-volume"
    mount.mkdir()
    system: SystemService = test_app.client.app.state.context.system
    volume = {
        "volume_id": "internal-volume-001",
        "label": "Internal",
        "mount_point": str(mount),
        "filesystem": "NTFS",
        "device": "C:\\",
        "total_bytes": 100_000,
        "free_bytes": 80_000,
        "used_percent": 20.0,
        "is_external": False,
        "is_removable": False,
        "identity_confidence": "test",
        "writable": True,
    }
    monkeypatch.setattr(system, "volumes", lambda: [volume])
    with pytest.raises(PermissionError, match="explicit confirmation"):
        system.select_volume(volume["volume_id"], "DocuForgeData")
    selected = system.select_volume(volume["volume_id"], "DocuForgeData", allow_internal=True)
    assert selected["online"] is True


def test_windows_volume_letter_change_recovers_stable_root(
    test_app, monkeypatch, tmp_path: Path
) -> None:
    from docuforge.services import settings as settings_module

    old_root = tmp_path / "old-letter" / "DocuForgeData" / "projects"
    new_mount = tmp_path / "new-letter"
    new_root = new_mount / "DocuForgeData" / "projects"
    new_root.mkdir(parents=True)
    volume_id = "windows-guid-0123456789abcdef0123456789abcdef"
    marker_id = "marker-001"
    (new_root.parent / ".docuforge-volume.json").write_text(
        json.dumps({"marker_id": marker_id, "volume_id": volume_id}), encoding="utf-8"
    )

    settings_without_override = AppSettings(
        repo_root=Path.cwd(),
        data_root=test_app.settings.data_root,
        allowed_hosts=("testserver",),
        test_mode=True,
    )
    service = SettingsService(test_app.client.app.state.context.database, settings_without_override)
    service.set_storage(
        root=old_root,
        volume_id=volume_id,
        marker_id=marker_id,
        folder_name="DocuForgeData",
    )
    monkeypatch.setattr(settings_module, "find_windows_mount_for_id", lambda _value: new_mount)
    monkeypatch.setattr(settings_module, "current_windows_volume_id", lambda _path: volume_id)

    assert service.managed_projects_root() == new_root
    configuration = service.storage_configuration()
    assert configuration["online"] is True
    assert configuration["root"] == str(new_root)


def test_windows_usb_ssd_uses_stable_guid_identity(test_app, monkeypatch) -> None:
    from docuforge.services import system as system_module

    monkeypatch.setattr(
        system_module,
        "_powershell_json",
        lambda _script: {
            "DeviceID": "E:",
            "VolumeName": "Documentary SSD",
            "FileSystem": "NTFS",
            "Size": 256_000_000_000,
            "FreeSpace": 200_000_000_000,
            "DriveType": 3,
            "VolumeSerialNumber": "1234ABCD",
            "BusType": "USB",
        },
    )
    stable_id = "windows-guid-fedcba9876543210fedcba9876543210"
    monkeypatch.setattr(system_module, "current_windows_volume_id", lambda _mount: stable_id)
    volume = test_app.client.app.state.context.system._windows_volumes()[0]
    assert volume["volume_id"] == stable_id
    assert volume["identity_confidence"] == "volume-guid"
    assert volume["is_external"] is True
    assert volume["bus_type"] == "usb"


def test_hardware_report_uses_real_values_and_steps(test_app) -> None:
    system: SystemService = test_app.client.app.state.context.system
    steps: list[tuple[int, int, str]] = []
    report = system.hardware_report(
        lambda completed, total, step: steps.append((completed, total, step))
    )
    assert report["memory"]["physical_bytes"] > 0
    assert report["cpu"]["model"]
    assert report["runtimes"]["python"]["available"] is True
    assert report["render_capabilities"]["h264_qsv_validated"] is False
    assert [item[0] for item in steps] == list(range(7))
    assert all(item[1] == 7 for item in steps)


def test_port_detection_does_not_modify_other_processes() -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as server:
        server.bind(("127.0.0.1", 0))
        server.listen(1)
        port = server.getsockname()[1]
        assert port_in_use("127.0.0.1", port) is True
    assert port_in_use("127.0.0.1", port) is False


def test_stale_supervisor_status_cannot_accept_commands(test_app) -> None:
    status_path = test_app.settings.runtime_dir / "services.json"
    status_path.write_text(
        json.dumps(
            {
                "launch_id": "old-launch",
                "supervisor": {"status": "running", "pid": 999_999_999},
                "api": {"status": "running", "pid": 1},
                "worker": {"status": "running", "pid": 2},
            }
        ),
        encoding="utf-8",
    )
    status = test_app.client.get("/api/v1/control/services").json()
    assert status["supervisor"]["status"] == "stale"
    response = test_app.client.post(
        "/api/v1/control/commands",
        json={"action": "restart_worker"},
        headers=test_app.csrf_headers,
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "SUPERVISOR_NOT_RUNNING"


def test_hardware_scan_endpoint_enqueues_callable_task(test_app, monkeypatch) -> None:
    from docuforge.worker import tasks

    enqueued: list[str] = []
    monkeypatch.setattr(tasks, "hardware_scan", lambda job_id: enqueued.append(job_id))
    response = test_app.client.post("/api/v1/system/hardware/scan", headers=test_app.csrf_headers)
    assert response.status_code == 202
    assert response.json()["status"] == "queued"
    assert enqueued == [response.json()["job_id"]]


def test_simultaneous_settings_edits_allow_one_writer(test_app, monkeypatch) -> None:
    service = test_app.client.app.state.context.settings_service
    current = service.get_user_settings()
    original_update = service._update_user_settings_locked
    first_in_update = threading.Event()

    def slow_first_update(patch: UserSettingsPatch):
        if threading.current_thread().name == "first-settings-writer":
            first_in_update.set()
            time.sleep(0.1)
        return original_update(patch)

    monkeypatch.setattr(service, "_update_user_settings_locked", slow_first_update)
    successes: list[int] = []
    conflicts: list[str] = []

    def update(duration: int) -> None:
        try:
            result = service.update_user_settings(
                UserSettingsPatch(
                    expected_revision=current.revision,
                    default_duration_minutes=duration,
                    internal_free_reserve_gb=15,
                    external_free_reserve_percent=20,
                    resource_refresh_seconds=2,
                )
            )
            successes.append(result.default_duration_minutes)
        except RevisionConflictError as exc:
            conflicts.append(str(exc))

    first = threading.Thread(target=update, args=(30,), name="first-settings-writer")
    second = threading.Thread(target=update, args=(45,), name="second-settings-writer")
    first.start()
    assert first_in_update.wait(timeout=2)
    second.start()
    first.join(timeout=3)
    second.join(timeout=3)

    assert successes == [30]
    assert len(conflicts) == 1
    assert service.get_user_settings().default_duration_minutes == 30


def test_settings_revision_conflict(test_app) -> None:
    current = test_app.client.get("/api/v1/settings").json()
    payload = {
        "expected_revision": current["revision"],
        "default_duration_minutes": 3,
        "internal_free_reserve_gb": 15,
        "external_free_reserve_percent": 20,
        "resource_refresh_seconds": 2,
    }
    first = test_app.client.put("/api/v1/settings", json=payload, headers=test_app.csrf_headers)
    assert first.status_code == 200
    stale = test_app.client.put("/api/v1/settings", json=payload, headers=test_app.csrf_headers)
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "REVISION_CONFLICT"
