import { cookies } from "next/headers";
import { LANG_COOKIE, parseLang, type Lang } from "./lang";

/** The player's language, from the cookie the language switch sets.
 * English unless they've picked Chinese. */
export async function requestLang(): Promise<Lang> {
  return parseLang((await cookies()).get(LANG_COOKIE)?.value);
}
