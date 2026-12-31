"""Dashboard and bell routes under /notifications (M5-A10).

Needed so every role can open the activity page (own figures for a rep, team totals for a
admin, D-102) and the header bell can list and clear the signed-in user's alerts.
Thin handlers over dashboard.py, dashboard_leads.py and services.py. Every route needs
VIEW_DASHBOARD (M5-A10 decision 6); alerts are object-scoped in the service, so another user's alert
is a plain 404.
Marking read is not audited: it is low-sensitivity and m5.md section 7 lists no event for it.
"""

import uuid
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.campaigns.services import CampaignNotFoundError
from app.core.models import User
from app.core.permissions import Permission, require_permission
from app.db import get_session
from app.mail.models import ReplyCategory
from app.notifications import (
    dashboard,
    dashboard_funnel,
    dashboard_leads,
    dashboard_progress,
    dashboard_replies,
    services,
)
from app.notifications.dashboard_range import DateRange, InvalidDateRangeError
from app.notifications.models import NotificationType
from app.notifications.schemas import (
    ActivityPeriod,
    DashboardActivityResponse,
    DashboardCampaignItem,
    DashboardCampaignListResponse,
    DashboardFunnelResponse,
    DashboardLeadDetail,
    DashboardLeadListResponse,
    DashboardLeadStatus,
    DashboardProgressResponse,
    DashboardReplyListResponse,
    DashboardResponse,
    MarkAllReadResponse,
    NotificationItem,
    NotificationListResponse,
    NotificationProblemResponse,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])

# HTTP code as a number: named constants were renamed between Starlette versions.
NOT_FOUND = 404
UNPROCESSABLE = 422
MAX_LIST_LIMIT = 100
# The dashboard shows ten campaigns and ten leads at a time (T-691).
CAMPAIGN_PAGE_SIZE = 10
MAX_SEARCH_LENGTH = 100

Db = Annotated[Session, Depends(get_session)]
Viewer = Annotated[User, Depends(require_permission(Permission.VIEW_DASHBOARD))]


def _problem(status_code: int, detail: str) -> JSONResponse:
    """A fixed-message error body."""
    return JSONResponse(status_code=status_code, content={"detail": detail})


def _read_range(date_from: date | None = None, date_to: date | None = None) -> DateRange:
    """The From / To days of a dashboard request.

    Raises:
        HTTPException: 422 when the first day is after the last.
    """
    try:
        return DateRange(date_from, date_to)
    except InvalidDateRangeError:
        raise HTTPException(UNPROCESSABLE, "The start date is after the end date") from None


Dates = Annotated[DateRange, Depends(_read_range)]
RANGE_RESPONSES: dict[int | str, dict[str, Any]] = {
    UNPROCESSABLE: {
        "model": NotificationProblemResponse,
        "description": "The date range starts after it ends.",
    }
}


CAMPAIGN_RESPONSES: dict[int | str, dict[str, Any]] = {
    NOT_FOUND: {"model": NotificationProblemResponse, "description": "Campaign not found."}
}


@router.get("/dashboard", response_model=DashboardResponse, responses=RANGE_RESPONSES)
def get_dashboard(viewer: Viewer, db: Db, dates: Dates) -> Any:
    """The dashboard figures: a rep's own, or team totals for an admin."""
    return dashboard.get_dashboard(db, viewer, date_from=dates.first, date_to=dates.last)


@router.get(
    "/dashboard/activity",
    response_model=DashboardActivityResponse,
    responses=RANGE_RESPONSES,
)
def get_dashboard_activity(
    viewer: Viewer, db: Db, dates: Dates, period: ActivityPeriod = ActivityPeriod.DAY
) -> Any:
    """Sent, failed and replies per day, week, month or year."""
    return dashboard.get_activity(db, viewer, period, dates)


@router.get(
    "/dashboard/replies",
    response_model=DashboardReplyListResponse,
    responses=RANGE_RESPONSES,
)
def list_dashboard_replies(
    viewer: Viewer,
    db: Db,
    dates: Dates,
    category: ReplyCategory,
    search: Annotated[str | None, Query(max_length=MAX_SEARCH_LENGTH)] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_LIST_LIMIT)] = CAMPAIGN_PAGE_SIZE,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Any:
    """The replies behind one category bar: a rep's own campaigns, all for an admin."""
    return dashboard_replies.list_replies(
        db, viewer, category, search=search, limit=limit, offset=offset, dates=dates
    )


@router.get(
    "/dashboard/funnel",
    response_model=DashboardFunnelResponse,
    responses=CAMPAIGN_RESPONSES | RANGE_RESPONSES,
)
def get_dashboard_funnel(
    viewer: Viewer, db: Db, dates: Dates, campaign_id: uuid.UUID | None = None
) -> Any:
    """Leads at each stage, for all campaigns or one."""
    try:
        return dashboard_funnel.get_funnel(db, viewer, campaign_id, dates)
    except CampaignNotFoundError:
        return _problem(NOT_FOUND, "Campaign not found")


@router.get(
    "/dashboard/campaigns",
    response_model=DashboardCampaignListResponse,
    responses=RANGE_RESPONSES,
)
def list_dashboard_campaigns(
    viewer: Viewer,
    db: Db,
    dates: Dates,
    limit: Annotated[int, Query(ge=1, le=MAX_LIST_LIMIT)] = CAMPAIGN_PAGE_SIZE,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Any:
    """Campaigns with their leads counted as sent, not sent and failed."""
    return dashboard_leads.list_campaigns(db, viewer, limit=limit, offset=offset, dates=dates)


@router.get(
    "/dashboard/campaigns/{campaign_id}",
    response_model=DashboardCampaignItem,
    responses=CAMPAIGN_RESPONSES,
)
def get_dashboard_campaign(campaign_id: uuid.UUID, viewer: Viewer, db: Db) -> Any:
    """One campaign's lead counts."""
    try:
        return dashboard_leads.get_campaign(db, viewer, campaign_id)
    except CampaignNotFoundError:
        return _problem(NOT_FOUND, "Campaign not found")


@router.get(
    "/dashboard/campaigns/{campaign_id}/leads",
    response_model=DashboardLeadListResponse,
    responses=CAMPAIGN_RESPONSES,
)
def list_dashboard_leads(
    campaign_id: uuid.UUID,
    viewer: Viewer,
    db: Db,
    search: Annotated[str | None, Query(max_length=MAX_SEARCH_LENGTH)] = None,
    status: DashboardLeadStatus | None = None,
    opened: bool = False,
    limit: Annotated[int, Query(ge=1, le=MAX_LIST_LIMIT)] = CAMPAIGN_PAGE_SIZE,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Any:
    """One page of a campaign's leads with their email status; `opened` keeps leads who opened."""
    try:
        page = dashboard_leads.list_leads(
            db,
            viewer,
            campaign_id,
            search=search,
            status=status,
            opened_only=opened,
            limit=limit,
            offset=offset,
        )
        # The email progress of the leads on this page (T-738), from the same campaign.
        return dashboard_progress.attach_progress(db, viewer, campaign_id, page)
    except CampaignNotFoundError:
        return _problem(NOT_FOUND, "Campaign not found")


@router.get(
    "/dashboard/campaigns/{campaign_id}/progress",
    response_model=DashboardProgressResponse,
    responses=CAMPAIGN_RESPONSES,
)
def get_dashboard_progress(campaign_id: uuid.UUID, viewer: Viewer, db: Db) -> Any:
    """How many leads of the campaign are at each email step, counted in the database."""
    try:
        return dashboard_progress.get_progress(db, viewer, campaign_id)
    except CampaignNotFoundError:
        return _problem(NOT_FOUND, "Campaign not found")


@router.get(
    "/dashboard/campaigns/{campaign_id}/leads/{person_id}",
    response_model=DashboardLeadDetail,
    responses=CAMPAIGN_RESPONSES,
)
def get_dashboard_lead(
    campaign_id: uuid.UUID, person_id: uuid.UUID, viewer: Viewer, db: Db
) -> Any:
    """One lead's initial email and follow-ups."""
    try:
        return dashboard_leads.get_lead(db, viewer, campaign_id, person_id)
    except CampaignNotFoundError:
        return _problem(NOT_FOUND, "Campaign not found")


@router.get("", response_model=NotificationListResponse)
def list_notifications(
    viewer: Viewer,
    db: Db,
    limit: Annotated[int, Query(ge=1, le=MAX_LIST_LIMIT)] = services.DEFAULT_LIST_LIMIT,
    notification_type: Annotated[NotificationType | None, Query(alias="type")] = None,
) -> Any:
    """The caller's newest alerts and the number still unread."""
    items, unread_count = services.list_notifications(
        db, viewer, limit=limit, notification_type=notification_type
    )
    return NotificationListResponse(
        items=[NotificationItem.model_validate(item) for item in items],
        unread_count=unread_count,
    )


@router.post(
    "/read-all",
    response_model=MarkAllReadResponse,
)
def mark_all_read(viewer: Viewer, db: Db) -> Any:
    """Mark every unread alert of the caller read."""
    updated = services.mark_all_read(db, viewer)
    return MarkAllReadResponse(updated=updated)


@router.post(
    "/{notification_id}/read",
    response_model=NotificationItem,
    responses={
        NOT_FOUND: {
            "model": NotificationProblemResponse,
            "description": "No such alert, or it belongs to another user.",
        }
    },
)
def mark_notification_read(
    notification_id: Annotated[uuid.UUID, Path()], viewer: Viewer, db: Db
) -> Any:
    """Mark one alert of the caller read (idempotent)."""
    try:
        notification = services.mark_read(db, viewer, notification_id)
    except services.NotificationNotFoundError:
        return JSONResponse(
            status_code=NOT_FOUND,
            content={"detail": "Notification not found", "code": "notification_not_found"},
        )
    return NotificationItem.model_validate(notification)
