# PRODUCT03 Production Dashboard

เว็บแดชบอร์ดแสดงข้อมูลการผลิตจากไฟล์ Excel ใน `data/` (Express + vanilla JS)

- ตัวกรอง Month / Day / Shift / Model
- KPI 7 การ์ด + กราฟ + ตารางสรุปตาม Model / Lot
- อัปโหลดไฟล์ Excel ได้หลายไฟล์หรือทั้งโฟลเดอร์
- บันทึกรายงาน KPI เป็นไฟล์ Excel (.xlsm) พร้อมมาโครปุ่ม Import Data

## เริ่มใช้งานในเครื่อง

```bash
npm install
npm start
```

สำหรับรายงาน Excel แบบ macro (ปุ่มนำเข้าข้อมูล) ต้องติดตั้ง Python และ pyOpenVBA เพิ่ม:

```bash
pip install pyOpenVBA
```

เปิด `http://localhost:3000`

ถ้าต้องการบันทึกรายงาน KPI ต้องมี PostgreSQL และตั้งค่า `DATABASE_URL`:

```bash
cp .env.example .env
# แก้ไข DATABASE_URL=<connection string>
npm run migrate
```

## ขึ้นออนไลน์ผ่าน GitHub + Render

โปรเจกต์มี `Dockerfile` (Node.js + Python + pyOpenVBA) และ `render.yaml` พร้อมใช้แล้ว

1. อัปโหลดโค้ดขึ้น GitHub repository
2. เข้า <https://dashboard.render.com> → **New** → **Blueprint**
3. เลือก repository แล้วกด **Apply** — Render จะสร้างเว็บเซอร์วิส `product03-dashboard` และฐานข้อมูล PostgreSQL `product03-db` ให้อัตโนมัติ
4. รอ deploy เสร็จ เปิด URL ที่ Render ให้มา (เช่น `https://product03-dashboard.onrender.com`)

หมายเหตุ: แผนฟรีของ Render เป็นดิสก์ชั่วคราว ไฟล์ที่อัปโหลดและรายงานที่บันทึกจะหายเมื่อ redeploy หรือเซอร์วิส restart ส่วน GitHub Pages ใช้ไม่ได้กับเว็บนี้ เพราะต้องรันเซิร์ฟเวอร์ Express และ Python

## Browserless

สคริปต์ `scripts/browserless-example.js` ใช้ `puppeteer-core` เชื่อมต่อ Browserless ผ่าน CDP

1. สร้างบัญชีและคัดลอก API token จาก <https://browserless.io/account/>
2. `cp .env.example .env` แล้วใส่ `BROWSERLESS_TOKEN=<token ของคุณ>`
3. รัน `npm run browserless:example`

ห้าม commit ไฟล์ `.env`
