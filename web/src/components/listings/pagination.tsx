import type { PageMeta } from "@tijiarat/shared/types";
import { Button } from "@tijiarat/shared/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

export function Pagination({ meta, href }: { meta: PageMeta; href: (page: number) => string }) {
  if (meta.totalPages <= 1) return null;
  const { page, totalPages } = meta;
  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-3">
      {page > 1 ? (
        <Button asChild variant="outline"><Link href={href(page - 1)}><ChevronLeft aria-hidden /> Previous</Link></Button>
      ) : <Button variant="outline" disabled><ChevronLeft aria-hidden /> Previous</Button>}
      <span className="text-sm text-muted-foreground">Page {page} of {totalPages}</span>
      {page < totalPages ? (
        <Button asChild variant="outline"><Link href={href(page + 1)}>Next <ChevronRight aria-hidden /></Link></Button>
      ) : <Button variant="outline" disabled>Next <ChevronRight aria-hidden /></Button>}
    </nav>
  );
}
