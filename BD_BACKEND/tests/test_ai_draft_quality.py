"""Tests of lead cleaning, draft rules, the retry loop and draft scoring (T-697).

Needed because these rules decide what a prospect may be told. All data is synthetic and no
model is called.
"""

import csv
import dataclasses
import logging
import re
from pathlib import Path

import pytest

from app.ai.adapter import (
    AiCircuitOpenError,
    AiDraftAttemptsExhaustedError,
    AiInvalidOutputError,
    AiRequestRejectedError,
    AiUnavailableError,
)
from app.ai.contracts import CheckOutcome, CheckStatus, LeadFacts, ValidatorCheck
from app.ai.draft_retry import first_usable_answer
from app.ai.draft_rules import BANNED_WORDS, CHECKED_TERMS, validate_draft
from app.ai.drafting import LOCAL_RULES
from app.ai.lead_cleaning import (
    ROLE_ANGLES,
    ROLE_DETAILS,
    RoleFamily,
    clean_first_name,
    clean_title,
    display_company,
    greeting_name,
    role_family,
)
from app.ai.score_drafts import score_draft, write_report
from app.campaigns.drafting import _with_review_flags

LEAD = LeadFacts(
    first_name="Asha",
    job_title="Finance Director",
    company_name="Zephyr Freight",
    industry="Logistics",
    employee_count=80,
)

# A draft that obeys every rule; each test breaks one thing in a copy of it.
GOOD = [
    {
        "subject": "Quote-to-invoice visibility at Zephyr Freight",
        "opening": (
            "Zephyr Freight works in logistics with about 80 people, where quotes and invoices "
            "often sit with different owners. How do you see which accepted quotes still wait "
            "for an invoice today?"
        ),
        "relevance": (
            "Salesforce can keep each accepted quote and its invoice status together on one "
            "customer record that your finance team can open. A simple dashboard can show which "
            "quotes are accepted, invoiced or still open, so month end starts from one list. "
            "Alphaleo can set this up around your current process and adjust the fields your "
            "team already relies on every day."
        ),
    },
    {"body": "One more idea for Zephyr Freight is an alert when an accepted quote has no invoice."},
    {"close": "Zephyr Freight could also review open quotes in one shared monthly view."},
]


def _with(step: int, section: str, text: str) -> list[dict[str, str]]:
    """GOOD with one section replaced."""
    draft = [dict(email) for email in GOOD]
    draft[step - 1][section] = text
    return draft


def _codes(draft: list[dict[str, str]]) -> set[str]:
    return {violation.code for violation in validate_draft(draft, LEAD)}


@pytest.mark.parametrize(
    ("raw", "cleaned"),
    [
        ("Sales_Manager_AP", "Sales Manager"),
        ("CxO_General_Manager_AP", "General Manager"),
        ("Head of IT", "Head of IT"),
        (None, None),
    ],
)
def test_clean_title(raw: str | None, cleaned: str | None) -> None:
    """Underscore codes are removed; a title a person wrote is kept."""
    assert clean_title(raw) == cleaned


@pytest.mark.parametrize("name", ["Crm", "A", "Md", "Rs", "", None])
def test_unusable_first_names_get_a_neutral_greeting(name: str | None) -> None:
    """Placeholders and one or two letters are not used."""
    assert clean_first_name(name) is None
    assert greeting_name(name) == "there"


def test_company_capitals_are_fixed_and_acronyms_kept() -> None:
    """All capitals become title case; DSV stays."""
    assert display_company("DSV GLOBAL TRANSPORT") == "DSV Global Transport"
    assert display_company("Zephyr Freight") == "Zephyr Freight"


@pytest.mark.parametrize(
    ("title", "family"),
    [
        ("Finance_Director_AP", RoleFamily.FINANCE),
        ("Service Delivery Lead", RoleFamily.SERVICE_DELIVERY),
        ("Sales Operations Manager", RoleFamily.OPERATIONS),
        ("Managing Director", RoleFamily.GENERAL_MANAGEMENT),
    ],
)
def test_role_family(title: str, family: RoleFamily) -> None:
    """The specific family wins; an unknown role is general management."""
    assert role_family(title, None) == family


def test_good_draft_passes() -> None:
    """A draft inside every limit and using only the input has no violations."""
    assert validate_draft(GOOD, LEAD, system_prompt=LOCAL_RULES) == []


@pytest.mark.parametrize(
    ("step", "section", "text", "code"),
    [
        (1, "subject", "Sales visibility for Zephyr Freight", "subject_generic"),
        (1, "subject", "Zephyr Freight " * 6, "subject_long"),
        (1, "opening", "One. Two. Three about Zephyr Freight.", "opening_sentences"),
        (1, "opening", "How do you track quotes?", "opening_company"),
        (1, "relevance", "Too short.", "first_length"),
        (1, "relevance", "Too short.", "relevance_sentences"),
        (1, "relevance", "word " * 34 + ".", "sentence_long"),
        (2, "body", "A new point about quotes.", "follow_up_company"),
        (2, "body", "Zephyr Freight, are you open to it?", "follow_up_request"),
        (2, "body", "Zephyr Freight " * 60, "follow_up_long"),
        (3, "close", "Zephyr Freight likely needs this.", "banned_word"),
        (3, "close", "Zephyr Freight peers, we\u2019ve seen this.", "claim_phrase"),
        (3, "close", "Zephyr Freight can save 30 percent.", "number"),
        (3, "close", "Zephyr Freight can connect its ERP.", "unsupported_term"),
        (3, "close", "Asha leads finance at Zephyr Freight.", "third_person"),
        (2, "body", GOOD[0]["subject"], "follow_up_repeat"),
    ],
)
def test_each_rule(step: int, section: str, text: str, code: str) -> None:
    """Breaking one rule reports its code."""
    assert code in _codes(_with(step, section, text))


def test_copied_prompt_sentence_is_reported() -> None:
    """A sentence taken from the rules is rejected."""
    draft = _with(
        3,
        "close",
        "Mention no number, tool, system, place, team or budget that is not in the message.",
    )

    codes = {v.code for v in validate_draft(draft, LEAD, system_prompt=LOCAL_RULES)}

    assert "copied_prompt" in codes


def test_a_usable_first_answer_costs_one_call() -> None:
    """The first answer is returned whatever its quality: nothing here inspects it."""
    calls: list[int] = []

    answered = first_usable_answer(lambda: calls.append(1))

    assert (len(calls), answered.attempts) == (1, 1)


@pytest.mark.parametrize("error", [AiUnavailableError, AiInvalidOutputError])
def test_a_failed_call_or_bad_json_is_repeated_up_to_three_times(error: type[Exception]) -> None:
    """A call that always fails is made three times, then no caller may try again."""
    calls: list[int] = []

    def draft() -> None:
        calls.append(1)
        raise error("x")

    with pytest.raises(AiDraftAttemptsExhaustedError):
        first_usable_answer(draft, sleep=lambda _s: None)

    assert len(calls) == 3


def test_a_timeout_then_an_answer_stops_at_two_calls() -> None:
    """The first good answer ends the loop, after one wait."""
    answers = iter([AiUnavailableError("down"), 7])
    waits: list[float] = []

    def draft() -> int:
        answer = next(answers)
        if isinstance(answer, Exception):
            raise answer
        return answer

    answered = first_usable_answer(draft, sleep=waits.append)

    assert (answered.result, answered.attempts, len(waits)) == (7, 2, 1)


@pytest.mark.parametrize("error", [AiCircuitOpenError, AiRequestRejectedError])
def test_a_refused_first_call_is_left_to_the_queue(error: type[AiUnavailableError]) -> None:
    """An open breaker or a rejected request is raised at once, still retryable by the job."""
    calls: list[int] = []

    def draft() -> None:
        calls.append(1)
        raise error("x")

    with pytest.raises(error):
        first_usable_answer(draft, sleep=lambda _s: None)

    assert len(calls) == 1


def test_scores_and_review_export(tmp_path: Path) -> None:
    """A clean draft outscores a bad one; the export neutralises spreadsheet formulas."""
    bad = _with(3, "close", "We've seen similar teams save 30 percent.")
    lead = {"first_name": "Asha", "company_name": "Zephyr Freight", "industry": "Logistics"}

    assert score_draft(GOOD, LEAD).total > score_draft(bad, LEAD).total
    assert score_draft(bad, LEAD).accuracy == 2.0

    summary = write_report([{"id": "=1+1", "lead": lead, "emails": GOOD}], tmp_path, seed=1)

    assert summary.startswith("leads=1 ")
    with (tmp_path / "review_sample.csv").open(encoding="utf-8") as handle:
        assert list(csv.reader(handle))[1][0] == "'=1+1"


def test_review_flags_become_a_warning_on_the_right_email() -> None:
    """Only the flagged email's sourced-claims check turns into a warning."""
    passed = CheckOutcome(ValidatorCheck.SUPPORTED_CLAIMS, CheckStatus.PASSED, "ok")

    result = _with_review_flags(([passed], [passed], [passed]), [(3, "remove the claim")])

    assert [email[0].status for email in result] == [
        CheckStatus.PASSED,
        CheckStatus.PASSED,
        CheckStatus.WARNING,
    ]
    assert "remove the claim" in result[2][0].message


@pytest.mark.parametrize("text", ["where Mr. Zed manages campaigns", "where Zed manages campaigns"])
def test_naming_a_titled_reader_is_rejected(text: str) -> None:
    """A stored "Mr. Zed": the titled and the bare name are both third person."""
    lead = dataclasses.replace(LEAD, first_name="Mr. Zed")
    draft = _with(1, "opening", f"Zephyr Freight is a firm {text}.")

    assert "third_person" in {v.code for v in validate_draft(draft, lead)}


def test_naming_the_reader_forfeits_personalisation_points() -> None:
    """The offline score gives a third-person draft nothing for personalisation."""
    named = _with(3, "close", "Asha leads finance at Zephyr Freight.")

    assert score_draft(named, LEAD).personalisation == 0.0


def test_every_attempt_is_logged(caplog: pytest.LogCaptureFixture) -> None:
    """Each call is numbered with its outcome under one run id."""
    caplog.set_level(logging.INFO, logger="app.ai.draft_retry")
    answers = iter([AiInvalidOutputError("bad"), 7])

    def draft() -> int:
        answer = next(answers)
        if isinstance(answer, Exception):
            raise answer
        return answer

    answered = first_usable_answer(draft, run="ab12", describe=lambda _r: "total_words=80")

    assert [record.getMessage() for record in caplog.records] == [
        "draft_attempt run=ab12 attempt=1/3 result=invalid_output",
        "draft_attempt run=ab12 attempt=2/3 total_words=80",
    ]
    assert answered.history == (
        "attempt=1/3 result=invalid_output",
        "attempt=2/3 total_words=80",
    )


def test_role_talking_points_break_no_rule_when_repeated() -> None:
    """Every role has three points, none using a banned word or a checked term."""
    assert ROLE_DETAILS.keys() == ROLE_ANGLES.keys()
    for points in ROLE_DETAILS.values():
        assert len(points) == 3
        text = " ".join(points).casefold()
        assert not [t for t in (*CHECKED_TERMS, *BANNED_WORDS) if re.search(rf"\b(?:{t})\b", text)]
