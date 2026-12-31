/**
 * Root layout of the AlphaReach frontend.
 *
 * Next.js requires one root layout that wraps every page; it sets the document
 * language and title and loads the global stylesheet (B3). The signed-in shell and the session
 * check live in `(app)/layout.tsx`, so the login page stays outside them.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

// T-638: Inter, bundled with the app (served from our own files; no request to Google or any other site).
import "@fontsource-variable/inter";
import "./globals.css";
import "./mobile.css"; // phone-only rules, after the shared styles

import { PRODUCT_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: "Internal outbound business development tool",
};

/** Wraps every route in the base HTML document. The app has one (light) theme only (T-588). */
export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
