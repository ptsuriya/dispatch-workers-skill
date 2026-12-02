<div align="center">

# 🧭 dispatch-workers

**สกิลสำหรับ agent: แบ่งงานให้ worker ราคาถูกทำ แล้วตรวจผลเองทุกครั้ง**

วางแผนเป็นตั๋วเล็ก · แจก CLI ฟรีหรือราคาถูกก่อน · ตรวจทุกผลลัพธ์ · รีวิวด้วยโมเดลอื่น · ส่งต่องานให้เรียบร้อย

[English](README.md) · **ไทย**

</div>

---

## ทำไมต้องมี

โมเดลเก่งราคาแพง ส่วน worker ถูกแต่พลาดได้ สกิลนี้ให้โมเดลหลัก (ตั้งใจใช้ Claude Sonnet) เป็น **ผู้ประสานงาน**
คือประเมินขนาดงาน แตกเป็นตั๋วเล็ก ให้ worker ราคาถูกลงมือพิมพ์ และไม่เชื่อผลใดจนกว่าจะตรวจเอง

## ประตูวัดความซับซ้อน

| Tier | เหมาะกับ | ทำอะไร |
|---|---|---|
| **0 ทำเอง** | พิมพ์ผิด ค่า config แก้จุดเล็กที่ชัดเจน | ผู้ประสานงานแก้และตรวจเอง ไม่เรียก worker |
| **1 worker เดียว** | งานขอบเขตชัด | ตั๋วเดียว worker เดียว แล้วตรวจ |
| **2 ขนาน** | หลายส่วนที่แยกกันได้ | worker 2-3 ตัว ตัวที่แก้ไฟล์ใช้ worktree แยกกัน แล้วตรวจหลังรวม |
| **3 ซับซ้อน** | architecture, security, migration | ใช้ลำดับเต็มด้านล่าง |

## ลำดับการทำงาน (tier 3)

| ขั้น | ทำอะไร |
|---|---|
| **เช็กก่อนเริ่ม** | `scripts/preflight.mjs` รายงานสกิล worker เครื่องมือเสริม config และความพร้อมของ git |
| **ซัก → สเปก → ตั๋ว** | `grill-with-docs`, `to-spec`, `to-tickets`: ตั๋วละหนึ่งจุดประสงค์ ระบุไฟล์ มีเทส บอกว่าตั๋วไหนรอตั๋วไหน |
| **แจกงาน** | `scripts/dispatch.mjs` รันตั๋วพร้อม timeout และเพดาน retry, งานขนาน, budget |
| **ตรวจเอง** | ตัวรันเทียบรายงานกับไฟล์จริง คุณยังต้องอ่าน diff และรันเทสตามระดับความเสี่ยง |
| **รีวิวอิสระ** | งานเสี่ยงสูงให้โมเดลคนละตัวกับคนเขียนรีวิว |
| **ส่งต่อ** | `handoff` ทิ้งสถานะ คำถามที่ค้าง และตั๋วถัดไป |

## ติดตั้ง

```bash
npx skills add ptsuriya/dispatch-workers-skill
```

เพิ่ม `-g` เพื่อติดตั้งระดับผู้ใช้ จากนั้นสั่ง agent ให้แจกงาน หรือเรียกสกิลตามชื่อ

## ต้องมีอะไรบ้าง

Node 20 ขึ้นไป, git และ CLI ของ worker ตัวใดก็ได้ ไม่มี npm dependency

```bash
node scripts/preflight.mjs
```

| สถานะ | ความหมาย | exit |
|---|---|---|
| `READY` | สิ่งที่ตรวจมีครบ | 0 |
| `OPTIONAL_MISSING` | ขาดสกิลเสริม worker หรือเครื่องมือเสริม | 0 |
| `DEGRADED` | ใช้ได้แบบมีข้อจำกัด: ไม่ใช่ git repo, worker ยังไม่ login หรือเข้ากันไม่ได้, ไม่มี worker ใช้ได้ | 0 |
| `BLOCKED` | ขาดสกิลที่ต้องมี หรือ config ผิด | 1 |

| ประเภท | รายการ |
|---|---|
| **สกิลที่ต้องมี** | `caveman` `ponytail` `grilling` `domain-modeling` `grill-with-docs` `to-spec` `to-tickets` `handoff` `code-review` |
| **สกิลเสริม** | `wayfinder` `implement` `diagnosing-bugs` `tdd` |
| **Worker** (ไม่บังคับ) | `codex` `opencode` `claude` `muse` `copilot` `agy` |
| **เครื่องมือ** (ไม่บังคับ) | [RTK](https://github.com/rtk-ai/rtk), [Serena](https://github.com/oraios/serena), [ccusage](https://github.com/ccusage/ccusage), [context-mode](https://github.com/mksglu/context-mode) (ทดลอง สกิลไม่เปิดให้เอง) |

preflight ไม่ติดตั้งอะไรและไม่แก้ config ใช้ `--probe codex,opencode:opencode/big-pickle` เพื่อส่ง prompt บรรทัดเดียวพิสูจน์ว่า worker ตอบได้ (เสีย token)

## รันตั๋ว

```bash
node scripts/dispatch.mjs run --task demo --ticket T-001 --worker codex --model gpt-5.6-luna --prompt ticket.md --files src/,tests/
```

รันจากโฟลเดอร์โปรเจกต์ที่จะแก้ โดยชี้ path ไปที่ `scripts/` ของสกิล ผลที่ได้คือรายงาน JSON ขนาดจำกัด
(`success`, `partial`, `failed`, `blocked`, `quota_exceeded`) พร้อมไฟล์ที่เปลี่ยนจริง ประเภทความล้มเหลว
ขั้นถัดไปที่แนะนำ และ usage ที่ CLI รายงาน ค่าที่วัดไม่ได้เป็น `null`

| ตัวควบคุม | ค่าเริ่มต้น | บังคับจริงไหม |
|---|---|---|
| worker ขนาน | 3 | บังคับ |
| retry ต่อตั๋ว | 1 (บวก fallback 2 ครั้งเมื่อโควต้าหมด/login/ขาด dependency) | บังคับ |
| worker ต่อ task | 6 | บังคับ |
| timeout | 900 วินาที | บังคับ |
| ขนาดรายงาน | 3000 ตัวอักษร | บังคับ |
| budget token / ค่าใช้จ่าย | ปิด | แบบอ่อน: เช็กก่อนแจกงานแต่ละครั้ง |

ปรับค่าใน `<project>/.dispatch/config.json` (เริ่มจาก `config.example.json`) จากนั้นบันทึกผลตรวจและดูยอดรวม:

```bash
node scripts/dispatch.mjs verify --task demo --ticket T-001 --result pass
```

```bash
node scripts/dispatch.mjs summary --task demo
```

## เทสและ benchmark

```bash
node --test tests/*.test.mjs
```

เทสใช้ worker ปลอม จึงไม่เสีย token วิธีเทียบสกิลเก่ากับใหม่อยู่ที่ `references/benchmark.md`

## โครงสร้าง repo

```
SKILL.md                    ตัวสกิล
config.example.json         ค่าเพดานเริ่มต้น
scripts/preflight.mjs       ตรวจความพร้อม
scripts/dispatch.mjs        ตัวรันตั๋ว เพดาน ตรวจรายงาน และ log usage
scripts/adapters.mjs        คำสั่งและตัวอ่าน usage ของแต่ละ CLI
references/                 routing, worker, โมเดลฟรี, รูปแบบรายงาน, เครื่องมือเสริม, บทเรียน, benchmark
tests/                      ชุดเทส node:test
MIGRATION.md                สิ่งที่เปลี่ยนจากเวอร์ชันก่อน
```

## ข้อจำกัดตามจริง

- **ยังไม่มีผลวัดว่าประหยัด token ได้เท่าไร** worker เองก็เสีย token ตอนเริ่มงาน จึงให้งาน tier 0 อยู่กับผู้ประสานงาน
- ทดสอบบน macOS เครื่องเดียว (2026-12-01) ตัวรันยังไม่ได้ทดสอบบน Linux และ Windows โดยบน Windows ตัว `.cmd` ของ npm อาจเปิดไม่ได้
- ยังไม่ได้ลองโหมดแก้ไฟล์ของ muse และ copilot ส่วน RTK, Serena, ccusage, context-mode ยังไม่ได้ติดตั้งหรือทดสอบ
- ถ้าตัวรันถูก force kill ตัว worker จะรันต่อโดยไม่มี timeout และตั๋วนั้นจะถูกบล็อกจนกว่าคุณจะหยุด process เอง เทสรันบน Node 26 เท่านั้น
- budget token และค่าใช้จ่ายเป็นแบบอ่อน codex, muse, copilot ไม่รายงานค่าใช้จ่ายเป็นดอลลาร์
- ตัวรันมองไม่เห็นไฟล์ที่ git ignore หรือการเขียนนอก repo และบอกไม่ได้ว่าเทสที่ worker อ้างรันจริง
- การปิดบัง secret ใช้การจับรูปแบบเท่านั้น อย่าใส่ secret ในตั๋ว

## สัญญาอนุญาต

[MIT](LICENSE)
