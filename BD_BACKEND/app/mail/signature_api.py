"""Route for the "Your signature preview" card of Settings > Email structures (T-742).

Needed so a person sees the real signature their emails will carry: the same shared function the
send and the recipient preview use (`mail.senders.signature_data_for_owner`), fed with the signed-in
user's own My Profile values and the saved company details. Read-only, open to every role (the
same permission as viewing the writing settings). It lives in `mail` because content must not
import mail. The HTML must be shown only in a sandboxed iframe, never injected raw.
"""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.models import User
from app.core.permissions import Permission, require_permission
from app.db import get_session
from app.mail.schemas import SignaturePreviewResponse
from app.mail.senders import signature_data_for_owner
from app.mail.signature import build_signature

router = APIRouter(prefix="/signature", tags=["signature"])

Db = Annotated[Session, Depends(get_session)]
Viewer = Annotated[User, Depends(require_permission(Permission.VIEW_CONTENT_CONFIG))]


@router.get("/preview", response_model=SignaturePreviewResponse)
def preview_signature(viewer: Viewer, db: Db) -> SignaturePreviewResponse:
    """The caller's own signature, built from what is saved now."""
    built = build_signature(signature_data_for_owner(db, viewer))
    return SignaturePreviewResponse(
        html_body=built.html, text_body=built.text, own_job_title=viewer.job_title
    )
