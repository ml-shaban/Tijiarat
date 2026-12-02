import { formatPrice, placeLabel, timeAgo } from "@tijiarat/shared/lib/format";
import { describe, expect, it, vi } from "vitest";
import { createBatcher } from "../src/lib/batch";
import { deviceLabel } from "../src/lib/device";
import { filtersToQuery, parseFilters, withFilters } from "../src/lib/search-params";

const city = "3f2b8c1e-9a4d-4e5f-8b6a-1c2d3e4f5a6b";

describe("search filters in the URL", () => {
  it("round-trips valid filters", () => {
    const query = "?q=civic&category=cars&city=" + city + "&minPrice=100&condition=USED&negotiable=true&sort=price_asc&page=3";
    expect(filtersToQuery(parseFilters(Object.fromEntries(new URLSearchParams(query))))).toBe(query);
  });

  it("drops anything the API would reject", () => {
    expect(parseFilters({ city: "lahore", condition: "BROKEN", minPrice: "-4", maxPrice: "abc", sort: "random", page: "0", category: "<x>", postedWithinDays: "9000" })).toEqual({});
  });

  it("puts a reversed price range the right way round and keeps only the narrowest location", () => {
    expect(parseFilters({ minPrice: "900", maxPrice: "100", province: city, city })).toEqual({ minPrice: 100, maxPrice: 900, city });
  });

  it("returns to the first page when a filter changes, but not when paging", () => {
    expect(withFilters("/search", { q: "a", page: 4 }, { condition: "NEW" })).toBe("/search?q=a&condition=NEW");
    expect(withFilters("/search", { q: "a" }, { page: 2 })).toBe("/search?q=a&page=2");
    expect(withFilters("/search", { q: "a" }, { q: undefined })).toBe("/search");
  });
});

describe("formatting", () => {
  it("shows rupees and ages", () => {
    expect(formatPrice(4500000)).toBe("Rs 4,500,000");
    expect(timeAgo("2026-01-01T00:00:00Z", Date.parse("2026-01-03T00:00:00Z"))).toBe("2 days ago");
    expect(timeAgo("2026-01-01T00:00:00Z", Date.parse("2026-01-01T00:00:10Z"))).toBe("just now");
  });

  it("describes a place as precisely as the listing allows", () => {
    expect(placeLabel({ id: "1", area: { id: "a", name: "Johar Town" }, city: { id: "c", name: "Lahore" }, province: null })).toBe("Johar Town, Lahore");
    expect(placeLabel({ id: "1", area: null, city: null, province: null })).toBe("Pakistan");
  });

  it("names a device from its user agent", () => {
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(deviceLabel(null)).toBe("Unknown device");
  });
});

describe("favorite lookups", () => {
  it("are combined into requests of at most the batch size", async () => {
    const load = vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, id === "b"])));
    const lookup = createBatcher(load, 2);
    await expect(Promise.all([lookup("a"), lookup("b"), lookup("c"), lookup("a")])).resolves.toEqual([false, true, false, false]);
    expect(load.mock.calls.map(([ids]) => ids)).toEqual([["a", "b"], ["c"]]);
  });
});
