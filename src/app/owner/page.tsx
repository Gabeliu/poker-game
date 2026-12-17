import type { Metadata } from "next";
import { OwnerBoard } from "./OwnerBoard";
import "./owner.css";

export const metadata: Metadata = {
  title: "Who's played · Felt",
  robots: { index: false, follow: false },
};

/** The owner's view of who has played. Not linked from the game; the data
 * needs the owner key (see src/server/ownerApi.ts). */
export default function OwnerPage() {
  return <OwnerBoard />;
}
