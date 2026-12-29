"""Tests that the sender's My Profile details reach the email signature (T-742).

Needed because the signature is built at send time by one shared function
(`mail.senders.signature_data_for_owner`) from the signed person's own job title, department and
phone (job title falling back to the company's default title), and the "Your signature preview"
card, the recipient preview and the real send must all print the same lines. They cover every
value filled and each one empty, the backup title, two senders, HTML characters, a profile change
before a scheduled email goes out (sent emails never change), a reviewer's profile never being
used, and preview equal to the sent signature. Real PostgreSQL and the MockSender; synthetic data.
"""

from factories.core import make_user
from factories.mail import make_planned_messages
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.campaigns.drafting import rep_display_name
from app.campaigns.models import Campaign, EmailDraft
from app.content.company_profile import DEFAULT_COMPANY_PROFILE, update_company_profile
from app.core.models import User, UserRole
from app.mail.models import OutboxMessage
from app.mail.senders import deliver_message, signature_data_for_owner
from app.mail.signature import build_signature, role_line_of
from app.mail.signature_api import preview_signature
from app.outreach.models import OutreachMessage

FOOTER = "Alphaleo Technologies. Reply with 'unsubscribe' to opt out."


def _signature(db: Session, owner: User) -> list[str]:
    """The plain-text lines of the owner's signature, as the shared function builds them."""
    return build_signature(signature_data_for_owner(db, owner)).text.splitlines()


def _set_default_title(db: Session, title: str) -> None:
    """Save the company's Default job title as an admin."""
    admin = make_user(db, role=UserRole.ADMIN)
    values = {
        "website": DEFAULT_COMPANY_PROFILE.website,
        "linkedin_url": DEFAULT_COMPANY_PROFILE.linkedin_url,
        "location": DEFAULT_COMPANY_PROFILE.location,
        "tagline": DEFAULT_COMPANY_PROFILE.tagline,
        "logo_url": DEFAULT_COMPANY_PROFILE.logo_url,
        "default_title": title,
    }
    update_company_profile(db, admin, values, expected_version=0)


def test_all_values_filled_in_the_agreed_order(db_session: Session) -> None:
    """Name, then "title, department", then phone, then the company lines unchanged."""
    owner = make_user(db_session)
    owner.job_title, owner.department, owner.phone = "Business Analyst", "Sales", "+91 98765 43210"

    lines = _signature(db_session, owner)

    assert lines[:4] == [rep_display_name(owner), "Business Analyst, Sales", "+91 98765 43210", "Alphaleo"]
    assert lines[4].startswith("Website: ")  # the company lines follow


def test_each_empty_value_leaves_its_line_out_without_a_comma_or_a_blank_line(
    db_session: Session,
) -> None:
    """Only a title, only a department, no phone, nothing at all: never "Not added", never blank."""
    owner = make_user(db_session)

    owner.job_title, owner.department, owner.phone = "Business Analyst", None, None
    assert _signature(db_session, owner)[1] == "Business Analyst"
    owner.job_title, owner.department = None, "Sales"
    assert _signature(db_session, owner)[1] == "Sales"
    owner.department = None
    lines = _signature(db_session, owner)
    assert lines[:2] == [rep_display_name(owner), "Alphaleo"]  # no title, no phone
    assert "" not in lines and not any("Not added" in line for line in lines)
    assert role_line_of("  ", None) == "" and role_line_of(None, " Sales ") == "Sales"


def test_the_default_job_title_is_only_a_backup(db_session: Session) -> None:
    """Own title wins; with none the default is used; with neither the line is left out."""
    _set_default_title(db_session, "Business Development Manager")
    owner = make_user(db_session)
    assert _signature(db_session, owner)[1] == "Business Development Manager"

    owner.job_title = "Business Analyst"
    assert _signature(db_session, owner)[1] == "Business Analyst"


def test_two_senders_get_their_own_details(db_session: Session) -> None:
    """Each signature carries only its own person's title, department and phone."""
    first, second = make_user(db_session, email="ada@example.com"), make_user(db_session, email="sam@example.com")
    first.job_title, first.phone = "Analyst", "111 1111"
    second.job_title, second.department, second.phone = "Director", "Ops", "222 2222"

    one, two = _signature(db_session, first), _signature(db_session, second)

    assert "Analyst" in one and "111 1111" in one and "Director" not in " ".join(one)
    assert "Director, Ops" in two and "222 2222" in two and "Analyst" not in " ".join(two)


def test_html_characters_in_a_profile_value_are_escaped(db_session: Session) -> None:
    """The HTML email escapes the profile values; the plain text keeps them as typed."""
    owner = make_user(db_session)
    owner.job_title, owner.department = 'Head <b>of</b> "R&D"', "<script>x</script>"

    built = build_signature(signature_data_for_owner(db_session, owner))

    assert "<b>of</b>" not in built.html and "<script>" not in built.html
    assert "Head &lt;b&gt;of&lt;/b&gt; &quot;R&amp;D&quot;" in built.html
    assert 'Head <b>of</b> "R&D"' in built.text


def _sign_first_draft(db: Session, message: OutreachMessage) -> Campaign:
    """Give the message's draft a body that ends "signature, footer"; return its campaign."""
    draft = db.get(EmailDraft, message.draft_id)
    campaign = db.get(Campaign, message.campaign_id)
    assert draft is not None and campaign is not None
    owner = db.get(User, campaign.owner_id)
    assert owner is not None
    draft.body = f"Hi Ada,\n\nA short opening.\n\n{rep_display_name(owner)}\nAlphaleo\n\n{FOOTER}"
    db.flush()
    return campaign


def test_a_profile_change_before_a_scheduled_send_reaches_the_email_but_not_the_draft(
    db_session: Session,
) -> None:
    """The signature is read when the email goes out: new values apply, the draft is untouched."""
    _, _, messages = make_planned_messages(db_session)
    campaign = _sign_first_draft(db_session, messages[0])
    owner = db_session.get(User, campaign.owner_id)
    assert owner is not None
    draft = db_session.get(EmailDraft, messages[0].draft_id)
    assert draft is not None
    body_before, status_before = draft.body, draft.validation_status

    owner.job_title, owner.phone = "Principal Analyst", "+1 555 0100"
    deliver_message(db_session, messages[0])

    copy = db_session.scalars(select(OutboxMessage)).one()
    assert "Principal Analyst" in copy.body_text and "+1 555 0100" in copy.body_text
    assert draft.body == body_before and draft.validation_status == status_before  # not sent back to review
    # A sent email never changes: a later profile change does not rewrite its stored copy.
    owner.job_title = "Someone Else"
    assert "Principal Analyst" in db_session.scalars(select(OutboxMessage)).one().body_text


def test_a_reviewers_profile_is_never_used(db_session: Session) -> None:
    """The signature belongs to the campaign owner, not to an admin who approved it."""
    _, _, messages = make_planned_messages(db_session)
    _sign_first_draft(db_session, messages[0])
    admin = make_user(db_session, role=UserRole.ADMIN)
    admin.job_title, admin.phone = "Chief Approver", "999 9999"

    deliver_message(db_session, messages[0])

    copy = db_session.scalars(select(OutboxMessage)).one()
    assert "Chief Approver" not in copy.body_text and "999 9999" not in copy.body_text


def test_the_preview_card_equals_the_sent_signature(db_session: Session) -> None:
    """The "Your signature preview" text is exactly the signature block of the sent email."""
    _, _, messages = make_planned_messages(db_session)
    campaign = _sign_first_draft(db_session, messages[0])
    owner = db_session.get(User, campaign.owner_id)
    assert owner is not None
    owner.job_title, owner.department, owner.phone = "Business Analyst", "Sales", "+91 98765 43210"

    preview = preview_signature(owner, db_session)
    deliver_message(db_session, messages[0])

    copy = db_session.scalars(select(OutboxMessage)).one()
    assert preview.text_body in copy.body_text
    assert preview.html_body in copy.body_html
    assert preview.own_job_title == "Business Analyst"
