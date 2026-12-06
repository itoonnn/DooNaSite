import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { IBM_Plex_Sans_Thai } from "next/font/google";
import "./style.css";

const sans = IBM_Plex_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "DooNaSite · ดูหน้าไซต์",
  description: "รายงานหน้างานก่อสร้าง",
  applicationName: "DooNaSite",
};

export const viewport: Viewport = {
  themeColor: "#172B4D",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="th" className={sans.variable}>
      <body>{children}</body>
    </html>
  );
}
