import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "BriefReady — Turn Vague Ideas Into Crystal-Clear Project Briefs",
  description:
    "AI-powered project brief builder with deterministic quote verification. Extract confirmed requirements, spot unclear wording, uncover missing decisions, and generate prioritized client questions.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#070b14] text-slate-100 selection:bg-violet-500/30 selection:text-violet-100">
        {children}
      </body>
    </html>
  );
}
