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
          <a href="#kit">Free training kit</a>
        </nav>
        <a href="/login">Log in</a>
      </header>

      <main>
        <section className={styles.hero}>
          <div>
            <p className={styles.label}>Department qualification tracking</p>
            <h1>Task Books for Fire &amp; EMS</h1>
            <p>Track each skill and sign-off in a digital Task Book. Run drills, record CE hours and see who’s qualified for each role on your crew.</p>
            <div className={styles.actions}>
              <TrackedLink href="/demo" event="homepage_demo_clicked" className={styles.button}>
                Try the department demo <span aria-hidden="true">→</span>
              </TrackedLink>
              <TrackedLink href={HOMEPAGE_APP_STORE_URL} event="homepage_iphone_app_clicked">
                Get the iPhone app
              </TrackedLink>
            </div>
            <div className={styles.shortcuts}>
              <a href="#workflow">View a sample Task Book <span aria-hidden="true">↓</span></a>
              <a href="#platform">Department tools <span aria-hidden="true">↓</span></a>
            </div>
          </div>
        </section>

        <section id="workflow" className={styles.band}>
          <div className={styles.split}>
            <div>
              <p className={styles.label}>Engine 24 · Sample record</p>
              <h2>Driver / Operator Task Book</h2>
              <p>Start with a template, import your department’s PDF or build a Task Book from scratch. Set the number of times each skill must be demonstrated and keep a dated sign-off for each attempt.</p>
              <p>Reyes finished three check rides. The last one still needs an evaluator’s signature before the department can approve the qualification.</p>
            </div>
            <div className={styles.record}>
              <h3>A. Reyes <small>Engine 24</small></h3>
              <dl>
                <div><dt>Apparatus inspection</dt><dd>Signed off</dd></div>
                <div><dt>Cone course</dt><dd>Signed off</dd></div>
                <div><dt>Check rides 1 and 2</dt><dd>Signed off</dd></div>
                <div><dt>Check ride 3 of 3</dt><dd>Awaiting review</dd></div>
                <div><dt>Qualification</dt><dd>Pending</dd></div>
              </dl>
            </div>
          </div>
        </section>

        <section id="training" className={styles.split}>
          <div>
            <p className={styles.label}>Training Sheets</p>
            <h2>One roster for the whole drill.</h2>
            <p>Start a class from a saved template. Add members from your roster or let them scan a QR code when they arrive.</p>
            <p>Give each skill station a checklist and a proctor. Record individual scores, attendance and continuing education hours, then approve the sheet for entry into your RMS.</p>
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
              <p>Review completed Training Sheets for entry into your records management system (RMS). Print reports, save a PDF or export CSV files for training hours, qualifications and certification reviews.</p>
            </details>
            <details>
              <summary>Rosters, permissions and audit history</summary>
              <p>Invite one member, approve join-code requests or import an academy roster. Organize members by station and shift, set instructor and evaluator permissions and review changes in the audit history.</p>
            </details>
            <details>
              <summary>Templates and training resources</summary>
              <p>Reuse Task Books, Assignments and Training Sheets across recruit classes. Save grading systems, checklists and CE categories. Find drills and study material through FireOpsSim and EMSCodeSim.</p>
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
        <a href="/register">Department registration</a>
        <a href="mailto:EMSCodeSim@gmail.com?subject=%5BResponder%20Roadmap%5D%20Support">EMSCodeSim@gmail.com</a>
      </footer>
    </div>
  );
}
