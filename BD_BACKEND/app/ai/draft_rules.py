"""Code checks of a drafted three-email sequence, used to retry a local model (T-697).

Needed because a small model ignores length and accuracy rules that code can test. engine.py
calls validate_draft() on a local model's draft and flags what it finds (nothing is redrafted);
ai/score_drafts.py scores drafts with the same findings. Pure functions: no database, no
clock, no logging. Word lists cannot prove a draft accurate, so a person still reviews it.
"""

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Final

from app.ai.contracts import LeadFacts
from app.ai.validators import max_accepted_chars

SUBJECT_MAX_CHARS: Final = 60
OPENING_MAX_SENTENCES: Final = 2
RELEVANCE_SENTENCE_RANGE: Final = (2, 3)
# 65 words (the top of the target) spread over the fewest allowed sentences.
RELEVANCE_SENTENCE_MAX_WORDS: Final = 33
# The word targets the section instructions ask for; quoted back in the findings.
OPENING_TARGET_WORDS: Final = (25, 35)
RELEVANCE_TARGET_WORDS: Final = (50, 65)
# Only a relevance well under its target is a fault; a near miss is not reported.
RELEVANCE_SHORT_BELOW: Final = 45
# A shorter generated sentence could match the prompt by chance.
PROMPT_COPY_MIN_WORDS: Final = 6
FOLLOW_UP_SECTIONS: Final = ("body", "close")
# Faults a person must see besides unsupported statements and short text. A named reader or a
# sentence copied from the rules must never reach a prospect unnoticed.
CRITICAL_CODES: Final = ("third_person", "copied_prompt")
# Imported first names can carry a title ("Mr. Ravi"); the bare name must be caught too.
_HONORIFIC = re.compile(r"^(?:(?:mr|mrs|ms|miss|mx|dr|prof|sir|shri|smt)(?:\.\s*|\s+))+")

BANNED_WORDS: Final = (
    r"likely",
    r"streamlin\w*",
    r"seamless(ly)?",
    r"boost\w*",
    r"operational efficiency",
)
CLAIM_PHRASES: Final = (
    "similar firms",
    "similar teams",
    "similar companies",
    "others in",
    "our recent",
    "we've seen",
    "we have seen",
    "i've seen",
    "our clients",
)
REQUEST_PHRASES: Final = ("happy to", "glad to", "let me know", "open to")
# Systems, places and facts a model tends to invent. Allowed only when the input holds them.
CHECKED_TERMS: Final = (
    "erp",
    "sap",
    "oracle",
    "netsuite",
    "hubspot",
    "shopify",
    "zoho",
    "pipedrive",
    "dynamics",
    "quickbooks",
    "xero",
    "slack",
    "excel",
    "spreadsheet",
    "spreadsheets",
    "apac",
    "emea",
    "asia",
    "europe",
    "india",
    "america",
    "regional",
    "region",
    "global",
    "branches",
    "stores",
    "warehouses",
    "offices",
    "headquarters",
    "budget",
)

_SENTENCE = re.compile(r"(?<=[.!?])\s+")
_NUMBER = re.compile(r"\d[\d,.]*\d|\d")


@dataclass(frozen=True, slots=True)
class Violation:
    """One broken rule.

    Attributes:
        code: short name of the rule, safe to log.
        step: 1 for the first email, 2 and 3 for the follow-ups.
        message: what to tell the reviewer (may quote the draft, so never log it).
        unsupported: the text states something the input does not support.
        shortfall: words missing from text that is too short; 0 for every other fault.
    """

    code: str
    step: int
    message: str
    unsupported: bool = False
    shortfall: int = 0

    @property
    def critical(self) -> bool:
        """True when this fault alone sends the draft to a person."""
        return self.unsupported or self.shortfall > 0 or self.code in CRITICAL_CODES


@dataclass(frozen=True, slots=True)
class DraftLimits:
    """Length limits of the AI-written text, taken from the email structures.

    Attributes:
        ai_min: fewest words of the first email's AI text.
        section_max_chars: per step, section name to its character limit.
    """

    ai_min: int = 66
    section_max_chars: tuple[Mapping[str, int], ...] = (
        {"opening": 700, "relevance": 900, "proof_point": 300},
        {"body": 550},
        {"close": 450},
    )


def word_count(text: str) -> int:
    """Words as split by spaces."""
    return len(text.split())


def sentences(text: str) -> list[str]:
    """The sentences of `text`, split after . ! or ?"""
    return [part.strip() for part in _SENTENCE.split(text.strip()) if part.strip()]


def _normal(text: str) -> str:
    """Lower case, straight apostrophes, single spaces and no punctuation at the ends."""
    return " ".join(text.replace("\u2019", "'").casefold().split()).strip(" .!?\"'")


def _has(pattern: str, text: str) -> bool:
    """True when `pattern` appears as whole words."""
    return re.search(rf"(?<!\w)(?:{pattern})(?!\w)", text) is not None


def _names_reader(text: str, first_name: str) -> bool:
    """True when the text names the lead, with or without the title stored with the name."""
    name = first_name.casefold().strip()
    bare = _HONORIFIC.sub("", name) or name
    return bool(bare) and _has(re.escape(bare), text)


def _names_company(text: str, company: str | None) -> bool:
    """True when the text names the company, with or without its legal suffix."""
    if not company:
        return True
    name = _normal(company)
    short = re.sub(r"[ ,]+(inc|ltd|llc|limited|corp|pvt ltd|gmbh)\.?$", "", name)
    return short in _normal(text)


def _source_text(lead: LeadFacts, sources: Sequence[str]) -> str:
    """Everything a claim may be traced to."""
    facts = (
        lead.job_title,
        lead.seniority,
        lead.department,
        lead.location,
        lead.company_name,
        lead.industry,
        lead.funding_stage,
        None if lead.employee_count is None else str(lead.employee_count),
        *lead.technologies,
        *sources,
    )
    return _normal(" ".join(fact for fact in facts if fact))


def _claim_violations(step: int, text: str, source: str) -> list[Violation]:
    """Invented phrases, numbers, systems and places in one email."""
    found = [
        Violation("claim_phrase", step, f'never write "{phrase}"', unsupported=True)
        for phrase in CLAIM_PHRASES
        if phrase in text and phrase not in source
    ]
    numbers = set(_NUMBER.findall(source))
    found += [
        Violation("number", step, f'remove the number "{number}"', unsupported=True)
        for number in _NUMBER.findall(text)
        if number not in numbers
    ]
    found += [
        Violation("unsupported_term", step, f'"{term}" is not in the input', unsupported=True)
        for term in CHECKED_TERMS
        if _has(term, text) and not _has(term, source)
    ]
    return found


def first_email_word_counts(email: Mapping[str, str]) -> tuple[int, int, int]:
    """Words in the opening, the relevance, and the whole AI text including any proof point."""
    opening = word_count(email.get("opening", ""))
    relevance = word_count(email.get("relevance", ""))
    return opening, relevance, opening + relevance + word_count(email.get("proof_point") or "")


def _char_violations(
    step: int, code: str, email: Mapping[str, str], limits: DraftLimits
) -> list[Violation]:
    """Sections over their character limit, with the same tolerance as check 2 (D-119).

    A section that is absent or null (an omitted proof point) has nothing to measure.
    """
    found: list[Violation] = []
    for name, limit in limits.section_max_chars[step - 1].items():
        length = len(email.get(name) or "")
        if length > max_accepted_chars(limit):
            message = f"{name} is {length} characters, maximum {limit}"
            found.append(Violation(code, step, message))
    return found


def _length_violations(email: Mapping[str, str], limits: DraftLimits) -> list[Violation]:
    """First email too short (words) or a section of it too long (characters)."""
    opening, relevance, total = first_email_word_counts(email)
    low, high = RELEVANCE_TARGET_WORDS
    found: list[Violation] = []
    if relevance < RELEVANCE_SHORT_BELOW:
        found.append(
            Violation(
                "relevance_short",
                1,
                f"relevance (middle paragraph) is {relevance} words, write {low} to {high} "
                'using "guidance" "details"',
                shortfall=low - relevance,
            )
        )
    if total < limits.ai_min:
        opening_low, opening_high = OPENING_TARGET_WORDS
        found.append(
            Violation(
                "first_length",
                1,
                f"first email too short: opening {opening} words (target {opening_low}-"
                f"{opening_high}), relevance {relevance} (target {low}-{high}), together write "
                f"at least {limits.ai_min}",
                shortfall=limits.ai_min - total,
            )
        )
    found += _char_violations(1, "first_length", email, limits)
    return found


def _first_email_violations(
    email: Mapping[str, str], lead: LeadFacts, limits: DraftLimits
) -> list[Violation]:
    """Subject, opening and relevance rules."""
    found: list[Violation] = []
    subject = email.get("subject", "")
    if len(subject) > max_accepted_chars(SUBJECT_MAX_CHARS):
        found.append(
            Violation("subject_long", 1, f"subject is over {SUBJECT_MAX_CHARS} characters")
        )
    company = _normal(lead.company_name or "")
    if _normal(subject) in (f"{company} sales visibility", f"sales visibility for {company}"):
        found.append(Violation("subject_generic", 1, "subject is generic, name the role topic"))
    opening, relevance = email.get("opening", ""), email.get("relevance", "")
    if len(sentences(opening)) > OPENING_MAX_SENTENCES:
        found.append(Violation("opening_sentences", 1, "opening has more than 2 sentences"))
    if not _names_company(opening, lead.company_name):
        found.append(Violation("opening_company", 1, "opening must name the company"))
    found += _length_violations(email, limits)
    parts = sentences(relevance)
    fewest, most = RELEVANCE_SENTENCE_RANGE
    if not fewest <= len(parts) <= most:
        message = f"relevance has {len(parts)} sentences, write {fewest} to {most}"
        found.append(Violation("relevance_sentences", 1, message))
    found += [
        Violation(
            "sentence_long",
            1,
            f"relevance sentence {index} is {word_count(part)} words, maximum "
            f"{RELEVANCE_SENTENCE_MAX_WORDS}",
        )
        for index, part in enumerate(parts, start=1)
        if word_count(part) > RELEVANCE_SENTENCE_MAX_WORDS
    ]
    return found


def _follow_up_violations(
    step: int, text: str, lead: LeadFacts, first_sentences: set[str]
) -> list[Violation]:
    """Company name, no request and nothing repeated; length is checked per section."""
    name = f"follow_up_{step - 1}"
    found: list[Violation] = []
    if not _names_company(text, lead.company_name):
        found.append(Violation("follow_up_company", step, f"{name} must name the company"))
    if "?" in text or any(phrase in _normal(text) for phrase in REQUEST_PHRASES):
        found.append(Violation("follow_up_request", step, f"{name} must not ask or request"))
    if any(_normal(part) in first_sentences for part in sentences(text)):
        found.append(Violation("follow_up_repeat", step, f"{name} repeats the first email"))
    return found


def validate_draft(
    draft: Sequence[Mapping[str, str]],
    lead: LeadFacts,
    *,
    limits: DraftLimits = DraftLimits(),  # noqa: B008 - frozen, so one shared default is safe
    system_prompt: str = "",
    sources: Sequence[str] = (),
) -> list[Violation]:
    """Check the AI-written sections of a three-email sequence.

    Args:
        draft: section name to text for each of the three emails, in step order.
        lead: the cleaned lead facts; `first_name` is empty when the greeting is neutral.
        limits: length limits of the AI-written text.
        system_prompt: sentences copied from it are reported.
        sources: other allowed input, such as knowledge items and the company description.

    Returns:
        Every broken rule, in email order; empty when the draft passes.
    """
    emails = list(draft)
    source = _source_text(lead, sources)
    prompt = _normal(system_prompt)
    found = _first_email_violations(emails[0], lead, limits)
    first_sentences = {_normal(part) for value in emails[0].values() for part in sentences(value)}
    for step, email in enumerate(emails, start=1):
        written = " ".join(email.values())
        text = _normal(written)
        if step > 1:
            body = " ".join(email.get(name, "") for name in FOLLOW_UP_SECTIONS).strip()
            found += _char_violations(step, "follow_up_long", email, limits)
            found += _follow_up_violations(step, body, lead, first_sentences)
        found += [
            Violation("banned_word", step, f'do not use "{match.group(0)}"')
            for word in BANNED_WORDS
            if (match := re.search(rf"(?<!\w)(?:{word})(?!\w)", text))
        ]
        found += _claim_violations(step, text, source)
        if _names_reader(text, lead.first_name or ""):
            found.append(Violation("third_person", step, 'address the reader as "you", no name'))
        if prompt and any(
            word_count(part) >= PROMPT_COPY_MIN_WORDS and _normal(part) in prompt
            for value in email.values()
            for part in sentences(value)
        ):
            found.append(Violation("copied_prompt", step, "do not copy sentences from the rules"))
    return found
