import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import { DICTS } from "@/lib/i18n";
import { HTML_LANG } from "@/lib/i18n/lang";
import { requestLang } from "@/lib/i18n/server";
import { LanguageProvider } from "@/lib/i18n/LanguageProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { ARRIVE_SCRIPT } from "@/lib/moving";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// The game's voice: names, keys, headings and the figures that matter. A real
// black italic, semi-condensed, and the upright for words that sit on a
// slanted plate and lean with it. Cut to that one weight and width by
// scripts/build-fonts.py.
const archivo = localFont({
  src: [
    { path: "../fonts/archivo-black-italic.woff2", weight: "900", style: "italic" },
    { path: "../fonts/archivo-black.woff2", weight: "900", style: "normal" },
  ],
  variable: "--font-archivo",
  declarations: [{ prop: "font-stretch", value: "87.5%" }],
});

// The same voice in Chinese. Only fetched by a page that shows some.
const heiti = localFont({
  src: "../fonts/noto-sans-sc-black.woff2",
  variable: "--font-heiti",
  weight: "900",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+3000-303F, U+4E00-9FFF, U+FF00-FFEF" }],
});

export async function generateMetadata(): Promise<Metadata> {
  const { meta } = DICTS[await requestLang()];
  return { title: meta.title, description: meta.description };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const lang = await requestLang();
  return (
    <html
      lang={HTML_LANG[lang]}
      className={`dark ${geistSans.variable} ${geistMono.variable} ${archivo.variable} ${heiti.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        {/* First, before anything reads what's saved. */}
        <script dangerouslySetInnerHTML={{ __html: ARRIVE_SCRIPT }} />
        <LanguageProvider initial={lang}>
        <TooltipProvider delayDuration={200}>
          {children}
          {/* This print stays mounted across client navigation so a fast
              response can reveal the lobby mid-swipe. */}
          <div id="deal-through" aria-hidden />
          {/* On a phone a top toast used to sit right over the table header,
              blocking its buttons (invite, sound, settings, leave) for as
              long as it showed — and "… reconnected" toasts arrive every
              time someone unlocks their phone. Below the header, and inset
              far enough to leave the two round drawer buttons tappable. */}
          <Toaster
            theme="dark"
            position="top-center"
            richColors
            closeButton
            // Desktop: below the table's header, so the room title stays readable.
            offset={{ top: 78 }}
            mobileOffset={{ top: 90, left: 50, right: 50 }}
          />
        </TooltipProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
