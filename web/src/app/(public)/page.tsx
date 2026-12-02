import { config } from "@tijiarat/shared/config";
import { Button } from "@tijiarat/shared/ui/button";
import Link from "next/link";
import { site } from "@/config/site";

export default function Home() {
  return (
    <section className="relative isolate grid grow content-center overflow-hidden bg-primary text-primary-foreground">
      <span lang="ur" dir="rtl" aria-hidden className="font-urdu pointer-events-none absolute -right-6 top-1/2 -z-10 -translate-y-1/2 select-none text-[9rem] leading-[2] text-white/[0.07] sm:text-[15rem] lg:text-[20rem]">
        تجارت
      </span>
      <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-20 sm:px-6 sm:py-28">
        <h1 className="max-w-2xl font-display text-4xl font-bold leading-[1.08] tracking-tight sm:text-6xl">{site.tagline}</h1>
        <p className="max-w-xl text-lg text-white/85">{site.description}</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild size="lg" variant="mint"><a href={config.urls.seller}>Start selling</a></Button>
          <Button asChild size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10"><Link href="/register">Create account</Link></Button>
        </div>
      </div>
    </section>
  );
}
