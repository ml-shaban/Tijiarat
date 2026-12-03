import type { Category, CategoryAttribute, OwnerListing } from "@tijiarat/shared/marketplace";
import { describe, expect, it } from "vitest";
import { emptyForm, findPath, firstInvalidStep, fromListing, leafCategory, parsePrice, savesAsYouGo, stepForField, toInput, validateStep, visibleSteps, type ListingForm } from "../src/lib/wizard";

const node = (id: string, children: Category[] = []): Category => ({ id, name: id, slug: id, description: null, icon: null, image: null, sortOrder: 0, listingCount: 0, children });
const tree = [node("vehicles", [node("cars"), node("bikes")]), node("other")];
const defs: CategoryAttribute[] = [
  { key: "year", label: "Year", type: "NUMBER", required: true, options: null, min: 1950, max: 2030, unit: null },
  { key: "pta", label: "PTA", type: "BOOLEAN", required: false, options: null, min: null, max: null, unit: null },
];
const complete: ListingForm = {
  ...emptyForm, categoryPath: ["vehicles", "cars"], title: "  Honda Civic 2020 ", description: "Single owner, all documents clear.", price: "4,500,000",
  location: { id: "johar", type: "AREA", label: "Johar Town, Lahore" }, attributes: { year: "2020", pta: "false", leftover: "x" },
};

describe("categories", () => {
  it("finds paths and only accepts a category without subcategories", () => {
    expect(findPath(tree, "bikes").map((c) => c.id)).toEqual(["vehicles", "bikes"]);
    expect(findPath(tree, "gone")).toEqual([]);
    expect(leafCategory(tree, ["vehicles"])).toBeNull();
    expect(leafCategory(tree, ["vehicles", "cars"])?.id).toBe("cars");
    expect(leafCategory(tree, ["vehicles", "gone"])).toBeNull();
  });
  it("skips the subcategory step when there is nothing under the category", () => {
    expect(visibleSteps(tree, ["other"])).not.toContain("subcategory");
    expect(visibleSteps(tree, ["vehicles"])).toContain("subcategory");
  });
});

describe("validation", () => {
  it("parses rupee amounts the API will accept", () => {
    expect(parsePrice("4,500,000")).toBe(4500000);
    expect(parsePrice("10.55")).toBe(10.55);
    for (const bad of ["", "-1", "10.555", "abc", "1e9", "10000000000"]) expect(parsePrice(bad)).toBeNull();
  });
  it("checks required and ranged attributes", () => {
    const check = (year: string) => validateStep("specifications", { ...complete, attributes: { year } }, tree, defs)["attributes.year"];
    expect(check("")).toBe("Year is required");
    expect(check("abc")).toBe("Enter a number");
    expect(check("1900")).toBe("At least 1950");
    expect(check("2020")).toBeUndefined();
  });
  it("finds the first unfinished step", () => {
    expect(firstInvalidStep(complete, tree, defs)).toBeNull();
    expect(firstInvalidStep({ ...complete, title: "abc", price: "" }, tree, defs)).toBe("details");
    expect(firstInvalidStep(emptyForm, tree, [])).toBe("category");
  });
  it("sends API field errors to the right step", () => {
    expect(stepForField("attributes.year")).toBe("specifications");
    expect(stepForField("images")).toBe("photos");
    expect(stepForField("locationId")).toBe("location");
  });
});

describe("API shapes", () => {
  it("builds the request with typed attributes and drops ones the category doesn't define", () => {
    expect(toInput(complete, defs)).toEqual({
      title: "Honda Civic 2020", description: "Single owner, all documents clear.", categoryId: "cars", price: 4500000, negotiable: false,
      condition: null, brand: null, attributes: { year: 2020, pta: false }, locationId: "johar", showPhone: false, allowChat: true,
    });
  });
  it("round-trips an existing listing into the form", () => {
    const listing = {
      category: { id: "cars", name: "Cars", slug: "cars" }, title: "Car", description: "d", condition: "USED", brand: null, attributes: { year: 2020 }, price: 10, negotiable: true,
      location: { id: "johar", area: { id: "johar", name: "Johar Town" }, city: { id: "lhr", name: "Lahore" }, province: null }, contact: { showPhone: true, allowChat: false, phone: null },
    } as unknown as OwnerListing;
    expect(fromListing(listing, tree)).toMatchObject({ categoryPath: ["vehicles", "cars"], attributes: { year: "2020" }, price: "10", showPhone: true, allowChat: false, location: { label: "Johar Town, Lahore", type: "AREA" } });
  });
  it("never autosaves over a listing buyers can see or a moderator is reviewing", () => {
    expect(savesAsYouGo("DRAFT")).toBe(true);
    expect(savesAsYouGo("ACTIVE")).toBe(false);
    expect(savesAsYouGo("PENDING_REVIEW")).toBe(false);
  });
});
