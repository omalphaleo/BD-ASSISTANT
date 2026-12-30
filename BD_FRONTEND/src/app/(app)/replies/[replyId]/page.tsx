/**
 * The reply detail route (task M6-B6).
 *
 * Needed so one reply has its own address, /replies/{replyId}, that bell alerts and dashboard
 * tiles can link to and that survives a reload. The page only reads the id and renders the client
 * component; the server decides who may see the reply.
 */
import ReplyDetail from "@/components/replies/ReplyDetail";

/** Renders the reply for the id in the address (route params are a promise in Next.js 16). */
export default async function ReplyRoute({
  params,
  searchParams,
}: {
  params: Promise<{ replyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { replyId } = await params;
  const { from } = await searchParams;
  // T-751: a reply opened from the Dashboard returns there; any other address is ignored.
  const backHref = typeof from === "string" && /^\/dashboard(\?[^#]*)?$/.test(from) ? from : undefined;
  return <ReplyDetail replyId={replyId} backHref={backHref} />;
}
