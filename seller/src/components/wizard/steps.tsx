"use client";

import type { Category, CategoryAttribute, ListingCondition } from "@tijiarat/shared/marketplace";
import { conditionLabel } from "@tijiarat/shared/lib/format";
import { cn } from "@tijiarat/shared/lib/utils";
import { LocationPicker } from "@tijiarat/shared/location/location-picker";
import { Button } from "@tijiarat/shared/ui/button";
import { Field } from "@tijiarat/shared/ui/field";
import { Input } from "@tijiarat/shared/ui/input";
import { Select } from "@tijiarat/shared/ui/select";
import { Textarea } from "@tijiarat/shared/ui/textarea";
import { Check, ChevronRight, MapPin } from "lucide-react";
import { resolvePath, type Errors, type ListingForm } from "@/lib/wizard";

export interface StepProps {
  form: ListingForm;
  set: (patch: Partial<ListingForm>) => void;
  errors: Errors;
}

function Choices({ items, selected, onChoose, label }: { items: Category[]; selected: string | undefined; onChoose: (c: Category) => void; label: string }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2" aria-label={label}>
      {items.map((c) => (
        <li key={c.id}>
          <button type="button" aria-pressed={selected === c.id} onClick={() => onChoose(c)}
            className={cn("flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border px-4 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", selected === c.id ? "border-primary bg-mint text-primary-hover" : "border-border bg-card hover:bg-muted")}>
            {c.name}
            {selected === c.id ? <Check className="size-4" aria-hidden /> : c.children.length > 0 && <ChevronRight className="size-4 text-muted-foreground" aria-hidden />}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CategoryStep({ form, set, errors, tree }: StepProps & { tree: Category[] }) {
  return (
    <div className="grid gap-3">
      <Choices label="Categories" items={tree} selected={form.categoryPath[0]} onChoose={(c) => { if (c.id !== form.categoryPath[0]) set({ categoryPath: [c.id] }); }} />
      {errors.categoryId && <p className="text-sm text-destructive" role="alert">{errors.categoryId}</p>}
    </div>
  );
}

export function SubcategoryStep({ form, set, errors, tree }: StepProps & { tree: Category[] }) {
  const path = resolvePath(tree, form.categoryPath);
  // One list per level below the top, so deeper trees work too.
  const levels = path.filter((c) => c.children.length > 0);
  return (
    <div className="grid gap-5">
      {levels.map((parent, index) => (
        <div key={parent.id} className="grid gap-2">
          <h3 className="text-sm font-semibold text-muted-foreground">In {parent.name}</h3>
          <Choices label={`Subcategories of ${parent.name}`} items={parent.children} selected={path[index + 1]?.id} onChoose={(c) => set({ categoryPath: [...form.categoryPath.slice(0, index + 1), c.id] })} />
        </div>
      ))}
      {errors.categoryId && <p className="text-sm text-destructive" role="alert">{errors.categoryId}</p>}
    </div>
  );
}

export function DetailsStep({ form, set, errors }: StepProps) {
  return (
    <div className="grid gap-4">
      <Field label="Title" error={errors.title} hint="What are you selling? Include the model or size.">{(p) => <Input {...p} value={form.title} maxLength={100} onChange={(e) => set({ title: e.target.value })} />}</Field>
      <Field label="Description" error={errors.description} hint="Condition, age, what's included and why you're selling.">{(p) => <Textarea {...p} className="min-h-40" value={form.description} maxLength={5000} onChange={(e) => set({ description: e.target.value })} />}</Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Condition (optional)">{(p) => (
          <Select {...p} value={form.condition} onChange={(e) => set({ condition: e.target.value as ListingCondition | "" })}>
            <option value="">Not specified</option>
            {Object.entries(conditionLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        )}</Field>
        <Field label="Brand (optional)" error={errors.brand}>{(p) => <Input {...p} value={form.brand} maxLength={60} onChange={(e) => set({ brand: e.target.value })} />}</Field>
      </div>
    </div>
  );
}

export function SpecificationsStep({ form, set, errors, defs }: StepProps & { defs: CategoryAttribute[] }) {
  if (!defs.length) return <p className="text-muted-foreground">This category has no extra specifications. Continue to the price.</p>;
  const update = (key: string, value: string) => set({ attributes: { ...form.attributes, [key]: value } });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {defs.map((def) => {
        const value = form.attributes[def.key] ?? "";
        const label = `${def.label}${def.unit ? ` (${def.unit})` : ""}${def.required ? "" : " (optional)"}`;
        return (
          <Field key={def.key} label={label} error={errors[`attributes.${def.key}`]}>
            {(p) => def.type === "SELECT" || def.type === "BOOLEAN" ? (
              <Select {...p} value={value} onChange={(e) => update(def.key, e.target.value)}>
                <option value="">Choose</option>
                {def.type === "BOOLEAN" ? <><option value="true">Yes</option><option value="false">No</option></> : def.options?.map((o) => <option key={o} value={o}>{o}</option>)}
              </Select>
            ) : <Input {...p} inputMode={def.type === "NUMBER" ? "decimal" : undefined} maxLength={200} value={value} onChange={(e) => update(def.key, e.target.value)} />}
          </Field>
        );
      })}
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}

export function PriceStep({ form, set, errors }: StepProps) {
  return (
    <div className="grid max-w-sm gap-2">
      <Field label="Price (Rs)" error={errors.price}>{(p) => <Input {...p} inputMode="decimal" value={form.price} onChange={(e) => set({ price: e.target.value })} />}</Field>
      <Toggle label="The price is negotiable" checked={form.negotiable} onChange={(negotiable) => set({ negotiable })} />
    </div>
  );
}

export function LocationStep({ form, set, errors }: StepProps) {
  return (
    <div className="grid gap-4">
      <div className="grid justify-items-start gap-1.5">
        <span className="text-sm font-medium">City or area</span>
        <LocationPicker requireCity value={form.location} onSelect={(location) => set({ location })}>
          <Button type="button" variant="outline" className="h-11"><MapPin aria-hidden /> {form.location?.label ?? "Choose a location"}</Button>
        </LocationPicker>
        {errors.locationId && <p className="text-sm text-destructive" role="alert">{errors.locationId}</p>}
      </div>
      <fieldset className="grid">
        <legend className="mb-1 text-sm font-medium">How can buyers reach you?</legend>
        <Toggle label="Chat on Tijiarat" checked={form.allowChat} onChange={(allowChat) => set({ allowChat })} />
        <Toggle label="Show my phone number to signed-in buyers" checked={form.showPhone} onChange={(showPhone) => set({ showPhone })} />
      </fieldset>
    </div>
  );
}
