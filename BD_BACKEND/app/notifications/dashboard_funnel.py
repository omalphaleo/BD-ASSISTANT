"""The Lead Progress Funnel: leads at each stage, for all campaigns or one (T-712).

Needed so the dashboard shows where leads drop out between being added and becoming interested.
`notifications_api.py` serves it. Read-only. Every stage counts leads; a date range picks which
leads (by when they were added), and their progress is counted up to now:

* total: every lead (every user sees every lead, D-001), or the leads of the chosen campaign;
* eligible: passes the eligibility service now, or was already emailed (so cooling off after that
  email does not remove them);
* emailed: at least one email counts as sent (the dashboard's rule);
* replied: emailed, with a reply that counts as one (not out-of-office or "other");
* interested: emailed, with a reply currently labelled "interested" (a person's label wins).

Emails and replies are limited to campaigns the actor may see, and to the chosen campaign.
"""

import uuid

from sqlalchemy import ColumnElement, and_, exists, func, or_, select
from sqlalchemy.orm import Session

from app.campaigns.models import Campaign, CampaignLead
from app.campaigns.services import CampaignNotFoundError
from app.compliance.eligibility import build_context, ineligible_expression
from app.core.models import User
from app.leads.models import Person
from app.mail.models import (
    CONTINUES_SEQUENCE_CATEGORIES,
    InboundMessage,
    MailThread,
    ReplyCategory,
    ReplyClassification,
)
from app.notifications.dashboard_leads import (
    SendMode,
    counts_as_sent,
    is_visible,
    owner_filter,
    read_send_mode,
)
from app.notifications.dashboard_range import ALL_TIME, DateRange
from app.notifications.schemas import DashboardFunnelCampaign, DashboardFunnelResponse
from app.outreach.models import OutreachMessage


def was_emailed(mode: SendMode, scope: list[ColumnElement[bool]]) -> ColumnElement[bool]:
    """At least one email to the person counts as sent in a campaign of `scope`."""
    return exists().where(
        OutreachMessage.person_id == Person.id,
        OutreachMessage.campaign_id == Campaign.id,
        counts_as_sent(mode),
        *scope,
    )


def has_reply(
    mode: SendMode, scope: list[ColumnElement[bool]], category: ColumnElement[bool]
) -> ColumnElement[bool]:
    """The person has a sorted reply in a campaign of `scope` whose category matches."""
    conditions = [
        InboundMessage.thread_id == MailThread.id,
        ReplyClassification.inbound_message_id == InboundMessage.id,
        MailThread.campaign_id == Campaign.id,
        MailThread.person_id == Person.id,
        category,
        *scope,
    ]
    if not mode.test_mode:
        conditions.append(InboundMessage.is_simulated.is_(False))
    return exists().where(*conditions)


def replied_to_us(mode: SendMode, scope: list[ColumnElement[bool]]) -> ColumnElement[bool]:
    """The person has a reply that counts as one (not out-of-office or "other")."""
    return has_reply(
        mode, scope, ReplyClassification.category.not_in(CONTINUES_SEQUENCE_CATEGORIES)
    )


def get_funnel(
    db: Session, actor: User, campaign_id: uuid.UUID | None = None, dates: DateRange = ALL_TIME
) -> DashboardFunnelResponse:
    """The five stage counts, and the campaigns that can be chosen.

    Args:
        db: Open session (read only).
        actor: The signed-in user; the caller has already checked VIEW_DASHBOARD.
        campaign_id: Count only this campaign's leads, emails and replies.
        dates: Only leads added on these days (to the campaign, when one is chosen).

    Returns:
        The counts; each stage is a subset of the one above.

    Raises:
        CampaignNotFoundError: The campaign does not exist or the actor may not see it.
    """
    scope = [owner_filter(actor)]
    population = dates.within(Person.created_at)
    if campaign_id is not None:
        campaign = db.get(Campaign, campaign_id)
        if campaign is None or not is_visible(actor, campaign):
            raise CampaignNotFoundError
        scope.append(Campaign.id == campaign_id)
        population = [
            exists().where(
                CampaignLead.person_id == Person.id,
                CampaignLead.campaign_id == campaign_id,
                *dates.within(CampaignLead.created_at),
            )
        ]

    mode = read_send_mode(db)
    emailed = was_emailed(mode, scope)
    # One row of yes/no facts per lead, then counted in one pass.
    leads = (
        select(
            (~ineligible_expression(build_context(db))).label("eligible_now"),
            emailed.label("emailed"),
            replied_to_us(mode, scope).label("replied"),
            has_reply(mode, scope, ReplyClassification.category == ReplyCategory.INTERESTED).label(
                "interested"
            ),
        )
        .select_from(Person)
        .where(*population)
        .subquery()
    )
    facts = leads.c
    total, eligible, sent, replied, interested = db.execute(
        select(
            func.count(),
            func.count().filter(or_(facts.eligible_now, facts.emailed)),
            func.count().filter(facts.emailed),
            func.count().filter(and_(facts.emailed, facts.replied)),
            func.count().filter(and_(facts.emailed, facts.replied, facts.interested)),
        ).select_from(leads)
    ).one()
    campaigns = db.execute(
        select(Campaign.id, Campaign.name)
        .where(owner_filter(actor))
        .order_by(func.lower(Campaign.name), Campaign.id)
    ).all()
    return DashboardFunnelResponse(
        total=total,
        eligible=eligible,
        emailed=sent,
        replied=replied,
        interested=interested,
        test_mode=mode.test_mode,
        campaigns=[DashboardFunnelCampaign(id=key, name=name) for key, name in campaigns],
    )
