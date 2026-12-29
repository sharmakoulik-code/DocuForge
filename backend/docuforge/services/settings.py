from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from ..config import AppSettings
from ..database import Database, SettingRecord
from ..files import FileLockTimeoutError, exclusive_file_lock, read_json_file
from ..schemas import UserSettings, UserSettingsPatch
from ..volume_identity import current_windows_volume_id, find_windows_mount_for_id


class RevisionConflictError(RuntimeError):
    pass


class SettingsBusyError(RuntimeError):
    pass


def _marker_matches(root: Path, value: dict) -> bool:
    marker_path = root.parent / ".docuforge-volume.json"
    if not root.exists() or not marker_path.is_file():
        return False
    try:
        marker, _ = read_json_file(marker_path)
    except (OSError, ValueError):
        return False
    expected_volume_id = value.get("volume_id")
    if (
        marker.get("marker_id") != value.get("marker_id")
        or marker.get("volume_id") != expected_volume_id
    ):
        return False
    if isinstance(expected_volume_id, str) and expected_volume_id.startswith("windows-guid-"):
        return current_windows_volume_id(root) == expected_volume_id
    return True


class SettingsService:
    def __init__(self, database: Database, app_settings: AppSettings):
        self.database = database
        self.app_settings = app_settings

    def _lock_path(self) -> Path:
        return self.app_settings.runtime_dir / "locks" / "settings.lock"

    def get_user_settings(self) -> UserSettings:
        try:
            with exclusive_file_lock(self._lock_path()):
                return self._get_user_settings_locked()
        except FileLockTimeoutError as exc:
            raise SettingsBusyError("Settings are busy; try again") from exc

    def _get_user_settings_locked(self) -> UserSettings:
        with self.database.session() as session:
            record = session.get(SettingRecord, "user_settings")
            if record is None:
                value = UserSettings()
                record = SettingRecord(
                    key="user_settings", value=value.model_dump(), revision=value.revision
                )
                session.add(record)
                return value
            return UserSettings.model_validate({**record.value, "revision": record.revision})

    def update_user_settings(self, patch: UserSettingsPatch) -> UserSettings:
        try:
            with exclusive_file_lock(self._lock_path()):
                return self._update_user_settings_locked(patch)
        except FileLockTimeoutError as exc:
            raise SettingsBusyError("Settings are busy; try again") from exc

    def _update_user_settings_locked(self, patch: UserSettingsPatch) -> UserSettings:
        with self.database.session() as session:
            record = session.get(SettingRecord, "user_settings")
            current_revision = record.revision if record else 1
            if patch.expected_revision != current_revision:
                raise RevisionConflictError("Settings changed in another browser tab")
            value = patch.model_dump(exclude={"expected_revision"})
            next_revision = current_revision + 1
            value["revision"] = next_revision
            if record is None:
                record = SettingRecord(key="user_settings", value=value, revision=next_revision)
                session.add(record)
            else:
                record.value = value
                record.revision = next_revision
            return UserSettings.model_validate(value)

    @staticmethod
    def _resolved_storage_root(value: dict) -> Path | None:
        root_text = value.get("root")
        root = Path(root_text) if isinstance(root_text, str) else None
        if root is not None and _marker_matches(root, value):
            return root

        volume_id = value.get("volume_id")
        folder_name = value.get("folder_name")
        if not isinstance(volume_id, str) or not isinstance(folder_name, str):
            return None
        mount = find_windows_mount_for_id(volume_id)
        if mount is None:
            return None
        recovered = mount / folder_name / "projects"
        return recovered if _marker_matches(recovered, value) else None

    def managed_projects_root(self) -> Path | None:
        if self.app_settings.projects_root_override is not None:
            root = self.app_settings.projects_root_override
            root.mkdir(parents=True, exist_ok=True)
            return root
        with self.database.session() as session:
            record = session.get(SettingRecord, "storage")
            if record is None:
                return None
            return self._resolved_storage_root(record.value)

    def storage_configuration(self) -> dict:
        if self.app_settings.projects_root_override is not None:
            root = self.app_settings.projects_root_override
            return {
                "configured": True,
                "online": root.exists(),
                "root": str(root),
                "volume_id": "environment-override",
                "source": "environment",
                "revision": 0,
            }
        with self.database.session() as session:
            record = session.get(SettingRecord, "storage")
            if record is None:
                return {
                    "configured": False,
                    "online": False,
                    "root": None,
                    "volume_id": None,
                    "source": "user-selection",
                    "revision": 0,
                }
            root = self._resolved_storage_root(record.value)
            return {
                **record.value,
                "root": str(root) if root is not None else record.value.get("root"),
                "configured": True,
                "online": root is not None,
                "revision": record.revision,
                "source": "user-selection",
            }

    def set_storage(self, *, root: Path, volume_id: str, marker_id: str, folder_name: str) -> dict:
        try:
            with exclusive_file_lock(self._lock_path()):
                return self._set_storage_locked(
                    root=root,
                    volume_id=volume_id,
                    marker_id=marker_id,
                    folder_name=folder_name,
                )
        except FileLockTimeoutError as exc:
            raise SettingsBusyError("Settings are busy; try again") from exc

    def _set_storage_locked(
        self, *, root: Path, volume_id: str, marker_id: str, folder_name: str
    ) -> dict:
        value = {
            "root": str(root),
            "volume_id": volume_id,
            "marker_id": marker_id,
            "folder_name": folder_name,
            "selected_at": datetime.now(UTC).isoformat(),
        }
        with self.database.session() as session:
            record = session.get(SettingRecord, "storage")
            if record is None:
                record = SettingRecord(key="storage", value=value, revision=1)
                session.add(record)
            else:
                record.value = value
                record.revision += 1
            revision = record.revision
        return {**value, "configured": True, "online": True, "revision": revision}
