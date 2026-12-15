import Image from "next/image";
import Link from "next/link";

const Logo: React.FC = () => (
  <Link href="/" className="flex items-center gap-3 group">
    <Image src="/punch/coin-256.png" alt="" width={40} height={40} className="transition-transform duration-500 group-hover:rotate-12" />
    <span className="font-display text-2xl text-white">RIP Punch</span>
  </Link>
);

export default Logo;
