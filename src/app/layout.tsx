import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AUI Studio — GenUI 三阶段管线工作台",
  description:
    "面向火山方舟 Doubao Seed 模型的 AI 生成动态界面（GenUI）阶段一工作台：意图任务识别、标准控件规划与 12 栅格线框排布。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full">
      <body className="min-h-full flex flex-col bg-[var(--surface-canvas)] text-[var(--ink-primary)]">
        {children}
      </body>
    </html>
  );
}
