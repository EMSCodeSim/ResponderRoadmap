// Isolated CI only: ISO recorded-credit report and authenticated dashboard acceptance.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = 'http://localhost:3000';
assert.equal(process.env.CI, 'true');
assert.equal(process.env.DATABASE_URL, 'postgresql://postgres:postgres@localhost:5432/responderroadmap', 'Refusing non-CI database');
const password = 'FictionalOnly123!';
const nonce = Date.now();
const browser = await chromium.launch({headless:true});
async function newPage(width=390) {
  const ctx=await browser.newContext({viewport:{width,height:844}});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  const page=await ctx.newPage();
  await page.goto(base+'/login');
  return page;
}
async function api(page,path,method='GET',data,expected=200) {
  const r=await page.evaluate(async ({path,method,data})=>{
    const response=await fetch('/api/v1/'+path,{
      method,credentials:'same-origin',
      ...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    });
    return {status:response.status,body:await response.json()};
  }, {path,method,data});
  assert.equal(r.status,expected,method+' '+path+': '+JSON.stringify(r.body));
  return r.body.data;
}
async function createAgency(page,agencyType,suffix) {
  await api(page,'auth/register','POST',{
    name:'Fictional QA Officer '+suffix,email:'iso-qa-officer-'+nonce+'-'+suffix+'@example.test',
    password,organizationName:'Fictional ISO QA '+suffix
  });
  const officer=await api(page,'auth/me');
  assert.equal(officer.role,'DEPARTMENT_ADMINISTRATOR');
  await api(page,'department','PATCH',{agencyType,operationalCapabilities:['EMS_BLS'],confirmAgencyProfile:true});
  return {officer,department:await api(page,'department')};
}
try {
  const page=await newPage();
  const member=await newPage();
  const unrelated=await newPage();
  const now=new Date();
  const start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,15,18));
  const end=new Date(start.getTime()+2*3600000);
  const period=start.toISOString().slice(0,7);
  const {officer,department}=await createAgency(page,'FIRE_EMS','Fire');
  const email='iso-qa-member-'+nonce+'@example.test';
  await api(member,'auth/register','POST',{name:'Fictional ISO QA Student',email,password,joinCode:department.joinCode});
  const pending=(await api(page,'members?status=PENDING')).members.find(m=>m.email===email);
  assert.ok(pending);
  await api(page,'members/'+pending.id+'/approve','POST',{approve:true});
  const endpoint='reports/iso-training-readiness?period='+period;
  const blank=await api(page,endpoint);
  assert.equal(blank.applicable,true);
  assert.equal(blank.summary.members,2);
  assert.equal(blank.rows.find(r=>r.id===pending.id).company.actual,0);
  const sheet=await api(page,'classes','POST',{
    title:'Fictional ISO company training QA',classType:'GENERAL',trainingCategory:'COMPANY',
    startsAt:start.toISOString(),proctorUserIds:[officer.userId],membershipIds:[pending.id],selfRegistration:false
  },201);
  const path='classes/'+sheet.id;
  await api(page,path+'/roster/'+sheet.roster[0].id,'POST',{attendance:'PRESENT'});
  await api(page,path+'/documentation','PATCH',{
    endsAt:end.toISOString(),creditHours:2,location:'Fictional QA station',station:'QA',shift:'A',notes:'Fictional CI record, no official credit.'
  });
  assert.equal((await api(page,endpoint)).rows.find(r=>r.id===pending.id).company.actual,0,'Unapproved class must not add hours');
  assert.equal((await api(page,path+'/approve','POST',{})).status,'COMPLETE');
  const report=await api(page,endpoint);
  const student=report.rows.find(r=>r.id===pending.id);
  assert.equal(student.company.actual,2);
  assert.equal(student.company.met,false);
  assert.equal(student.coreMet,false);
  assert.equal(report.rows.find(r=>r.id!==pending.id).company.actual,0);
  assert.equal(report.summary.members,2);
  assert.equal(report.summary.coreMet,0);
  // Verify an ordinary member is denied even when requesting an authorized period.
  await api(member,'auth/login','POST',{email,password});
  await api(member,endpoint,'GET',undefined,403);
  // A distinct EMS-only agency never receives fire/ISO member results.
  await createAgency(unrelated,'EMS','EMS');
  assert.deepEqual(await api(unrelated,endpoint),{applicable:false});
  // Verify the actual dashboard UI at phone and desktop widths using the isolated account.
  await page.goto(base+'/dashboard');
  const card=page.locator('#iso-training-requirements');
  await card.waitFor();
  await card.getByLabel('Reporting month').selectOption(period);
  await card.getByText(/Approved Training Sheets with present attendance/).waitFor();
  await card.getByText('Review member progress',{exact:true}).click();
  const row=card.locator('li').filter({has:page.getByRole('link',{name:'Fictional ISO QA Student',exact:true})}).first();
  await row.getByText('2 / 16 h',{exact:true}).waitFor();
  assert.match(await card.innerText(),/not official ISO credit/);
  for (const width of [390,1440]) {
    await page.setViewportSize({width,height:844});
    assert.equal(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true,'ISO card horizontal overflow at '+width);
    assert.equal(await row.getByText('2 / 16 h',{exact:true}).isVisible(),true);
  }
  console.log('PASS: isolated ISO report excludes unapproved credit, includes zero-hour member, denies member access and non-fire agencies, and displays recorded hours on phone and desktop dashboard.');
} finally {await browser.close();}
