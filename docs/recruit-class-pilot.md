# Recruit class pilot: from field practice to a verified record

Run this with fictional users in an isolated department before bringing in a recruit class. Use the department's approved lesson plan, competency criteria, assessor rules, and RMS process for real training. This pilot checks the software, not whether a recruit is qualified.

## One class, three roles

Use one short skills class with a single published requirement. A designated user acts as the training officer (not department administrator), one as the evaluator (not the instructor), and two as recruits. Use separate accounts and devices or browser profiles, not a shared administrator session. Record the web release, installed mobile version, and department time zone in the pilot notes.

| Role | What to do | What must happen |
| --- | --- | --- |
| Training officer | Create a **Quick Training** draft with a title and start time. Leave QR off and the roster empty. | The draft saves. Reopening shows the same local start time. It cannot be closed while the roster or proctor is missing. |
| Training officer | Add the approved proctor, open QR registration, and add the second fictional recruit to the roster. | QR is available only after opening registration. The roster shows each fictional user once. |
| Recruit | Sign in to the mobile app as the member and scan the training QR. Scan it again. | Both scans point to the same class. The second scan does not create another enrollment. Registration is not attendance or credit. |
| Training officer or assigned instructor | Start the class, mark both fictional recruits present, record one Pass and one Fail, and add a correction note to the failed skill. Enter actual end time and required documentation. | Both results are saved separately. Approval is blocked while required fields or evaluations are missing. Only the preparer/instructor role that is authorized for this class can record results. |
| Training officer | Approve the Training Sheet and open the print report and CSV before marking RMS entry. | The class is complete and awaiting RMS. The export has one record for each recruit in this one-skill test, the exact duration, correct outcomes, and the failed skill's correction note. The print report has readable labels, not a raw data block. |
| Recruit | Open the assigned Task Book and submit the approved result as evidence. | A recruit cannot submit someone else's result. The recruit's valid submission appears in the assigned evaluator's queue, without automatically completing the requirement. |
| Evaluator | Open the submission with the evaluator account and record the decision. | The authorized sign-off updates the member's record. If the role requires department approval, it remains awaiting that approval until an authorized officer acts. |

**RMS boundary:** Do not send fictional training to a live RMS. The automated test uses a simulated receipt in its disposable database only. During a manual rehearsal, stop at the export unless the department has a sandbox RMS and has authorized using it.

## Repeat the automated pilot

The backend CI workflow provisions disposable Postgres data and runs `scripts/smoke-continuous-department-lifecycle.sh`. It checks separate Training Officer, Member (including the mobile bearer API), and Evaluator sessions, draft and QR controls, exact timestamps, mixed outcomes, the RMS report and CSV, evidence ownership, and explicit authorization. It refuses non-local targets. To rerun locally, provision the same isolated demo database and localhost server described in [.github/workflows/ci.yml](../.github/workflows/ci.yml), then run:

```sh
BASE_URL=http://127.0.0.1:3000 bash scripts/smoke-continuous-department-lifecycle.sh
```

**What an automated pass does not prove:** QR camera behavior on iPhone or Android, offline recovery on-device, physical print layout, or how a new recruit interprets the screens without coaching. The release gate for a live class is one manual run on an installed phone with the three role accounts. Record each result as pass, fail, or not run. If anyone cannot finish without help, note the screen and exact step; rerun that step after the fix before expanding the pilot.
