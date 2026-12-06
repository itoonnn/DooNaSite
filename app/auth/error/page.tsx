import { Icon, Mark } from "@/lib/icons";

export default function ErrorPage() {
  return (
    <main className="auth">
      <div className="auth-brand">
        <Mark size={56} />
        <span className="brand-name">DooNaSite</span>
      </div>
      <section className="card auth-card">
        <h1 className="section-title">เข้าสู่ระบบไม่สำเร็จ</h1>
        <p className="notice attention"><Icon name="alert" />คำขอถูกยกเลิกหรือลิงก์หมดอายุ</p>
        <a className="btn btn-block" href="/auth/login">กลับไปเข้าสู่ระบบ</a>
      </section>
    </main>
  );
}
