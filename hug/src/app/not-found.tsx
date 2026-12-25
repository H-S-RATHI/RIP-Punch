import { Btn, Header, Label } from "../components/ui";

export default function NotFound() {
  return (
    <main className="stage">
      <Header />
      <Label><p className="say">There's nothing to hold on to here.</p><p className="more">This page doesn't exist, or it has moved.</p></Label>
      <div />
      <div className="tray"><div className="row"><Btn href="/">Hold a stranger's hand</Btn></div></div>
    </main>
  );
}
