import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import PwaRegister from "@/components/PwaRegister";
import {
  BookOpen,
  Brain,
  Download,
  LayoutDashboard,
  ListChecks,
  ScrollText,
  ShieldCheck,
} from "lucide-react";
import "./globals.css";

export const metadata: Metadata = {
  title: "COMMANDER AI — منصة الوكلاء المحلية",
  applicationName: "COMMANDER AI",
  appleWebApp: { capable: true, title: "COMMANDER", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
  description:
    "وكيل ذكاء اصطناعي محلي متعدد المهام: تخطيط، بوابة أمان مستقلة، موافقات، تنفيذ موثّق، ذاكرة قابلة للتحكم، وسجل تدقيق.",
};

export const viewport: Viewport = {
  themeColor: "#050914",
  width: "device-width",
  initialScale: 1,
};

const NAV = [
  { href: "/", label: "مركز القيادة", Icon: LayoutDashboard },
  { href: "/tasks", label: "المهام", Icon: ListChecks },
  { href: "/memory", label: "الذاكرة", Icon: Brain },
  { href: "/audit", label: "سجل التدقيق", Icon: ScrollText },
  { href: "/security", label: "السياسة والأدوات", Icon: ShieldCheck },
  { href: "/docs", label: "التوثيق", Icon: BookOpen },
  { href: "/downloads", label: "التنزيلات", Icon: Download },
  { href: "/login", label: "حساب المالك", Icon: ShieldCheck },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className="antialiased">
        <PwaRegister />
        <div className="min-h-screen">
          <header className="sticky top-0 z-40 border-b border-white/10 bg-slate-950/80 backdrop-blur-xl">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3">
              <Link href="/" className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-base font-black text-slate-950 shadow-lg shadow-emerald-500/20">
                  C
                </span>
                <span className="leading-tight">
                  <span className="block text-sm font-bold tracking-wide text-slate-50">COMMANDER AI</span>
                  <span className="block text-[11px] text-emerald-300/80">
                    محلي أولاً · الأمان أولاً · متعدد المهام
                  </span>
                </span>
              </Link>

              <nav className="flex flex-1 flex-wrap items-center gap-1 text-sm">
                {NAV.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
                  >
                    <item.Icon size={15} strokeWidth={1.8} />
                    {item.label}
                  </Link>
                ))}
              </nav>

              <span className="hidden items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 text-[10px] font-bold text-emerald-200 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                مصادقة المالك مفعّلة
              </span>
            </div>
          </header>

          <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>

          <footer className="mx-auto max-w-6xl px-4 pb-10 pt-4 text-[11px] leading-relaxed text-slate-500">
            COMMANDER AI — الوكيل لا ينفّذ لأن النموذج طلب ذلك، بل فقط عندما تسمح السياسة الأمنية ويوافق المالك.
            جميع القرارات الحساسة تُسجَّل في سجل التدقيق.
          </footer>
        </div>
      </body>
    </html>
  );
}
