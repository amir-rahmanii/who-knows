import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const body = localFont({ src: "./fonts/nunito.woff2", variable: "--body", weight: "200 1000" });
const display = localFont({ src: "./fonts/titan.woff2", variable: "--display" });
export const metadata: Metadata = {
  title: "WhoKnows | Anime & TV Quiz",
  description: "Start a private anime and TV quiz with friends.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html className={body.variable + " " + display.variable} lang="en">
      <body className="bg-night font-sans font-body leading-[1.45] text-white scheme-dark before:fixed before:inset-0 before:-z-10 before:bg-room before:bg-cover before:bg-center has-[dialog[open]]:overflow-hidden">
        {children}
      </body>
    </html>
  );
}
