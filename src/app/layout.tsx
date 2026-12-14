import type { Metadata } from "next";
import { Geist, Geist_Mono, Fraunces } from "next/font/google";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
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

export const metadata: Metadata = {
  title: "Felt — Play poker with friends",
  description:
    "Create a private poker table, share the link, and play Texas Hold'em with virtual chips in real time.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`dark ${geistSans.variable} ${geistMono.variable} ${fraunces.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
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
      </body>
    </html>
  );
}
