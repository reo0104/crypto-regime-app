import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HUE Crypto Regime | 仮想通貨チャート相場レジーム自動色分け",
  description:
    "時系列セグメンテーションライブラリ HUE (tshue) により仮想通貨の24時間相場レジームを自動分割し、ローソク足チャートの背景を状態ごとに色分け表示するダッシュボード",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja" className="dark">
      <body className="min-h-screen bg-[#0b1120] text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
