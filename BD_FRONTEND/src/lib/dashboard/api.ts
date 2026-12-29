/**
 * The dashboard and notification bell's door to the generated API client (tasks M5-A10, T-691).
 *
 * Needed because every call must go through the runtime setup of `lib/api-client.ts` (base URL,
 * session cookie, CSRF header, redirect on 401). Importing it here applies that setup, and this
 * module re-exports only the generated functions and types these screens use, so a backend schema
 * change that breaks one fails `npm run typecheck` here first. Holds no logic.
 */
import "@/lib/api-client";

export {
  getDashboardCampaignNotificationsDashboardCampaignsCampaignIdGet,
  getDashboardLeadNotificationsDashboardCampaignsCampaignIdLeadsPersonIdGet,
  getDashboardActivityNotificationsDashboardActivityGet,
  getDashboardFunnelNotificationsDashboardFunnelGet,
  getDashboardNotificationsDashboardGet,
  getDashboardProgressNotificationsDashboardCampaignsCampaignIdProgressGet,
  listDashboardCampaignsNotificationsDashboardCampaignsGet,
  listDashboardRepliesNotificationsDashboardRepliesGet,
  listDashboardLeadsNotificationsDashboardCampaignsCampaignIdLeadsGet,
  listNotificationsNotificationsGet,
  markAllReadNotificationsReadAllPost,
  markNotificationReadNotificationsNotificationIdReadPost,
} from "@/lib/api/sdk.gen";
export type {
  CampaignGroup,
  CampaignGroupCount,
  DashboardCampaignItem,
  DashboardCampaignListResponse,
  DashboardCompanySizes,
  ActivityPeriod,
  DashboardActivityPoint,
  DashboardFunnelResponse,
  DashboardIndustryCount,
  DashboardLeadDetail,
  DashboardLeadItem,
  DashboardLeadListResponse,
  DashboardEmailState,
  DashboardLeadStatus,
  DashboardProgressCount,
  DashboardProgressResponse,
  DashboardProgressStep,
  DashboardReplyItem,
  DashboardResponse,
  DashboardStep,
  DashboardStepStatus,
  NotificationItem,
  NotificationListResponse,
  ReplyCategory,
  ReplyCount,
} from "@/lib/api/types.gen";
