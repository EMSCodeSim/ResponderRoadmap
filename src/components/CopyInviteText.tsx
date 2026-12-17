"use client";

import { Clipboard } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";

export function CopyInviteText({ label, text, variant = "primary", disabled }: {
  label: string;
  text: string;
  variant?: "primary" | "secondary";
  disabled?: boolean;
}) {
  const [result, setResult] = useState<"copied" | "manual" | null>(null);
  const fallback = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (result === "manual") {
      fallback.current?.focus();
      fallback.current?.select();
    }
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      setResult("manual");
      fallback.current?.focus();
      fallback.current?.select();
    }
  }

  return <div className="min-w-0">
    <Button type="button" variant={variant} disabled={disabled || !text} onClick={() => void copy()}><Clipboard size={16} aria-hidden="true" />{label}</Button>
    {result === "copied" ? <p role="status" className="mt-1 text-sm text-navy-600">Copied. Paste into your own message.</p> : null}
    {result === "manual" ? <div className="mt-2 min-w-0">
      <p role="status" className="mb-1 text-sm text-navy-600">Clipboard unavailable. Select and copy the text below.</p>
      <textarea className="textarea block w-full" ref={fallback} aria-label="Text to copy" value={text} onFocus={(event) => event.currentTarget.select()} rows={5} readOnly />
    </div> : null}
  </div>;
}
