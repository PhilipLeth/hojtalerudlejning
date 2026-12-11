import type { Metadata } from "next";
import Script from "next/script";
import BurgerMenu from "@/components/BurgerMenu";
import TopBar from "@/components/TopBar";
import SiteHeader from "@/components/SiteHeader";
import BookingDrawer from "@/components/BookingDrawer";
import Fejlopsamling from "@/components/Fejlopsamling";
import InquiryDrawer from "@/components/InquiryDrawer";
import { localeAlternates } from "@/lib/hreflang";
import { ADS_CONVERSION_ID } from "@/lib/analytics";
import { startPrisKr } from "@/lib/products";
import "./globals.css";
import "./pro-theme.css";

import { ogImages } from "@/lib/og";
const GTM_ID = "GTM-M52R25VF";
const GA_ID = "G-QDXW7S53GF";

export const metadata: Metadata = {
  metadataBase: new URL("https://lejhojtaler.dk"),
  // Hjemmeskærms-appen, se /admin/notifikationer. iOS henter ikonet herfra,
  // når siden lægges på hjemmeskærmen.
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Lejhøjtaler", statusBarStyle: "black-translucent" },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  title: `Lej Højtaler København | Fra ${startPrisKr()}/weekend | Lejhøjtaler.dk`,
  description:
    `Lej højtaler i København fra ${startPrisKr()}/weekend. PA-anlæg udlejning til fest, event og party. Lydudstyr og festudstyr til leje, hent torsdag, aflever mandag. Book online på 2 min.`,
  keywords: [
    "lej højtaler københavn",
    "højtalerudlejning københavn",
    "lydudstyr udlejning københavn",
    "højtaler leje",
    "PA anlæg udlejning",
    "festudstyr leje københavn",
    "speaker rental copenhagen",
    "højtaler udlejning",
    "lej lydanlæg",
    "festhøjtaler leje",
    "lejhojtaler",
  ],
  openGraph: {
    images: ogImages(),
    title: `Lej Højtaler København | Fra ${startPrisKr()}/weekend | Lejhøjtaler.dk`,
    description:
      `Lej højtaler og PA-anlæg til din fest i København. Lydudstyr udlejning fra ${startPrisKr()}/weekend. Festudstyr til leje, book online på 2 minutter.`,
    url: "https://lejhojtaler.dk",
    siteName: "Lejhøjtaler.dk",
    locale: "da_DK",
    type: "website",
  },
  // Bemærk: en side der sætter sin egen alternates.canonical erstatter HELE
  // dette objekt og taber languages. Sider med en engelsk tvilling skal derfor
  // sætte begge, se localeAlternates i src/lib/hreflang.ts.
  alternates: {
    canonical: "https://lejhojtaler.dk",
    languages: localeAlternates("/"),
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="da">
      <head>
        {/* Ejerskabsmærke til OpenOcean-platformen (Signal). Uden det kan
            platformen hverken måle AI-synlighed, søgeord eller sidefejl for
            sitet. Hashen er bundet til lejhojtaler.dk og er ikke hemmelig. */}
        <meta
          name="signal-verification"
          content="1f0c880b6f3e7247d9ce4199c22df8a9d536f0b326eeb7de91a252df56edd623"
        />
        {/* Hero'en er LCP-elementet på produktsiderne, kategorisiderne og
            anledningssiderne, men den er sat som CSS-baggrund, så browseren
            opdager den først når stylesheetet er parset og layoutet lagt.
            Preloadet flytter den opdagelse op i dokumentets første bytes.

            Filen SKAL være den, siderne faktisk viser. Her stod
            events/reception-detail-v2.webp — forsidens galleribillede, 533 kB — og
            det blev hentet med høj prioritet på alle 250 sider, mens de 165
            sider, der virkelig bruger hero.webp (30 kB), ikke preloadede noget.
            Forsiden preloader sit eget galleribillede via fetchPriority på
            <img> i EventHeroGallery, så den er dækket uden det her. */}
        <link
          rel="preload"
          as="image"
          href="/images/hero.webp"
          type="image/webp"
          fetchPriority="high"
        />
        <link rel="preconnect" href="https://www.googletagmanager.com" />
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
          strategy="afterInteractive"
        />
        {/* Samme gtag.js betjener flere destinationer, script-URL'en skal blot
            bære ét af id'erne. Uden config-linjen for AW-id'et bliver
            conversion-eventet i trackPurchase tavst kasseret. */}
        <Script id="gtag-init" strategy="afterInteractive">{`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${GA_ID}');
          gtag('config', '${ADS_CONVERSION_ID}');
        `}</Script>
      </head>
      <body className="antialiased">
        <Script id="gtm" strategy="afterInteractive">{`
          (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
          new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
          j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
          'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
          })(window,document,'script','dataLayer','${GTM_ID}');
        `}</Script>
        <noscript>
          <iframe
            src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
          />
        </noscript>
        {/* Fanger fejl hos kunderne, de skriver dem ikke til os selv */}
        <Fejlopsamling />
        <TopBar />
        <BurgerMenu />
        <SiteHeader />
        {children}
        <BookingDrawer />
        <InquiryDrawer />

      </body>
    </html>
  );
}
