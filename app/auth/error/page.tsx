export default function ErrorPage() {
  return (
    <section>
      <h1>เข้าสู่ระบบไม่สำเร็จ</h1>
      <p>คำขอถูกยกเลิกหรือลิงก์หมดอายุ</p>
      <a href="/auth/login">กลับไปเข้าสู่ระบบ</a>
    </section>
  );
}
