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
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Responder Roadmap",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD", name: "Free for up to five active members", url: "https://responderroadmap.com/pricing" },
    url: "https://responderroadmap.com/",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description:
      "Fire and EMS qualification and competency tracking software for managing department-defined requirements, Task Books, evaluations, credentials, and training readiness alongside existing RMS records.",
    audience: {
      "@type": "Audience",
      audienceType: "Fire departments, EMS agencies, training officers, firefighters, EMTs, and paramedics",
    },
  };

  const website = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Responder Roadmap",
    alternateName: "ResponderRoadmap",
    url: "https://responderroadmap.com/",
  };
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([website, structuredData]) }} />
    <LandingPage />
  </>;
}
