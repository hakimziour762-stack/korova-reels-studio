import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ServiceWorker } from "@/components/service-worker";

export const metadata: Metadata = {
  title: "Korova Reels Studio",
  description: "زوج ريلزات من مباريات حقيقية، مونتاج ونشر تلقائي على Facebook وInstagram.",
  manifest: "/manifest.webmanifest",
  applicationName: "Korova Reels",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#07110d",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar-DZ" dir="rtl">
      <body>
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
