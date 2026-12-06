import type { ReactNode } from "react";
import "./style.css";
export const metadata = { title: "DooNaSite · ดูหน้าไซต์" };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body>
        <header>
          DooNaSite <small>ดูหน้าไซต์</small>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
