"""The replies behind the "Replies by category" bars: counts and the list of one category (T-697).

Needed so a bar and the list it opens can never disagree: both are built from the same query.
`dashboard.py` uses the counts and `notifications_api.py` the list. Read-only; a rep is limited to
replies in campaigns they own, admins see all.

The category is the one stored on the reply now, so a person's label wins over the AI's (which is
kept apart in `ai_category`). Bounce notices have no category and are never listed.
"""

import uuid
from typing import Final

from sqlalchemy import ColumnElement, Select, and_, func, or_, select
from sqlalchemy.orm import Session

from app.campaigns.models import Campaign
from app.core.models import User
from app.leads.models import Company, Person
from app.mail.detection import strip_quoted_history
from app.mail.models import InboundMessage, MailThread, ReplyCategory, ReplyClassification
from app.notifications.dashboard_leads import owner_filter
from app.notifications.dashboard_range import ALL_TIME, DateRange
from app.notifications.schemas import DashboardReplyItem, DashboardReplyListResponse, ReplyCount

PREVIEW_LENGTH: Final = 100


def _replies(owner: ColumnElement[bool], *columns: object) -> Select:
    """Select `columns` over the categorised replies of the matching campaigns."""
    return (
        select(*columns)
        .select_from(ReplyClassification)
        .join(InboundMessage, InboundMessage.id == ReplyClassification.inbound_message_id)
        .join(MailThread, MailThread.id == InboundMessage.thread_id)
        .join(Campaign, Campaign.id == MailThread.campaign_id)
        .where(owner)
    )


def count_by_category(
    db: Session, owner: ColumnElement[bool], dates: DateRange = ALL_TIME
) -> list[ReplyCount]:
    """Replies received in the range per category, every category listed (zero if none)."""
    owner = and_(owner, *dates.within(InboundMessage.received_at))
    query = _replies(owner, ReplyClassification.category, func.count()).group_by(
        ReplyClassification.category
    )
    found = dict(db.execute(query).all())
    return [
        ReplyCount(category=category, count=found.get(category, 0)) for category in ReplyCategory
    ]


def preview_text(body: str) -> str:
    """The start of what the sender wrote, on one line, without the quoted email."""
    text = " ".join(strip_quoted_history(body).split())
    if len(text) <= PREVIEW_LENGTH:
        return text
    return f"{text[:PREVIEW_LENGTH].rstrip()}…"


def list_replies(
    db: Session,
    actor: User,
    category: ReplyCategory,
    *,
    search: str | None,
    limit: int,
    offset: int,
    dates: DateRange = ALL_TIME,
) -> DashboardReplyListResponse:
    """One page of the visible replies of a category, newest first.

    Args:
        db: Open session (read only).
        actor: The signed-in user; the caller has already checked VIEW_DASHBOARD.
        category: The bar that was opened.
        search: Part of a lead, company or campaign name.
        limit: Page size.
        offset: Rows to skip.
        dates: Only replies received on these days.

    Returns:
        The page, the number of rows matching the search, and the category's replies and leads
        without the search.
    """
    owner = and_(owner_filter(actor), *dates.within(InboundMessage.received_at))
    in_category = ReplyClassification.category == category
    replies, leads = db.execute(
        _replies(owner, func.count(), func.count(MailThread.person_id.distinct())).where(
            in_category
        )
    ).one()

    name = func.concat_ws(" ", Person.first_name, Person.last_name)
    query = (
        _replies(
            owner,
            InboundMessage.id.label("reply_id"),
            MailThread.person_id,
            MailThread.campaign_id,
            name.label("name"),
            Company.name.label("company_name"),
            Campaign.name.label("campaign_name"),
            InboundMessage.received_at,
            InboundMessage.body_text,
        )
        .join(Person, Person.id == MailThread.person_id)
        .outerjoin(Company, Company.id == Person.company_id)
        .where(in_category)
    )
    if search and search.strip():
        # `autoescape` makes % and _ in the search text match literally.
        text = search.strip().lower()
        query = query.where(
            or_(
                *(
                    func.lower(column).contains(text, autoescape=True)
                    for column in (name, Company.name, Campaign.name)
                )
            )
        )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.execute(
        query.order_by(InboundMessage.received_at.desc(), InboundMessage.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return DashboardReplyListResponse(
        items=[
            DashboardReplyItem(
                reply_id=row.reply_id,
                person_id=row.person_id,
                campaign_id=row.campaign_id,
                name=row.name,
                company_name=row.company_name,
                campaign_name=row.campaign_name,
                received_at=row.received_at,
                preview=preview_text(row.body_text),
            )
            for row in rows
        ],
        total=total,
        category_replies=replies,
        category_leads=leads,
    )
