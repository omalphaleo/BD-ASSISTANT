"""Leads emailed and replied per company size, for the dashboard (T-713).

Needed so the dashboard shows which company size is emailed most and which replies most.
`dashboard.py` adds it to the dashboard figures. Read-only. A lead counts once, with
"emailed" and "replied" meaning what they mean in the funnel. The size group of an employee count
is the one the email profiles use (`content.guidance.pick_size_key`, saved ranges), so this module
holds no rule of its own.
"""

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import Session

from app.content.guidance import pick_size_key
from app.content.models import SizeProfile, SizeProfileKey
from app.leads.models import Company, Person
from app.mail.models import InboundMessage
from app.notifications.dashboard_funnel import replied_to_us, was_emailed
from app.notifications.dashboard_leads import SendMode
from app.notifications.dashboard_range import ALL_TIME, DateRange
from app.notifications.schemas import DashboardCompanySizes, DashboardSizeGroup
from app.outreach.models import OutreachMessage


def count_by_company_size(
    db: Session, owner: ColumnElement[bool], mode: SendMode, dates: DateRange = ALL_TIME
) -> DashboardCompanySizes:
    """The three size groups (always all of them) and the emailed leads that fit none.

    Args:
        db: Open session (read only).
        owner: The actor's campaign scope (`owner_filter`).
        mode: Whether test sends count.
        dates: Leads emailed on these days, and whether they replied on these days.
    """
    emailed_scope = [owner, *dates.within(OutreachMessage.sent_at)]
    reply_scope = [owner, *dates.within(InboundMessage.received_at)]
    leads = (
        select(
            Company.employee_count.label("employees"),
            replied_to_us(mode, reply_scope).label("replied"),
        )
        .select_from(Person)
        .outerjoin(Company, Company.id == Person.company_id)
        .where(was_emailed(mode, emailed_scope))
        .subquery()
    )
    rows = db.execute(
        select(leads.c.employees, func.count(), func.count().filter(leads.c.replied)).group_by(
            leads.c.employees
        )
    ).all()

    emailed = dict.fromkeys(SizeProfileKey, 0)
    replied = dict.fromkeys(SizeProfileKey, 0)
    unsized = 0
    # The database counts the leads; each distinct employee count is then placed by the one rule.
    for employees, total, with_reply in rows:
        key = pick_size_key(db, employees)
        if key is None:
            unsized += total
            continue
        emailed[key] += total
        replied[key] += with_reply

    ranges = {
        key: (low, high)
        for key, low, high in db.execute(
            select(SizeProfile.key, SizeProfile.min_employees, SizeProfile.max_employees)
        )
    }
    return DashboardCompanySizes(
        groups=[
            DashboardSizeGroup(
                key=key,
                min_employees=ranges.get(key, (None, None))[0],
                max_employees=ranges.get(key, (None, None))[1],
                emailed=emailed[key],
                replied=replied[key],
            )
            for key in SizeProfileKey
        ],
        unsized_emailed=unsized,
    )
