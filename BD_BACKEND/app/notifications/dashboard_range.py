"""The one From / To date range of the dashboard and how it filters a timestamp (T-719).

Needed so every dashboard figure uses the same days: the range is applied here and nowhere else.
Every query in the dashboard modules adds `DateRange.within(column)` to its conditions. A day is a
day in IST, the zone the page writes its times in, and both end days are included in full.
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Final
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement

from app.core.clock import now
from app.outreach.calendar import local_to_utc
from app.outreach.limits import MIDNIGHT
from app.outreach.settings import DEFAULT_TIMEZONE

DASHBOARD_ZONE: Final = ZoneInfo(DEFAULT_TIMEZONE)
# Dates outside these are pulled in: no record can be older, and it keeps date arithmetic safe.
EARLIEST_DAY: Final = date(2000, 1, 1)
LATEST_DAY: Final = date(9000, 1, 1)


class InvalidDateRangeError(Exception):
    """The first day of the range is after the last day."""


def day_start(day: date, zone: ZoneInfo = DASHBOARD_ZONE) -> datetime:
    """UTC instant of local midnight on `day`.

    Same primitive as the daily cap's day (outreach/limits.py `_day_bounds`); a test asserts the
    two agree so the dashboard "today" can never drift from the cap's "today".
    """
    return local_to_utc(day, MIDNIGHT, zone)


def dashboard_today() -> date:
    """Today in the dashboard's zone, following the admin test clock."""
    return now().astimezone(DASHBOARD_ZONE).date()


def clamp_day(day: date) -> date:
    """The day, pulled inside the supported years."""
    return min(max(day, EARLIEST_DAY), LATEST_DAY)


@dataclass(frozen=True, slots=True)
class DateRange:
    """The chosen days; a missing end is open, and neither end set means all time.

    Raises:
        InvalidDateRangeError: `first` is after `last`.
    """

    first: date | None = None
    last: date | None = None

    def __post_init__(self) -> None:
        """Refuse a range that ends before it starts."""
        if self.first is not None and self.last is not None and self.first > self.last:
            raise InvalidDateRangeError

    @property
    def is_set(self) -> bool:
        """True when at least one end was chosen."""
        return self.first is not None or self.last is not None

    def within(self, column: Any) -> list[ColumnElement[bool]]:
        """The conditions that keep a timestamp column inside the range (none for all time)."""
        conditions: list[ColumnElement[bool]] = []
        if self.first is not None:
            conditions.append(column >= day_start(clamp_day(self.first)))
        if self.last is not None:
            conditions.append(column < day_start(clamp_day(self.last) + timedelta(days=1)))
        return conditions


ALL_TIME: Final = DateRange()
