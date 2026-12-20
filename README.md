# PRODUCT03 Production Dashboard

เว็บแดชบอร์ดแสดงข้อมูลการผลิตจากไฟล์ Excel ใน `data/` (Express + vanilla JS)

- ตัวกรอง Month / Day / Shift / Model
- KPI 7 การ์ด + กราฟ + ตารางสรุปตาม Model / Lot
- อัปโหลดไฟล์ Excel ได้หลายไฟล์หรือทั้งโฟลเดอร์
- บันทึกรายงาน KPI เป็นไฟล์ Excel (.xlsm) พร้อมมาโครปุ่ม Import Data
- ดาวน์โหลดรายงานล่าสุดที่ `/downloads/Product03_Report.xlsm`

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

ถ้าไม่ใช้ Blueprint ให้สร้าง **Web Service** แบบ Docker แล้วตั้ง Environment Variable `DATABASE_URL` เอง (ไม่ตั้งก็ใช้แดชบอร์ดได้ แต่บันทึกรายงาน KPI ไม่ได้)

หมายเหตุ: แผนฟรีของ Render เป็นดิสก์ชั่วคราว ไฟล์ที่อัปโหลดและรายงานที่บันทึกจะหายเมื่อ redeploy หรือเซอร์วิส restart ส่วน GitHub Pages ใช้ไม่ได้กับเว็บนี้ เพราะต้องรันเซิร์ฟเวอร์ Express และ Python

## โครงสร้างโปรเจกต์

| ไฟล์/โฟลเดอร์ | หน้าที่ |
| --- | --- |
| `server.js` | เว็บเซิร์ฟเวอร์ Express และ API ทั้งหมด |
| `lib/` | อ่าน Excel, สร้างรายงาน, กราฟ, ที่เก็บรายงาน, ฐานข้อมูล |
| `public/` | หน้าเว็บแดชบอร์ดและไฟล์ดาวน์โหลด |
| `data/` | ไฟล์ Excel ต้นฉบับ (`Product03.xls`) |
| `scripts/add_macro.py` | ใส่ VBA มาโคร `ImportData` และปุ่มลงในรายงาน `.xlsm` |
| `Dockerfile`, `render.yaml` | ตั้งค่าขึ้นออนไลน์ |

## Browserless (เชื่อมต่อเบราว์เซอร์ระยะไกล)

สคริปต์ `scripts/browserless-example.js` ใช้ `puppeteer-core` เชื่อมต่อ Browserless ผ่าน CDP แล้วเปิดหน้าเว็บสาธารณะ `https://example.com/` เพื่ออ่านชื่อหน้า

1. สร้างบัญชีและคัดลอก API token จาก <https://browserless.io/account/>
2. คัดลอกไฟล์ตัวอย่าง env แล้วใส่ token ของคุณ:

   ```bash
   cp .env.example .env
   ```

   แก้ไข `.env`:

   ```dotenv
   BROWSERLESS_TOKEN=<token ของคุณ>
   ```

3. รันตัวอย่าง:

   ```bash
   npm run browserless:example
   ```

   ผลลัพธ์ที่คาดหวัง:

   ```text
   Browserless connected. Page title: Example Domain
   ```

สคริปต์อ่าน `BROWSERLESS_TOKEN` จาก environment (หรือจาก `.env` ถ้ามี) และเชื่อมต่อกับ endpoint `wss://production-sfo.browserless.io` โดยไม่แสดง token ใน log ถ้าใช้ region อื่น ให้แก้ค่า `BROWSERLESS_ENDPOINT` ใน `scripts/browserless-example.js` เป็น `production-lon.browserless.io` หรือ `production-ams.browserless.io` ห้าม commit ไฟล์ `.env`
