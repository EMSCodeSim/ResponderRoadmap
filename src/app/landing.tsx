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
          <a href="#views">Member app</a>
          <a href="#kit">Free training kit</a>
        </nav>
        <a href="/login">Log in</a>
      </header>

      <main>
        <section className={styles.hero}>
          <div>
            <p className={styles.label}>Department qualification tracking</p>
            <h1>Task Books for Fire &amp; EMS</h1>
            <p>Build a Task Book for each role. Assign it to your crew, track each skill, and see which sign-offs are still missing.</p>
            <div className={styles.actions}>
              <TrackedLink href="/demo" event="homepage_demo_clicked" className={styles.button}>
                Try the department demo <span aria-hidden="true">→</span>
              </TrackedLink>
              <TrackedLink href={HOMEPAGE_APP_STORE_URL} event="homepage_iphone_app_clicked">
                Get the iPhone app
              </TrackedLink>
            </div>
          </div>
          <div className={styles.example}>
            <Image src="/engine-24.svg" width={800} height={360} priority unoptimized alt="Side elevation of Engine 24, a red and white pumper" />
            <a href="#workflow">View a sample Task Book <span aria-hidden="true">↓</span></a>
          </div>
        </section>

        <section id="workflow" className={styles.band}>
          <div className={styles.split}>
            <div>
              <p className={styles.label}>Engine 24 · Sample record</p>
              <h2>Driver / Operator Task Book</h2>
              <p>Reyes finished all three check rides on Engine 24. The last ride still needs an evaluator’s signature before the department can approve the qualification.</p>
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

        <section id="platform" className={styles.split}>
          <div>
            <p className={styles.label}>Department dashboard</p>
            <h2>What’s left to do?</h2>
            <p>Check outstanding evaluations, unfinished Training Sheets and expiring credentials before the next shift.</p>
            <TrackedLink href="/demo" event="homepage_demo_clicked">Explore the department demo →</TrackedLink>
          </div>
          <div>
            <details open>
              <summary>Task Books and Assignments</summary>
              <p>Set the skills your department requires. If a driver needs three check rides, keep a separate date and evaluator signature for each one.</p>
            </details>
            <details>
              <summary>Training Sheets</summary>
              <p>Start with a department template. Have the crew scan a QR code to join, then record attendance, skill scores and CE hours. Finish the sheet with the details you need for your RMS.</p>
            </details>
            <details>
              <summary>Evaluations and qualifications</summary>
              <p>Evaluators can sign a skill or send it back for more practice. Training officers can review the member’s record before approving a qualification.</p>
            </details>
          </div>
        </section>

        <section id="views" className={styles.split}>
          <div>
            <p className={styles.label}>Member app</p>
            <h2>Bring your Task Book to the drill.</h2>
            <p>Log a skill and request a signature from your phone. Your training officer sees the same record on the department dashboard.</p>
            <p>Working on your own? Keep your certifications, classes and career history together without a department code.</p>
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
        <a href="mailto:EMSCodeSim@gmail.com?subject=%5BResponder%20Roadmap%5D%20Support">EMSCodeSim@gmail.com</a>
      </footer>
    </div>
  );
}
