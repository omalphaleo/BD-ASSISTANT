"""Tests that a column left out of an import never changes a lead that already exists (T-734).

Needed because the "Choose columns" step lets the uploader leave columns out: an unticked column
is saved as unmapped, so its field is absent from the row W1 hands to W2. These tests drive the
real ingest_row with such rows and check that the stored company keeps its industry, size and
technologies, that blank cells never erase them, and that a later file which does include them
fills the gaps. All data is synthetic.
"""

from datetime import UTC, datetime

from factories.imports import make_import_file, make_import_report, make_raw_row
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.leads.contracts import ImportContext, IngestSource, SourceRow
from app.leads.ingest import ingest_row
from app.leads.models import Company, Person, PersonEmail

NOW = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
EMAIL = "ada@choose-columns.example"


def _ingest(db: Session, values: dict[str, object]):  # noqa: ANN202
    """Ingest one synthetic row whose values hold only the ticked (mapped) fields."""
    import_file = make_import_file(db)
    make_import_report(db, import_file=import_file)
    raw_row = make_raw_row(db, import_file=import_file)
    row = SourceRow(
        row_number=raw_row.row_number,
        values={"first_name": "Ada", "email": EMAIL, **values},  # type: ignore[arg-type]
        raw_email=EMAIL,
        import_file_id=import_file.id,
        source_profile_id=None,
        default_country="India",
    )
    ctx = ImportContext(
        import_file_id=import_file.id,
        uploaded_by=None,
        now=NOW,
        cooling_off_days=90,
        source=IngestSource.IMPORT,
    )
    return ingest_row(db, row, ctx)


def _company(db: Session) -> Company:
    """The company of the lead with the test address."""
    email = db.execute(
        select(PersonEmail).where(PersonEmail.normalized_address == EMAIL)
    ).scalar_one()
    person = db.get(Person, email.person_id)
    assert person is not None and person.company_id is not None
    company = db.get(Company, person.company_id)
    assert company is not None
    return company


def test_an_unticked_column_leaves_the_stored_values_alone(db_session: Session) -> None:
    """A second file without industry, size and technology columns changes none of them."""
    _ingest(
        db_session,
        {"industry": "Software", "employee_count": 1200, "technologies": "salesforce, aws"},
    )

    _ingest(db_session, {"title": "CTO"})  # the three company columns were unticked

    company = _company(db_session)
    assert company.industry == "Software"
    assert company.employee_count == 1200
    assert company.technologies == ["salesforce", "aws"]


def test_blank_cells_of_a_ticked_column_never_erase_a_stored_value(db_session: Session) -> None:
    """A ticked column with an empty cell keeps what is stored (latest wins, blank never erases)."""
    _ingest(db_session, {"industry": "Software", "employee_count": 1200, "technologies": "aws"})

    _ingest(db_session, {"industry": None, "employee_count": None, "technologies": None})

    company = _company(db_session)
    assert (company.industry, company.employee_count, company.technologies) == (
        "Software",
        1200,
        ["aws"],
    )


def test_importing_again_with_the_columns_ticked_fills_what_was_missing(
    db_session: Session,
) -> None:
    """A lead first imported without the three columns gets them from a later file that has them."""
    _ingest(db_session, {})  # first file: nothing ticked beyond name and email
    before = _company(db_session)
    assert before.industry == "Unknown" and before.employee_count is None
    assert before.technologies == []

    _ingest(
        db_session,
        {"industry": "Software", "employee_count": 300, "technologies": "slack, salesforce"},
    )

    after = _company(db_session)
    assert after.industry == "Software"
    assert after.employee_count == 300
    assert after.technologies == ["slack", "salesforce"]
    assert after.uses_salesforce is True
