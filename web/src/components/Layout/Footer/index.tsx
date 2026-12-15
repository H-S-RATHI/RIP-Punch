import Link from "next/link";
import Logo from "../Header/Logo";
import { headerData } from "../Header/Navigation/menuData";

const Footer = () => (
  <footer className="border-t border-white/10">
    <div className="container py-14 flex flex-col gap-10">
      <div className="flex flex-col md:flex-row justify-between gap-8">
        <div className="flex flex-col gap-4 max-w-md">
          <Logo />
          <p className="text-white/60">Punch (パンチくん), Japanese macaque. 26 July 2025 – 11 December 2026. Ichikawa, Japan.</p>
        </div>
        <ul className="flex flex-wrap gap-x-8 gap-y-2">
          {headerData.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="inline-flex min-h-11 items-center text-white/60 hover:text-primary transition-colors">{item.label}</Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="text-sm text-white/40 flex flex-col gap-2">
        <p>
          Photographs of Punch by Daiei Onoguchi,{" "}
          <a className="underline hover:text-primary" href="https://commons.wikimedia.org/wiki/Category:Punch-kun" target="_blank" rel="noopener">Wikimedia Commons</a>,{" "}
          <a className="underline hover:text-primary" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>. Coin artwork made from them, same licence. Layout based on Crypgo by shadcnspace (MIT).
        </p>
        <p>An independent fan memorial. Not connected to Ichikawa City Zoo. PUNCH is not an investment.</p>
      </div>
    </div>
  </footer>
);

export default Footer;
