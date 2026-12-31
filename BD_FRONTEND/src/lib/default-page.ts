/**
 * The page the app opens first: after login, after the forced password change, and from "/".
 *
 * Needed so every redirect that means "enter the app" reads one value instead of repeating a path
 * (it used to be Leads in four places). It is the Dashboard, which both roles may open
 * (`view_dashboard` is granted to all roles). Changing it here changes all of them.
 */
export const DEFAULT_PAGE = "/dashboard";
