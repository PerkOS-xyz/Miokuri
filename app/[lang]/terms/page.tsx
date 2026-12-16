import type { Metadata } from "next";
import { DocPage, docMetadata } from "@/app/ui/doc-page";

export async function generateMetadata({ params }: PageProps<"/[lang]/terms">): Promise<Metadata> {
  return docMetadata("terms", (await params).lang);
}

export default async function Page({ params }: PageProps<"/[lang]/terms">) {
  return <DocPage slug="terms" raw={(await params).lang} />;
}
