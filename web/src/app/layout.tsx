import { config } from "@tijiarat/shared/config";
import { fontVariables } from "@tijiarat/shared/fonts";
import { Providers } from "@tijiarat/shared/layout/providers";
import type { Metadata, Viewport } from "next";
import { site } from "@/config/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(config.urls.web),
  title: { default: `${site.name}: buy and sell in Pakistan`, template: `%s | ${site.name}` },
  description: site.description,
  openGraph: { type: "website", siteName: site.name, locale: "en_PK", title: site.tagline, description: site.description },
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
