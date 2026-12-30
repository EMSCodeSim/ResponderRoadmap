import { redirect } from "next/navigation";

// Preserve old bookmarks and referral attribution while public rates are hidden.
export default function PricingPage() {
  redirect("/register?source=pricing");
}
