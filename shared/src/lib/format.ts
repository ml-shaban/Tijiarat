import type { ListingCondition, ListingPlace } from "../types/marketplace";

export function formatPrice(price: number, currency = "PKR"): string {
  const amount = price.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return currency === "PKR" ? `Rs ${amount}` : `${currency} ${amount}`;
}

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3600], ["minute", 60]];

export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  const step = STEPS.find(([, size]) => seconds >= size);
  if (!step) return "just now";
  return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(-Math.floor(seconds / step[1]), step[0]);
}

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

export const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Karachi" });

export const placeLabel = (place: ListingPlace) => [place.area?.name, place.city?.name].filter(Boolean).join(", ") || place.province?.name || "Pakistan";

export const conditionLabel: Record<ListingCondition, string> = { NEW: "New", USED: "Used", REFURBISHED: "Refurbished" };
