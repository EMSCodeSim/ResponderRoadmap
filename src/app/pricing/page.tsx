import type { Metadata } from "next";
import Link from "next/link";
import { BrandLockup } from "@/components/brand";
import { DepartmentRates } from "@/components/marketing/PricingTiers";
import { TrackedLink, TrackView } from "@/components/marketing/TrackedLink";

export const metadata: Metadata = {
  title: "Annual department pricing",
  description: "Compare annual Fire and EMS department plans for up to 200 active members. Start free with five members.",
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-[#faf7ef] text-[#142935]">
      <TrackView event="pricing_viewed" />
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 border-b border-navy-200 px-4 py-5">
        <Link href="/" className="min-w-0" aria-label="Responder Roadmap home">
          <BrandLockup size={36} invert={false} compactOnMobile />
        </Link>
        <Link href="/login" className="shrink-0 font-semibold underline">Log in</Link>
      </header>
      <main className="mx-auto grid max-w-6xl items-start gap-8 px-4 py-10 lg:grid-cols-2 lg:gap-16 lg:py-20">
        <section className="min-w-0">
          <p className="kicker">Department plans</p>
          <h1 className="mt-4 font-serif text-4xl font-bold tracking-tight sm:text-5xl">Start with five active members for free.</h1>
          <p className="mt-5 text-lg">Build a digital Task Book, run a drill and review sign-offs with your crew. No credit card required.</p>
          <TrackedLink href="/register?source=pricing" event="signup_clicked" className="mt-6 inline-block rounded bg-fire px-5 py-3 font-bold text-white hover:bg-fire-dark">Create Free Account</TrackedLink>
          <div className="mt-6"><Link href="/#workflow" className="font-semibold underline">Try a digital Task Book first →</Link></div>
        </section>
        <DepartmentRates />
      </main>
    </div>
  );
}
