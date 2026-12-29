from __future__ import annotations

from logging.handlers import RotatingFileHandler
from pathlib import Path

from docuforge.config import AppSettings
from docuforge.database import ServiceCommand
from docuforge.migrations import upgrade_database
from docuforge.supervisor import LOG_BACKUP_COUNT, LOG_MAX_BYTES, Supervisor


def test_supervisor_and_child_logs_are_size_capped(tmp_path: Path) -> None:
    settings = AppSettings(repo_root=Path.cwd(), data_root=tmp_path / "data", test_mode=True)
    supervisor = Supervisor(settings)
    child_logger = supervisor._service_logger("api")
    try:
        handlers = [
            handler
            for logger in (supervisor.logger, child_logger)
            for handler in logger.handlers
            if isinstance(handler, RotatingFileHandler)
        ]
        assert len(handlers) == 2
        assert all(handler.maxBytes == LOG_MAX_BYTES for handler in handlers)
        assert all(handler.backupCount == LOG_BACKUP_COUNT for handler in handlers)
    finally:
        supervisor._close_service_logger("api")
        for handler in list(supervisor.logger.handlers):
            handler.close()
            supervisor.logger.removeHandler(handler)
        supervisor.database.engine.dispose()


def test_new_supervisor_discards_stale_control_commands(tmp_path: Path) -> None:
    settings = AppSettings(repo_root=Path.cwd(), data_root=tmp_path / "data", test_mode=True)
    upgrade_database(settings)
    supervisor = Supervisor(settings)
    try:
        with supervisor.database.session() as session:
            session.add(
                ServiceCommand(
                    command_id="stale-command",
                    action="stop_all",
                    status="pending",
                )
            )
        supervisor.discard_stale_commands()
        with supervisor.database.session() as session:
            command = session.get(ServiceCommand, "stale-command")
            assert command is not None
            assert command.status == "failed"
            assert command.handled_at is not None
            assert command.message == "Discarded during a new supervisor launch"
    finally:
        for handler in list(supervisor.logger.handlers):
            handler.close()
            supervisor.logger.removeHandler(handler)
        supervisor.database.engine.dispose()
