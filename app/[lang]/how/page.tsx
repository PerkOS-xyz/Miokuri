import type { Metadata } from "next";
import { DocPage, docMetadata } from "@/app/ui/doc-page";

export async function generateMetadata({ params }: PageProps<"/[lang]/how">): Promise<Metadata> {
  return docMetadata("how", (await params).lang);
}

export default async function Page({ params }: PageProps<"/[lang]/how">) {
  return <DocPage slug="how" raw={(await params).lang} />;
}
