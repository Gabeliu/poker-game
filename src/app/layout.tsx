import type { Metadata } from "next";
import { Geist, Geist_Mono, Fraunces } from "next/font/google";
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

// Display lettering for table titles and showdown stamps.
const fraunces = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  style: ["normal", "italic"],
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
      className={`dark ${geistSans.variable} ${geistMono.variable} ${fraunces.variable} h-full antialiased`}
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
