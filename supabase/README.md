# เซิร์ฟเวอร์ AI ช่วยตอบ (Supabase)

ฟังก์ชัน `ai-reply` รับแชตล่าสุด (ลบข้อมูลส่วนตัวแล้ว) ข้อมูลร้าน และคำตอบที่บันทึกไว้จากแอป QuickWai
แล้วทำดังนี้:

1. ตรวจโค้ด AI (`QA1.`) ด้วยกุญแจสาธารณะเดียวกับ `desktop/license-public.pem` (โค้ด `QR1.` ใช้ไม่ได้)
2. หักโควตารายวันของโค้ดนั้น 1 ครั้ง (นับวันตามเวลาไทย)
3. ถาม Gemini ให้เลือกคำตอบที่เข้ากับแชตได้สูงสุด 3 ชุด และร่างข้อความตอบ (ตัวเลขทุกตัวต้องมาจากข้อมูลร้าน)
4. บันทึกเฉพาะป้ายกำกับ (intent, id ชุดคำตอบ, miss, เวลาที่ใช้) ลงตาราง `ai_logs` **ไม่เก็บข้อความแชต**

พนักงานกดวางและกด Enter เองเสมอ เซิร์ฟเวอร์ไม่ส่งข้อความหาลูกค้า

## ติดตั้ง

สร้างโปรเจกต์ Supabase เองที่ supabase.com ก่อน แล้วรันในโฟลเดอร์ QuickWai:

```powershell
supabase login
```

```powershell
supabase link --project-ref <ref>
```

```powershell
supabase db push --remote
```

ตั้งค่าคีย์ด้วยตัวเอง (พิมพ์เองในเทอร์มินัล ห้ามใส่ลงไฟล์หรือ commit):

```powershell
supabase secrets set GEMINI_API_KEY=<คีย์ของคุณ> GEMINI_MODEL=gemini-3.6-flash
```

`SUPABASE_URL` และ `SUPABASE_SERVICE_ROLE_KEY` Supabase ใส่ให้ฟังก์ชันเองอยู่แล้ว

```powershell
supabase functions deploy ai-reply --no-verify-jwt --project-ref <ref>
```

Supabase CLI รุ่นใหม่ใช้ฐานข้อมูลในเครื่องเป็นค่าเริ่มต้น จึงต้องใส่ `--remote` และ `--project-ref` ให้ไปที่โปรเจกต์บนคลาวด์

ใช้ `--no-verify-jwt` เพราะฟังก์ชันตรวจโค้ด AI เอง (ไม่ใช้ JWT ของ Supabase)

URL ของฟังก์ชัน: `https://<ref>.supabase.co/functions/v1/ai-reply`

> ใช้คีย์ Gemini แบบเสียเงิน (เปิด billing) เพราะคีย์ฟรีอาจถูก Google นำข้อมูลไปใช้ปรับปรุงผลิตภัณฑ์
>
> ชื่อรุ่นอยู่ใน secret `GEMINI_MODEL` อย่างเดียว เปลี่ยนรุ่นได้โดยไม่ต้อง deploy ใหม่
> (`gemini-2.5-flash` จะถูกเลิกใช้ 1 ธ.ค. 2026)

## ทดสอบ

โค้ดผิด → ต้องได้ 401:

```powershell
curl.exe -s -i -X POST https://<ref>.supabase.co/functions/v1/ai-reply -H "content-type: application/json" -d '{\"code\":\"QA1.x.y\",\"messages\":[{\"from\":\"customer\",\"text\":\"hi\"}]}'
```

โค้ดจริง (สร้างด้วยเครื่องมือออกโค้ด AI) → ต้องได้ 200 พร้อม `remaining`
ลองตั้งโควตาเป็น 1 แล้วเรียกซ้ำ ครั้งที่สองต้องได้ 429:

```powershell
curl.exe -s -i -X POST https://<ref>.supabase.co/functions/v1/ai-reply -H "content-type: application/json" -d '{\"code\":\"<QA1 โค้ด>\",\"machineId\":\"<รหัสเครื่อง>\",\"messages\":[{\"from\":\"customer\",\"type\":\"text\",\"text\":\"ค่าส่งเท่าไหร่คะ\",\"time\":\"10:00\"}],\"shop\":{\"facts\":[{\"key\":\"ค่าส่ง\",\"value\":\"50 บาท\"}],\"products\":[]},\"replies\":[{\"id\":\"1\",\"name\":\"ค่าส่ง\",\"text\":\"ค่าส่ง 50 บาทค่ะ\"}]}'
```

ทดสอบโค้ดในเครื่อง (ต้องมี Deno): `deno test supabase/functions/ai-reply/`

## สัญญาการเรียก (สำหรับแอปเดสก์ท็อป)

`POST` JSON ไม่เกิน 100 KB:

```json
{
  "code": "QA1....",
  "machineId": "...",
  "messages": [{ "from": "customer", "type": "text", "text": "...", "time": "..." }],
  "shop": { "facts": [{ "key": "...", "value": "..." }], "products": [{ "name": "...", "aliases": ["..."], "price": "...", "note": "..." }] },
  "replies": [{ "id": "...", "name": "...", "text": "ข้อความชุดแรก ไม่เกิน 300 ตัวอักษร" }]
}
```

`messages` 1–10 รายการ, `replies` ไม่เกิน 200 รายการ

ตอบ 200:

```json
{ "setIds": ["..."], "draft": "...", "intent": "ถามราคา", "sources": ["..."], "miss": false, "remaining": 47 }
```

ข้อผิดพลาดตอบเป็น `{ "error": "<ข้อความภาษาไทย>" }`:
400 ข้อมูลผิด, 401 โค้ดผิด/ไม่มี/เป็น QR1, 403 หมดอายุหรือคนละเครื่อง, 405 ไม่ใช่ POST,
413 ใหญ่เกิน 100 KB, 429 โควตาวันนี้หมด (มี `remaining: 0`), 500 ฐานข้อมูลขัดข้อง, 502 Gemini ตอบไม่ได้
