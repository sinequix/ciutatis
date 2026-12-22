import { useEffect, useRef } from "react";
import type { Locale } from "../../lib/routes";

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      language: string;
      theme: "light";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => boolean;
    },
  ): string | undefined;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

/** The script is only asked for when a form needs it. A failed load can be tried again. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      loading = null;
      script.remove();
      reject(new Error("Turnstile did not load"));
    };
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}

/** A token works once: give this a new `key` after an attempt that failed. */
export function Turnstile({
  siteKey,
  action,
  locale,
  onToken,
  onUnavailable,
}: {
  siteKey: string;
  action: string;
  locale: Locale;
  onToken: (token: string | null) => void;
  onUnavailable: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onToken, onUnavailable });
  useEffect(() => {
    handlers.current = { onToken, onUnavailable };
  });

  useEffect(() => {
    let active = true;
    let remove = () => {};
    loadTurnstile().then(
      (api) => {
        if (!active || !container.current) return;
        const widgetId = api.render(container.current, {
          sitekey: siteKey,
          action,
          language: locale,
          theme: "light",
          callback: (token) => handlers.current.onToken(token),
          "expired-callback": () => handlers.current.onToken(null),
          "error-callback": () => {
            handlers.current.onToken(null);
            handlers.current.onUnavailable();
            return true;
          },
        });
        if (widgetId) remove = () => api.remove(widgetId);
      },
      () => {
        if (active) handlers.current.onUnavailable();
      },
    );
    return () => {
      active = false;
      remove();
    };
  }, [siteKey, action, locale]);

  return <div ref={container} />;
}
