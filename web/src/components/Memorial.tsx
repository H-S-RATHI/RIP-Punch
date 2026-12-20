"use client";
import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { NET, LIVE, IS_TESTNET, TOTAL, usePunch, connect, burn, send, addToWallet, refresh, fmt, short } from "@/lib/punch";

/* thirdweb is large: load it only in the browser, only when this panel renders */
const EmailLogin = dynamic(() => import("@/components/EmailLogin"), { ssr: false });

const BORN = "26 July 2025";
const DIED = "11 December 2026";

const chapters = [
  {
    img: "/punch/punch-6.jpg",
    alt: "Punch sitting alone among dry branches, very small",
    kicker: "July 2025",
    title: "Born in a heatwave, left on his first day",
    text: "Punch was born at Ichikawa City Zoo during a summer heatwave. His mother walked away from him. The next day, two keepers began feeding him milk from a bottle and raising him by hand.",
  },
  {
    img: "/punch/punch-8.jpg",
    alt: "Punch hugging his orange orangutan plushie",
    kicker: "January 2026",
    title: "A mother made of orange fur",
    text: "When he joined the sixty monkeys on Monkey Mountain, the others pushed him away. His keepers gave him an orangutan plushie. He carried it, slept on it, and ran back to it when he was afraid. People called it Oran-Mama.",
  },
  {
    img: "/punch/punch-9.jpg",
    alt: "Punch pressing his face to the plushie's face",
    kicker: "February 2026",
    title: "Millions of strangers fell in love with him",
    text: "On 5 February the zoo shared his story. By morning the whole world knew him. #HangInTherePunch spread everywhere, the plushie sold out in most IKEA stores, and twice as many visitors came to the zoo as the year before.",
  },
  {
    img: "/punch/punch-4.jpg",
    alt: "Punch sitting up on the plushie, looking around",
    kicker: "March 2026",
    title: "He kept trying, and he made friends",
    text: "He was pushed away again and again, and every time he tried once more. By March he was playing with the other monkeys and needed the plushie a little less. His keeper said he was mentally strong.",
  },
  {
    img: "/punch/punch-7.jpg",
    alt: "Punch asleep, lying across his plushie",
    kicker: "December 2026",
    title: "Goodbye, little one",
    text: "On 9 December he grew weak and stopped eating. Tests found an intestinal parasite. Keepers and vets fought for him, but his heart stopped at 12:10 on 11 December. They laid his orangutan beside him. More than 5,000 people came with flowers and fruit.",
  },
];

const tokenFacts: [string, string][] = [
  ["Name", "RIP Punch"],
  ["Symbol", "PUNCH"],
  ["Supply", "1,000,000,000, fixed forever"],
  ["Owner", "None. Nobody can change the contract"],
  ["New coins", "Impossible. All minted once at launch"],
  ["Burn", "Anyone can burn PUNCH in his memory"],
  ["Network", IS_TESTNET ? "Sepolia (Ethereum test network)" : "Ethereum"],
];

export function Hero() {
  const still = useReducedMotion();
  const enter = (d: number) =>
    still ? {} : { initial: { opacity: 0, y: 24 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, delay: d, ease: [0.22, 1, 0.36, 1] as const } };
  return (
    <section id="top" className="relative min-h-svh flex items-center overflow-hidden pt-28 pb-16">
      <div className="stars" aria-hidden />
      <div className="container relative grid lg:grid-cols-[1.1fr_0.9fr] gap-12 items-center">
        <div className="flex flex-col gap-7 text-center lg:text-left">
          <motion.p {...enter(0.1)} className="text-primary tracking-[0.2em] sm:tracking-[0.3em] text-sm uppercase">
            パンチくん · {BORN} – {DIED}
          </motion.p>
          <motion.h1 {...enter(0.25)} className="font-display text-5xl sm:text-6xl xl:text-[84px] leading-[1.02] text-white">
            Punch, the little monkey who <em className="text-primary">never let go</em>
          </motion.h1>
          <motion.p {...enter(0.45)} className="text-lg text-white/70 max-w-xl mx-auto lg:mx-0">
            Abandoned by his mother, he held on to a toy orangutan, and millions of strangers held on to him. He lived sixteen
            months. This is his memorial, and PUNCH is the coin that keeps his name on the blockchain forever.
          </motion.p>
          <motion.div {...enter(0.6)} className="flex flex-col sm:flex-row gap-4 justify-center lg:justify-start">
            <a href="#story" className="btn btn-solid">Read his story</a>
            <a href="#token" className="btn btn-ghost">See the PUNCH coin</a>
          </motion.div>
        </div>
        <motion.div {...(still ? {} : { initial: { opacity: 0, scale: 0.96 }, animate: { opacity: 1, scale: 1 }, transition: { duration: 1.2, delay: 0.2 } })} className="relative mx-auto w-full max-w-md">
          <div className="halo" aria-hidden />
          <div className="photo relative aspect-[4/5] rounded-[28px] overflow-hidden border border-white/10">
            <Image src="/punch/punch-2.jpg" alt="Punch looking back over his shoulder, beside his orangutan plushie" fill priority sizes="(min-width:1024px) 448px, 90vw" className="object-cover" />
          </div>
          <Image src="/punch/coin-256.png" alt="" width={112} height={112} className="coin-float absolute -bottom-8 -left-6 sm:-left-10 w-24 sm:w-28 drop-shadow-[0_10px_30px_rgba(242,166,90,0.45)]" />
        </motion.div>
      </div>
    </section>
  );
}

export function Story() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(Number((e.target as HTMLElement).dataset.i))),
      { rootMargin: "-45% 0px -45% 0px" }
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  return (
    <section id="story" className="relative py-28">
      <div className="container">
        <h2 className="font-display text-4xl sm:text-6xl text-white max-w-3xl">His life, in five chapters</h2>
        <div className="mt-16 grid lg:grid-cols-2 gap-16">
          <div>
            {chapters.map((c, i) => (
              <div key={c.title} data-i={i} ref={(el) => { refs.current[i] = el; }} className="lg:min-h-[75svh] flex flex-col justify-center py-10 lg:py-0">
                <div className="photo lg:hidden relative aspect-[4/3] rounded-3xl overflow-hidden mb-8 border border-white/10">
                  <Image src={c.img} alt={c.alt} fill sizes="90vw" className="object-cover" />
                </div>
                <p className={`text-sm tracking-[0.25em] uppercase transition-colors duration-500 ${active === i ? "text-primary" : "text-white/40"}`}>{c.kicker}</p>
                <h3 className={`font-display text-3xl sm:text-5xl mt-3 transition-colors duration-500 ${active === i ? "text-white" : "text-white/50"}`}>{c.title}</h3>
                <p className="mt-5 text-lg leading-relaxed text-white/70 max-w-lg">{c.text}</p>
              </div>
            ))}
          </div>
          <div className="hidden lg:block">
            <div className="sticky top-[12.5svh] h-[75svh] rounded-[28px] overflow-hidden border border-white/10">
              {chapters.map((c, i) => (
                <Image key={c.img} src={c.img} alt={active === i ? c.alt : ""} fill sizes="45vw"
                  className={`object-cover transition-opacity duration-1000 ${active === i ? "opacity-100" : "opacity-0"}`} />
              ))}
              <div className="absolute inset-x-0 bottom-0 flex gap-2 p-6" aria-hidden>
                {chapters.map((_, i) => (
                  <span key={i} className={`h-1 flex-1 rounded-full transition-colors duration-500 ${i <= active ? "bg-primary" : "bg-white/25"}`} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Quote() {
  return (
    <section className="relative min-h-svh flex items-center py-28">
      <div className="stars stars-dim" aria-hidden />
      <div className="container relative text-center">
        <h2 className="sr-only">What Punch meant to people</h2>
        <blockquote className="font-display italic text-5xl sm:text-7xl xl:text-8xl text-white leading-[1.05]">
          “I am Punch,<br />and he is me.”
        </blockquote>
        <p className="mt-10 text-white/60 text-lg max-w-2xl mx-auto">
          A columnist’s daughter typed this into her family chat, and the Los Angeles Times printed it. Everyone who has ever stood at the edge of a
          group, hoping to be let in, saw themselves in him.
        </p>
      </div>
    </section>
  );
}

export function Photos() {
  const pics = [
    ["/punch/punch-1.jpg", "Punch sitting on his plushie in the sun, looking to the side"],
    ["/punch/punch-3.jpg", "Punch among the branches, holding his plushie close"],
    ["/punch/punch-5.jpg", "Punch curled on top of his plushie"],
  ];
  return (
    <section id="photos" className="py-28">
      <div className="container">
        <h2 className="font-display text-4xl sm:text-6xl text-white">Punch and Oran-Mama</h2>
        <p className="mt-4 text-white/60 text-lg max-w-xl">Wherever he went, the orangutan went too.</p>
        <div className="mt-14 grid sm:grid-cols-3 gap-6">
          {pics.map(([src, alt]) => (
            <div key={src} className="photo relative aspect-[4/5] rounded-3xl overflow-hidden border border-white/10">
              <Image src={src} alt={alt} fill sizes="(min-width:640px) 33vw, 90vw" className="object-cover" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Token() {
  const [copied, setCopied] = useState(false);
  return (
    <section id="token" className="relative py-20 overflow-hidden">
      <div className="container grid lg:grid-cols-2 gap-16 items-center">
        <div className="relative mx-auto w-72 sm:w-96">
          <div className="halo" aria-hidden />
          <Image src="/punch/coin.png" alt="The PUNCH coin: Punch's photo inside an amber rim reading RIP PUNCH, パンチくん 2025–2026" width={768} height={768} className="coin-spin relative" />
        </div>
        <div>
          <h2 className="font-display text-4xl sm:text-5xl text-white">PUNCH, a coin that keeps his name forever</h2>
          <p className="mt-5 text-lg text-white/70">
            His birth, his death and his story are written into the contract itself. Once it is on Ethereum, nobody can edit,
            pause or delete it, not even us.
          </p>
          <dl className="mt-8 divide-y divide-white/10 border-y border-white/10">
            {tokenFacts.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-6 py-3">
                <dt className="text-white/50">{k}</dt>
                <dd className="text-white text-right">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <p className="text-sm text-white/50">Contract address{IS_TESTNET && LIVE && <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-primary">Sepolia testnet, not real PUNCH</span>}</p>
            {LIVE ? (
              <div className="mt-2 flex flex-col sm:flex-row gap-3 sm:items-center">
                <a href={`${NET.explorer}/token/${NET.address}`} target="_blank" rel="noopener" className="text-primary break-all font-mono hover:underline">{NET.address}</a>
                <button className="btn btn-ghost !h-11 !px-5 shrink-0" onClick={() => { navigator.clipboard.writeText(NET.address); setCopied(true); }}>
                  {copied ? "Copied" : "Copy address"}
                </button>
              </div>
            ) : (
              <p className="mt-2 text-white">Not live yet. The real address will appear here on launch day. Trust no other.</p>
            )}
          </div>
          <p className="mt-6 text-sm text-white/50">
            PUNCH is a remembrance, not an investment. We promise no price and no profit. Not connected to Ichikawa City Zoo.
          </p>
        </div>
      </div>
    </section>
  );
}

export function Remember() {
  const [shared, setShared] = useState(false);
  const share = async () => {
    const data = { title: "RIP Punch", text: "Punch, the little monkey who never let go. 2025–2026.", url: location.href };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(data.url); setShared(true); }
    } catch { /* user closed the share sheet */ }
  };
  return (
    <section id="remember" className="relative min-h-svh flex items-center py-28 overflow-hidden">
      <div className="stars" aria-hidden />
      <div className="container relative text-center flex flex-col items-center gap-8">
        <p className="text-primary tracking-[0.3em] uppercase text-sm">#HangInTherePunch · #がんばれパンチ</p>
        <h2 className="font-display text-6xl sm:text-8xl xl:text-9xl text-white leading-none">Hang in there, Punch.</h2>
        <p className="text-white/70 text-lg max-w-xl">
          You were small, and you were left alone, and you kept going anyway. Sleep well with Oran-Mama.
        </p>
        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <a href="https://punch-hold-on.vercel.app/" className="btn btn-solid">Hold on with a stranger</a>
          <button onClick={share} className="btn btn-ghost">{shared ? "Link copied" : "Share his story"}</button>
        </div>
        <p className="text-white/50 text-sm max-w-md">Hold On: press and hold, together with someone somewhere in the world who held on before you.</p>
      </div>
    </section>
  );
}

export function Burn() {
  const w = usePunch();
  const [mode, setMode] = useState<"send" | "burn">("send");
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  useEffect(() => { refresh(); }, []);
  const burned = w.supply === undefined ? undefined : TOTAL - w.supply;
  const busyText = w.busy === "burn" || w.busy === "send" ? "Confirm in your wallet…" : w.busy === "confirm" ? (mode === "burn" ? "Burning…" : "Sending…") : undefined;
  const go = async () => {
    const ok = mode === "burn" ? await burn(amount) : await send(to, amount);
    if (ok) { setAmount(""); setTo(""); }
  };
  const input = "h-13 rounded-2xl border border-white/15 bg-black/30 px-5 text-xl text-white outline-none focus:border-primary";
  return (
    <section id="burn" className="relative min-h-svh flex items-center py-24 overflow-hidden">
      <div className="stars stars-dim" aria-hidden />
      <div className="container relative grid lg:grid-cols-2 gap-16 items-center">
        <div>
          <h2 className="font-display text-4xl sm:text-6xl text-white">Send PUNCH, or burn it in his memory</h2>
          <p className="mt-5 text-lg text-white/70 max-w-lg">
            Burning sends PUNCH away forever. Nobody can ever get it back, not even you. Every coin burned is a small candle
            for Punch, counted here for as long as Ethereum exists.
          </p>
          <p className="mt-10 text-sm tracking-[0.25em] uppercase text-white/50">Burned in his memory so far</p>
          <p className="font-display text-6xl sm:text-7xl text-primary mt-2" aria-live="polite">{LIVE ? fmt(burned) : "0"}</p>
          <p className="text-white/50 mt-1">PUNCH, out of 1,000,000,000</p>
        </div>
        <div className="rounded-[28px] border border-white/10 bg-white/[0.03] p-6 sm:p-8 flex flex-col gap-5">
          {!LIVE ? (
            <p className="text-white text-lg">Sending and burning open on launch day, when PUNCH goes live on Ethereum.</p>
          ) : !w.account ? (
            <>
              <p className="text-white text-lg">Connect your wallet to see your PUNCH, send it to a friend, or burn some in his memory.</p>
              <button className="btn btn-solid" onClick={connect} disabled={w.busy === "connect"}>
                {w.busy === "connect" ? "Opening your wallet…" : "Connect wallet"}
              </button>
              {process.env.NEXT_PUBLIC_THIRDWEB_CLIENT_ID && <p className="text-center text-white/50 text-sm">No wallet yet? Make a free one with your email:</p>}
            </>
          ) : (
            <>
              <div className="flex justify-between gap-4 text-white/60">
                <span>Connected <span className="font-mono text-white">{short(w.account)}</span></span>
                <span>You hold <span className="text-white">{fmt(w.balance)}</span> PUNCH</span>
              </div>
              <div role="radiogroup" aria-label="What to do" className="grid grid-cols-2 gap-1 rounded-full border border-white/10 p-1">
                {(["send", "burn"] as const).map((m) => (
                  <button key={m} role="radio" aria-checked={mode === m} disabled={!!w.busy} onClick={() => setMode(m)}
                    className={`h-11 rounded-full font-semibold transition-colors ${mode === m ? "bg-primary text-primary-foreground" : "text-white/70 hover:text-white"}`}>
                    {m === "send" ? "Send PUNCH" : "Burn PUNCH"}
                  </button>
                ))}
              </div>
              {mode === "send" && (
                <label className="flex flex-col gap-2">
                  <span className="text-white">Send to (their wallet address)</span>
                  <input spellCheck={false} autoComplete="off" placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} className={`${input} font-mono text-base`} />
                </label>
              )}
              <label className="flex flex-col gap-2">
                <span className="text-white">How much PUNCH to {mode}</span>
                <input inputMode="decimal" placeholder="1000" value={amount} onChange={(e) => setAmount(e.target.value)} className={input} />
              </label>
              <button className="btn btn-solid" disabled={!!w.busy || !amount || (mode === "send" && !to)} onClick={go}>
                {busyText ?? (mode === "burn" ? "Burn forever" : "Send PUNCH")}
              </button>
              <button className="btn btn-ghost" onClick={addToWallet}>Add PUNCH to my wallet</button>
            </>
          )}
          {LIVE && w.via !== "browser" && <EmailLogin />}
          {w.error && <p role="alert" className="text-red-300">{w.error}</p>}
          {w.lastTx && !w.busy && !w.error && (
            <p className="text-white/70">
              {w.lastKind === "burn" ? "Burned. Thank you." : "Sent."}{" "}
              <a className="text-primary underline" href={`${NET.explorer}/tx/${w.lastTx}`} target="_blank" rel="noopener">See it on Etherscan</a>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
