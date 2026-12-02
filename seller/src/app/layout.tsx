import { fontVariables } from "@tijiarat/shared/fonts";
import { Providers } from "@tijiarat/shared/layout/providers";
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Tijiarat Seller", template: "%s | Tijiarat Seller" },
  description: "Manage your listings, messages and sales on Tijiarat.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0b5d57" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
