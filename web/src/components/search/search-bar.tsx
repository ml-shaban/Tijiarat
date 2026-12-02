"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { userMessage } from "@tijiarat/shared/api/error";
import { listingsApi } from "@tijiarat/shared/api/listings.api";
import { cn } from "@tijiarat/shared/lib/utils";
import { api } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Button } from "@tijiarat/shared/ui/button";
import { History, Search, TrendingUp } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { locationFilter, useSelectedLocation } from "@/lib/location-store";
import { filtersToQuery } from "@/lib/search-params";

const listings = listingsApi(api);

function useDebounced(value: string, ms = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function SearchBar({ large, className }: { large?: boolean; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const current = pathname === "/search" || pathname.startsWith("/category/") ? (params.get("q") ?? "") : "";
  // Keyed so that the box follows the URL (back button, cleared filter chips).
  return <SearchBox key={current} initial={current} large={large} className={className} onSearch={(q, location) => router.push(`/search${filtersToQuery({ q, ...location })}`)} />;
}

function SearchBox({ initial, large, className, onSearch }: { initial: string; large?: boolean; className?: string; onSearch: (q: string | undefined, location: ReturnType<typeof locationFilter>) => void }) {
  const [term, setTerm] = useState(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const location = useSelectedLocation();
  const user = useSession((s) => s.user);
  const queries = useQueryClient();
  const listId = useId();
  const prefix = useDebounced(term.trim());
  const typing = prefix.length >= 2;

  const suggestions = useQuery({ queryKey: ["suggestions", prefix], queryFn: ({ signal }) => listings.suggestions(prefix, signal), enabled: open && typing });
  const recent = useQuery({ queryKey: ["search-history", user?.id], queryFn: ({ signal }) => listings.history(signal), enabled: open && !typing && !!user, staleTime: 0 });
  const trending = useQuery({ queryKey: ["trending"], queryFn: ({ signal }) => listings.trending(signal), enabled: open && !typing, staleTime: 300_000 });

  const options = typing
    ? (suggestions.data?.suggestions ?? []).map((text) => ({ text, kind: "match" as const }))
    : [
        ...(user ? (recent.data ?? []).map((r) => ({ text: r.query, kind: "recent" as const })) : []),
        ...(trending.data ?? []).slice(0, 5).map((t) => ({ text: t.query, kind: "trending" as const })),
      ];
  const expanded = open && options.length > 0;

  function run(q: string) {
    setTerm(q);
    setOpen(false);
    onSearch(q.trim() || undefined, locationFilter(location));
  }

  async function clearRecent() {
    try {
      await listings.clearHistory();
      await queries.invalidateQueries({ queryKey: ["search-history"] });
    } catch (e) {
      toast.error(userMessage(e));
    }
  }

  return (
    <form role="search" className={cn("relative", className)} onSubmit={(e) => { e.preventDefault(); run(expanded && active >= 0 ? options[active].text : term); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <div className={cn("flex items-center gap-2 rounded-xl border border-input bg-card pl-3 text-foreground focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30", large ? "h-14 pr-2" : "h-11 pr-1")}>
        <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          type="search" name="q" maxLength={100} value={term} placeholder="Search cars, phones, property and more" aria-label="Search listings"
          role="combobox" aria-expanded={expanded} aria-controls={listId} aria-autocomplete="list" autoComplete="off"
          onChange={(e) => { setTerm(e.target.value); setActive(-1); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            if (!expanded || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
            e.preventDefault();
            setActive((i) => (e.key === "ArrowDown" ? (i + 1) % options.length : (i <= 0 ? options.length : i) - 1));
          }}
        />
        <Button type="submit" size={large ? "default" : "sm"}>Search</Button>
      </div>
      <div className={cn("absolute inset-x-0 top-full z-40 mt-1 rounded-xl border border-border bg-card p-1 text-foreground shadow-popover", !expanded && "hidden")}>
        <ul id={listId} role="listbox" aria-label="Suggestions">
          {options.map((option, i) => (
            <li key={`${option.kind}-${option.text}`} role="option" aria-selected={i === active}>
              <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => run(option.text)} className={cn("flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm hover:bg-muted", i === active && "bg-muted")}>
                {option.kind === "recent" ? <History className="size-4 text-muted-foreground" aria-label="Recent" /> : option.kind === "trending" ? <TrendingUp className="size-4 text-muted-foreground" aria-label="Trending" /> : <Search className="size-4 text-muted-foreground" aria-hidden />}
                <span className="truncate">{option.text}</span>
              </button>
            </li>
          ))}
        </ul>
        {!typing && !!user && !!recent.data?.length && (
          <button type="button" onClick={clearRecent} className="px-3 py-2 text-xs font-semibold text-primary">Clear recent searches</button>
        )}
      </div>
    </form>
  );
}
