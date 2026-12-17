import type { Metadata } from "next";
import { LandingPage } from "./landing";

export const metadata: Metadata = {
  title: { absolute: "Digital Task Books for Fire & EMS | Responder Roadmap" },
  description:
    "Track Fire and EMS Task Books, skills, CE hours and evaluator sign-offs alongside your existing records management system. Responder Roadmap is not an RMS.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "Digital Task Books for Fire & EMS | Responder Roadmap",
    description:
      "Responder Roadmap is not an RMS. Track Fire and EMS training and qualifications alongside your department’s existing records management system.",
    url: "https://responderroadmap.com/",
  },
};

export default async function HomePage() {
  return <LandingPage />;
}
