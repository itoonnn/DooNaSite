# DooNaSite

Next.js App Router ใช้ browser/server clients และ proxy สำหรับ cookie session จาก official [with-supabase starter](https://github.com/vercel/next.js/tree/canary/examples/with-supabase) หน้าใช้งานและกฎสิทธิ์อยู่ในโปรเจกต์นี้

## เริ่มรันในเครื่อง

ใช้ Node 24 และ npm รัน `npm ci` จาก root เริ่ม Supabase CLI 3.5 ด้วย `npx supabase start` บนเครื่องที่มี Docker หรือใช้ Linux native runtime ผ่าน WSL จากโฟลเดอร์เดียวกันด้วย `supabase start --runtime native` หากใช้ root ใน WSL ตั้ง SUPABASE_NATIVE_POSTGRES_USER เป็นบัญชี Linux ที่ไม่มีสิทธิ์ root สำหรับ PostgreSQL ใช้ `supabase migration up --local` เมื่อ stack เคยเริ่มก่อนเพิ่ม migration

คัดลอก .env.example เป็น .env.local ตั้ง NEXT_PUBLIC_SUPABASE_URL และ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY จาก local status ตั้ง SUPABASE_SECRET_KEY และ TEST_PASSWORD (อย่างน้อย 12 ตัวอักษร) สำหรับสคริปต์ทดสอบเท่านั้น รัน `node --env-file=.env.local scripts/seed.mjs` สคริปต์นี้รับเฉพาะ localhost และตั้งข้อมูลทดลองซ้ำได้ จากนั้น `npm run dev -- --hostname 127.0.0.1` เปิด http://127.0.0.1:3000

บัญชีทดสอบใช้ phase1-ROLE@example.test กับ TEST_PASSWORD เดียวกัน

| ROLE | เห็นงาน | แก้ชื่องาน |
|---|---|---|
| chief | a1, a2, b1 | ทุกงานในองค์กร Demo |
| foreman | a1, a2 | ไม่มี |
| sitehead | b1 | b1 |
| contractor | a1 | ไม่มี |
| mixed | a1, a2, b1 | b1 |
| waiting | หน้ารอรับสิทธิ์ | ไม่มี |

c1 อยู่คนละองค์กร ทุกบัญชีข้างต้นต้องเปิดไม่ได้ เส้นทาง /work/<assignment UUID> และ /api/files/<assignment UUID> อ่านด้วย session ผู้ใช้ ค่า Cache-Control ของการส่งไฟล์ผ่านแอปเป็น private, no-store

## ตั้งหัวหน้าคนแรกและเชิญผู้ใช้

ผู้ดูแลระบบสร้างองค์กรและส่ง invitation ผ่าน Supabase Auth Admin หรือ Dashboard ให้ผู้รับยืนยันอีเมลก่อน จาก trusted SQL console ให้แทนค่า UUID และอีเมลจริง แล้วตรวจว่าเพิ่มหัวหน้าได้หนึ่งแถว

```sql
insert into public.org_heads(org_id,user_id)
select '<organization UUID>'::uuid,id from auth.users
where email_confirmed_at is not null and lower(email)=lower('<verified head email>')
returning org_id,user_id;
```

**ตั้งแต่ Phase 5 เชิญในแอปได้แล้ว** (ดูหัวข้อ "ทีมและคำเชิญ" ด้านล่าง) ส่วนหัวหน้าทั้งหมดคนแรกยังตั้งด้วย SQL ข้างบน วิธีเดิมด้านล่างยังใช้ได้: สำหรับคำเชิญเข้าไซต์ เตรียมรายการใน trusted SQL console แล้วส่งอีเมลเชิญผ่าน Auth Admin ตั้ง template ลิงก์ไปที่ `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=invite` ผู้ใช้ตั้งรหัสผ่านแล้วเปิด workspace เพื่อรับสมาชิก เมื่อเข้า Google ด้วยบัญชีที่ Auth เชื่อมกับผู้ใช้เดิม membership จะอ้าง user UUID เดิม การ claim ตรวจ confirmed email จาก auth.users และวันหมดอายุใน transaction เดียว

```sql
insert into private.invites(email,site_id,role,expires_at)
values(lower('<invite email>'),'<site UUID>','foreman', now()+interval '3 days');
```

ถอนสิทธิ์โดยลบแถว site_members หรือ org_heads ที่เกี่ยวข้อง หรือปลด contractor_id บน assignment ตามขอบเขตที่ต้องการ ประวัติการเปลี่ยนแปลงอยู่ใน private.access_history สำหรับผู้ดูแล

## ทีมและคำเชิญ (Phase 5)

หน้า `/sites/<id>/team` (ปุ่ม "ทีม คำเชิญ และงานผู้รับเหมา" ในหน้าจัดการไซต์)
- หัวหน้าทั้งหมด: เชิญโฟร์แมน/หัวหน้าไซต์ด้วยอีเมล เปลี่ยนบทบาท นำออก (เรื่องค้างที่มอบให้คนนั้นกลับไปที่หัวหน้า) ยกเลิกหรือสร้างลิงก์ใหม่
- หัวหน้าทั้งหมดและหัวหน้าไซต์: เพิ่มงานผู้รับเหมา เชิญผู้รับเหมาเข้างานนั้น และนำผู้รับเหมาออก
- คำเชิญให้ **ลิงก์** ไปส่งเอง (LINE/SMS/คัดลอก) ไม่ต้องมีบริการส่งอีเมล ลิงก์ใช้ได้ 14 วัน แสดงครั้งเดียว ฐานข้อมูลเก็บแค่ hash ของ token สร้างใหม่แล้วลิงก์เก่าใช้ไม่ได้
- คนที่เปิดลิงก์ (`/auth/join/<token>`) ตั้งรหัสผ่านแล้วเข้าระบบทันที บัญชีถูกสร้างแบบยืนยันอีเมลแล้ว เพราะถือว่าลิงก์คือหลักฐานว่าเป็นเจ้าของอีเมล (หัวหน้าต้องส่งให้คนที่ถูกต้อง) ถ้าอีเมลมีบัญชีอยู่แล้วให้เข้าสู่ระบบตามปกติ ไซต์จะขึ้นเอง
- ทุกการกระทำตรวจสิทธิ์ซ้ำในฐานข้อมูล (RPC `invite_member`, `cancel_invite`, `site_team`, `set_member_role`, `remove_member`, `remove_contractor`) และบันทึกใน `private.access_history`
- ฝั่ง server ต้องมี `SUPABASE_SECRET_KEY` (ใช้เฉพาะหน้า join: อ่านคำเชิญจาก token และสร้างบัญชี) ตั้งบน Vercel production แล้ว ห้ามใส่ใน `NEXT_PUBLIC_*`
- หัวหน้าทั้งหมดเชิญหัวหน้าทั้งหมดคนอื่นขององค์กร (บทบาท "หัวหน้าทั้งหมด" ในฟอร์มเชิญ) และนำออกได้ แต่นำตัวเองออกไม่ได้ องค์กรจึงมีหัวหน้าอย่างน้อยหนึ่งคนเสมอ
- ปิด/เปิดงานผู้รับเหมาได้ ปิดแล้วผู้รับเหมาเปิดงานและไฟล์ไม่ได้ทันที
- หน้า `/projects` (จากหน้าบัญชี) สร้างและเปลี่ยนชื่อโครงการ เลือกโครงการตอนสร้างไซต์

## ผู้รับเหมา (Phase 5)

- ผู้รับเหมาเปิดงานของตน (`/work/<id>`) ถ่ายรูปและเขียนสั้นๆ แล้วส่ง สถานะ: ยังไม่ได้ส่ง / รอทีมไซต์ตรวจ / ส่งกลับให้แก้ / รับเข้ารายงานแล้ว
- ทีมไซต์ (โฟร์แมน หัวหน้าไซต์ หัวหน้าทั้งหมด) เห็นแถบ "อัปเดตจากผู้รับเหมารอตรวจ" ในหน้ารายงานของวัน เปิด `/sites/<id>/updates` แก้หรือแปลข้อความ เลือก Phase แล้วรับเข้ารายงานวันนี้ ระบบคัดลอกรูปเป็นรายการปกติในชื่อผู้รับ แล้วส่ง (ออฟฟิศตรวจตามปกติ) หรือส่งกลับพร้อมเหตุผล
- รูปอยู่ใน bucket `task-files` (ส่วนตัว) เปิดผ่าน `/api/task-media/<id>` ตรวจสิทธิ์ทุกครั้ง
- ข้อจำกัด: ถ้ารับเข้ารายงานล้มกลางทาง อาจเหลือรายการร่างในชื่อผู้รับ (เห็นในหน้ารายงานวันนี้) ข้อความผู้รับเหมายังไม่ผ่านตัวแปลอัตโนมัติ ผู้รับแปลเองตอนรับ

## ออฟไลน์ (Phase 5)

- รายการที่กดส่งตอนไม่มีเน็ตเก็บใน IndexedDB แยกตามบัญชี แล้วส่งเองเมื่อเปิดแอป กลับมาที่แท็บ หรือเน็ตกลับ (ทุกขั้นตอน idempotent) เซิร์ฟเวอร์ตรวจสิทธิ์ใหม่ตอนส่ง ถ้าถูกถอนสิทธิ์ระหว่างออฟไลน์ รายการค้างในเครื่องพร้อมเหตุผล
- รายการภาษาอื่นที่ยืนยันตอนออฟไลน์อยู่สถานะ "รอแปล" เมื่อมีเน็ตเป็น "พร้อมตรวจ" ให้ผู้เขียนเปิดตรวจคำแปลแล้วส่ง (ไม่ส่งคำแปลที่ผู้เขียนยังไม่เห็น)
- หน้า `/outbox` แสดงรายการในเครื่องพร้อมสถานะจริง ลองส่งใหม่ และทิ้ง แถบสถานะบอก ออฟไลน์ / รอส่ง N
- Service worker (`public/sw.js`) cache ไฟล์ build และหน้าที่เครื่องนี้เคยเปิด (network-first) หน้าเปิดรายการใหม่จึงเปิดได้ตอนออฟไลน์ ไม่ cache API หรือรูปส่วนตัว และล้าง cache หน้าเมื่อเปิดหน้าเข้าสู่ระบบ (ออกหรือสลับบัญชี)
- แก้รายการเดียวกันจากสองเครื่อง: ร่างจำฉบับบนเซิร์ฟเวอร์ที่เริ่มแก้ (`updated_at` เก็บใน `base`) ถ้าตอนส่งฉบับบนเซิร์ฟเวอร์เปลี่ยนไปและเนื้อหาต่างจากเครื่องนี้ ระบบไม่เขียนทับ แต่ให้ผู้เขียนเลือกใช้ฉบับในเครื่องหรือโหลดฉบับล่าสุด ถ้าอีกเครื่องส่งไปแล้วจะทิ้งได้อย่างเดียว รายการในคิวออฟไลน์ที่ชนจะหยุดส่งและบอกในหน้ารายการในเครื่อง การตรวจนี้ทำฝั่ง client (`lib/entry-sync.ts`)
- ข้อจำกัด: ยังไม่ได้ทดสอบบนมือถือจริงขณะสัญญาณหลุด (ทดสอบด้วย Playwright offline)

## เสียงฝั่ง server (ยังไม่ทำ)

ต้องเลือกผู้ให้บริการแปลงเสียงเป็นข้อความ (มีค่าใช้จ่าย) และมีคลิปจริงที่ได้รับอนุญาตครบห้าภาษาก่อน ตอนนี้ใช้การพูดผ่านเบราว์เซอร์ตามเดิม

## Google และ recovery

กำหนด Google provider ใน Supabase Auth และเก็บ client secret ที่บริการ ตั้ง Google authorized redirect URI ตรงกับ callback ของ Supabase ตั้ง Site URL และ allowlist ของ Supabase ให้ตรงกับ origin ของแอปและ /auth/callback ถ้าใช้อีเมลกู้บัญชี ให้ตั้ง recovery template ไปที่ `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery` แยกการตั้งค่า local กับ staging ทดสอบการส่งจริง ลิงก์หมดอายุ ยกเลิก OAuth และการเชื่อมบัญชีเดิมใน staging ก่อนทดลองกับทีม

## ตรวจงาน

รัน `npm run lint`, `npm run typecheck`, `npm run build` จากนั้น seed และรัน `npm test` เพื่อทดสอบ Auth, refresh, RLS, Storage, สิทธิ์แก้ชื่องานรายบทบาท และการถอนสิทธิ์ทุกบทบาทระหว่าง session จริง

ชุดทดสอบ SQL (`tests/invitations.sql` และ `tests/audit.sql`) รันหลัง seed ด้วย `psql -X -h 127.0.0.1 -p <db port> -U postgres -d postgres -v ON_ERROR_STOP=1 -f <ไฟล์>` ทั้งสองไฟล์ rollback เอง ใน WSL ให้ใส่ `-X` เสมอ เพราะ psql ที่มากับ Supabase native crash ("stack smashing") เมื่ออ่าน psqlrc ส่วน `supabase db query --file` รันไฟล์หลายคำสั่งไม่ได้ รัน `npx playwright install chromium` และ `npx playwright test` สำหรับ browser บน viewport มือถือ ให้ port 3000 ว่างสำหรับ webServer หยุด local stack เมื่อเสร็จด้วย `supabase stop`

ฐานข้อมูลและ audit อยู่ที่ supabase/migrations หน้าล็อกอินและ callback อยู่ใน app/auth และ authenticated file endpoint อยู่ใน app/api/files สถานะการทดสอบแต่ละสภาพแวดล้อมให้ยึดจากผลการรันจริง

## Staging

- เว็บ: https://doonasite.vercel.app (Vercel project `doonasite`) ใช้ Supabase `doonasite-staging` (ref `lciyqmpeuknkhymdlriy`, ap-southeast-1, org Chanawee) แยกจากข้อมูลหน้างานจริง
- ค่าลับของ staging อยู่ใน `.env.staging.local` (gitignored) รวม `TEST_PASSWORD` ของบัญชีทดลอง `phase1-ROLE@example.test`
- อัปเดต schema: `supabase db push --remote` (ตั้ง `SUPABASE_DB_PASSWORD` จากไฟล์ข้างต้น) ใส่ข้อมูลทดลอง (ไม่ลบรายงานที่คนกรอกไว้): `SEED_KEEP_REPORTS=1 FIXTURES_ALLOW_REMOTE=lciyqmpeuknkhymdlriy.supabase.co node --env-file=.env.staging.local scripts/seed.mjs` ชุดทดสอบ backend ลบรายงานทุกฉบับของไซต์ทดลองก่อนและหลังรัน จึงถูกบล็อกบน staging เว้นแต่ตั้ง `FIXTURES_ALLOW_RESET=yes` ซึ่งจะลบรายงานของไซต์ทดลองทั้งหมด
- Server ของ Vercel ต้องอยู่ภูมิภาคเดียวกับฐานข้อมูล: `vercel.json` ตั้ง `regions: ["sin1"]` (สิงคโปร์ ตรงกับ Supabase ap-southeast-1) ค่าเริ่มต้นของ Vercel คือ iad1 (สหรัฐฯ) ทำให้หน้าที่ล็อกอินแล้วช้า 2–4.7 วินาที หลังย้าย (9 ธ.ค. 2026) เหลือราว 0.3–0.6 วินาที
- Deploy: `vercel deploy --prod` พร้อม `--build-env`/`--env` ของ `NEXT_PUBLIC_SUPABASE_URL` และ `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` จากไฟล์ข้างต้น
- Storage บน hosted ผ่าน CDN ที่ cache ไฟล์แยกตาม token แอปจึงดึงไฟล์ด้วย URL ใหม่ทุกครั้ง (`lib/storage.ts`) เพื่อให้ถอนสิทธิ์แล้วปิดทันที การเรียก Storage ตรงด้วย URL เดิมและ token เดิมอาจยังได้ไฟล์จาก cache จนกว่า token หมดอายุ
- Supabase Dashboard → Authentication → URL Configuration ตั้งแล้ว 9 ธ.ค. 2026: Site URL `https://doonasite.vercel.app` และ Redirect URL `https://doonasite.vercel.app/**` (ใช้กับลิงก์เชิญและกู้บัญชี) (ห้ามใช้ `supabase config push` แทน เพราะจะเขียนค่า auth อื่นของ local ทับ staging ทั้งชุด) Google บน staging เปิดแล้ว 9 ธ.ค. 2026 (Google Cloud โปรเจกต์ `doonasite`, OAuth client "Web client 1" ใช้ร่วมกับ local; secret อยู่ใน `supabase/.env.local`) แอปใน Google ยังเป็นโหมด Testing: ล็อกอินได้เฉพาะ Gmail ที่เพิ่มเป็น test user ใน Google Auth Platform → Audience จนกว่าจะกรอก Branding และ Publish
- Leaked password protection ของ Auth ใช้ได้เฉพาะแผน Pro ขึ้นไป โปรเจกต์ staging เป็นแผนฟรี คำเตือนนี้จึงคงอยู่จนกว่าจะอัปเกรด

## ตัวแปลภาษา

**การตัดสินใจ 6 ธ.ค. 2026: ใช้ภาษาไทยอย่างเดียวก่อน** ยังไม่เปิดตัวแปล (`TRANSLATOR` ไม่ได้ตั้ง = `none`) ฟอร์มของโฟร์แมนจึงไม่แสดงตัวเลือกภาษาต้นทางและบันทึกเป็นไทยเสมอ หน้าจอยังเปลี่ยนเป็น 5 ภาษาได้ เมื่อจะเริ่ม pilot หลายภาษา ให้เทียบผู้ให้บริการด้วย `scripts/translate-check.mjs` ชุดเดียวกันก่อนเลือก (ตัวเลือกที่คุยไว้: Claude API และ Google Cloud Translation)

### Google Cloud Translation Basic (เลือกใช้ 6 ธ.ค. 2026 เปิดบน staging แล้ว)

ตัวตรวจตัวเลข (`lib/numbers.ts`) ไม่นับเลขยกกำลังของหน่วย (m3 → ลูกบาศก์เมตร) และเลขชั้นที่เขียนเป็นคำ (ชั้น 2 → ชั้นสอง) เมื่อไม่ตรงจะบอกว่าเลขไหนหายไปจากภาษาไทย ผลทดสอบกับ Google จริง: อังกฤษ เขมร ลาว ตัวเลขตรง พม่าแปลผิดความหมาย (ผูกเหล็กเสา → ติดตั้งพื้น) ต้องให้เจ้าของภาษาลองก่อนใช้กับทีม ค่าในไฟล์ env ห้ามครอบด้วยเครื่องหมายคำพูดเมื่อส่งเข้า Vercel

adapter `google` เรียก Cloud Translation API v2 (NMT) ส่งคีย์ใน header `X-goog-api-key` ไม่ใส่ใน URL เปิดใช้: ตั้ง `TRANSLATOR=google` และ `GOOGLE_TRANSLATE_API_KEY` (ฝั่ง server เท่านั้น) แอปจะแสดงตัวเลือกภาษาต้นทางและแปลเฉพาะเมื่อมีคีย์ ถ้าไม่มีคีย์ยังเป็นภาษาไทยอย่างเดียว คีย์ผิด ถูกจำกัด หรือยังไม่เปิด API/billing จะรายงาน `not_configured` ทดสอบ: `TRANSLATOR=google node --env-file=.env.local scripts/translate-check.mjs` ตามหน้าราคาของ Google แบบ Basic ฟรีเดือนละ 500,000 ตัวอักษร เกินจากนั้นประมาณ $20 ต่อล้านตัวอักษร (ควรเช็กหน้าราคาล่าสุด) Basic สั่งให้รักษาตัวเลขหรือศัพท์เฉพาะไม่ได้ หน้าตรวจก่อนส่งจึงเทียบตัวเลขให้เสมอ

### Claude API (เตรียมไว้เป็นทางเลือก ยังไม่เปิด)

ตูนอนุมัติให้ใช้ Claude API เมื่อ 6 ธ.ค. 2026 adapter `claude` ใน `lib/translate.ts` เรียก Claude Opus 5.5 (effort low) ผ่าน `@anthropic-ai/sdk` 1.17.0 พร้อม server-side fallback เมื่อโมเดลหลักปฏิเสธ คำสั่งระบบบังคับให้คงตัวเลข หน่วย และชื่อแกน/ชั้นตามต้นฉบับ และถือข้อความรายงานเป็นข้อมูล ไม่ใช่คำสั่ง

เปิดใช้: ตั้ง `ANTHROPIC_API_KEY` (ฝั่ง server เท่านั้น) และ `TRANSLATOR=claude` ทดสอบผู้ให้บริการด้วยประโยคตัวอย่าง 5 ภาษา: `TRANSLATOR=claude node --env-file=.env.local scripts/translate-check.mjs` (เสียค่าใช้จ่ายเล็กน้อยต่อรอบ) ถ้าไม่มีคีย์หรือคีย์ไม่ถูกต้อง ระบบรายงาน `not_configured` และรายการจะขึ้น "รอตรวจภาษา"

## ผลตรวจ Phase 5 ส่วนที่เหลือ วันที่ 7 ธันวาคม 2026

Local: typecheck, lint, build ผ่าน backend 37 กรณี (เพิ่ม `tests/contractors.mjs`: ผู้รับเหมาส่งได้เฉพาะงานตนที่เปิดอยู่, ต้องมีรูป, ทีมไซต์อื่นไม่เห็น, ส่งกลับต้องมีเหตุผล, รับเข้ารายงานต้องมีรายการที่ส่งแล้ว, ปิดงานแล้วสิทธิ์หาย, เชิญ/นำออกหัวหน้าทั้งหมด, โครงการ) Playwright 25 กรณี (เพิ่ม `tests/contractors.spec.ts` และ `tests/offline.spec.ts`: ส่งตอนออฟไลน์แล้วส่งเองเมื่อเน็ตกลับ, รีโหลดตอนออฟไลน์แล้วร่างยังอยู่, บัญชีอื่นไม่เห็นรายการในเครื่อง, ถอนสิทธิ์ระหว่างออฟไลน์) พบและแก้บั๊ก: autosave เขียนสถานะรายการที่รอส่งกลับเป็นร่าง Staging: push migration และ deploy แล้ว

## ผลตรวจ Phase 5 (ทีมและคำเชิญ) วันที่ 7 ธันวาคม 2026

Local: typecheck, lint, build ผ่าน backend 33 กรณี (เพิ่ม `tests/team.mjs`: สิทธิ์เชิญตามบทบาทและไซต์, token อ่านได้เฉพาะ server, ลิงก์ใหม่แทนลิงก์เก่า, รับคำเชิญแล้วได้ไซต์/งาน, เปลี่ยนบทบาท, นำออกแล้วเปิดไซต์ไม่ได้, ยกเลิก, เพิ่มงาน) SQL tests ผ่าน Playwright 20 กรณี (เพิ่ม `tests/team.spec.ts`: หัวหน้าเชิญโฟร์แมนภาษาเขมร → เปิดลิงก์ตั้งรหัส → เข้าไซต์ → ลิงก์ใช้ซ้ำไม่ได้ → นำออกแล้วไซต์หาย, หัวหน้าไซต์เพิ่มงานและได้ลิงก์ผู้รับเหมา) Staging: push migration แล้ว deploy แล้ว ตรวจว่า anon เรียก `invite_by_token` ไม่ได้ และหน้า join แสดงลิงก์ที่ใช้ไม่ได้ถูกต้อง ยังไม่ได้ลอง flow เต็มบน staging ด้วยบัญชีหัวหน้า

## ผลตรวจ Phase 4 วันที่ 6 ธันวาคม 2026

หน้าจอ 5 ภาษา (ไทย ខ្មែរ မြန်မာ ລາວ English) เลือกได้ก่อนล็อกอิน ผ่านลิงก์ `?lang=km` (เช่นในลิงก์เชิญ) และในหน้าบัญชี โดยแยกภาษาหน้าจอกับภาษาที่ใช้ตรวจคำแปล ภาษาเก็บใน cookie ของเครื่องและใน `profiles.ui_lang` ฟอนต์ Noto Sans Khmer / Myanmar / Lao โหลดเมื่อใช้ วันที่และเวลาแสดงตามภาษา

โฟร์แมนเลือกภาษาที่พูดหรือพิมพ์ ระบบแปลเป็นไทย แล้วแปลไทยกลับเป็นภาษาที่ใช้ตรวจ พร้อมเทียบตัวเลขระหว่างต้นฉบับกับภาษาไทย ฐานข้อมูลเก็บต้นฉบับ ภาษาไทย และคำแปลกลับที่ผูกกับข้อความไทยฉบับนั้น (`back_of`) `submit_entry` ปฏิเสธคำแปลกลับที่ไม่ตรงกับข้อความไทยปัจจุบัน ถ้าแปลไม่ได้ รายการจะส่งเป็นต้นฉบับและแสดง "รอตรวจภาษา" ให้หัวหน้า ข้อความระหว่างหัวหน้ากับทีมแปลเป็นภาษาของผู้รับ และเปิดดูต้นฉบับได้ ชื่อ Phase มาตรฐานมีคำแปลครบ และเจ้าของใส่ชื่อ Phase ภาษาอื่นได้

ตัวแปลอยู่หลัง adapter ใน `lib/translate.ts` เลือกด้วย env `TRANSLATOR`: ค่าเริ่มต้น `none` (ยังไม่ตั้งค่า แปลไม่ได้และขึ้น "รอตรวจภาษา" ตามจริง) และ `mock` ใช้เฉพาะ dev/เทสต์ (ไม่ทำงานบน production) ยังไม่มีผู้ให้บริการจริง เพราะต้องได้รับอนุญาตเรื่องค่าใช้จ่ายก่อน

Local: lint, typecheck, build ผ่าน backend 27 กรณี และ Playwright 18 กรณี รวมโฟร์แมนภาษาเขมรที่ส่งงานโดยไม่ต้องอ่านไทยจนหัวหน้าเห็นรายงานไทยและขอข้อมูลกลับเป็นภาษาเขมร กรณีแปลไม่ได้ และการเปิดแต่ละภาษาจากลิงก์ Staging: push migration และ deploy แล้ว ตรวจว่า `?lang=` ทั้ง 5 ภาษาเปิดถูกบนเว็บจริง

ข้อจำกัด: คำแปลภาษาเขมร พม่า ลาว ในหน้าจอเป็นร่างที่ยังไม่ผ่านเจ้าของภาษา ส่งตรวจด้วยตาราง `docs/i18n-review.csv` (สร้างใหม่ด้วย `node scripts/export-i18n-review.mjs` ให้เจ้าของภาษากรอกช่อง ok? และ correction) ทุกหน้าแปลครบทั้งห้าภาษาแล้ว (หน้าของหัวหน้าเพิ่ม 7 ธ.ค. 2026) ถ้าขาดคีย์ใดจะแสดงเป็นอังกฤษ การแปลข้อความจริงและการทดสอบด้วยข้อความตัวอย่างทั้ง 5 ภาษายังรอผู้ให้บริการ

## ผลตรวจ Phase 3 วันที่ 6 ธันวาคม 2026

Migration `phase_three_review` เพิ่ม: สถานะตรวจของรายการ (รอตรวจ / ตรวจแล้ว / ขอข้อมูลเพิ่ม / ส่งกลับแก้) ผ่าน RPC `review_entry` ที่ให้เฉพาะหัวหน้าไซต์และหัวหน้าทั้งหมด, รายการที่ถูกส่งกลับกลับไปให้ผู้ส่งแก้แล้วส่งใหม่พร้อม revision ฉบับก่อนแก้, คอมเมนต์ในรายการเดิม, เรื่องติดตาม (ผู้รับผิดชอบ วันติดตาม สถานะ) ที่โฟร์แมนสร้างได้จากปุ่ม "ต้องให้ออฟฟิศช่วย", ชื่อที่ทีมเห็น (`profiles`) จำกัดเฉพาะคนที่ทำงานไซต์เดียวกัน และหน้าที่ของเจ้าของ (สร้างไซต์, รูปปกใน bucket ส่วนตัว `site-covers`, เพิ่ม/เปลี่ยนชื่อ/เรียง/ปิด Phase พร้อมไอคอน)

หน้าใหม่: แดชบอร์ดบนหน้า "วันนี้" สำหรับหัวหน้า (ส่งแล้วกี่ไซต์ รอตรวจ เรื่องค้าง เลือกวันได้), `/inbox` (รอตรวจ / ต้องแก้หรือตอบ / เรื่องติดตาม), ประวัติฉบับแก้ไข `/sites/:site/:date/history`, `/sites/:site/settings`, `/sites/new` และค้นย้อนหลังตามไซต์ ช่วงวัน และ Phase

Local: lint, typecheck, build ผ่าน backend 24 กรณี และ Playwright 15 กรณี รวม flow ขอให้ออฟฟิศช่วย → ส่งกลับแก้ → มอบผู้รับผิดชอบ → โฟร์แมนแก้และส่งใหม่ → เปิดฉบับก่อนแก้ → ตรวจแล้ว และหัวหน้าไซต์จัดการ Phase ได้เฉพาะไซต์ตน Staging: push migration แล้ว advisors เตือนเฉพาะ RPC แบบ SECURITY DEFINER ที่ตั้งใจ (ตรวจสิทธิ์ข้างใน) และ leaked password protection ของ Auth ยังไม่ได้รันชุดทดสอบ backend บน staging รอบนี้ เพราะจะลบรายงานที่คนกรอกไว้

ยังค้างก่อน pilot: Site URL / Redirect URLs ของ Supabase Auth (ลิงก์เชิญ กู้บัญชี Google) และสมาชิกกับคำเชิญยังจัดการผ่านผู้ดูแลระบบ

## ผลตรวจ Phase 2 วันที่ 6 ธันวาคม 2026

Migration `phase_two_reports` และ `entry_submits_report` เพิ่มโครงการ Phase หน้างาน รายงานรายวัน (unique ต่อไซต์ต่อวันตาม Asia/Bangkok) รายการที่ใช้ id จาก client รูปใน bucket `report-files` และ revision การเขียนสถานะผ่าน RPC `ensure_report`, `submit_entry`, `mark_no_work` เท่านั้น `supabase db advisors` ไม่พบปัญหา

Local: lint, typecheck, build ผ่าน backend 17 กรณี (เพิ่มรายงานเดียวต่อวันเมื่อสองคนบันทึก, ส่งซ้ำไม่ซ้ำ, ไฟล์ไม่ครบส่งไม่ได้, ข้ามไซต์ไม่ได้, Phase/วันที่/ฟิลด์ล็อก, ไม่มีงานวันนี้) และ Playwright 13 กรณี รวม flow โฟร์แมน ถ่ายรูป → ข้อความ → ตรวจ → ส่ง ร่างคงอยู่หลังรีโหลด หัวหน้าเปิดรูปผ่าน `/api/media` และหัวหน้าไซต์อื่นเปิดไม่ได้

ข้อจำกัด: ปุ่มพูดทดสอบได้เฉพาะว่าแสดงบนเบราว์เซอร์ที่รองรับ ยังไม่ได้ทดสอบเสียงจริงบนมือถือ เวลาถ่ายอ่านจาก EXIF ของ JPEG ก่อนบีบอัด (`lib/exif.ts`, เพิ่ม 7 ธ.ค. 2026) แสดงบนรูปในรายงาน ถ้าไม่ทราบ (HEIC, ภาพหน้าจอ, ไฟล์ที่ถูกแก้) taken_at ว่าง ไฟล์ที่ไม่มีโซนเวลาถือเป็นเวลาของเครื่องที่เพิ่มรูป Supabase native ใน WSL เปิด Storage/Auth แบบ lazy ครั้งแรกใช้ ~15 วินาที เทสต์จึงปลุก Storage ก่อนเริ่ม

## ผลตรวจ Phase 1 วันที่ 6 ธันวาคม 2026

Local ใช้ Next.js 16.5.0 และ Supabase native บน Ubuntu 24.04 ใน WSL สร้าง fixtures ซ้ำสองรอบสำเร็จ lint, typecheck และ production build ผ่าน ชุดทดสอบ backend ผ่าน 7 กรณี และ Playwright Chromium ที่ viewport มือถือผ่าน 8 กรณี รวมถอนสิทธิ์ระหว่าง session, เปิดลิงก์ไฟล์เดิม, invite/recovery callback, ลิงก์ใช้ซ้ำ และการยกเลิกที่ callback

หลัง seed ใช้ psql เชื่อมฐาน local แล้วรัน tests/invitations.sql ด้วย ON_ERROR_STOP=1 เพื่อตรวจบัญชีอีเมลผิด การรับคำเชิญด้วยอีเมลตรง และการรับซ้ำ สคริปต์ rollback การเปลี่ยนแปลงเมื่อผ่าน รอบนี้ตรวจผ่านแล้ว

Google OAuth บน staging ตั้งแล้ว 9 ธ.ค. 2026 (โหมด Testing) แต่ยังไม่ได้ทดสอบ Google sign-in และการเชื่อมกับบัญชีรหัสผ่านเดิม ระบบอีเมล staging (SMTP) ยังไม่ตั้ง จึงยังไม่ได้ทดสอบการส่งอีเมลถึงผู้รับจริง การทดสอบ callback ใน local ใช้ลิงก์จริงจาก Auth Admin generateLink
