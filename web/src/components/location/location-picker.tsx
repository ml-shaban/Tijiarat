"use client";

import { useQuery } from "@tanstack/react-query";
import { catalogApi } from "@tijiarat/shared/api/catalog.api";
import { userMessage } from "@tijiarat/shared/api/error";
import type { Location } from "@tijiarat/shared/marketplace";
import { api } from "@tijiarat/shared/session/session-client";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Dialog, DialogContent, DialogTrigger } from "@tijiarat/shared/ui/dialog";
import { Input } from "@tijiarat/shared/ui/input";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useDeferredValue, useState } from "react";
import type { SelectedLocation } from "@/lib/location-store";

interface Props {
  value: SelectedLocation | null;
  onSelect: (location: SelectedLocation | null) => void;
  /** A listing or profile needs a city or area, so provinces and "All Pakistan" can't be chosen. */
  requireCity?: boolean;
  children: React.ReactNode;
}

export function LocationPicker({ children, ...props }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent title="Choose a location" className="h-[34rem] max-h-[90dvh]">
        <Browser {...props} onSelect={(location) => { props.onSelect(location); setOpen(false); }} />
      </DialogContent>
    </Dialog>
  );
}

function Browser({ value, onSelect, requireCity }: Omit<Props, "children">) {
  const [trail, setTrail] = useState<Location[]>([]);
  const [term, setTerm] = useState("");
  const search = useDeferredValue(term.trim());
  const parent = trail.at(-1);
  const client = catalogApi(api);

  const list = useQuery({ queryKey: ["locations", parent?.id ?? "root"], queryFn: ({ signal }) => client.locations(parent?.id, { signal }), staleTime: 3_600_000 });
  const matches = useQuery({ queryKey: ["location-search", search], queryFn: ({ signal }) => client.searchLocations(search, { signal }), enabled: search.length >= 2 });
  const searching = search.length >= 2;
  const active = searching ? matches : list;

  const choose = (location: Location, label = location.name) => onSelect({ id: location.id, type: location.type as SelectedLocation["type"], label });
  const row = "flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="grid content-start gap-3">
      <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search city or area" aria-label="Search city or area" />
      {!searching && (
        <div className="flex items-center gap-2 text-sm">
          {parent ? (
            <button type="button" className="flex items-center gap-1 font-semibold text-primary" onClick={() => setTrail(trail.slice(0, -1))}>
              <ChevronLeft className="size-4" aria-hidden /> Back
            </button>
          ) : <span className="text-muted-foreground">Pakistan</span>}
          {parent && <span className="text-muted-foreground">{trail.map((t) => t.name).join(" / ")}</span>}
        </div>
      )}
      {active.isError && <Alert>{userMessage(active.error)}</Alert>}
      <ul className="grid">
        {!searching && !requireCity && (
          <li>
            <button type="button" className={row + " font-semibold"} onClick={() => (parent ? choose(parent) : onSelect(null))}>
              {parent ? `All of ${parent.name}` : "All Pakistan"}
              {(parent ? value?.id === parent.id : !value) && <Check className="size-4 text-primary" aria-hidden />}
            </button>
          </li>
        )}
        {!searching && requireCity && parent?.type === "CITY" && (
          <li><button type="button" className={row + " font-semibold"} onClick={() => choose(parent)}>{`All of ${parent.name}`}</button></li>
        )}
        {active.isLoading && [0, 1, 2, 3].map((i) => <li key={i}><Skeleton className="my-1 h-9" /></li>)}
        {searching
          ? matches.data?.map((m) => <li key={m.id}><button type="button" className={row} onClick={() => choose(m, m.label)}>{m.label}</button></li>)
          : list.data?.map((location) => (
              <li key={location.id}>
                <button type="button" className={row} onClick={() => (location.type === "AREA" ? choose(location, `${location.name}, ${parent?.name}`) : setTrail([...trail, location]))}>
                  {location.name}
                  {location.type !== "AREA" && <ChevronRight className="size-4 text-muted-foreground" aria-hidden />}
                  {location.type === "AREA" && value?.id === location.id && <Check className="size-4 text-primary" aria-hidden />}
                </button>
              </li>
            ))}
        {active.data?.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">{searching ? "No city or area matches that." : "No further areas here."}</li>}
      </ul>
    </div>
  );
}
