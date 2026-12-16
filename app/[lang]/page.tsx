import type { Metadata } from "next";
import Home from "../home";
import { alternates, asLang } from "@/lib/i18n";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  return { alternates: alternates(asLang((await params).lang), "/") };
}

export default function Page() {
  return <Home />;
}
