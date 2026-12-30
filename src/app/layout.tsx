import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import AttributionCaptureBoundary from "@/components/attribution/AttributionCaptureBoundary";
import { getRobotsMetadata, SITE_URL } from "@/lib/seo/site-url";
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
  metadataBase: new URL(SITE_URL),
  title: "Professional Cleaning Services in DFW, TX | CleanPerfecto",
  description:
    "CleanPerfecto provides professional house, deep, move-out, and commercial cleaning across the Dallas–Fort Worth (DFW) area. Get your personalized cleaning quote.",
  robots: getRobotsMetadata(),
  openGraph: {
    type: "website",
    siteName: "CleanPerfecto",
    locale: "en_US",
    images: [
      {
        url: "/images/cleanperfecto-hero-poster.webp",
        width: 1200,
        height: 630,
        alt: "CleanPerfecto professional home cleaning across Dallas–Fort Worth",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    images: ["/images/cleanperfecto-hero-poster.webp"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AttributionCaptureBoundary />
        {children}
      </body>
    </html>
  );
}
