import { config } from "@tijiarat/shared/config";
import { Logo } from "@tijiarat/shared/layout/logo";
import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mt-auto bg-charcoal text-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <Logo inverted />
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/80">
          <Link className="hover:text-white" href="/categories">Categories</Link>
          <Link className="hover:text-white" href="/search">All listings</Link>
          <a className="hover:text-white" href={config.urls.seller}>Seller dashboard</a>
          <Link className="hover:text-white" href="/login">Sign in</Link>
          <Link className="hover:text-white" href="/register">Create account</Link>
        </nav>
      </div>
    </footer>
  );
}
