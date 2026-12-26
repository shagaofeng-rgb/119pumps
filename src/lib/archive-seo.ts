import { purchasingGuidePath, type InteriorPage } from "./interior";
import { canonicalPagePath } from "./links";
import type { SitePage } from "./site";

type ArchiveMetadata = { title?: string; description?: string; canonical?: string; noindex?: boolean };

export const archiveMetadata: Record<string, ArchiveMetadata> = {
  [purchasingGuidePath]: {
    title: "Pump Purchasing Guide and Enquiry Checklist",
    description: "Prepare your flow, pressure, installation and documentation requirements before requesting an industrial pump quote.",
  },
  "/faq/what-is-the-difference-between-a-fire-pump-and-a-booster-pump.html": { title: "Fire Pump or Booster Pump? A Short FAQ" },
  "/industry-news/what-is-the-difference-between-a-fire-pump-and-a-booster-pump.html": {
    title: "Fire Pumps vs Booster Pumps by Pressure and Application",
    description: "Compare the purpose, pressure requirements and typical applications of fire pumps and water pressure booster pumps.",
  },
  "/faq/what-should-i-do-if-the-electric-fire-pump-does-not-start-2.html": { title: "Electric Fire Pump Start Failure Checks for Power and Connections" },
  "/faq/what-should-i-do-if-the-electric-fire-pump-does-not-start.html": { title: "Initial Checks When an Electric Fire Pump Does Not Start" },
  "/fire-pump-system/fire-jockey-pump-set.html": { title: "EDJ Fire Pump System with a Jockey Pump" },
  "/fire-pump-system/fire-pump-packages.html": { title: "EDJ Fire Pump Packages" },
  "/products/diesel-engine-pump/fire-pump-packages.html": { title: "Diesel Engine Fire Pump Packages" },
  "/industry-news/31.html": { title: "Common Fire Pump Failures, Part 2" },
  "/industry-news/fire-pumps-failures.html": { title: "Common Fire Pump Failures, Part 1" },
  "/industry-news/346.html": { title: "How Fire Pumps Supply Water-Based Fire Protection Systems" },
  "/industry-news/technology-co-ltd.html": { title: "Archived Pump Technology Company Profile", noindex: true },
  "/industry-news/360.html": { title: "Fire Pump Vibration and Noise in Pressurized Water Systems" },
  "/industry-news/378.html": { title: "Installation and Alignment Causes of Fire Pump Noise" },
  "/industry-news/diesel-engine-fire-pump-maintenance.html": { title: "Diesel Engine Fire Pump Maintenance and Inspection Routine" },
  "/industry-news/diesel-fire-pump-maintenance.html": { title: "Preventive Maintenance for Diesel Fire Pumps" },
  "/industry-news/diesel-fire-pump-room.html": { title: "Diesel Fire Pump Room Cooling and Ventilation" },
  "/industry-news/fire-pump-room-cooling.html": {
    title: "Ventilation of Diesel Fire Pump Rooms",
    canonical: "/industry-news/diesel-fire-pump-room.html",
  },
  "/industry-news/vertical-turbine-fire-pump-2.html": { title: "Circulating Water Pump Operation in Drum-Type Filters" },
  "/industry-news/vertical-turbine-fire-pumps.html": { title: "Vertical Turbine Fire Pump Construction and Sprinkler System Use" },
  "/products/chemical-pump": { title: "Chemical Pump Catalog" },
  "/products/water-pump/chemical-pump.html": { title: "Chemical Pump Flow and Head Specifications" },
  "/products/diesel-engine-pump/end-suction-diesel-fire-water-pump.html": { title: "XBC-IS End-Suction Diesel Fire Water Pump" },
  "/products/diesel-fire-pump/xbc-is-diesel-engine-fire-pump-2.html": { title: "XBC-IS Diesel Engine Fire Pump Specifications" },
  "/products/mobile-pump-unit/flow-mixing-mobile-pump-truck-1.html": { title: "Flow-Mixing Mobile Pump Truck Pressure Specifications" },
  "/products/mobile-pump-unit/flow-mixing-mobile-pump-truck.html": { title: "Flow-Mixing Mobile Pump Truck Head and Flow Specifications" },
  "/industry-news/familiar-with-diesel-pump.html": {
    title: "Getting Familiar with the XBD-S Fire Pump",
    description: "An introduction to the XBD-S fire pump and the equipment characteristics to review before use.",
  },
  "/industry-news/fire-extinguishing-system-design-rules.html": {
    description: "An overview of fire pumps, pressure regulation and water storage in water-based fire extinguishing system design.",
  },
  "/industry-news/requirements-for-outdoor-fire-duct-layout.html": {
    description: "An overview of placement, access and supply considerations for outdoor fire-water piping layouts.",
  },
};

export function archivePageIsPending(page: SitePage, view?: InteriorPage) {
  const path = canonicalPagePath(page.path);
  if (path === purchasingGuidePath) return false;
  return Boolean(archiveMetadata[path]?.noindex || view?.pending || page.type === "placeholder" ||
    page.html.includes("identity-content-pending"));
}
