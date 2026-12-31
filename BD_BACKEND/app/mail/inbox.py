"""The Inbox list: replies plus sent emails the lead opened without replying (T-758).

Needed because the Replies list only holds inbound messages, so an email that was read but not
answered never showed up. This module merges the two kinds into one newest-first list: a reply row
is exactly what the Replies list shows; an "opened" row is one sent email with at least one open
that is not a bot, shown once (first open time) and only while the lead has not replied. A lead who
unsubscribed keeps the row, flagged `unsubscribed`, so it reads "Unsubscribed" and not "Opened".
Link clicks are not stored anywhere (only logo loads, see open_tracking.py), so there is no
"Clicked" status. Visibility is the Replies rule: admins see all; a rep sees campaigns they own or
may view, and leads they own. Business logic only: no HTTP, no commits.
"""

import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import Select, exists, func, literal, select, union_all
from sqlalchemy.orm import Session

from app.campaigns.models import Campaign
from app.compliance.models import OptOut
from app.core.models import User, UserRole
from app.core.visibility import viewable_owner_ids
from app.leads.models import Person, PersonEmail
from app.mail import replies
from app.mail.models import (
    BounceRecord,
    InboundMessage,
    OpenClientKind,
    OutboxMessage,
    OutreachMessageOpen,
)
from app.mail.replies import ReplyFilters
from app.mail.reply_schemas import InboxItem, InboxListResponse
from app.mail.senders import sent_email_text
from app.outreach.models import OutreachMessage, OutreachMessageStatus

_KIND_REPLY = "reply"
_KIND_OPENED = "opened"


@dataclass(frozen=True, slots=True)
class InboxFilters:
    """The Replies filters plus "opened only" (the Inbox status filter's new choice)."""

    replies: ReplyFilters = ReplyFilters()
    opened_only: bool = False

    @property
    def wants_replies(self) -> bool:
        """Replies are listed unless the status filter asks for opened emails only."""
        return not self.opened_only

    @property
    def wants_opened(self) -> bool:
        """Opened emails have no category and no handled state, so those filters exclude them."""
        r = self.replies
        return r.category is None and r.handled is None and r.needs_attention is None


def _build_first_human_open() -> Any:
    """Per sent email, the time of its first open that is not a bot (proxy loads count)."""
    return (
        select(
            OutreachMessageOpen.outreach_message_id.label("message_id"),
            func.min(OutreachMessageOpen.opened_at).label("first_open"),
        )
        .where(OutreachMessageOpen.client_kind != OpenClientKind.BOT)
        .group_by(OutreachMessageOpen.outreach_message_id)
        .subquery()
    )


_FIRST_OPEN = _build_first_human_open()


def _opened_query(actor: User, campaign_id: uuid.UUID | None) -> Select[Any]:
    """Sent emails with a human-looking open, no reply in their thread, visible to the actor."""
    first_open = _FIRST_OPEN
    lead_opted_out = exists().where(
        OptOut.email_normalized == PersonEmail.normalized_address, OptOut.removed_at.is_(None)
    )
    replied = exists().where(
        InboundMessage.thread_id == OutreachMessage.thread_id,
        ~exists().where(BounceRecord.inbound_message_id == InboundMessage.id),
    )
    query = (
        select(
            OutreachMessage,
            first_open.c.first_open,
            Campaign.name,
            PersonEmail.address,
            Person.first_name,
            Person.last_name,
            lead_opted_out.label("opted_out"),
        )
        .join(first_open, first_open.c.message_id == OutreachMessage.id)
        .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
        .join(Person, Person.id == OutreachMessage.person_id)
        .join(PersonEmail, PersonEmail.id == OutreachMessage.person_email_id)
        .where(OutreachMessage.status == OutreachMessageStatus.SENT, ~replied)
    )
    if campaign_id is not None:
        query = query.where(OutreachMessage.campaign_id == campaign_id)
    if actor.role != UserRole.ADMIN:
        # The same rule as replies: the campaign's owners and the lead's owner see it.
        owners = viewable_owner_ids(actor)
        query = query.where((Campaign.owner_id.in_(owners)) | (Person.owner_id == actor.id))
    return query


def _opened_item(db: Session, row: Any) -> InboxItem:
    """Map one row of `_opened_query` to an Inbox item (the subject is rebuilt from the draft)."""
    message, first_open, campaign_name, address, first_name, last_name, opted_out = row
    # The stored copy (mock sender) holds the exact subject; a real send keeps none, so the subject
    # is rebuilt from the draft the same way the Replies thread does.
    subject = db.scalar(
        select(OutboxMessage.subject).where(OutboxMessage.outreach_message_id == message.id)
    )
    if subject is None:
        text = sent_email_text(db, message)
        subject = "" if text is None else text[0]
    return InboxItem(
        kind="opened",
        reply_id=None,
        message_id=message.id,
        campaign_id=message.campaign_id,
        campaign_name=campaign_name,
        lead_name=" ".join(part for part in (first_name, last_name) if part),
        lead_email=address,
        subject=subject,
        category=None,
        method="none",
        confidence=None,
        received_at=None,
        opened_at=first_open,
        handled_at=None,
        needs_attention=False,
        is_simulated=False,
        auto_opted_out=False,
        unsubscribed=bool(opted_out),
    )


def _reply_item(row: Any) -> InboxItem:
    """Map one row of the Replies query to an Inbox item."""
    item = replies.to_list_item(row)
    return InboxItem(
        kind="reply",
        reply_id=item.reply_id,
        message_id=None,
        campaign_id=item.campaign_id,
        campaign_name=item.campaign_name,
        lead_name=item.lead_name,
        lead_email=item.from_address,
        subject=item.subject,
        category=item.category,
        method=item.method,
        confidence=item.confidence,
        received_at=item.received_at,
        opened_at=None,
        handled_at=item.handled_at,
        needs_attention=item.needs_attention,
        is_simulated=item.is_simulated,
        auto_opted_out=item.auto_opted_out,
        unsubscribed=False,
    )


def list_inbox(
    db: Session, actor: User, filters: InboxFilters, *, limit: int, offset: int
) -> InboxListResponse:
    """One page of the Inbox, newest first (reply time or first open time)."""
    parts = []
    if filters.wants_replies:
        parts.append(
            replies.filtered_query(actor, filters.replies)
            .with_only_columns(
                literal(_KIND_REPLY).label("kind"),
                InboundMessage.id.label("item_id"),
                InboundMessage.received_at.label("at"),
            )
            .order_by(None)
        )
    if filters.wants_opened:
        opened = _opened_query(actor, filters.replies.campaign_id)
        if filters.opened_only:
            # "Opened" shows only rows whose status reads Opened; an unsubscribed lead reads that.
            opened = opened.where(
                ~exists().where(
                    OptOut.email_normalized == PersonEmail.normalized_address,
                    OptOut.removed_at.is_(None),
                )
            )
        parts.append(
            opened.with_only_columns(
                literal(_KIND_OPENED).label("kind"),
                OutreachMessage.id.label("item_id"),
                _FIRST_OPEN.c.first_open.label("at"),
            ).order_by(None)
        )
    if not parts:
        return InboxListResponse(items=[], total=0, limit=limit, offset=offset)

    merged = union_all(*parts).subquery()
    total = db.scalar(select(func.count()).select_from(merged)) or 0
    page = db.execute(
        select(merged.c.kind, merged.c.item_id)
        .order_by(merged.c.at.desc(), merged.c.item_id.desc())
        .limit(limit)
        .offset(offset)
    ).all()

    reply_ids = [item_id for kind, item_id in page if kind == _KIND_REPLY]
    message_ids = [item_id for kind, item_id in page if kind == _KIND_OPENED]
    reply_rows = (
        {
            row[0].id: row
            for row in db.execute(
                replies.filtered_query(actor, ReplyFilters()).where(
                    InboundMessage.id.in_(reply_ids)
                )
            ).all()
        }
        if reply_ids
        else {}
    )
    opened_rows = (
        {
            row[0].id: row
            for row in db.execute(
                _opened_query(actor, None).where(OutreachMessage.id.in_(message_ids))
            ).all()
        }
        if message_ids
        else {}
    )
    items = [
        _reply_item(reply_rows[item_id])
        if kind == _KIND_REPLY
        else _opened_item(db, opened_rows[item_id])
        for kind, item_id in page
    ]
    return InboxListResponse(items=items, total=total, limit=limit, offset=offset)
