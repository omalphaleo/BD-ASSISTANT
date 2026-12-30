"use client";

/**
 * The host of the login page's envelope-to-paper-plane animation (T-752).
 *
 * Needed so the drawing from `lib/login/loginAnimation.ts` has an empty, decorative box directly
 * below the feature list to grow from. It mounts the drawing when the page appears and removes it
 * (and every listener) when the page goes away, so coming back never stacks a second animation.
 * The login card is only measured, never changed.
 */
import { useEffect, useRef } from "react";

import { mountLoginAnimation } from "@/lib/login/loginAnimation";

import styles from "./login.module.css";

/** Renders the empty host; the drawing is added to it by the effect. */
export default function LoginAnimation() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    // The one form of the login page is the card; it sits in the other column of the same <main>.
    const main = element?.closest("main");
    const card = main?.querySelector("form");
    // The host sits right below the feature list (the element before it); the footer is optional.
    const list = element?.previousElementSibling;
    const footer = main?.querySelector("footer") ?? null;
    if (!element || !card || !(list instanceof HTMLElement)) return;
    return mountLoginAnimation(element, card, list, footer);
  }, []);

  return <div className={styles.animationHost} ref={host} aria-hidden="true" />;
}
