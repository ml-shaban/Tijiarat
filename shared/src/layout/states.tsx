"use client";

import { CircleAlert, Inbox, Lock, SearchX } from "lucide-react";
import Link from "next/link";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";

interface StateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}

export function EmptyState({ title, description, action, icon = <Inbox /> }: StateProps) {
  return (
    <div className="mx-auto grid max-w-md justify-items-center gap-3 px-4 py-16 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground [&_svg]:size-5" aria-hidden>{icon}</div>
      <h1 className="font-display text-xl font-semibold">{title}</h1>
      {description && <p className="text-muted-foreground">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ title = "This page didn't load", description = "Try again. If it keeps failing, come back in a few minutes.", onRetry }: Partial<StateProps> & { onRetry?: () => void }) {
  return <EmptyState icon={<CircleAlert />} title={title} description={description} action={onRetry && <Button onClick={onRetry}>Try again</Button>} />;
}

export const ForbiddenState = ({ action }: { action?: React.ReactNode }) => (
  <EmptyState icon={<Lock />} title="Your account can't open this page" description="Sign in with an account that has access, or ask a super admin to change your role." action={action} />
);

export const NotFoundState = () => (
  <EmptyState icon={<SearchX />} title="Page not found" description="The link may be old, or the page has moved." action={<Button asChild><Link href="/">Go to the home page</Link></Button>} />
);

export function PageLoading() {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 p-4 sm:p-6" role="status">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}
