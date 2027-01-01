import type { Metadata } from "next";
import { SeoProductPage } from "@/components/marketing/SeoProductPage";

const title = "EMS Training Tracker for Skills and CE Hours";
const description = "See how an EMS instructor can track attendance, skill checks, CE hours and retests on one Training Sheet, then prepare records for RMS entry.";

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: "/ems-training-tracker" },
  openGraph: { title, description, url: "/ems-training-tracker" },
};

export default function Page() {
  return <SeoProductPage
    kicker="EMS training tracker"
    title="Who needs a retest after EMS skills night?"
    description="Nine people are on the roster for a two-hour drill. Eight attend. Seven pass both stations. The eighth needs another airway check. Here’s how to document the night and follow up with just the two people who need it."
    features={[
      { title: "Record attendance once", body: "Start a Training Sheet for B shift, 18:00 to 20:00. Add the crew from your roster or have them scan the class QR code. Confirm the eight attendees and leave the absent member off the attendance count." },
      { title: "Keep each skill result", body: "Give patient assessment and airway skills separate checklists. The proctors record eight passes on assessment and seven on airway. The instructor can see which skill needs another evaluation." },
      { title: "Check continuing education hours", body: "If both sessions qualify under your program, record one hour in each applicable CE category. Review attendance and eligibility before approval. A two-hour class can account for at most two hours per person." },
      { title: "Assign two different follow-ups", body: "Assign the airway retest to the member who attended and a makeup drill to the member who missed class. Set a due date for each and check the dashboard before the next shift." },
    ]}
    secondTitle="What goes into your RMS?"
    secondBody="Review the roster, station results and CE breakdown, then approve the Training Sheet. Print the report or save it as a PDF for entry into your agency’s RMS. Your team enters the record and confirms closeout in Roadmap. There is no automatic RMS sync."
    related={[
      { href: "/demo#training", label: "Try the evaluator dashboard" },
      { href: "/ems-career-log-app", label: "Personal EMT and paramedic logs" },
      { href: "/register", label: "Create a free department account" },
    ]}
  />;
}
