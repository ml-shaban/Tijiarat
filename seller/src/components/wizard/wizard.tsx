"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { catalogApi } from "@tijiarat/shared/api/catalog.api";
import { ApiError, userMessage } from "@tijiarat/shared/api/error";
import { EmptyState, ErrorState, PageLoading } from "@tijiarat/shared/layout/states";
import { listingActions, listingStatusLabel } from "@tijiarat/shared/lib/listing-status";
import { cn } from "@tijiarat/shared/lib/utils";
import type { Category, CategoryAttribute, OwnerListing } from "@tijiarat/shared/marketplace";
import { api } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Card, CardContent } from "@tijiarat/shared/ui/card";
import { CircleCheck, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ListingSummaryView, useAttributes, useOwnListing } from "@/components/listings/listing-detail";
import { LISTING_KEYS, listings, reason } from "@/lib/api";
import { emptyForm, findPath, firstInvalidStep, fromListing, savesAsYouGo, STEPS, stepForField, stepTitle, toInput, validateStep, visibleSteps, type Errors, type ListingForm, type Step } from "@/lib/wizard";
import { Photos } from "./photos";
import { CategoryStep, DetailsStep, LocationStep, PriceStep, SpecificationsStep, SubcategoryStep } from "./steps";

function useCategories() {
  return useQuery({ queryKey: ["categories"], queryFn: ({ signal }) => catalogApi(api).categories({ signal }), staleTime: 300_000 });
}

export function NewListing() {
  const categories = useCategories();
  const userId = useSession((s) => s.user?.id);
  if (categories.isLoading || !userId) return <PageLoading />;
  if (!categories.data) return <ErrorState title="Categories didn't load" description={userMessage(categories.error)} onRetry={() => void categories.refetch()} />;
  return <Wizard tree={categories.data} storageKey={`tj-new-listing:${userId}`} />;
}

export function EditListing({ id }: { id: string }) {
  const categories = useCategories();
  const listing = useOwnListing(id);
  if (categories.isLoading || listing.isLoading) return <PageLoading />;
  if (!categories.data) return <ErrorState title="Categories didn't load" description={userMessage(categories.error)} onRetry={() => void categories.refetch()} />;
  if (!listing.data) return <ErrorState title="This listing didn't load" description={userMessage(listing.error)} onRetry={() => void listing.refetch()} />;
  return <Wizard key={id} tree={categories.data} listing={listing.data} />;
}

/** What was typed before the first save survives a reload or a dropped connection. */
function restore(key: string | undefined): ListingForm {
  if (!key) return emptyForm;
  try {
    return { ...emptyForm, ...(JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<ListingForm>) };
  } catch {
    return emptyForm;
  }
}

function Wizard({ tree, listing, storageKey }: { tree: Category[]; listing?: OwnerListing; storageKey?: string }) {
  const router = useRouter();
  const queries = useQueryClient();
  const requested = useSearchParams().get("step") as Step | null;
  const [form, setForm] = useState<ListingForm>(() => (listing ? fromListing(listing, tree) : restore(storageKey)));
  const [saved, setSaved] = useState(() => JSON.stringify(form));
  const [step, setStep] = useState<Step>(() => (requested && STEPS.includes(requested) ? requested : "category"));
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<{ message: string; step: Step }>();
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [done, setDone] = useState<OwnerListing>();

  const attributes = useAttributes(form.categoryPath.at(-1));
  const defs: CategoryAttribute[] = attributes.data ?? [];
  const steps = visibleSteps(tree, form.categoryPath);
  const index = Math.max(0, steps.indexOf(step));
  const dirty = JSON.stringify(form) !== saved;

  useEffect(() => {
    if (storageKey && dirty) localStorage.setItem(storageKey, JSON.stringify(form));
  }, [form, dirty, storageKey]);

  // Leaving a live listing with unsaved edits would silently drop them.
  useEffect(() => {
    if (!listing || !dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [listing, dirty]);

  if (listing && !listingActions(listing.status).includes("edit") && !done) {
    return <EmptyState icon={<Lock />} title={`A ${listingStatusLabel[listing.status].toLowerCase()} listing can't be edited`} description="Duplicate it to start a new draft with the same details." action={<Button asChild><Link href={`/listings/${listing.id}`}>Back to the listing</Link></Button>} />;
  }

  const set = (patch: Partial<ListingForm>) => { setForm((f) => ({ ...f, ...patch })); setErrors({}); setFailure(undefined); };
  const go = (next: Step) => { setStep(next); setErrors({}); window.scrollTo({ top: 0 }); };
  const refresh = () => LISTING_KEYS.forEach((key) => void queries.invalidateQueries({ queryKey: [key] }));

  function report(error: unknown) {
    const field = error instanceof ApiError ? error.fieldErrors[0]?.field : undefined;
    setFailure({ message: reason(error), step: field ? stepForField(field) : step });
  }

  /** Creates the draft the first time, updates it afterwards. */
  async function persist(): Promise<OwnerListing> {
    const input = toInput(form, defs);
    const result = listing ? await listings.update(listing.id, input) : await listings.create(input);
    setSaved(JSON.stringify(form));
    if (storageKey) localStorage.removeItem(storageKey);
    if (listing) queries.setQueriesData({ queryKey: ["listing"] }, (old: OwnerListing | undefined) => (old?.id === result.id ? result : old));
    refresh();
    return result;
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setFailure(undefined);
    try {
      await task();
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }

  const complete = () => {
    const bad = firstInvalidStep(form, tree, defs);
    if (!bad) return true;
    setStep(bad);
    setErrors(validateStep(bad, form, tree, defs));
    return false;
  };

  function next() {
    const problems = validateStep(step, form, tree, defs);
    if (Object.keys(problems).length) return setErrors(problems);
    const following = steps[index + 1];
    // The draft is created once everything it requires is filled in; photos need it to exist.
    if (!listing && step === "location") {
      if (!complete()) return;
      return void run(async () => {
        const draft = await persist();
        toast.success("Draft saved. Now add photos.");
        router.replace(`/listings/${draft.id}/edit?step=photos`);
      });
    }
    if (listing && dirty && savesAsYouGo(listing.status) && !firstInvalidStep(form, tree, defs)) {
      return void run(async () => { await persist(); go(following); });
    }
    go(following);
  }

  const submit = () => {
    if (!complete()) return;
    void run(async () => {
      if (dirty) await persist();
      const result = await listings.publish(listing!.id);
      refresh();
      setDone(result);
    });
  };

  const saveOnly = () => {
    if (!complete()) return;
    void run(async () => {
      const result = await persist();
      toast.success(result.status === "PENDING_REVIEW" && listing?.status === "ACTIVE" ? "Saved. The changes are being reviewed" : "Changes saved");
      router.push(`/listings/${result.id}`);
    });
  };

  function startOver() {
    if (storageKey) localStorage.removeItem(storageKey);
    setForm(emptyForm);
    setSaved(JSON.stringify(emptyForm));
    go("category");
  }

  // Shown only with the status the API returned, never assumed.
  if (done) {
    return (
      <EmptyState icon={<CircleCheck />} title={done.status === "ACTIVE" ? "Your listing is live" : "Sent for review"}
        description={done.status === "ACTIVE" ? "Buyers can see it now." : "A moderator checks it before it goes live. You'll get a notification either way."}
        action={<div className="flex flex-wrap justify-center gap-2"><Button asChild><Link href={`/listings/${done.id}`}>View listing</Link></Button><Button asChild variant="outline"><Link href="/listings">My listings</Link></Button></div>} />
    );
  }

  const canPublish = !!listing && listingActions(listing.status).includes("publish");
  const photosNeedDraft = (target: Step) => !listing && (target === "photos" || target === "review");
  const waiting = busy || uploading || (!!form.categoryPath.length && attributes.isLoading);
  const props = { form, set, errors };

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-5">
      <div className="grid gap-3">
        <h1 className="font-display text-2xl font-bold">{listing ? "Edit listing" : "Create listing"}</h1>
        <p className="text-sm text-muted-foreground">Step {index + 1} of {steps.length}: {stepTitle[steps[index]]}</p>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Progress" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1}>
          <div className="h-full rounded-full bg-primary" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>
        <ol className="flex gap-1 overflow-x-auto">
          {steps.map((s, i) => {
            // Existing listings jump anywhere; a new one only back to steps already passed.
            const open = listing ? true : i < index;
            return (
              <li key={s}>
                <Button size="sm" variant={i === index ? "mint" : "ghost"} aria-current={i === index ? "step" : undefined} disabled={waiting || (i !== index && (!open || photosNeedDraft(s)))} onClick={() => go(s)} className={cn(i === index && "pointer-events-none")}>{stepTitle[s]}</Button>
              </li>
            );
          })}
        </ol>
      </div>

      {listing?.status === "REJECTED" && listing.rejectionReason && <Alert>Rejected: {listing.rejectionReason}</Alert>}
      {listing?.status === "ACTIVE" && <p className="rounded-lg bg-mint p-3 text-sm text-primary-hover">This listing is live. Changing its title, description or category may send it back for review. Photo changes apply immediately.</p>}
      {failure && (
        <div className="grid justify-items-start gap-2">
          <Alert>{failure.message}</Alert>
          {failure.step !== step && <Button size="sm" variant="outline" onClick={() => go(failure.step)}>Go to {stepTitle[failure.step]}</Button>}
        </div>
      )}
      {attributes.isError && <Alert>The specifications for this category didn&apos;t load. {userMessage(attributes.error)} <button type="button" className="font-semibold underline" onClick={() => void attributes.refetch()}>Retry</button></Alert>}

      <Card>
        <CardContent className="grid gap-4">
          <h2 className="font-display text-lg font-semibold">{stepTitle[steps[index]]}</h2>
          {step === "category" && <CategoryStep {...props} tree={tree} />}
          {step === "subcategory" && <SubcategoryStep {...props} tree={tree} />}
          {step === "details" && <DetailsStep {...props} />}
          {step === "specifications" && <SpecificationsStep {...props} defs={defs} />}
          {step === "price" && <PriceStep {...props} />}
          {step === "location" && <LocationStep {...props} />}
          {step === "photos" && (listing ? <Photos listing={listing} onBusy={setUploading} /> : <Alert>Save the details first; then you can add photos.</Alert>)}
          {step === "review" && listing && (
            <div className="grid gap-4">
              {dirty && <p className="text-sm font-medium">You have unsaved changes. {canPublish ? "Submitting" : "Saving"} applies them.</p>}
              <ListingSummaryView listing={preview(listing, form, tree, defs)} defs={defs} />
              {!listing.images.length && <Alert>Add at least one photo before submitting.</Alert>}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button variant="outline" disabled={index === 0 || waiting} onClick={() => go(steps[index - 1])}>Back</Button>
          {!listing && <Button variant="ghost" disabled={busy} onClick={startOver}>Start over</Button>}
        </div>
        <div className="flex flex-wrap gap-2">
          {listing && step !== "review" && !savesAsYouGo(listing.status) && dirty && <Button variant="outline" disabled={waiting} loading={busy} onClick={saveOnly}>Save changes</Button>}
          {step !== "review" ? <Button loading={busy} disabled={waiting || attributes.isError} onClick={next}>{!listing && step === "location" ? "Save draft and add photos" : "Continue"}</Button>
            : canPublish ? (
              <>
                <Button variant="outline" disabled={waiting} onClick={saveOnly}>Save without submitting</Button>
                <Button loading={busy} disabled={waiting || attributes.isError} onClick={submit}>Submit listing</Button>
              </>
            ) : <Button loading={busy} disabled={waiting || !dirty || attributes.isError} onClick={saveOnly}>Save changes</Button>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{!listing ? "What you type is kept on this device until the draft is saved." : savesAsYouGo(listing.status) ? "Changes are saved when you continue." : "Changes to the details are applied when you save."}</p>
    </div>
  );
}

/** The saved listing with any unsaved edits laid over it. */
function preview(listing: OwnerListing, form: ListingForm, tree: Category[], defs: CategoryAttribute[]): OwnerListing {
  if (firstInvalidStep(form, tree, defs)) return listing;
  const { categoryId, locationId, showPhone, allowChat, brand, ...input } = toInput(form, defs);
  const category = findPath(tree, categoryId).at(-1);
  return {
    ...listing, ...input, brand: brand ?? null,
    category: category ?? listing.category,
    location: locationId === listing.location.id ? listing.location : { id: locationId, area: null, city: { id: locationId, name: form.location!.label }, province: null },
    contact: { ...listing.contact, showPhone, allowChat },
  };
}
