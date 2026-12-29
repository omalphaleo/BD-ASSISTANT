"""One model call per draft, repeated only when the call itself gave nothing usable (T-703).

Needed so a lead costs one call, with a fixed upper cost when the provider times out or answers
with unreadable JSON. The quality of an answer never causes another call: engine.py only flags
it. engine.py supplies how to draft; nothing here touches a database or a model.
"""

import logging
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Final

from app.ai.adapter import (
    AiCircuitOpenError,
    AiDraftAttemptsExhaustedError,
    AiInvalidOutputError,
    AiRequestRejectedError,
    AiUnavailableError,
    backoff_seconds,
)
from app.ai.composer import fixed_word_count
from app.ai.contracts import LeadFacts, RepSignature
from app.ai.draft_rules import DraftLimits
from app.ai.validators import SUBJECT_SECTION_NAME, StructureSpec
from app.content.models import SectionKind

# The first call and two repeats after a failed call or an unreadable answer.
MAX_DRAFT_ATTEMPTS: Final = 3

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class AnsweredDraft[ResultT]:
    """The first usable answer and what it cost."""

    result: ResultT
    attempts: int
    seconds: float
    # One line per attempt, holding numbers and rule codes only, so it is safe to log.
    history: tuple[str, ...] = ()


def draft_limits(
    structures: Sequence[StructureSpec], lead: LeadFacts, rep: RepSignature
) -> DraftLimits:
    """Limits for the AI text: the first email's word minimum and each section's characters."""
    first = structures[0]
    return DraftLimits(
        ai_min=max((first.min_words or 0) - fixed_word_count(first, lead, rep), 0),
        section_max_chars=tuple(
            {
                section.name: section.max_chars
                for section in structure.sections
                # The subject has its own check in draft_rules.
                if section.kind == SectionKind.AI
                and section.name != SUBJECT_SECTION_NAME
                and section.max_chars is not None
            }
            for structure in structures
        ),
    )


def first_usable_answer[ResultT](
    draft: Callable[[], ResultT],
    *,
    run: str = "-",
    describe: Callable[[ResultT], str] = lambda _result: "",
    sleep: Callable[[float], None] = time.sleep,
) -> AnsweredDraft[ResultT]:
    """Call `draft` until it returns, at most MAX_DRAFT_ATTEMPTS times, logging each attempt.

    Args:
        draft: makes one model call and returns its checked answer.
        run: short id that ties one lead's attempts together in the logs.
        describe: word counts and rule codes of an answer for the log; never its text.
        sleep: waiting function between failed calls; tests pass a no-op.

    Raises:
        AiDraftAttemptsExhaustedError: every allowed call failed or was unusable, so the caller
            must not call again.
        AiCircuitOpenError: the breaker refused the first call, so nothing was sent.
        AiRequestRejectedError: the provider refused the first call; repeating it cannot help.
    """
    started = time.perf_counter()
    history: list[str] = []
    attempts = 0

    def note(line: str) -> None:
        history.append(f"attempt={attempts}/{MAX_DRAFT_ATTEMPTS} {line}")
        logger.info("draft_attempt run=%s %s", run, history[-1])

    while attempts < MAX_DRAFT_ATTEMPTS:
        attempts += 1
        try:
            result = draft()
        except AiInvalidOutputError:
            note("result=invalid_output")
        except (AiCircuitOpenError, AiRequestRejectedError):
            note("result=call_refused")
            # After an earlier call, a queued job retry would pass the three-call limit.
            if attempts == 1:
                raise
            break
        except AiUnavailableError:
            note("result=provider_unavailable")
            if attempts < MAX_DRAFT_ATTEMPTS:
                sleep(backoff_seconds(attempts - 1))
        else:
            note(describe(result))
            return AnsweredDraft(
                result, attempts, time.perf_counter() - started, history=tuple(history)
            )
    raise AiDraftAttemptsExhaustedError("no usable draft after every attempt")
