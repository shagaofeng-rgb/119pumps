"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import { choiceCookie, cleanPagePath, visitCookie, visitorCookie, type EventType } from "@/lib/admin/analytics-fields";

type EventDraft = { type: EventType; target?: string; placement?: string; duration?: number; visible?: number };
const sessionKey = "pumps-visit-v1";
const visitorKey = "pumps-visitor-v1";
const navigationKey = "pumps-navigation-v1";
const formEvents = new Set(["form_view", "form_start", "form_submit_attempt", "form_submit_error"]);
const webVitals = new Set(["LCP", "INP", "CLS", "TTFB"]);

function readCookie(name: string) {
  return document.cookie.split("; ").find((part) => part.startsWith(name + "="))?.slice(name.length + 1);
}

function setCookie(name: string, value: string, seconds: number) {
  document.cookie = `${name}=${value}; Path=/; Max-Age=${seconds}; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}

function optedOut() {
  return navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

function landing() {
  const params = new URL(location.href).searchParams;
  let referrer = "";
  try {
    const link = new URL(document.referrer);
    if (link.origin !== location.origin) referrer = link.hostname;
  } catch {}
  return { source: params.get("utm_source"), medium: params.get("utm_medium"), campaign: params.get("utm_campaign"), referrer };
}

function readStored<T>(key: string): T | undefined {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null") ?? undefined; } catch { return; }
}

function stopStorage() {
  localStorage.removeItem(visitorKey);
  sessionStorage.removeItem(sessionKey);
  sessionStorage.removeItem(navigationKey);
  setCookie(visitorCookie, "", 0);
  setCookie(visitCookie, "", 0);
}

export function VisitorAnalytics() {
  const pathname = usePathname();
  const path = cleanPagePath(pathname);
  const [choice, setChoice] = useState<string>();
  const [open, setOpen] = useState(false);
  const [globalOptOut, setGlobalOptOut] = useState(false);
  const measure = useRef<{ path: string; send: (events: EventDraft[], beacon?: boolean) => void } | null>(null);
  const reportMetric = useCallback<Parameters<typeof useReportWebVitals>[0]>((metric) => {
    const receiver = measure.current;
    const navigation = performance.getEntriesByType("navigation")[0];
    if (!receiver || !navigation || !webVitals.has(metric.name)) return;
    const original = cleanPagePath(new URL(navigation.name).pathname);
    if (original !== receiver.path) return;
    receiver.send([{ type: "web_vital", placement: metric.name.toLowerCase(),
      duration: metric.name === "CLS" ? metric.value * 1000 : metric.value }], true);
  }, []);
  useReportWebVitals(reportMetric);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const blocked = optedOut();
      setGlobalOptOut(blocked);
      setChoice(readCookie(choiceCookie) ?? "");
      if (blocked) stopStorage();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  function choose(allow: boolean) {
    const value = allow ? "allow-v1" : "deny-v1";
    setCookie(choiceCookie, value, 180 * 86400);
    if (!allow) stopStorage();
    setChoice(value);
    setOpen(false);
  }

  useEffect(() => {
    if (!path || choice !== "allow-v1" || optedOut()) return;
    const view = crypto.randomUUID();
    const visitor = localStorage.getItem(visitorKey) || crypto.randomUUID();
    localStorage.setItem(visitorKey, visitor);
    const acquisition = landing();
    let lastActivity = performance.now();
    let lastTick = performance.now();
    let visible = document.visibilityState === "visible";
    let stopped = false;

    function transmit(events: EventDraft[], beacon = false) {
      if (readCookie(choiceCookie) !== "allow-v1" || optedOut()) return;
      const now = Date.now();
      const prior = readStored<{ id: string; last: number }>(sessionKey);
      const continued = Boolean(prior && now - prior.last < 30 * 60 * 1000);
      const session = continued && prior ? prior.id : crypto.randomUUID();
      const batch = !continued && !events.some((event) => event.type === "page_view") ? [{ type: "page_view" as const }, ...events] : events;
      sessionStorage.setItem(sessionKey, JSON.stringify({ id: session, last: now }));
      setCookie(visitCookie, session, 1800);
      setCookie(visitorCookie, visitor, 1800);
      const body = JSON.stringify({ visitor, session, ...acquisition,
        events: batch.map((event) => ({ ...event, id: crypto.randomUUID(), path, view, time: now })) });
      const endpoint = "/api/v1/collect/events";
      if (beacon && navigator.sendBeacon?.(endpoint, new Blob([body], { type: "application/json" }))) return;
      void fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
    }

    measure.current = { path, send: transmit };
    const initial: EventDraft[] = [{ type: "page_view" }];
    if (document.querySelector("[data-interior=product]")) initial.push({ type: "product_view" });
    if (document.querySelector("[data-interior=product-list]")) initial.push({ type: "category_view" });
    if (path === "/search") initial.push({ type: "search_site" });
    if (document.querySelector(".rfq-fields")) initial.push({ type: "form_view" });
    const movement = readStored<{ time: number; from: string; to: string }>(navigationKey);
    if (movement) {
      sessionStorage.removeItem(navigationKey);
      if (movement.to === path && Date.now() - movement.time <= 120000) {
        initial.push({ type: "navigation_complete", target: movement.from, duration: Date.now() - movement.time });
      }
    }
    transmit(initial);

    function timeSlice(): EventDraft[] {
      const now = performance.now();
      const elapsed = Math.min(15000, now - lastTick);
      lastTick = now;
      return visible && elapsed >= 250 ? [{ type: "page_engagement", visible: elapsed, duration: now - lastActivity < 45000 ? elapsed : 0 }] : [];
    }
    function pulse() {
      // Inactive tabs do not stay online indefinitely.
      if (performance.now() - lastActivity > 120000) { lastTick = performance.now(); return; }
      const events = timeSlice();
      if (events.length) transmit(events);
    }
    function visibility() {
      const events = timeSlice();
      visible = document.visibilityState === "visible";
      if (visible) lastActivity = performance.now();
      if (events.length) transmit(events, !visible);
    }
    function leave() {
      if (stopped) return;
      stopped = true;
      transmit([...timeSlice(), { type: "page_exit" }], true);
    }
    function active() { lastActivity = performance.now(); }
    function click(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || anchor.target === "_blank") return;
      const to = new URL(anchor.href);
      const where = anchor.closest("header") ? "header" : anchor.closest("footer") ? "footer" : "main";
      const item: EventDraft[] = [];
      if (to.protocol === "mailto:") item.push({ type: "email_click", placement: where });
      else if (to.protocol === "tel:") item.push({ type: "phone_click", placement: where });
      else if (["wa.me", "api.whatsapp.com", "web.whatsapp.com"].includes(to.hostname)) item.push({ type: "whatsapp_click", placement: where });
      else if (to.hostname === "maps.app.goo.gl" || (to.hostname === "www.google.com" && to.pathname.startsWith("/maps"))) item.push({ type: "address_click", placement: where });
      else if (anchor.hasAttribute("download") || /\.pdf$/i.test(to.pathname)) item.push({ type: "download_click", placement: where });
      if (to.origin === location.origin) {
        const target = cleanPagePath(to.pathname);
        if (target === "/contact.html" && anchor.classList.contains("btn")) item.push({ type: to.searchParams.has("product") ? "quote_request" : "cta_click", placement: where });
        if (target && target !== path) {
          item.push({ type: "navigation_click", target });
          sessionStorage.setItem(navigationKey, JSON.stringify({ time: Date.now(), from: path, to: target }));
        }
      }
      if (item.length) transmit(item, true);
    }
    function form(event: Event) {
      const type = (event as CustomEvent<string>).detail;
      if (typeof type === "string" && formEvents.has(type)) transmit([{ type: type as EventType }]);
    }
    const timer = window.setInterval(pulse, 12000);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("click", click, { capture: true });
    document.addEventListener("pointerdown", active, { passive: true });
    document.addEventListener("keydown", active, { passive: true });
    document.addEventListener("pumps-inquiry", form);
    window.addEventListener("pagehide", leave);
    return () => {
      measure.current = null;
      leave();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("click", click, { capture: true });
      document.removeEventListener("pointerdown", active);
      document.removeEventListener("keydown", active);
      document.removeEventListener("pumps-inquiry", form);
      window.removeEventListener("pagehide", leave);
    };
  }, [choice, path]);

  if (!path || choice === undefined || globalOptOut) return null;
  return <aside className="visitor-privacy" aria-label="Analytics preferences">
    {choice === "" || open ? <div>
      <p><strong>Analytics preferences</strong></p><p>Allow this website to measure visits and enquiry interactions?</p>
      <span><button type="button" onClick={() => choose(false)}>Decline</button><button type="button" onClick={() => choose(true)}>Allow analytics</button></span>
    </div> : <button type="button" onClick={() => setOpen(true)}>Analytics preferences</button>}
  </aside>;
}
