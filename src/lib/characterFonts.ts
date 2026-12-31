import { Big_Shoulders, Cinzel, Lilita_One, Limelight, Permanent_Marker, Pirata_One, Playfair_Display, Racing_Sans_One, Rock_Salt, Ultra } from "next/font/google";

/** Each Regular letters their moves differently. Not preloaded: nobody pays
 * for these until a character performs or the picker opens (see
 * warmCharacterFonts for the head start the table gives them). */
const ultra = Ultra({ subsets: ["latin"], weight: "400", variable: "--font-ace", preload: false, display: "swap" });
const bigShoulders = Big_Shoulders({ subsets: ["latin"], weight: ["800", "900"], variable: "--font-shark", preload: false, display: "swap" });
const permanentMarker = Permanent_Marker({ subsets: ["latin"], weight: "400", variable: "--font-riot", preload: false, display: "swap" });
const racingSans = Racing_Sans_One({ subsets: ["latin"], weight: "400", variable: "--font-zip", preload: false, display: "swap" });
const lilita = Lilita_One({ subsets: ["latin"], weight: "400", variable: "--font-jinx", preload: false, display: "swap" });
const playfair = Playfair_Display({ subsets: ["latin"], weight: "800", style: "italic", variable: "--font-ghost", preload: false, display: "swap" });
const cinzel = Cinzel({ subsets: ["latin"], weight: "900", variable: "--font-monarch", preload: false, display: "swap" });
const rockSalt = Rock_Salt({ subsets: ["latin"], weight: "400", variable: "--font-gremlin", preload: false, display: "swap" });
const limelight = Limelight({ subsets: ["latin"], weight: "400", variable: "--font-tycoon", preload: false, display: "swap" });
const pirata = Pirata_One({ subsets: ["latin"], weight: "400", variable: "--font-kraken", preload: false, display: "swap" });

/** Class names that declare every character font variable. */
export const characterFontVars = `${ultra.variable} ${bigShoulders.variable} ${permanentMarker.variable} ${racingSans.variable} ${lilita.variable} ${playfair.variable} ${cinzel.variable} ${rockSalt.variable} ${limelight.variable} ${pirata.variable}`;

const FAMILIES = [ultra.style.fontFamily, bigShoulders.style.fontFamily, permanentMarker.style.fontFamily, racingSans.style.fontFamily, lilita.style.fontFamily, cinzel.style.fontFamily, rockSalt.style.fontFamily, limelight.style.fontFamily, pirata.style.fontFamily];
/** Faces that only come in italic. */
const ITALIC = [playfair.style.fontFamily];

/** Starts the downloads early so the first performance doesn't letter in a
 * fallback face. Safe to call repeatedly, never throws. */
export function warmCharacterFonts(): void {
  if (typeof document === "undefined" || !document.fonts) return;
  for (const family of FAMILIES) {
    document.fonts.load(`900 1em ${family}`).catch(() => {});
  }
  for (const family of ITALIC) {
    document.fonts.load(`italic 800 1em ${family}`).catch(() => {});
  }
}
