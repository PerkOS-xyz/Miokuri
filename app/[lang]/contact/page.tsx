import type { Metadata } from "next";
import { DocPage, docMetadata } from "@/app/ui/doc-page";

export async function generateMetadata({ params }: PageProps<"/[lang]/contact">): Promise<Metadata> {
  return docMetadata("contact", (await params).lang);
}

export default async function Page({ params }: PageProps<"/[lang]/contact">) {
  return <DocPage slug="contact" raw={(await params).lang} />;
}
