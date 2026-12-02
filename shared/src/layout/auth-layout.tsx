import Link from "next/link";
import { Card, CardContent } from "../ui/card";
import { Logo } from "./logo";

export function AuthLayout({ title, description, product, footer, children }: { title: string; description?: string; product?: string; footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh content-start justify-items-center gap-8 bg-surface px-4 py-10 sm:content-center">
      <Link href="/" aria-label="Tijiarat home"><Logo product={product} /></Link>
      <Card className="w-full max-w-md">
        <CardContent className="grid gap-5 sm:p-7">
          <div className="grid gap-1">
            <h1 className="font-display text-2xl font-bold">{title}</h1>
            {description && <p className="text-muted-foreground">{description}</p>}
          </div>
          {children}
        </CardContent>
      </Card>
      {footer && <p className="text-sm text-muted-foreground">{footer}</p>}
    </main>
  );
}
