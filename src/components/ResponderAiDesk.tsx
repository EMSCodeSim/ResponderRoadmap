"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, HeartPulse, MessageCircle, Settings2, Wrench, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { AI_UNAVAILABLE_MESSAGE } from "@/lib/ai-safety";
import { Button, TextArea } from "@/components/ui";

type Answer = { answer: string; links: Array<{ label: string; href: string }> };
type Message = { question: string; answer?: Answer; error?: string };
type Category = "setup" | "health" | "tools" | "help";
type Session = { role: string | null };

const TRAINING_SNAPSHOT = "Show department training summary this year";
const CATEGORIES = [
  { id: "setup", label: "Department Setup", icon: Settings2, description: "Set up your department and see what to do next.", placeholder: "What should I set up next?",
    picks: [
      ["Onboarding progress", "Show my onboarding progress"],
      ["Review setup", "Review my department setup"],
      ["Setup help", "Help me with setup"],
    ] },
  { id: "health", label: "Department Health", icon: HeartPulse, description: "See completed training, hours by shift, and what needs attention.", placeholder: "Ask about department training…",
    picks: [
      ["Training snapshot", TRAINING_SNAPSHOT],
      ["Needs attention", "Who needs my attention?"],
      ["Pending evaluations", "Where are pending evaluations?"],
      ["Expiring credentials", "Which credentials are expiring?"],
    ] },
  { id: "tools", label: "Training Tools", icon: Wrench, description: "Draft materials for your next training session. You review and save them.", placeholder: "What would you like to draft?",
    picks: [
      ["Training Sheet template", "Draft a training sheet template"],
      ["Skill checklist", "Draft a skill checklist"],
      ["Improve training program", "Improve my training program"],
    ] },
  { id: "help", label: "How To", icon: BookOpen, description: "Get a quick answer about using Responder Roadmap.", placeholder: "How do I use Roadmap?",
    picks: [
      ["Create a Task Book", "How do I create a Task Book?"],
      ["Task Books vs. Assignments", "What’s the difference between a Task Book and an Assignment?"],
    ] },
] as const;

export function ResponderAiDesk() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>("setup");
  const [drafts, setDrafts] = useState<Partial<Record<Category, string>>>({});
  const [conversations, setConversations] = useState<Partial<Record<Category, Message[]>>>({});
  const pendingRequests = useRef(new Set<Category>());
  const launcher = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const answerArea = useRef<HTMLDivElement>(null);
  const section = CATEGORIES.find(item => item.id === category)!;
  const question = drafts[category] ?? "";
  const messages = conversations[category] ?? [];
  const lastMessage = messages.at(-1);
  const busy = Boolean(lastMessage && !lastMessage.answer && !lastMessage.error);

  useEffect(() => {
    let active = true;
    api<Session>("auth/me").then((session) => {
      if (!active) return;
      setRole(session.role);
      if (session.role !== "TRAINING_OFFICER" && session.role !== "DEPARTMENT_ADMINISTRATOR") return;
      try {
        if (sessionStorage.getItem("responder-ai-registration-welcome") === "1") {
          sessionStorage.removeItem("responder-ai-registration-welcome");
          setWelcome(true);
          setOpen(true);
        }
      } catch { /* Manual help remains available. */ }
    }).catch(() => { if (active) setRole(null); });
    return () => { active = false; };
  }, []);

  useEffect(() => { if (open) closer.current?.focus(); }, [open]);
  useEffect(() => {
    const latest = answerArea.current?.lastElementChild;
    if (lastMessage && answerArea.current && latest instanceof HTMLElement) answerArea.current.scrollTop = latest.offsetTop;
  }, [lastMessage, category, open]);

  if (role !== "TRAINING_OFFICER" && role !== "DEPARTMENT_ADMINISTRATOR") return null;

  function close(restoreFocus = true) {
    setWelcome(false);
    setOpen(false);
    if (restoreFocus) launcher.current?.focus();
  }

  async function ask(target: Category, text: string, clearDraft = false) {
    const q = text.trim();
    if (!q || pendingRequests.current.has(target)) return;
    pendingRequests.current.add(target);
    if (clearDraft) setDrafts(current => ({ ...current, [target]: "" }));
    setConversations(current => ({ ...current, [target]: [...(current[target] ?? []), { question: q }] }));
    function finish(result: Pick<Message, "answer" | "error">) {
      setConversations(current => ({ ...current, [target]: [...(current[target] ?? []).slice(0, -1), { question: q, ...result }] }));
    }
    try {
      const answer = await api<Answer>("ai/ask", { method: "POST", body: JSON.stringify({ question: q, page: pathname }) });
      finish({ answer });
    } catch (err) {
      finish({ error: err instanceof ApiError && ![502, 503].includes(err.status) ? err.message : AI_UNAVAILABLE_MESSAGE });
    } finally {
      pendingRequests.current.delete(target);
    }
  }

  function choose(target: Category) {
    setCategory(target);
    if (target === "health" && !conversations.health?.length) void ask("health", TRAINING_SNAPSHOT);
  }

  return (
    <>
      <button ref={launcher} type="button" onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-40 inline-flex min-h-12 items-center gap-2 rounded-full bg-navy-900 px-4 text-sm font-semibold text-white shadow-lg hover:bg-navy-800 print:hidden"
        aria-haspopup="dialog" aria-expanded={open}>
        <MessageCircle size={18} aria-hidden="true" /> Ask Responder AI
      </button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-end bg-navy-950/40 p-2 sm:p-4 lg:p-6 print:hidden">
          <div role="dialog" aria-modal="true" aria-label="Ask Responder AI" onKeyDown={event => {
            if (event.key === "Escape") { event.stopPropagation(); close(); }
            if (event.key === "Tab") {
              const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], textarea:not(:disabled)"));
              const first = controls[0], last = controls.at(-1);
              if (first && last && (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
              }
            }
          }} className="flex h-[calc(100dvh-1rem)] sm:h-[min(46rem,94dvh)] w-full max-w-2xl min-w-0 flex-col overflow-hidden rounded-xl border border-navy-200 bg-white shadow-2xl">
            <header className="flex shrink-0 items-start justify-between gap-2 border-b border-navy-100 px-3 py-2 sm:px-4 sm:py-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-fire">Responder AI</div>
                <h2 className="display text-base font-bold text-navy-900 sm:text-xl">Training Officer Assistant & Help Desk</h2>
                <p className="text-xs text-navy-600 max-[360px]:hidden">AI assists. Humans approve.</p>
              </div>
              <button ref={closer} type="button" className="inline-grid min-h-11 min-w-11 place-items-center rounded-md text-navy-700 hover:bg-navy-50" onClick={() => close()} aria-label="Close Responder AI"><X size={18} /></button>
            </header>
            {welcome ? (
              <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-4">
                <section aria-labelledby="responder-ai-welcome" className="space-y-3 rounded-lg border border-navy-200 bg-navy-50 p-4 text-sm text-navy-800">
                      <div className="flex items-center gap-2 text-fire"><MessageCircle size={22} /><span className="text-xs font-bold uppercase tracking-wide">Your department setup assistant</span></div>
                      <h3 id="responder-ai-welcome" className="text-xl font-bold text-navy-900">Meet Responder AI</h3>
                      <p>Welcome to Responder Roadmap! I’m your built-in Training Officer assistant and help desk. You can ask me questions in plain language at any time.</p>
                      <ul className="list-disc space-y-1 pl-5">
                        <li>Guide you through department setup and adding members.</li>
                        <li>Review your existing setup and recommend improvements.</li>
                        <li>Help organize training categories, CE and grading systems.</li>
                        <li>Draft Training Sheet templates and skill checklists.</li>
                        <li>Explain workflows and help identify items needing attention.</li>
                      </ul>
                      <p className="font-semibold">Start with your five setup milestones, from department configuration to your first approved Training Sheet and member record review.</p>
                      <p className="text-xs">You remain in control. I cannot approve training, award credit or sign evaluations for you.</p>
                      <button type="button" disabled={busy} onClick={() => { setWelcome(false); void ask("setup", "Show my onboarding progress"); }} className="min-h-11 w-full rounded-md bg-navy-900 px-3 py-2 font-semibold text-white">Guide me through setup</button>
                      <button type="button" onClick={() => close()} className="min-h-11 w-full rounded-md border border-navy-200 bg-white px-3 py-2 font-semibold text-navy-800">Explore on my own</button>
                      <p className="text-xs">Find me again using Ask Responder AI in the bottom-right corner.</p>
                    </section>
              </div>
            ) : (
              <>
                <nav aria-label="Responder AI categories" className="grid shrink-0 grid-cols-2 gap-1.5 border-b border-navy-100 bg-navy-50 p-2 sm:grid-cols-4 sm:px-4">
                  {CATEGORIES.map(({ id, label, icon: Icon }) => (
                    <button key={id} type="button" aria-pressed={category === id} onClick={() => choose(id)}
                      className={`flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-1.5 text-center text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fire ${category === id ? "border-navy-900 bg-navy-900 text-white" : "border-navy-200 bg-white text-navy-800 hover:border-fire"}`}>
                      <Icon size={15} className="shrink-0" aria-hidden="true" /> {label}
                    </button>
                  ))}
                </nav>
                <section aria-label={section.label} className="flex min-h-0 flex-1 flex-col">
                  <div className="shrink-0 border-b border-navy-100 px-3 py-2 sm:px-4">
                    <h3 className="text-sm font-bold text-navy-900">{section.label}</h3>
                    <p className="mb-2 text-xs text-navy-600 max-[360px]:hidden">{section.description}</p>
                    <div role="group" aria-label={section.label + " quick picks"} className="mt-1 grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                      {section.picks.map(([label, prompt]) => (
                        <button key={label} type="button" disabled={busy} onClick={() => void ask(category, prompt)}
                          className="min-h-10 rounded-lg border border-navy-200 bg-white px-2.5 text-left text-xs font-semibold text-navy-800 hover:border-fire hover:bg-navy-50 disabled:opacity-50">{label}</button>
                      ))}
                    </div>
                  </div>
                  <div ref={answerArea} className="relative min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-2 sm:px-4" role="log" aria-label={section.label + " answers"}>
                    {messages.length === 0 ? <p className="rounded-lg border border-dashed border-navy-200 px-3 py-3 text-sm text-navy-600">Pick a question above or type your own. The answer will appear here.</p> : null}
                    {messages.map((item, index) => (
                      <article key={index} className="min-w-0 rounded-lg border border-navy-200 bg-navy-50 p-3 text-sm text-navy-800">
                        <p className="pb-1 text-xs font-bold text-navy-700 [overflow-wrap:anywhere]">{item.question}</p>
                        {item.answer ? <p className="whitespace-pre-line [overflow-wrap:anywhere]">{item.answer.answer}</p>
                          : item.error ? <p role="alert" className="text-danger">{item.error}</p>
                          : <p role="status" className="text-navy-600">Checking…</p>}
                        {item.answer?.links.length ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {item.answer.links.map(link => <Link key={link.href + link.label} href={link.href} onClick={() => close(false)} className="inline-flex min-h-10 items-center rounded-md bg-white px-2 text-xs font-semibold text-fire underline">{link.label}</Link>)}
                          </div>
                        ) : null}
                      </article>
                    ))}
                  </div>
                </section>
                <form className="flex shrink-0 items-end gap-2 border-t border-navy-100 px-3 py-2 sm:px-4" onSubmit={event => {
                  event.preventDefault();
                  void ask(category, question, true);
                }}>
                  <TextArea value={question} onChange={event => { const value = event.target.value; setDrafts(current => ({ ...current, [category]: value })); }}
                    rows={1} maxLength={2000} className="min-h-11 min-w-0 flex-1 resize-none rounded-md border border-navy-200 px-2 py-2 text-base text-navy-900 sm:text-sm" placeholder={section.placeholder} aria-label="Question for Responder AI" />
                  <Button type="submit" disabled={busy || !question.trim()}>Ask</Button>
                </form>
              </>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
