# PRODUCT03 Production Dashboard

แดชบอร์ดแสดงข้อมูลการผลิตจากไฟล์ Excel ใน `data/` (Express + vanilla JS)

## เริ่มใช้งาน

```bash
npm install
npm start
```

สำหรับรายงาน Excel แบบ macro (ปุ่มนำเข้าข้อมูล) ต้องติดตั้ง Python และ pyOpenVBA เพิ่ม:

```bash
pip install pyOpenVBA
```

เปิด `http://localhost:3000`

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
