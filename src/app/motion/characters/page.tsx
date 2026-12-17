import { notFound } from "next/navigation";

/** The production character picker, held open for review (dev only). */
export default async function CharacterPickerPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const { PickerPreview } = await import("./PickerPreview");
  return <PickerPreview />;
}
