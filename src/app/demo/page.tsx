import type { Metadata } from "next";
import { DepartmentDemo } from "@/components/demo/DepartmentDemo";
import { isDemoAvailable } from "@/server/demo";

export const metadata: Metadata = {
  title: "Department Demo",
  description:
    "Open a sample Task Book or explore the Responder Roadmap dashboard with a demo department.",
  alternates: { canonical: "/demo" },
  openGraph: {
    title: "Department Demo | Responder Roadmap",
    description: "Explore the dashboard using fictional Metro Fire records. No account required.",
    url: "https://responderroadmap.com/demo",
  },
};

export default async function DemoPage() {
  const liveDemoAvailable = await isDemoAvailable();
  return <DepartmentDemo liveDemoAvailable={liveDemoAvailable} />;
}
