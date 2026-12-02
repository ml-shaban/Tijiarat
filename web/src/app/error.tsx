"use client";

import { ErrorState } from "@tijiarat/shared/layout/states";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return <ErrorState onRetry={reset} />;
}
