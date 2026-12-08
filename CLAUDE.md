@AGENTS.md

# Claude notes

- ตอบผู้ใช้เป็นภาษาไทย เว้นแต่ผู้ใช้ขอเป็นอย่างอื่น
- ก่อนแก้ฐานข้อมูลหรือ policy ให้โหลด skill `supabase-postgres-best-practices` ก่อนเสมอ
- ตรวจหน้าจริงด้วย Playwright หรือ browser pane หลังแก้ UI และแนบหลักฐาน
- ใน Git Bash เมื่อเรียก `wsl` พร้อม path ของ Linux ให้ตั้ง `MSYS_NO_PATHCONV=1` และเขียนคำสั่งลงสคริปต์แทนการส่งผ่าน `bash -c` เพื่อกันการแปลง path และ `$` ระหว่าง shell
- แบ่งงานตามรุ่นโมเดล (กฎหลักอยู่ใน `~/.claude/CLAUDE.md`): แชตหลัก Opus คิดและวางแผน, ตรวจ/รวบรวมข้อมูลส่ง `reviewer` (Sonnet), งานลงมือตามแผนชัดส่ง `executor` (Haiku) ทั้งสองอยู่ใน `.claude/agents/`
