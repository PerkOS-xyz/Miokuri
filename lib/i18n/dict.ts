import es from "./es.json";
import ja from "./ja.json";
import pt from "./pt.json";
import { makeT, type Dict, type Lang, type T } from "./index";

/** The translations themselves: imported by server code only. The browser gets them from ./client.ts. */
const DICTS: Record<Lang, Dict | null> = { en: null, es, pt, ja };
export const getT = (lang: Lang): T => makeT(lang, DICTS[lang]);
