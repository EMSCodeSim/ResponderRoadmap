import Link from "next/link";
import { TaskBookDemo } from "@/app/TaskBookDemo";
import { BrandLockup } from "@/components/brand";
import { TrackedLink } from "@/components/marketing/TrackedLink";
import { WalkDemoButton } from "@/components/walk-demo";

export function DepartmentDemo({ liveDemoAvailable }: { liveDemoAvailable: boolean }) {
  return (
    <main className="mx-auto max-w-5xl px-5 py-8">
      <Link href="/" aria-label="Responder Roadmap home"><BrandLockup size={36} invert={false} /></Link>
      <h1 className="display mt-8 text-4xl font-bold">Welcome to the Responder Roadmap Department Demo</h1>
      <p className="mt-3 text-navy-600">Choose a role to open the dashboard with fictional Metro Fire records. Demo sessions use a separate database and replace your current login. Keep real member information out of the demo.</p>
      {liveDemoAvailable ? (
        <div className="mt-6 grid gap-5 md:grid-cols-3">
          <section>
            <h2 className="font-bold">Training Officer</h2>
            <p className="my-3">Start at the dashboard. Open Task Books to check member progress or assign a book.</p>
            <WalkDemoButton walk="to">Open dashboard</WalkDemoButton>
          </section>
          <section id="training">
            <h2 className="font-bold">Evaluator</h2>
            <p className="my-3">Open Training Sheets to review the roster and practice evaluating skills at a station.</p>
            <WalkDemoButton walk="evaluator">Open Training Sheets</WalkDemoButton>
          </section>
          <section>
            <h2 className="font-bold">Firefighter</h2>
            <p className="my-3">Check your assigned Task Books, open a requirement and see where to request a signature.</p>
            <WalkDemoButton walk="member">Open member dashboard</WalkDemoButton>
          </section>
        </div>
      ) : (
        <p id="training" role="status" className="mt-5">The Metro Fire demo department is temporarily unavailable. Try the sample Task Book below or <Link className="text-fire underline" href="/department-interest?source=demo-unavailable">request a walkthrough</Link>.</p>
      )}
      <section className="mt-10 border-t border-navy-200 pt-6">
        <h2 className="display text-2xl font-bold">Try a digital Task Book without switching accounts</h2>
        <p className="mb-4 mt-2">Open the sample member’s progress to review a check ride. This exercise uses dashboard controls with fictional records. Changes stay on this page.</p>
        <TaskBookDemo />
      </section>
      <TrackedLink href="/register?source=task-book-demo" event="signup_clicked" className="mt-8 inline-block font-bold text-fire underline">Create Free Account →</TrackedLink>
    </main>
  );
}
