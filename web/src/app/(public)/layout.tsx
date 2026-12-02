import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { optional, publicData } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const categories = (await optional(publicData.categories())) ?? [];
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader categories={categories.map(({ id, name, slug }) => ({ id, name, slug }))} />
      <main className="flex flex-1 flex-col">{children}</main>
      <SiteFooter />
    </div>
  );
}
