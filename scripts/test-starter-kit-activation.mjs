// January 4 campaign acceptance. Only run on disposable CI infrastructure.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, request } from 'playwright';
import { PrismaClient } from '@prisma/client';

const base = 'http://localhost:3000';
const expectedDb = 'postgresql://postgres:postgres@localhost:5432/responderroadmap';
assert.equal(process.env.CI, 'true', 'CI only');
assert.equal(process.env.DATABASE_URL, expectedDb, 'Refusing to use a non-CI database');
const campaign = 'starter-kit-2027';
const landing = '/register?source=starter-kit-2027&utm_source=fireopssim&utm_medium=referral&utm_campaign=starter_kit_2027';
const password = 'FictionalOnly123!';
const nonce = Date.now();
const prisma = new PrismaClient();
const sql = readFileSync(new URL('./starter-kit-conversions.sql', import.meta.url), 'utf8');
async function metrics() {
  const [r] = await prisma.$queryRawUnsafe(sql);
  return [Number(r.registered_departments), Number(r.departments_with_first_approved_sheet)];
}
async function api(client, path, method = 'GET', data, expected = 200) {
  // Chromium treats localhost as a secure context for the production Secure cookie.
  // Keep browser requests in the page rather than Playwright's separate HTTP client.
  let status, body;
  if (typeof client.evaluate === 'function') {
    ({status, body} = await client.evaluate(async ({path, method, data}) => {
      const response = await fetch('/api/v1/' + path, {
        method, credentials: 'same-origin',
        ...(data === undefined ? {} : {headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
      });
      return {status:response.status,body:await response.json()};
    }, {path,method,data}));
  } else {
    const response = await client.fetch(base + '/api/v1/' + path, {method, data});
    status = response.status();
    body = await response.json();
  }
  assert.equal(status, expected, method + ' ' + path + ': ' + JSON.stringify(body));
  return body.data;
}
const browser = await chromium.launch({headless:true});
const context = await browser.newContext({viewport:{width:390,height:844}});
const guest = await request.newContext();
try {
  // Prevent browser analytics, external calls and production writes.
  await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const before = await metrics();
  const page = await context.newPage();
  await page.goto(base + landing);
  await page.getByRole('heading', { name: 'Create your department account' }).waitFor();
  assert.match(await page.locator('body').innerText(), /free for up to five active members/i);
  await page.getByPlaceholder('Your fire department or training company').fill('Fictional Starter Kit QA ' + nonce);
  await page.locator('input[autocomplete="name"]').fill('Fictional Training Officer');
  await page.locator('input[type="email"]').fill('starter-kit-' + nonce + '@example.test');
  await page.locator('input[type="password"]').fill(password);
  const submission = page.waitForRequest(r => r.url() === base + '/api/v1/auth/register' && r.method() === 'POST');
  const registered = page.waitForResponse(r => r.url() === base + '/api/v1/auth/register' && r.request().method() === 'POST');
  await page.getByRole('button', {name:'Create free account'}).click();
  assert.equal((await submission).postDataJSON().acquisitionSource, campaign);
  const registration = await registered;
  assert.equal(registration.status(), 200);
  await page.waitForURL('**/getting-started');
  const officer = await api(page, 'auth/me');
  assert.equal(officer.role, 'DEPARTMENT_ADMINISTRATOR');
  const dept = await api(page, 'department');
  assert.equal(dept.id, officer.departmentId);
  assert.equal(dept.plan, 'FREE');
  assert.equal(dept.acquisitionSource, campaign);
  assert.deepEqual(await metrics(), [before[0]+1,before[1]]);
  console.log('PASS: real attributed registration form, free department, authenticated onboarding, registration-only conversion');
  await api(page, 'department', 'PATCH', {agencyType:'FIRE_EMS',operationalCapabilities:['EMS_BLS'],confirmAgencyProfile:true});
  // Four active members plus the registering officer; the sixth must be rejected.
  const participantIds = [];
  for (let i=1; i<=5; i++) {
    const email = 'starter-kit-member-' + nonce + '-' + i + '@example.test';
    const joined = await api(guest,'auth/register','POST',{name:'Fictional QA Member '+i,email,password,joinCode:dept.joinCode});
    assert.equal(joined.approvalPending,true);
    const {members} = await api(page,'members?status=PENDING');
    const pending = members.find(m => m.email === email);
    assert.ok(pending);
    const approval = await api(page,'members/'+pending.id+'/approve','POST',{approve:true},i===5 ? 409 : 200);
    if (i !== 5) {
      assert.equal(approval.status,'ACTIVE');
      participantIds.push(pending.id);
    }
  }
  assert.equal((await api(page,'members?status=ACTIVE')).members.length,5);
  assert.deepEqual(await metrics(), [before[0]+1,before[1]]);
  console.log('PASS: 5 active seats (including officer), sixth rejected, join requests do not count as department conversions');
  const setup = await api(page,'classes/setup');
  assert.ok(setup.proctors.some(p=>p.userId===officer.userId));
  const sheet = await api(page,'classes','POST',{
    title:'January 4 - Department safety and accountability (fictional QA)',
    classType:'GENERAL',trainingCategory:'COMPANY',startsAt:'2027-01-04T18:00:00-07:00',
    proctorUserIds:[officer.userId],membershipIds:participantIds,selfRegistration:false
  },201);
  assert.equal(sheet.roster.length,4);
  const path = 'classes/'+sheet.id;
  await api(page,path+'/approve','POST',{},409);
  for (const row of sheet.roster) await api(page,path+'/roster/'+row.id,'POST',{attendance:'PRESENT'});
  const doc = await api(page,path+'/documentation','PATCH',{
    endsAt:'2027-01-04T19:00:00-07:00',creditHours:1,location:'Fictional training station',
    station:'QA',shift:'A',notes:'Fictional test only. Accountability tabletop: simulated crew arrival and reassignment. No operational traffic or actual credit.'
  });
  assert.equal(doc.creditHours,1);
  assert.equal((await api(page,path+'/close-validation')).canClose,true);
  assert.deepEqual(await metrics(), [before[0]+1,before[1]]);
  const approved = await api(page,path+'/approve','POST',{});
  assert.equal(approved.status,'COMPLETE');
  assert.equal(approved.rmsStatus,'AWAITING_ENTRY');
  assert.ok(approved.instructorApprovedAt);
  assert.deepEqual(await metrics(), [before[0]+1,before[1]+1]);
  await api(page,path+'/approve','POST',{});
  assert.deepEqual(await metrics(), [before[0]+1,before[1]+1]);
  const history = await api(page,'members/'+participantIds[0]+'/training-history?start=2027-01-04&end=2027-01-05');
  assert.ok(history.records.some(r=>r.id===sheet.id && r.hours===1 && r.attendance==='PRESENT'));
  console.log('PASS: prior approval refused, instructor-approved first Training Sheet, member history, conversion counted exactly once. No RMS entry or production mutation.');
} finally {
  await guest.dispose();
  await browser.close();
  await prisma.$disconnect();
}
