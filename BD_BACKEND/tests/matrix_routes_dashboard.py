"""Expected permission of the dashboard drill-down routes (T-691).

Needed so tests/test_permission_matrix.py knows the seven routes under /notifications/dashboard;
it merges this set with the others and fails if two files claim the same route. Which campaigns
a rep may see is object-level (tests/test_dashboard_lead_status.py).
"""

DASHBOARD_EXPECTED_ROUTES: dict[tuple[str, str], str] = {
    ("GET", "/notifications/dashboard/activity"): "view_dashboard",
    ("GET", "/notifications/dashboard/funnel"): "view_dashboard",
    ("GET", "/notifications/dashboard/replies"): "view_dashboard",
    ("GET", "/notifications/dashboard/campaigns"): "view_dashboard",
    ("GET", "/notifications/dashboard/campaigns/{campaign_id}"): "view_dashboard",
    ("GET", "/notifications/dashboard/campaigns/{campaign_id}/leads"): "view_dashboard",
    ("GET", "/notifications/dashboard/campaigns/{campaign_id}/leads/{person_id}"): "view_dashboard",
    ("GET", "/notifications/dashboard/campaigns/{campaign_id}/progress"): "view_dashboard",  # T-738
}
