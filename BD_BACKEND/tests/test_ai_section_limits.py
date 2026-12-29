"""Tests of the character limits of the AI-written email sections (T-724).

Needed because each section has its own limit (opening 700, relevance 900, proof point 300,
follow-up body 550, close 450) which both check 2 and the local-model checks must apply, with
the 30 percent tolerance of D-119. Pure text checks on synthetic emails; no database is used.
"""

import pytest
from factories.ai import CLEAN_AI_SECTIONS, make_email, structure_spec

from app.ai import validators
from app.ai.contracts import CheckStatus, LeadFacts
from app.ai.draft_rules import DraftLimits, validate_draft

# (step, section, limit)
LIMITS = [
    (1, "opening", 700),
    (1, "relevance", 900),
    (1, "proof_point", 300),
    (2, "body", 550),
    (3, "close", 450),
]
LEAD = LeadFacts(first_name="Asha", company_name="Zephyr Freight")


def _text(length: int) -> str:
    """Synthetic words of exactly `length` characters."""
    return ("word " * length)[: length - 1] + "d"


def _check_2(step: int, section: str, length: int):
    """Run check 2 on a clean email whose `section` has exactly `length` characters."""
    sections = {**CLEAN_AI_SECTIONS[step], section: _text(length)}
    email = make_email(step, ai_sections=sections)
    return validators.check_length_limits(email, structure_spec(step))


def _length_codes(step: int, section: str, length: int) -> list[str]:
    """The local-model messages about `section`'s character count."""
    draft = [dict(CLEAN_AI_SECTIONS[number]) for number in (1, 2, 3)]
    draft[step - 1][section] = _text(length)
    found = validate_draft(draft, LEAD)
    return [v.code for v in found if v.message.startswith(f"{section} is {length} characters")]


@pytest.mark.parametrize(("step", "section", "limit"), LIMITS)
def test_the_seeded_limit_of_each_section(step: int, section: str, limit: int) -> None:
    """The default structure and the local-model defaults hold the same limit."""
    spec = structure_spec(step)

    assert next(s for s in spec.sections if s.name == section).max_chars == limit
    assert DraftLimits().section_max_chars[step - 1][section] == limit


@pytest.mark.parametrize(("step", "section", "limit"), LIMITS)
def test_a_section_within_its_limit_passes(step: int, section: str, limit: int) -> None:
    """At the limit and at the tolerated maximum neither check reports the section."""
    for length in (limit, validators.max_accepted_chars(limit)):
        assert _check_2(step, section, length).status == CheckStatus.PASSED
        assert _length_codes(step, section, length) == []


@pytest.mark.parametrize(("step", "section", "limit"), LIMITS)
def test_a_section_over_its_limit_is_reported(step: int, section: str, limit: int) -> None:
    """One character past the tolerated maximum warns in check 2 and in the local checks."""
    length = validators.max_accepted_chars(limit) + 1

    outcome = _check_2(step, section, length)

    assert outcome.status == CheckStatus.WARNING
    assert f"{section} is {length} characters; the limit is {limit}" in outcome.message
    assert _length_codes(step, section, length) == [
        "first_length" if step == 1 else "follow_up_long"
    ]


def test_an_omitted_proof_point_is_not_measured() -> None:
    """A first email without a proof point passes the length check."""
    sections = dict(CLEAN_AI_SECTIONS[1])
    sections.pop("proof_point", None)
    email = make_email(1, ai_sections=sections)

    outcome = validators.check_length_limits(email, structure_spec(1))

    assert outcome.status == CheckStatus.PASSED


@pytest.mark.parametrize("step", [1, 2, 3])
def test_full_sections_are_never_failed_on_the_body_word_count(step: int) -> None:
    """Every section filled to its limit passes, however many words that makes."""
    sections = dict(CLEAN_AI_SECTIONS[step])
    for number, name, limit in LIMITS:
        if number == step:
            sections[name] = ("a " * limit)[:limit]
    email = make_email(step, ai_sections=sections)

    outcome = validators.check_length_limits(email, structure_spec(step))

    assert outcome.status == CheckStatus.PASSED, outcome.message
