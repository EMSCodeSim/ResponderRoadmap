import Script from 'next/script';
import type { Metadata } from "next";
import "./globals.css";
import "./control-fixes.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://responderroadmap.com"),
  title: {
    default: "Fire Department Qualification & Training Software | Responder Roadmap",
    template: "%s | Responder Roadmap",
  },
  description:
    "Track Fire & EMS qualifications, competencies, Task Books, evaluations, credentials, and training readiness with human-approved records.",
  keywords: [
    "firefighter task book",
    "digital firefighter task book",
    "fire department training software",
    "EMS training software",
    "firefighter skills checklist",
    "fire department qualification tracking",
    "firefighter sign off app",
    "probationary firefighter task book",
    "driver operator task book",
    "fire officer task book",
  ],
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    url: "https://responderroadmap.com/",
    siteName: "ResponderRoadmap",
    title: "Fire Department Qualification & Training Software | Responder Roadmap",
    description:
      "Create Task Books and Assignments, manage evaluations, and see what needs attention — built for Fire & EMS training.",
  },
  twitter: {
    card: "summary",
    title: "Fire Department Qualification & Training Software | Responder Roadmap",
    description:
      "Digital Task Books, Assignments, evaluations, and training progress for Fire & EMS departments.",
  },
  category: "Fire and EMS training software",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "ResponderRoadmap",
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

  return (
    <html lang="en">
      <body className="antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
        <Script id="rbc-public-pilot" strategy="afterInteractive">{"// Responder Business Center pilot: public content only.\n(function () {\n  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true) return;\n  if (!/^\\/(?:pricing|digital-firefighter-task-books|ems-career-log-app|fire-department-training-tracker|firefighter-career-record-app|firefighter-task-book-software|probationary-firefighter-task-book|training-captain-software)?\\/?$/.test(location.pathname)) return;\n  if (window.__rbcPilotLoaded) return;\n  window.__rbcPilotLoaded = true;\n  const tagged = new URLSearchParams(location.search).get('rbc_campaign');\n  const valid = value => typeof value === 'string' && (/^rbc[.]personal_roadmap[.](instagram|facebook|linkedin|newsletter|classroom)$/.test(value) || new RegExp('^rbc[.]responderroadmap[.]c[0-9]{1,16}[.](instagram|facebook|linkedin|youtube|tiktok) { return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join(''); }\n  function getId(key) { try { let id = sessionStorage.getItem(key); if (!id || !/^[a-f0-9-]{16,64}$/i.test(id)) { id = freshId(); sessionStorage.setItem(key,id); } return id; } catch { return freshId(); } }\n  const sessionId = getId('rbc-session');\n  const visitorId = getId('rbc-visitor-'+new Date().toISOString().slice(0,10));\n  let referrer = ''; try { referrer = new URL(document.referrer).origin; } catch {}\n  const endpoint = 'https://responderbusinesscenter.netlify.app/api/collect';\n  function send(event) {\n    const payload = JSON.stringify({site:'responderroadmap',event,path:location.pathname,sessionId,visitorId,referrer,campaign});\n    fetch(endpoint,{method:'POST',mode:'cors',credentials:'omit',keepalive:true,headers:{'Content-Type':'text/plain;charset=UTF-8'},body:payload})\n      .then(r => { if (!r.ok) console.warn('RBC collection status:',r.status); })\n      .catch(() => console.warn('RBC collection unavailable'));\n  }\n  send('page_view');\n  document.addEventListener('click',e => {\n    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;\n    if (!a) return;\n    let u; try { u = new URL(a.href); } catch { return; }\n    const host = u.hostname.replace(/^www\\./,'');\n    if (a.hasAttribute('download') || host === 'apps.apple.com' || host === 'play.google.com') send('download_click');\n\n  },true);\n})();\n"}</Script>
        {children}
      </body>
    </html>
  );
}
).test(value));\n  let campaign = valid(tagged) ? tagged : null;\n  try { const key='rbc-campaign-responderroadmap'; if(campaign) sessionStorage.setItem(key,campaign); else {const saved=sessionStorage.getItem(key);if(valid(saved))campaign=saved;} } catch {}\n  function freshId() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join(''); }\n  function getId(key) { try { let id = sessionStorage.getItem(key); if (!id || !/^[a-f0-9-]{16,64}$/i.test(id)) { id = freshId(); sessionStorage.setItem(key,id); } return id; } catch { return freshId(); } }\n  const sessionId = getId('rbc-session');\n  const visitorId = getId('rbc-visitor-'+new Date().toISOString().slice(0,10));\n  let referrer = ''; try { referrer = new URL(document.referrer).origin; } catch {}\n  const endpoint = 'https://responderbusinesscenter.netlify.app/api/collect';\n  function send(event) {\n    const payload = JSON.stringify({site:'responderroadmap',event,path:location.pathname,sessionId,visitorId,referrer});\n    fetch(endpoint,{method:'POST',mode:'cors',credentials:'omit',keepalive:true,headers:{'Content-Type':'text/plain;charset=UTF-8'},body:payload})\n      .then(r => { if (!r.ok) console.warn('RBC collection status:',r.status); })\n      .catch(() => console.warn('RBC collection unavailable'));\n  }\n  send('page_view');\n  document.addEventListener('click',e => {\n    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;\n    if (!a) return;\n    let u; try { u = new URL(a.href); } catch { return; }\n    const host = u.hostname.replace(/^www\\./,'');\n    if (a.hasAttribute('download') || host === 'apps.apple.com' || host === 'play.google.com') send('download_click');\n\n  },true);\n})();\n"}</Script>
        {children}
      </body>
    </html>
  );
}
