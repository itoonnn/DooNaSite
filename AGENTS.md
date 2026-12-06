# DooNaSite — Agent Entry Point

แอปรายงานหน้างานก่อสร้าง (PWA) ไฟล์นี้บอกว่าต้องอ่านอะไรและรันอะไร กฎผลิตภัณฑ์และขอบเขตอยู่ในเอกสารต้นทาง ห้ามคัดลอกมาซ้ำที่นี่

## อ่านตามลำดับ

1. [PRD.md](PRD.md) — ข้อกำหนดและเกณฑ์รับงานของ MVP
2. [PRD_PHASES.md](PRD_PHASES.md) — แผน v2 ขอบเขตและเกณฑ์ผ่านแต่ละ Phase **เริ่ม Phase ใดก็ต่อเมื่อผู้ใช้สั่ง**
3. [BUILD_PROMPT.md](BUILD_PROMPT.md) — วิธีทำงาน หลักออกแบบให้แก้ง่าย CI แบรนด์ และข้อกำหนดสะสม
4. [README.md](README.md) — วิธีรันในเครื่อง บัญชีทดสอบ และผลตรวจล่าสุด

## Stack และ docs ที่ตรงเวอร์ชัน

Next.js 16.5 (App Router) + Supabase (Auth, Postgres RLS, private Storage) บน Node 24 เวอร์ชันพวกนี้ใหม่กว่าที่ AI เคยเรียนมา ให้อ่าน docs ที่มากับแพ็กเกจก่อนเขียนโค้ด:

- Next.js: `node_modules/next/dist/docs/` (ดู `index.md`) และ `node_modules/next/AGENTS.md`
- Supabase client: `node_modules/@supabase/*/AGENTS.md`
- Supabase CLI: ใช้ `--help` ทุกครั้ง อย่าเดาคำสั่ง

## โครงสร้างโค้ด

- `app/` หน้าและ route handlers · `lib/` logic และ Supabase clients · `proxy.ts` refresh session
- `supabase/migrations/` สร้างไฟล์ใหม่ทุกครั้ง ห้ามแก้ migration ที่รันแล้ว
- `scripts/seed.mjs` ข้อมูลทดลอง รันซ้ำได้ และรับเฉพาะ loopback
- `tests/` backend (`access.mjs`), Playwright (`*.spec.ts`), SQL (`*.sql` rollback เอง)

## ตรวจงานก่อนส่ง

```
npm run lint
npm run typecheck
npm run build
node --env-file=.env.local scripts/seed.mjs
npm test
npx playwright test
```

ชุด SQL รันด้วย `psql -X ... -v ON_ERROR_STOP=1 -f tests/<file>.sql` ตาม README Supabase local รันแบบ native ใน WSL ดูพอร์ตด้วย `supabase status` Playwright ต้องใช้พอร์ต 3000 ว่าง

## Skills ในโปรเจกต์

| เมื่อทำ | ใช้ |
|---|---|
| ตาราง, migration, RLS, function, index, เทสต์สิทธิ์ | `supabase-postgres-best-practices` + `supabase` |
| Auth, Storage, CLI, debug Supabase | `supabase` |
| React / Next.js components, data fetching | `vercel-react-best-practices` |
| ออกแบบหรือขัดเกลา UI | `impeccable` (ยึด CI ใน BUILD_PROMPT) |
| ตรวจ UI / accessibility ก่อนส่ง | `web-design-guidelines` |

## ข้อห้าม

- ห้ามใช้บริการที่มีค่าใช้จ่าย, deploy production หรือติดตั้งเครื่องมือนอกขอบเขตโดยไม่ได้รับอนุญาต
- คีย์จริงอยู่ใน `.env.local` เท่านั้น ห้ามใส่ใน repo, log หรือข้อความ
- ห้ามรายงานว่า "ผ่าน" ถ้าไม่ได้รันจริง และ mock ไม่นับเป็นหลักฐานว่าบริการจริงผ่าน
