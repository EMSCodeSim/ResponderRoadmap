import type { ReactNode } from "react";
import { ResponderAiDesk } from "@/components/ResponderAiDesk";

// Registration lands here before entering the portal layout.
export default function GettingStartedLayout({ children }: { children: ReactNode }) {
  return <>{children}<ResponderAiDesk /></>;
}
