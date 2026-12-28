-- รีเซ็ตข้อมูลทั้งหมด (รันใน Supabase SQL Editor ก่อนเริ่มระบบใหม่)
-- คำเตือน: ลบข้อมูลทั้งหมดในตาราง products, transactions, profiles

begin;

-- ลบข้อมูลเก่า
truncate table public.transactions restart identity cascade;
truncate table public.products cascade;
truncate table public.profiles cascade;

-- รีเซ็ต sequence เลขที่เอกสาร
alter sequence public.tx_no_seq restart with 1;

commit;

-- (ทางเลือก) ลบผู้ใช้ในระบบ Auth ด้วย (ต้องใช้ service role / รันใน SQL Editor ที่มีสิทธิ์)
-- delete from auth.users;
