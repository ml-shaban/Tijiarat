import { Bricolage_Grotesque, Figtree, Noto_Nastaliq_Urdu } from "next/font/google";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage" });
const body = Figtree({ subsets: ["latin"], variable: "--font-figtree" });
const urdu = Noto_Nastaliq_Urdu({ subsets: ["arabic"], weight: "600", variable: "--font-nastaliq", preload: false });

export const fontVariables = `${display.variable} ${body.variable} ${urdu.variable}`;
