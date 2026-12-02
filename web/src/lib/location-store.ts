"use client";

import type { LocationType } from "@tijiarat/shared/marketplace";
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface SelectedLocation {
  id: string;
  type: Exclude<LocationType, "COUNTRY">;
  label: string;
}

export const useLocationStore = create<{ location: SelectedLocation | null; select: (location: SelectedLocation | null) => void }>()(
  persist((set) => ({ location: null, select: (location) => set({ location }) }), { name: "tj-location" }),
);

const subscribe = () => () => undefined;

/** The saved location, or null while rendering on the server and during hydration. */
export function useSelectedLocation(): SelectedLocation | null {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const location = useLocationStore((s) => s.location);
  return hydrated ? location : null;
}

/** The URL/API parameter for a location: exactly one of province, city or area. */
export const locationFilter = (location: SelectedLocation | null) => ({
  province: location?.type === "PROVINCE" ? location.id : undefined,
  city: location?.type === "CITY" ? location.id : undefined,
  area: location?.type === "AREA" ? location.id : undefined,
});
