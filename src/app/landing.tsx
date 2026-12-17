import { TaskBookDemo } from "./TaskBookDemo";
import Image from "next/image";
import styles from "./landing.module.css";
import { BrandLockup } from "@/components/brand";
import { TrackedLink } from "@/components/marketing/TrackedLink";

const APP_STORE_URL = "https://apps.apple.com/us/app/responder-roadmap/id6800092347";
const HOMEPAGE_APP_STORE_URL = `${APP_STORE_URL}?utm_source=responderroadmap&utm_medium=website&utm_campaign=personal_app&utm_content=homepage_hero`;

export function LandingPage() {
  return (
    <div className={styles.home}>
      <header className={styles.wrap}>
        <BrandLockup size={36} invert={false} compactOnMobile />
        <nav aria-label="Product sections">
          <a href="#workflow">Task Books</a>
          <a href="#training">Training Sheets</a>
          <a href="#platform">Department tools</a>
          <a href="#views">iPhone app</a>
          <a href="/pricing">Pricing</a>
        </nav>
        <a href="/login">Log in</a>
      </header>

      <main>
        <section className={styles.hero}>
          <div>
            <p className={styles.label}>Department qualification tracking</p>
            <h1>Digital Task Books <span>for Fire &amp; EMS</span></h1>
            <p><strong>Responder Roadmap is not an RMS.</strong> Use it alongside your records management system to track skills, sign-offs and crew qualifications.</p>
            <div className={styles.actions}>
              <TrackedLink href="/register?source=homepage" event="signup_clicked" className={styles.button}>Create Free Account</TrackedLink>
              <a href="#workflow" className={styles.tryBook}>Try a Task Book <span aria-hidden="true">↓</span></a>
            </div>
            <p className={styles.free}>Free for up to five active members. No credit card required.</p>
            <div className={styles.shortcuts}>
              <TrackedLink href="/demo" event="homepage_demo_clicked">Try the department demo</TrackedLink>
              <a href="/pricing">Pricing</a>
              <TrackedLink href={HOMEPAGE_APP_STORE_URL} event="homepage_iphone_app_clicked">
                Get the iPhone app
              </TrackedLink>
            </div>
          </div>
        </section>

        <section id="workflow" className={styles.band} aria-labelledby="demo-title">
          <div className={styles.split}>
            <div>
              <p className={styles.label}>60-second demo · Engine 24</p>
              <h2 id="demo-title">Driver / Operator Task Book</h2>
              <p>Is Reyes cleared to drive? You’re the evaluator. Review the last check ride, then see what the training officer still needs to approve.</p>
              <p className={styles.disclaimer}>Fictional record. No login required. Nothing is saved.</p>
            </div>
            <TaskBookDemo />
          </div>
        </section>

        <section id="training" className={styles.split}>
          <div>
            <p className={styles.label}>Training Sheets</p>
            <h2>One roster for the whole drill.</h2>
            <p>Start a class from a saved template. Add members from your roster or let them scan a QR code when they arrive.</p>
            <p>Give each skill station a checklist and a proctor. Record individual scores, attendance and continuing education hours, then approve the sheet. Your department uses the completed sheet to enter training in its existing RMS.</p>
          </div>
          <div className={styles.sheet}>
            <p className={styles.label}>Sample Training Sheet</p>
            <h3>EMS skills night</h3>
            <p>Station 24 · B shift · 18:00–20:00</p>
            <dl>
              <div><dt>Attendance</dt><dd>8 of 9 present</dd></div>
              <div><dt>Patient assessment</dt><dd>8 passed</dd></div>
              <div><dt>Airway skills</dt><dd>7 passed, 1 retest</dd></div>
              <div><dt>CE categories</dt><dd>Medical 1 hr · Airway 1 hr</dd></div>
            </dl>
            <p>Instructor note</p>
            <blockquote>Schedule an airway retest and a makeup session for the member who missed class.</blockquote>
          </div>
        </section>

        <section id="platform" className={styles.split}>
          <div>
            <p className={styles.label}>Department dashboard</p>
            <h2>What’s left to do?</h2>
            <p>Open the Training Command Center to see overdue work, expiring credentials, unsigned evaluations and unfinished Training Sheets.</p>
            <p>After EMS skills night, assign the retest to one member and the makeup session to another. Everyone else keeps their completed record.</p>
            <TrackedLink href="/demo" event="homepage_demo_clicked">Explore the department demo →</TrackedLink>
          </div>
          <div>
            <details open>
              <summary>Assignments and follow-up</summary>
              <p>Choose a template, set a due date and assign work to a member, a shift or the whole department. Review submitted evidence and see who still owes a requirement.</p>
            </details>
            <details>
              <summary>Evaluations and approved roles</summary>
              <p>Assign authorized evaluators and check who’s waiting for review. Evaluators can sign a skill or return it for more practice. See who the department has approved for each role and what others still need.</p>
            </details>
            <details>
              <summary>Certifications and renewals</summary>
              <p>Review certificates submitted by members. Find missing expiration dates, upcoming renewals and expired credentials before the next shift.</p>
            </details>
            <details>
              <summary>Training hours and skill gaps</summary>
              <p>Set annual targets by training area. Compare hours by shift, check individual skill histories and see who needs more practice before planning the next drill.</p>
            </details>
            <details>
              <summary>Reports and RMS entry</summary>
              <p>Your RMS remains the official record. Print reports, save a PDF or export a CSV from Roadmap. Your team handles RMS entry separately. Roadmap does not automatically sync records to your RMS.</p>
            </details>
            <details>
              <summary>Rosters, permissions and audit history</summary>
              <p>Invite one member, approve join-code requests or import an academy roster. Organize members by station and shift, set instructor and evaluator permissions and review changes in the audit history.</p>
            </details>
            <details>
              <summary>Templates and training resources</summary>
              <p>Import a Task Book PDF, build your own or start from a template. Set the number of repetitions and track dated sign-offs. Reuse Assignments and Training Sheets across recruit classes. Save grading systems, checklists and CE categories. Find drills and study material through FireOpsSim and EMSCodeSim.</p>
            </details>
            <details>
              <summary>Responder AI help desk</summary>
              <p>Training officers and department administrators can ask for a setup review, get help using the dashboard or draft a Training Sheet and skill checklist. Your evaluators make the sign-off decisions.</p>
            </details>
          </div>
        </section>

        <section id="views" className={styles.split}>
          <div>
            <p className={styles.label}>Member app</p>
            <h2>Bring your Task Book to the drill.</h2>
            <p>Log a skill and request a signature from your phone. Your training officer sees the same record on the department dashboard.</p>
            <p>Join a class by QR code, check your assignments and keep track of upcoming renewals.</p>
            <h3>Using Roadmap on your own?</h3>
            <p>No department code is needed. Choose a career goal, build a personal Task Book and use Quick Log to record classes, teaching time and field experience. Keep certificates and job history together for your next promotion review.</p>
            <TrackedLink href={APP_STORE_URL} event="homepage_iphone_app_clicked">Download for iPhone ↗</TrackedLink>
          </div>
          <Image src="/showcase/dashboard-phone-artwork.jpg" alt="Responder Roadmap department dashboard and member app" width={1672} height={941} unoptimized />
        </section>

        <section className={styles.split} id="founder">
          <div>
            <p className={styles.label}>About the founder</p>
            <h2>Built by a firefighter, paramedic and instructor.</h2>
          </div>
          <div>
            <p>David Gallaher created Responder Roadmap after more than 20 years in EMS. As an instructor, he knows the difference between attending a drill and demonstrating a skill.</p>
            <p>A roster tells you who came to class. A digital Task Book shows what each member did, who signed off and what still needs practice.</p>
            <TrackedLink href="/register?source=homepage" event="signup_clicked">Create your free department account →</TrackedLink>
          </div>
        </section>

        <section id="kit" className={styles.kit}>
          <div>
            <h2>2027 Fire Department Training Starter Kit</h2>
            <p>Get 52 weeks of drills, an editable calendar, an instructor workbook and an evaluation form from FireOpsSim. No account required.</p>
          </div>
          <a href="https://fireopssim.com/2027-department-training-starter-kit.html?source=responderroadmap&amp;utm_source=responderroadmap&amp;utm_medium=website&amp;utm_campaign=starter_kit_2027">Get the free kit ↗</a>
        </section>
      </main>

      <footer className={styles.wrap}>
        <strong>Responder Roadmap</strong>
        <TrackedLink href="/register?source=homepage" event="signup_clicked">Department registration</TrackedLink>
        <a href="/pricing">Pricing</a>
        <a href="mailto:EMSCodeSim@gmail.com?subject=%5BResponder%20Roadmap%5D%20Support">EMSCodeSim@gmail.com</a>
      </footer>
    </div>
  );
}
