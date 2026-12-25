"use client";
import { useEffect } from "react";
import { Btn, Header, Label } from "../components/ui";

export default function Oops({ error }: { error: Error }) {
  useEffect(() => {
    console.error(error);
    // a page left open while Hold On was updated asks for files that are gone: loading it again fixes that
    try { if (/chunk/i.test(`${error.name} ${error.message}`) && !sessionStorage.again) { sessionStorage.again = "1"; location.reload(); } } catch { /* no storage: the button does it */ }
  }, [error]);
  return (
    <main className="stage">
      <Header />
      <Label><p className="say">A stitch came loose.</p><p className="more">Something went wrong on this page. Your holds are safe.</p></Label>
      <div />
      <div className="tray"><div className="row"><Btn onClick={() => location.reload()}>Try again</Btn></div></div>
    </main>
  );
}
