import type { Category, CategoryAttribute, ListingCondition, ListingInput, ListingStatus, OwnerListing, SelectedLocation } from "@tijiarat/shared/marketplace";

export interface ListingForm {
  /** Category ids from the top level down to the chosen one. */
  categoryPath: string[];
  title: string;
  description: string;
  condition: ListingCondition | "";
  brand: string;
  attributes: Record<string, string>;
  price: string;
  negotiable: boolean;
  location: SelectedLocation | null;
  showPhone: boolean;
  allowChat: boolean;
}

export const emptyForm: ListingForm = {
  categoryPath: [], title: "", description: "", condition: "", brand: "", attributes: {},
  price: "", negotiable: false, location: null, showPhone: false, allowChat: true,
};

// Photos come after location because the API needs a complete draft before it can accept a photo.
export const STEPS = ["category", "subcategory", "details", "specifications", "price", "location", "photos", "review"] as const;
export type Step = (typeof STEPS)[number];

export const stepTitle: Record<Step, string> = {
  category: "Category", subcategory: "Subcategory", details: "Details", specifications: "Specifications",
  price: "Price", location: "Location", photos: "Photos", review: "Review",
};

export function findPath(tree: Category[], id: string): Category[] {
  for (const node of tree) {
    if (node.id === id) return [node];
    const below = findPath(node.children, id);
    if (below.length) return [node, ...below];
  }
  return [];
}

/** The categories along `ids`, stopping at the first one that no longer exists. */
export function resolvePath(tree: Category[], ids: string[]): Category[] {
  const out: Category[] = [];
  let level = tree;
  for (const id of ids) {
    const node = level.find((c) => c.id === id);
    if (!node) break;
    out.push(node);
    level = node.children;
  }
  return out;
}

/** Listings are filed under a category that has no subcategories. */
export function leafCategory(tree: Category[], ids: string[]): Category | null {
  const last = resolvePath(tree, ids).at(-1);
  return last && last.children.length === 0 && last.id === ids.at(-1) ? last : null;
}

const MAX_PRICE = 9_999_999_999;
export function parsePrice(text: string): number | null {
  const clean = text.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean);
  return value <= MAX_PRICE ? value : null;
}

export type Errors = Record<string, string>;

/** Mirrors the backend's rules so problems show next to the field. The server stays the authority. */
export function validateStep(step: Step, form: ListingForm, tree: Category[], defs: CategoryAttribute[]): Errors {
  const errors: Errors = {};
  if (step === "category" && !resolvePath(tree, form.categoryPath).length) errors.categoryId = "Choose a category";
  if (step === "subcategory" && !leafCategory(tree, form.categoryPath)) errors.categoryId = "Choose a subcategory";
  if (step === "details") {
    const title = form.title.trim().length;
    const description = form.description.trim().length;
    const brand = form.brand.trim().length;
    if (title < 5 || title > 100) errors.title = "Use between 5 and 100 characters";
    if (description < 20 || description > 5000) errors.description = "Use between 20 and 5,000 characters";
    if (brand > 60) errors.brand = "Keep it under 60 characters";
  }
  if (step === "specifications") {
    for (const def of defs) {
      const value = (form.attributes[def.key] ?? "").trim();
      const field = `attributes.${def.key}`;
      if (!value) {
        if (def.required) errors[field] = `${def.label} is required`;
      } else if (def.type === "NUMBER") {
        const n = Number(value);
        if (!Number.isFinite(n)) errors[field] = "Enter a number";
        else if (def.min !== null && n < def.min) errors[field] = `At least ${def.min}`;
        else if (def.max !== null && n > def.max) errors[field] = `At most ${def.max}`;
      } else if (def.type === "TEXT" && value.length > 200) errors[field] = "Keep it under 200 characters";
    }
  }
  if (step === "price" && parsePrice(form.price) === null) errors.price = "Enter a price in rupees, like 185000";
  if (step === "location" && !form.location) errors.locationId = "Choose a city or area";
  return errors;
}

/** The first step that still has a problem, among those before `until`. */
export function firstInvalidStep(form: ListingForm, tree: Category[], defs: CategoryAttribute[], until: Step = "review"): Step | null {
  return STEPS.slice(0, STEPS.indexOf(until)).find((step) => Object.keys(validateStep(step, form, tree, defs)).length) ?? null;
}

/** A root category without children has no subcategory step. */
export function visibleSteps(tree: Category[], ids: string[]): Step[] {
  const root = resolvePath(tree, ids)[0];
  return STEPS.filter((step) => step !== "subcategory" || !root || root.children.length > 0);
}

/** The API step for a validation error's field name. */
export function stepForField(field: string): Step {
  if (field.startsWith("attributes")) return "specifications";
  if (field === "images" || field === "image") return "photos";
  if (field === "price") return "price";
  if (field === "locationId") return "location";
  if (field === "categoryId") return "category";
  if (["title", "description", "brand", "condition"].includes(field)) return "details";
  return "review";
}

/** Only values the current category defines are sent; leftovers from another category are dropped. */
export function toInput(form: ListingForm, defs: CategoryAttribute[]): ListingInput {
  const attributes: ListingInput["attributes"] = {};
  for (const def of defs) {
    const value = (form.attributes[def.key] ?? "").trim();
    if (!value) continue;
    attributes[def.key] = def.type === "NUMBER" ? Number(value) : def.type === "BOOLEAN" ? value === "true" : value;
  }
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    categoryId: form.categoryPath.at(-1)!,
    price: parsePrice(form.price)!,
    negotiable: form.negotiable,
    condition: form.condition || null,
    brand: form.brand.trim() || null,
    attributes,
    locationId: form.location!.id,
    showPhone: form.showPhone,
    allowChat: form.allowChat,
  };
}

export function fromListing(listing: OwnerListing, tree: Category[]): ListingForm {
  const { area, city } = listing.location;
  return {
    categoryPath: findPath(tree, listing.category.id).map((c) => c.id),
    title: listing.title,
    description: listing.description,
    condition: listing.condition ?? "",
    brand: listing.brand ?? "",
    attributes: Object.fromEntries(Object.entries(listing.attributes ?? {}).map(([key, value]) => [key, String(value)])),
    price: String(listing.price),
    negotiable: listing.negotiable,
    location: { id: listing.location.id, type: area ? "AREA" : "CITY", label: [area?.name, city?.name].filter(Boolean).join(", ") },
    showPhone: listing.contact.showPhone,
    allowChat: listing.contact.allowChat,
  };
}

/** Listings nobody can see are saved as you go; visible or queued ones only when you ask. */
export const savesAsYouGo = (status: ListingStatus) => status !== "ACTIVE" && status !== "PENDING_REVIEW";
