/**
 * The My Profile screen's door to the generated API client (task T-720).
 *
 * Needed because every call must go through the runtime setup of `lib/api-client.ts` (base URL,
 * session cookie, CSRF header, redirect on 401). This module re-exports only the generated
 * functions and types the profile screen uses, so a backend schema change that breaks it fails
 * `npm run typecheck` here first. Holds no logic. The generated client must be regenerated from
 * the backend's openapi.json after the T-720 backend change before this compiles.
 */
import "@/lib/api-client";

export {
  changePasswordAuthChangePasswordPost,
  myProfileUsersMeGet,
  updateMyPreferencesUsersMePreferencesPatch,
  updateMyProfileUsersMePatch,
} from "@/lib/api/sdk.gen";
export type { ProfileResponse, UpdatePreferencesRequest, UpdateProfileRequest } from "@/lib/api/types.gen";
