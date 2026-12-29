"use client";

/**
 * The user menu in the top strip: who is signed in (avatar with initials, name), My profile and Sign out.
 *
 * Needed so the header stays short (Phase 4): the email and role sit on one button that opens a
 * small menu instead of a separate Sign out button. It shows what `/auth/me` returned and decides
 * nothing; signing out still goes through `LogoutButton`.
 */
import { usePathname } from "next/navigation";

import type { UserResponse } from "@/lib/api-client";
import { useOptionalCurrentUser } from "@/lib/auth-context";
import { activeNavPath } from "@/lib/nav-active";
import { buildNavModel } from "@/lib/nav-menu";
import { displayName, initialsFromEmail, initialsOf as initialsOfUser } from "@/lib/profile/display";

import LogoutButton from "./LogoutButton";
import NavDropdown from "./NavDropdown";

/** Up to two capital letters from the part of the email before the "@" ("ada.lovelace" gives "AL"). */
export const initialsOf = initialsFromEmail;

/** Renders the account button (avatar, name, chevron) and its menu. */
export default function UserMenu({
  user: serverUser,
  variant = "topbar",
}: Readonly<{ user: UserResponse; variant?: "topbar" | "sidebar" }>) {
  // T-720: the live user follows a My Profile save (name and initials) without a page reload;
  // the prop is what the server layout loaded and is used when there is no provider.
  const liveUser = useOptionalCurrentUser();
  const user = liveUser ?? serverUser;
  const savedName = liveUser?.name;
  const pathname = usePathname() ?? "";
  const model = buildNavModel(user.role);
  const activePath = activeNavPath(model.allItems, pathname);

  return (
    <NavDropdown
      label="Account"
      buttonContent={
        <>
          <span className="user-avatar" aria-hidden="true">
            {initialsOfUser(savedName, user.email)}
          </span>
          {variant === "sidebar" ? (
            // T-596: name (the part of the email before "@") beside the avatar, the full email
            // below them; both are direct children so the sidebar CSS can lay them out in a grid.
            <>
              <span className="sidebar-account-name">{displayName(savedName, user.email)}</span>
              <span className="sidebar-account-email">{user.email}</span>
            </>
          ) : (
            <>
              <span className="user-name">{user.email}</span>{" "}
              <span className="user-role">({user.role})</span>
            </>
          )}
        </>
      }
      items={model.userMenu}
      activePath={activePath}
      active={model.userMenu.some((item) => item.path === activePath)}
      footer={<LogoutButton inMenu />}
      align="end"
      flyout={variant === "sidebar"}
    />
  );
}
