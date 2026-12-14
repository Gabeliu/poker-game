import { notFound } from "next/navigation";

export default async function MotionPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const { Playground } = await import("./Playground");
  return <Playground />;
}
