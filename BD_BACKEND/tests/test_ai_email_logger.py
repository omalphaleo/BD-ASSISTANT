"""Tests for the Markdown log of AI email generation (T-680).

Needed because the log must stay a readable table whatever the model writes, must never break
drafting, and must be written by the real drafting call. Synthetic data only; the autouse
fixture in conftest.py points the log at a temporary directory.
"""

import json
import logging
from pathlib import Path

import pytest

from app.ai.adapter import AiInvalidOutputError
from app.ai.drafting import DraftLogContext, draft_ai_output
from app.ai.fake import FakeProvider
from app.ai.resilience import DraftCallGuard
from app.ai.validators import SectionSpec, StructureSpec
from app.campaigns import tasks
from app.config import Settings
from app.content.models import SectionKind
from app.core import ai_email_logger
from app.core.ai_email_logger import log_email_generation


def _log(**changes: object) -> None:
    """Log one synthetic generation, with any argument replaced."""
    arguments: dict[str, object] = {
        "prompt": "Write an email.",
        "lead_name": "Asha",
        "company_size": "40",
        "industry": "Logistics",
        "tone": "friendly",
        "structured_output": {
            "subject": "Hello",
            "opening": "Line one\nline two",
            "relevance": "A | B",
            "proof_point": "Proof",
        },
    }
    log_email_generation(**(arguments | changes))  # type: ignore[arg-type]


def _text(campaign_name: str | None = None) -> str:
    """The content of one campaign's log, or of the uncategorized one."""
    name = ai_email_logger.email_log_name(campaign_name)
    return (ai_email_logger.LOG_DIR / name).read_text("utf-8")


def test_first_entry_has_header_metadata_prompt_and_sections() -> None:
    """A first call creates the directory and file with the title and all three blocks."""
    _log()
    text = _text()
    assert text.startswith(ai_email_logger.EMAIL_LOG_TITLE)
    for expected in (
        "| **Lead Name** | Asha |",
        "| **Company Size** | 40 |",
        "| **Industry** | Logistics |",
        "| **Tone** | friendly |",
        "```text\nWrite an email.\n```",
        "| Section | Content |",
        "| **Subject** | Hello |",
        "| **Proof Point** | Proof |",
    ):
        assert expected in text
    assert "Raw Output" not in text


def test_newlines_pipes_and_fences_do_not_break_the_layout() -> None:
    """Multi-line and pipe text stays in one row; backticks do not close the prompt block."""
    _log(prompt="before\n```\nafter")
    text = _text()
    assert "| **Opening** | Line one<br>line two |" in text
    assert "| **Relevance** | A \\| B |" in text
    assert "````text\nbefore\n```\nafter\n````" in text


def test_each_campaign_logs_into_its_own_file() -> None:
    """Two campaigns and no campaign: one file each, named after the campaign."""
    first, second = "Q1 Logistics", "Retail follow-up"
    _log(lead_name="Asha", campaign_name=first)
    _log(lead_name="Ravi", campaign_name=second)
    _log(lead_name="Meera")
    ai_email_logger.log_draft_selection("ab12", 1, "passed every check", [], campaign_name=first)
    ai_email_logger.log_draft_job(
        sequence_id="s1", seconds=1.0, outcome="ready", campaign_name=second
    )

    log_dir = ai_email_logger.LOG_DIR
    assert sorted(p.relative_to(log_dir).as_posix() for p in log_dir.rglob("*.md")) == [
        "email_generation/Q1 Logistics.md",
        "email_generation/Retail follow-up.md",
        "email_generation/uncategorized.md",
    ]
    assert "Asha" in _text(first) and "**Selected**" in _text(first)
    assert "Ravi" in _text(second) and "**Draft job**" in _text(second)
    assert "Meera" in _text() and "Asha" not in _text()


@pytest.mark.parametrize(
    ("campaign_name", "file_name"),
    [
        ("../../etc/passwd", "_.._etc_passwd.md"),
        ('A/B: "test"?', "A_B_ _test__.md"),
        ("Launch.  ", "Launch.md"),
        ("CON", "_CON.md"),
        ("..", "uncategorized.md"),
        ("é" * 255, "é" * 100 + ".md"),
    ],
)
def test_unsafe_campaign_names_stay_inside_the_log_folder(
    campaign_name: str, file_name: str
) -> None:
    """Separators, reserved names and over-long names: a valid file in email_generation/."""
    _log(campaign_name=campaign_name)
    folder = ai_email_logger.LOG_DIR / "email_generation"
    assert [p.name for p in folder.iterdir()] == [file_name]


def test_second_entry_is_appended() -> None:
    """A second call keeps the first entry and writes the title only once."""
    _log()
    _log(lead_name="Ravi", raw_output="not json", structured_output={})
    text = _text()
    assert text.count(ai_email_logger.EMAIL_LOG_TITLE) == 1
    assert text.count("## Entry — ") == 2
    assert "| **Lead Name** | Asha |" in text
    assert "### Raw Output (not parsed)\n```text\nnot json\n```" in text


def test_write_failure_only_warns(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    """An unwritable log directory: no exception, one warning without lead data."""
    blocker = tmp_path / "a_file"
    blocker.write_text("")
    monkeypatch.setattr(ai_email_logger, "LOG_DIR", blocker / "logs")
    with caplog.at_level(logging.WARNING, logger=ai_email_logger.__name__):
        _log()
    assert "markdown_log_failed" in caplog.text
    assert "Asha" not in caplog.text


def _draft(answer: str) -> None:
    """Run the drafting call on a scripted answer with minimal one-section structures."""
    structure = StructureSpec(
        sections=(
            SectionSpec(
                name="opening",
                kind=SectionKind.AI,
                content="Open the email.",
                max_chars=None,
                is_optional=False,
            ),
        ),
        min_words=None,
        max_words=100,
    )
    draft_ai_output(
        provider=FakeProvider([answer]),
        settings=Settings(database_url="postgresql+psycopg://x:y@localhost/z"),
        guard=DraftCallGuard(1),
        model="test-model",
        payload_text='{"lead": "synthetic"}',
        structures=[structure] * 3,
        log_context=DraftLogContext("Asha", "40", "Logistics", "friendly"),
    )


def test_drafting_call_logs_the_parsed_sections() -> None:
    """A good answer: the prompt and each email's sections are logged, without raw output."""
    email = {"opening": "I saw your team."}
    _draft(json.dumps({"first_email": email, "follow_up_1": email, "follow_up_2": email}))
    text = _text()
    assert '{"lead": "synthetic"}' in text
    assert "| **First Email — Opening** | I saw your team. |" in text
    assert "| **Follow-up 2 — Opening** | I saw your team. |" in text
    assert "Raw Output" not in text


def test_drafting_call_logs_raw_output_when_unparsable() -> None:
    """A bad answer still raises, and its text is logged as raw output."""
    with pytest.raises(AiInvalidOutputError):
        _draft("this is not json")
    assert "this is not json" in _text()


@pytest.mark.parametrize(("fails", "outcome"), [(False, "skipped"), (True, "failed")])
def test_draft_job_logs_its_duration(
    monkeypatch: pytest.MonkeyPatch, fails: bool, outcome: str
) -> None:
    """A finished and a raising draft job each record their outcome and time taken."""

    def fake_run_draft(*_: object) -> None:
        if fails:
            raise AiInvalidOutputError("synthetic")

    monkeypatch.setattr(tasks, "run_draft", fake_run_draft)
    monkeypatch.setattr(tasks, "get_engine", lambda: None)
    campaign_name = "Synthetic campaign"
    monkeypatch.setattr(tasks, "campaign_name_of", lambda *_: campaign_name)
    monkeypatch.setattr(tasks, "get_drafting_engine", lambda: None)
    sequence_id = "00000000-0000-0000-0000-000000000001"
    if fails:
        with pytest.raises(AiInvalidOutputError):
            tasks.draft_sequence(sequence_id)
    else:
        tasks.draft_sequence(sequence_id)
    assert f"`{sequence_id}`" in _text(campaign_name)
    assert f"{outcome}, took **0.0" in _text(campaign_name)
