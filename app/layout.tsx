import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { IBM_Plex_Sans_Thai, Noto_Sans_Khmer, Noto_Sans_Lao, Noto_Sans_Myanmar } from "next/font/google";
import { getLang } from "@/lib/lang";
import "./style.css";

const sans = IBM_Plex_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});
// Scripts for the team's other languages; only downloaded when the page uses them.
const khmer = Noto_Sans_Khmer({ subsets: ["khmer"], weight: ["400", "600"], variable: "--font-khmer", display: "swap", preload: false });
const myanmar = Noto_Sans_Myanmar({ subsets: ["myanmar"], weight: ["400", "600"], variable: "--font-myanmar", display: "swap", preload: false });
const lao = Noto_Sans_Lao({ subsets: ["lao"], weight: ["400", "600"], variable: "--font-lao", display: "swap", preload: false });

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

export default async function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang={await getLang()} className={[sans.variable, khmer.variable, myanmar.variable, lao.variable].join(" ")}>
      <body>{children}</body>
    </html>
  );
}
