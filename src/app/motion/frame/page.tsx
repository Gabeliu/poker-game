import { notFound } from "next/navigation";

/** Motion Studio's table frame (dev only): see StudioFrame. */
export default async function StudioFramePage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const { StudioFrame } = await import("./StudioFrame");
  return <StudioFrame />;
}
