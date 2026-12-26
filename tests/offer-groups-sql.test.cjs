// PostgreSQL execution and permission tests for the offer-groups migration. Dependency: @electric-sql/pglite.
const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/202610310001_offer_groups.sql'),'utf8');
const insightsMigration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/202611170001_offer_insights.sql'),'utf8');
const mailsMigration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/202612270001_offer_group_mails.sql'),'utf8');
const companiesMigration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/202612270002_offer_companies.sql'),'utf8');
const A='20000000-0000-4000-8000-00000000000a',B='20000000-0000-4000-8000-00000000000b',ADMIN='20000000-0000-4000-8000-0000000000ad';
const WA=code=>`https://chat.whatsapp.com/${code}`;
let shared;
after(async()=>{ if(shared) await shared.close(); });

async function createDB({withPlacements=true}={}){
 const db=shared || new PGlite();
 if(shared) await db.exec('reset role;drop schema if exists auth cascade;drop schema public cascade;drop role if exists anon;drop role if exists authenticated;drop role if exists service_role;create schema public;grant usage on schema public to public;');
 shared=db;
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
  create table auth.users(id uuid primary key,email text,banned_until timestamptz);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated,service_role;
  grant usage on schema public to anon,authenticated,service_role;
  create function public.is_super_admin() returns boolean language sql stable as $$select auth.uid()='${ADMIN}'::uuid$$;
  grant execute on function public.is_super_admin() to anon,authenticated;
  insert into auth.users(id,email) values('${A}','a@example.test'),('${B}','b@example.test'),('${ADMIN}','admin@example.test');`);
 if(withPlacements) await db.exec(`create table public.placements(id uuid primary key default gen_random_uuid(),user_id uuid,email text not null,name text,company text,role text,location text,joining_date date,status text not null default 'offer',offer_letter_path text,program text,source text,verified boolean not null default false);`);
 await db.exec(migration);
 await db.exec(migration); // idempotent
 await db.exec(insightsMigration);
 await db.exec(insightsMigration); // idempotent
 await db.exec(mailsMigration);
 await db.exec(mailsMigration); // idempotent
 await db.exec(companiesMigration);
 await db.exec(companiesMigration); // idempotent
 return db;
}
async function as(db,role,user=''){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);await db.exec(`set role ${role}`);}
async function claim(db,user,fields={}){
 await as(db,'service_role');
 const f={user_id:user,email:user===A?'a@example.test':'b@example.test',name:'Asha Verma',category:'industrial-training',company:'Deloitte',city:'Gurugram',domain:'Internal Audit',joining_date:'2026-12-01',status:'verified',...fields};
 const cols=Object.keys(f);const r=await db.query(`insert into public.offer_claims(${cols.join(',')}) values(${cols.map((_,i)=>'$'+(i+1)).join(',')}) returning id,company_key,city_key`,cols.map(c=>f[c]));
 await db.exec('reset role');return r.rows[0];
}
const status=async(db,user)=>{await as(db,'authenticated',user);const r=(await db.query('select public.my_offer_status() s')).rows[0].s;await db.exec('reset role');return r;};
const save=(db,...a)=>db.query('select public.admin_offer_group_save($1,$2,$3,$4,$5,$6,$7) id',a);

test('keys fold company and city spellings students mix up',async()=>{
 const db=await createDB();
 const q=async(sql,arg)=>(await db.query(sql,[arg])).rows[0].k;
 assert.equal(await q('select public.offer_company_key($1) k','Deloitte Haskins & Sells LLP'),'deloitte-haskins-sells');
 for(const s of ['Sharma & Co','Sharma and Co','Sharma & Company','Sharma and Co.','SHARMA']) assert.equal(await q('select public.offer_company_key($1) k',s),'sharma',s);
 for(const s of ['Mehta & Associates','Mehta Associates','Mehta and Associates LLP']) assert.equal(await q('select public.offer_company_key($1) k',s),'mehta-associates',s);
 assert.equal(await q('select public.offer_company_key($1) k','Anderson'),'anderson');
 assert.equal(await q('select public.offer_company_key($1) k','KPMG India Pvt. Ltd.'),'kpmg-india');
 assert.equal(await q('select public.offer_company_key($1) k','  ey  '),'ey');
 assert.equal(await q('select public.offer_city_key($1) k','Gurugram'),'gurgaon');
 assert.equal(await q('select public.offer_city_key($1) k','New Delhi'),'delhi');
 assert.equal(await q('select public.offer_city_key($1) k','Bengaluru'),'bangalore');
});

test('students and anon cannot read or write the tables or call the service functions',async()=>{
 const db=await createDB();
 await claim(db,A);
 for(const role of ['anon','authenticated']){
  await as(db,role,A);
  for(const t of ['offer_groups','offer_claims','account_bans']) await assert.rejects(db.query(`select * from public.${t}`),/permission denied/);
  await assert.rejects(db.query(`insert into public.offer_claims(user_id,name,category,company,city,joining_date,status) values('${A}','x','articleship','x','x','2026-01-01','verified')`),/permission denied/);
  await assert.rejects(db.query("select public.offer_groups_for('articleship','x','y')"),/permission denied/);
  await assert.rejects(db.query(`select public.offer_placement_from_claim('${A}')`),/permission denied/);
 }
 await as(db,'anon');await assert.rejects(db.query('select public.my_offer_status()'),/permission denied/);
 await as(db,'authenticated',A);await assert.rejects(db.query('select public.admin_offer_groups()'),/super admins/);
 await assert.rejects(save(db,null,'all',null,null,'General',WA('AbCdEf1234567890'),true),/super admins/);
 await db.exec('reset role');
});

test('one verified-or-review claim per account; rejected attempts do not count',async()=>{
 const db=await createDB();
 await claim(db,A,{status:'rejected'});await claim(db,A,{status:'rejected'});
 await claim(db,A,{status:'review'});
 await assert.rejects(claim(db,A,{status:'verified'}),/offer_claims_one_active/);
 await assert.rejects(claim(db,A,{status:'review'}),/offer_claims_one_active/);
 const s=await status(db,A);
 assert.equal(s.claim.status,'review');assert.equal(s.rejected_total,2);assert.equal(s.rejected_today,2);assert.deepEqual(s.groups,[]);
 assert.deepEqual(await status(db,B),{signed_in:true,banned:false,claim:null,rejection:null,groups:[],has_company_group:false,rejected_today:0,rejected_total:0});
});

test('verified students get the most specific links first, only for their category, and nothing else',async()=>{
 const db=await createDB();
 await as(db,'authenticated',ADMIN);
 await save(db,null,'industrial-training',null,null,'MSCIT students',WA('General00000001'),true);
 await save(db,null,'all',null,null,'MSC everyone',WA('Everyone0000001'),true);
 await save(db,null,'articleship',null,null,'Articleship general',WA('Article00000001'),true);
 await save(db,null,'industrial-training','Deloitte',null,'Deloitte IT (all cities)',WA('Deloitte0000001'),true);
 await save(db,null,'industrial-training','Deloitte Haskins & Sells LLP','Gurgaon','Deloitte Gurgaon IT',WA('DeloitteGGN0001'),true);
 await save(db,null,'industrial-training','Deloitte','Mumbai','Deloitte Mumbai IT',WA('DeloitteBOM0001'),true);
 await save(db,null,'industrial-training',null,'Gurugram','MSCIT Gurgaon',WA('Gurgaon00000001'),true);
 await save(db,null,'industrial-training','KPMG',null,'KPMG IT',WA('Kpmg00000000001'),true);
 await save(db,null,'industrial-training',null,null,'Old group (off)',WA('Inactive0000001'),false);
 await db.exec('reset role');
 await claim(db,A,{company:'Deloitte',city:'Gurugram'});
 // "Deloitte Haskins & Sells LLP" is a different key from "Deloitte": that group is not Deloitte's.
 let s=await status(db,A);
 assert.deepEqual(s.groups.map(g=>g.title),['Deloitte IT (all cities)','MSCIT Gurgaon','MSCIT students','MSC everyone']);
 assert.deepEqual(s.groups.map(g=>g.kind),['company','city','general','general']);
 assert.equal(s.has_company_group,true);
 await as(db,'authenticated',ADMIN);
 await save(db,null,'industrial-training','DELOITTE','gurugram','Deloitte Gurgaon IT 2',WA('DeloitteGGN0002'),true);
 await db.exec('reset role');
 s=await status(db,A);
 assert.equal(s.groups[0].title,'Deloitte Gurgaon IT 2');assert.equal(s.groups[0].kind,'company_city');
 assert.ok(!JSON.stringify(s).includes('Inactive0000001'));assert.ok(!JSON.stringify(s).includes('Article00000001'));
 // Review and revoked claims see no links.
 await as(db,'service_role');await db.query(`update public.offer_claims set status='review' where user_id='${A}'`);await db.exec('reset role');
 assert.deepEqual((await status(db,A)).groups,[]);
});

test('group links must be WhatsApp invite links; categories are checked',async()=>{
 const db=await createDB();
 await as(db,'authenticated',ADMIN);
 await assert.rejects(save(db,null,'industrial-training',null,null,'Bad','https://evil.example/x',true),/offer_groups_url_check/);
 await assert.rejects(save(db,null,'industrial-training',null,null,'Bad','http://chat.whatsapp.com/AbCdEf1234567890',true),/offer_groups_url_check/);
 await assert.rejects(save(db,null,'industrial',null,null,'Bad',WA('AbCdEf1234567890'),true),/offer_groups_category_check/);
 await save(db,null,'ca-fresher',null,null,'Freshers',WA('FMQvEUsMZw2EN2t2h2LnRZ')+'?mode=gi_t',true);
 await save(db,null,'ca-fresher',null,null,'Channel','https://whatsapp.com/channel/0029Vb8XM5GDzgT6YyWk4x0F',true);
 const list=(await db.query('select public.admin_offer_groups() g')).rows[0].g;
 assert.equal(list.length,2);
 await db.query('select public.admin_offer_group_delete($1)',[list[0].id]);
 assert.equal((await db.query('select public.admin_offer_groups() g')).rows[0].g.length,1);
 await db.exec('reset role');
});

test('admin approve writes one placement; reject frees the student to try again; missing groups lists gaps',async()=>{
 const db=await createDB();
 const c=await claim(db,A,{status:'review',company:'EY',city:'Bengaluru',ai:JSON.stringify({designation:'Industrial Trainee'})});
 await as(db,'authenticated',ADMIN);
 let r=(await db.query('select public.admin_offer_claims($1,$2,$3) x',['review',null,50])).rows[0].x;
 assert.equal(r.length,1);assert.equal(r[0].company,'EY');assert.equal(r[0].attempts,1);
 assert.equal((await db.query('select public.admin_offer_claim_decide($1,$2,$3) x',[c.id,'approve','Letter checked by hand'])).rows[0].x.status,'verified');
 await assert.rejects(db.query('select public.admin_offer_claim_decide($1,$2,$3) x',[c.id,'approve',null]),/Cannot approve a claim that is verified/);
 const miss=(await db.query('select public.admin_offer_missing_groups() x')).rows[0].x;
 assert.deepEqual(miss.map(m=>[m.company,m.students,m.categories]),[['EY',1,[{category:'industrial-training',students:1}]]]);
 await save(db,null,'industrial-training','EY',null,'EY IT',WA('EyGroup00000001'),true);
 assert.deepEqual((await db.query('select public.admin_offer_missing_groups() x')).rows[0].x,[]);
 await db.exec('reset role');
 const p=(await db.query('select * from public.placements')).rows;
 assert.equal(p.length,1);assert.equal(p[0].source,'offer-groups');assert.equal(p[0].verified,true);assert.equal(p[0].role,'Industrial Trainee');assert.equal(p[0].program,'industrial-training');
 await as(db,'service_role');assert.equal((await db.query('select public.offer_placement_from_claim($1) x',[c.id])).rows[0].x,p[0].id);await db.exec('reset role');
 assert.equal((await db.query('select count(*)::int n from public.placements')).rows[0].n,1);
 await as(db,'authenticated',ADMIN);
 await db.query('select public.admin_offer_claim_decide($1,$2,$3)',[c.id,'revoke','Changed company']);
 await db.exec('reset role');
 assert.deepEqual((await status(db,A)).groups,[]);
 await as(db,'authenticated',ADMIN);await db.query('select public.admin_offer_claim_decide($1,$2,$3)',[c.id,'reject',null]);await db.exec('reset role');
 await claim(db,A,{status:'review'}); // after a reject the student may try again
});

test('placement is skipped quietly when msc-mail placements table is missing',async()=>{
 const db=await createDB({withPlacements:false});
 const c=await claim(db,A,{status:'review'});
 await as(db,'authenticated',ADMIN);
 assert.equal((await db.query('select public.admin_offer_claim_decide($1,$2,$3) x',[c.id,'approve',null])).rows[0].x.status,'verified');
 await db.exec('reset role');
});

test('ban records it, revokes the claim, bans in auth, hides links; unban lifts it',async()=>{
 const db=await createDB();
 await as(db,'authenticated',ADMIN);await save(db,null,'industrial-training',null,null,'MSCIT students',WA('General00000001'),true);await db.exec('reset role');
 const c=await claim(db,A);
 assert.equal((await status(db,A)).groups.length,1);
 await as(db,'authenticated',ADMIN);
 await assert.rejects(db.query('select public.admin_offer_ban($1,$2)',[c.id,'']),/reason/);
 const r=(await db.query('select public.admin_offer_ban($1,$2) x',[c.id,'Edited letter: name pasted over'])).rows[0].x;
 assert.equal(r.auth_banned,true);
 await db.exec('reset role');
 const s=await status(db,A);assert.equal(s.banned,true);assert.equal(s.claim.status,'revoked');assert.deepEqual(s.groups,[]);
 const u=(await db.query(`select banned_until from auth.users where id='${A}'`)).rows[0];
 assert.ok(new Date(u.banned_until).getFullYear()>new Date().getFullYear()+90);
 await as(db,'authenticated',ADMIN);await db.query('select public.admin_offer_unban($1)',[A]);await db.exec('reset role');
 assert.equal((await status(db,A)).banned,false);
 assert.equal((await db.query(`select banned_until from auth.users where id='${A}'`)).rows[0].banned_until,null);
});

test('migration refuses to run without is_super_admin()',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,banned_until timestamptz);`);
  await assert.rejects(db.exec(migration),/is_super_admin\(\) is missing/);
 }finally{await db.close();}
});

const INTERVIEW='Round 1: Ind AS 115, deferred tax, vouching. Round 2 HR: why Deloitte, notice period.';
const saveInsights=async(db,user,{interview=INTERVIEW,hr=[],pledge=true,hrWhatsapp=false}={})=>{
 await as(db,'authenticated',user);
 try{return (await db.query('select public.save_offer_insights($1,$2,$3,$4,$5,$6::jsonb,$7,$8) r',['Asha Verma','industrial-training','Deloitte','Gurugram',interview,JSON.stringify(hr),pledge,hrWhatsapp])).rows[0].r;}
 finally{await db.exec('reset role');}
};

test('insights: saved by the signed-in student only; answers checked; HR numbers cleaned and de-duplicated',async()=>{
 const db=await createDB();
 await as(db,'anon');
 await assert.rejects(db.query("select public.save_offer_insights('a','b','c','d','e','[]',true,false)"),/permission denied/);
 await assert.rejects(saveInsights(db,A,{interview:'too short'}),/a little more/);
 await assert.rejects(saveInsights(db,A,{pledge:false}),/tick the box/);
 const r=await saveInsights(db,A,{hr:[{name:'Priya',phone:'98765 43210'},{name:'Dup',phone:'+91-9876543210'},{email:'HR@Firm.in',company:'KPMG'},{name:'No contact'},{phone:'123'},{email:'bad@'}]});
 assert.equal(r.hr_saved,2);
 const phones=(await db.query("select public.offer_hr_phone(x) p from unnest(array['98765 43210','09876543210','+91 98765 43210','+1 415 555 0100','98765432101','415 555 0100']) x")).rows.map(x=>x.p);
 assert.deepEqual(phones,['919876543210','919876543210','919876543210','14155550100',null,null]);
 await as(db,'authenticated',A);
 await assert.rejects(db.query("select public.save_offer_insights('a','b','c','d',$1,'{}'::jsonb,true,false)",[INTERVIEW]),/Up to 10/);
 await db.exec('reset role');
 await as(db,'service_role');
 const rows=(await db.query('select name,company,phone,email,intro_status from public.offer_hr_contacts order by created_at, phone nulls last')).rows;
 assert.deepEqual(rows.map(x=>[x.name,x.company,x.phone,x.email]).sort(),[['Priya','Deloitte','919876543210',null],[null,'KPMG',null,'hr@firm.in']].sort());
 const ins=(await db.query('select name,company,city,interview_questions,vacancy_pledge,hr_shared_whatsapp from public.offer_insights')).rows;
 assert.deepEqual(ins,[{name:'Asha Verma',company:'Deloitte',city:'Gurugram',interview_questions:INTERVIEW,vacancy_pledge:true,hr_shared_whatsapp:false}]);
 // Students cannot read the tables directly; they only see their own answers through my_offer_insights().
 await as(db,'authenticated',A);
 await assert.rejects(db.query('select * from public.offer_hr_contacts'),/permission denied/);
 await assert.rejects(db.query('select * from public.offer_insights'),/permission denied/);
 const mine=(await db.query('select public.my_offer_insights() m')).rows[0].m;
 assert.equal(mine.interview_questions,INTERVIEW);
 assert.equal(mine.hr.length,2);
 await as(db,'authenticated',B);
 assert.equal((await db.query('select public.my_offer_insights() m')).rows[0].m,null);
 await db.exec('reset role');
});

test('insights: a retry replaces answers and unsent HR contacts, keeps messaged ones; banned accounts cannot save',async()=>{
 const db=await createDB();
 await saveInsights(db,A,{hr:[{name:'Priya',phone:'9876543210'},{name:'Rahul',phone:'9123456789'}],hrWhatsapp:true});
 await as(db,'service_role');
 await db.exec("update public.offer_hr_contacts set intro_status='sent' where name='Priya'");
 await db.exec('reset role');
 await saveInsights(db,A,{interview:INTERVIEW+' Also KPMG: consolidation.',hr:[{name:'Priya again',phone:'9876543210'},{name:'Neha',email:'neha@ey.com'}]});
 await as(db,'service_role');
 const rows=(await db.query('select name,intro_status from public.offer_hr_contacts order by name')).rows;
 assert.deepEqual(rows,[{name:'Neha',intro_status:'new'},{name:'Priya',intro_status:'sent'}]);
 const again=(await db.query('select interview_questions,hr_shared_whatsapp from public.offer_insights')).rows[0];
 assert.match(again.interview_questions,/KPMG/);
 assert.equal(again.hr_shared_whatsapp,true,'a WhatsApp share is never un-recorded by a retry');
 await db.query("insert into public.account_bans(user_id,email,reason) values($1,'b@example.test','fake')",[B]);
 await db.exec('reset role');
 await assert.rejects(saveInsights(db,B),/cannot share/);
});

test('insights admin: super admins only; HR list flags contacts already messaged via another student; mark sent',async()=>{
 const db=await createDB();
 await saveInsights(db,A,{hr:[{name:'Priya',phone:'9876543210'}]});
 await saveInsights(db,B,{hr:[{name:'Priya S',phone:'09876543210'}]});
 await as(db,'authenticated',A);
 await assert.rejects(db.query("select public.admin_offer_hr_contacts('all',null,10)"),/super admins/);
 await assert.rejects(db.query("select public.admin_offer_insights(null,10)"),/super admins/);
 await as(db,'authenticated',ADMIN);
 const answers=(await db.query("select public.admin_offer_insights('deloitte',10) a")).rows[0].a;
 assert.equal(answers.length,2);
 let hr=(await db.query("select public.admin_offer_hr_contacts('new',null,10) h")).rows[0].h;
 assert.equal(hr.length,2);
 assert.ok(hr.every(h=>h.phone==='919876543210'&&h.shared_by_others===1&&!h.already_messaged));
 await db.query("select public.admin_offer_hr_mark($1,'sent')",[hr[0].id]);
 await assert.rejects(db.query("select public.admin_offer_hr_mark($1,'later')",[hr[0].id]),/Unknown status/);
 hr=(await db.query("select public.admin_offer_hr_contacts('new',null,10) h")).rows[0].h;
 assert.equal(hr.length,1);
 assert.equal(hr[0].already_messaged,true);
 const sent=(await db.query("select public.admin_offer_hr_contacts('sent',null,10) h")).rows[0].h;
 assert.equal(sent.length,1);
 assert.ok(sent[0].intro_sent_at);
 await db.exec('reset role');
});

const take=async(db)=>{await as(db,'service_role');const r=(await db.query('select public.offer_take_group_mails(20) x')).rows[0].x;await db.exec('reset role');return r;};
const addGroup=async(db,category,company,code)=>{await as(db,'authenticated',ADMIN);await save(db,null,category,company,null,company||'General',WA(code),true);await db.exec('reset role');};

test('missing groups counts waiting students per company across cities and categories',async()=>{
 const db=await createDB();
 await claim(db,A,{company:'Deloitte',city:'Gudgaon'});
 await claim(db,B,{company:'deloitte',city:'Hubli',category:'ca-fresher'});
 await as(db,'authenticated',ADMIN);
 const miss=(await db.query('select public.admin_offer_missing_groups() x')).rows[0].x;
 await db.exec('reset role');
 assert.equal(miss.length,1);assert.equal(miss[0].students,2);
 assert.deepEqual(miss[0].categories.map(c=>c.category).sort(),['ca-fresher','industrial-training']);
});

test('group mails: taken once, only when a company group exists, whatever the city',async()=>{
 const db=await createDB();
 await claim(db,A,{company:'Deloitte',city:'Gudgaon'});
 await addGroup(db,'all',null,'General00000001');
 assert.deepEqual(await take(db),[],'a general group is not their company group');
 await addGroup(db,'ca-fresher','Deloitte','Fresher00000001');
 assert.deepEqual(await take(db),[],'another category');
 await addGroup(db,'all','Deloitte','Deloitte000000001');
 const due=await take(db);
 assert.deepEqual(due.map(d=>[d.email,d.company,d.kind]),[['a@example.test','Deloitte','ready']]);
 assert.deepEqual(await take(db),[],'never twice');
 await as(db,'service_role');await db.query('update public.offer_claims set group_notified_at=null');await db.exec('reset role');
 assert.equal((await take(db)).length,1,'a failed send is taken again');
});

test('group mails: a manually approved student is told once, then again when the group exists; banned and unverified never',async()=>{
 const db=await createDB();
 const c=await claim(db,A,{status:'review',company:'EY'});
 await claim(db,B,{status:'rejected',company:'EY'});
 assert.deepEqual(await take(db),[]);
 await as(db,'authenticated',ADMIN);await db.query('select public.admin_offer_claim_decide($1,$2,$3)',[c.id,'approve',null]);await db.exec('reset role');
 assert.deepEqual((await take(db)).map(d=>d.kind),['approved']);
 assert.deepEqual(await take(db),[]);
 await addGroup(db,'all','EY','EyGroup00000001');
 assert.deepEqual((await take(db)).map(d=>d.kind),['ready']);
 await claim(db,B,{company:'EY'});
 await db.query(`insert into public.account_bans(user_id,reason) values('${B}','fake letter')`);
 assert.deepEqual(await take(db),[]);
});

test('one letter check at a time; students cannot call the Worker functions',async()=>{
 const db=await createDB();
 const start=async()=>{await as(db,'service_role');const r=(await db.query('select public.offer_check_start($1) x',[A])).rows[0].x;await db.exec('reset role');return r;};
 assert.equal(await start(),true);assert.equal(await start(),false);
 await db.query("update public.offer_checks set started_at=now()-interval '6 minutes'");
 assert.equal(await start(),true,'a check that never finished expires');
 await as(db,'service_role');await db.query('delete from public.offer_checks where user_id=$1',[A]);await db.exec('reset role');
 assert.equal(await start(),true);
 await as(db,'authenticated',A);
 await assert.rejects(db.query('select public.offer_take_group_mails(1)'),/permission denied/);
 await assert.rejects(db.query(`select public.offer_check_start('${B}')`),/permission denied/);
 await assert.rejects(db.query('select * from public.offer_checks'),/permission denied/);
 await db.exec('reset role');
});

const decide=async(db,id,decision,note=null)=>{await as(db,'authenticated',ADMIN);await db.query('select public.admin_offer_claim_decide($1,$2,$3)',[id,decision,note]);await db.exec('reset role');};

test('an admin rejection is shown on the page and mailed once; the checker\'s own rejections are not',async()=>{
 const db=await createDB();
 await claim(db,B,{status:'rejected'});
 assert.equal((await status(db,B)).rejection,null,'the checker said why at the time');
 const c=await claim(db,A,{status:'review'});
 await decide(db,c.id,'reject','Name does not match');
 assert.deepEqual((await status(db,A)).rejection,{company:'Deloitte',note:'Name does not match'});
 assert.deepEqual((await take(db)).map(d=>[d.email,d.kind,d.note]),[['a@example.test','rejected','Name does not match']]);
 assert.deepEqual(await take(db),[],'once');
 await decide(db,c.id,'approve');
 assert.deepEqual((await take(db)).map(d=>d.kind),['approved'],'approved after a rejection is news again');
 await decide(db,c.id,'reject');
 assert.deepEqual((await take(db)).map(d=>d.kind),['rejected']);
});

test('no rejection mail or notice once the student has sent another letter',async()=>{
 const db=await createDB();
 const c=await claim(db,A,{status:'review'});
 await decide(db,c.id,'reject','Blurred');
 await claim(db,A,{status:'review'});
 assert.equal((await status(db,A)).rejection,null);
 assert.deepEqual(await take(db),[]);
});

test('a deleted or switched-off group: its students are waiting again and are mailed when a group is added',async()=>{
 const db=await createDB();
 await claim(db,A,{company:'Deloitte'});
 await claim(db,B,{company:'EY'});
 await addGroup(db,'all','Deloitte','Deloitte000000001');
 await addGroup(db,'all','EY','EyGroup00000001');
 assert.equal((await take(db)).length,2);
 const id=(await db.query("select id from public.offer_groups where company='Deloitte'")).rows[0].id;
 await as(db,'authenticated',ADMIN);await db.query('select public.admin_offer_group_delete($1)',[id]);await db.exec('reset role');
 assert.deepEqual(await take(db),[],'nothing to send until there is a group');
 await addGroup(db,'all','Deloitte','Deloitte000000002');
 assert.deepEqual((await take(db)).map(d=>[d.company,d.kind]),[['Deloitte','ready']],'EY is left alone');
 await db.query("update public.offer_groups set active=false where company='Deloitte'");
 await db.query("update public.offer_groups set active=true where company='Deloitte'");
 assert.equal((await take(db)).length,1);
 await addGroup(db,'industrial-training','Deloitte','DeloitteIt0000001');
 await db.query("delete from public.offer_groups where url like '%Deloitte000000002'");
 assert.deepEqual(await take(db),[],'still covered by the other group');
});

const admin=async(db,sql,args=[])=>{await as(db,'authenticated',ADMIN);try{return (await db.query(sql,args)).rows[0]?.x;}finally{await db.exec('reset role');}};
const list=async(db,user=A)=>{await as(db,'authenticated',user);const r=(await db.query('select public.offer_company_list() x')).rows[0].x;await db.exec('reset role');return r;};

test('approve puts a new company on the list with the corrected spelling; companies with a group are on it too',async()=>{
 const db=await createDB();
 await claim(db,A,{company:'Zenith Advisers'});
 assert.deepEqual(await list(db),[]);
 await admin(db,"select public.admin_offer_company_approve('Zenith Advisers','Zenith Advisors') x");
 assert.deepEqual(await list(db),['Zenith Advisors']);
 assert.equal((await status(db,A)).claim.company,'Zenith Advisors');
 await addGroup(db,'all','Wipro','Wipro0000000001');
 assert.deepEqual(await list(db),['Wipro','Zenith Advisors']);
});

test('merge moves the students, who get the right group and its mail',async()=>{
 const db=await createDB();
 await claim(db,A,{company:'Mehta Assocates'});
 await claim(db,B,{company:'Mehta Assocates',status:'review'});
 await admin(db,"select public.admin_offer_company_approve('Mehta Assocates','Mehta Assocates') x");
 await addGroup(db,'all','Mehta & Associates','Mehta0000000001');
 assert.deepEqual(await take(db),[]);
 assert.equal(await admin(db,"select public.admin_offer_company_merge('Mehta Assocates','Mehta & Associates') x"),2);
 assert.deepEqual(await list(db),['Mehta & Associates'],'the typo is off the list');
 assert.equal((await status(db,A)).has_company_group,true);
 assert.deepEqual((await take(db)).map(d=>[d.email,d.company,d.kind]),[['a@example.test','Mehta & Associates','ready']]);
 const p=(await db.query('select company from public.placements')).rows.map(r=>r.company);
 assert.ok(!p.includes('Mehta Assocates'));
});

test('only admins approve or merge; signed-out visitors cannot read the list',async()=>{
 const db=await createDB();
 await as(db,'authenticated',A);
 await assert.rejects(db.query("select public.admin_offer_company_merge('a b','c d')"),/super admins/);
 await assert.rejects(db.query("select public.admin_offer_company_approve('a b','a b')"),/super admins/);
 await assert.rejects(db.query('select * from public.offer_companies'),/permission denied/);
 await as(db,'anon');await assert.rejects(db.query('select public.offer_company_list()'),/permission denied/);
 await db.exec('reset role');
 await assert.rejects(admin(db,"select public.admin_offer_company_merge('','Wipro') x"),/both company names/);
});
