"use client";
import { createThirdwebClient, defineChain } from "thirdweb";
import { ConnectButton, ThirdwebProvider } from "thirdweb/react";
import { EIP1193, inAppWallet } from "thirdweb/wallets";
import { NET, setWallet } from "@/lib/punch";

/* Email / Google sign-in. thirdweb makes a wallet whose key only the user can unlock; this site never sees it.
   Needs NEXT_PUBLIC_THIRDWEB_CLIENT_ID (a public id, not a secret) from thirdweb.com/dashboard. */
const clientId = process.env.NEXT_PUBLIC_THIRDWEB_CLIENT_ID;
const client = clientId ? createThirdwebClient({ clientId }) : undefined;
const chain = defineChain(NET.chain.id);
const wallets = [inAppWallet({ auth: { options: ["email", "google"] } })];

export default function EmailLogin() {
  if (!client) return null;
  return (
    <ThirdwebProvider>
      <ConnectButton
        client={client}
        chain={chain}
        wallets={wallets}
        theme="dark"
        connectButton={{ label: "Sign in with email or Google", className: "btn btn-ghost !w-full" }}
        connectModal={{ title: "Your PUNCH account", showThirdwebBranding: false, size: "compact" }}
        onConnect={(wallet) => setWallet(EIP1193.toProvider({ wallet, chain, client }))}
        onDisconnect={() => setWallet(undefined)}
      />
    </ThirdwebProvider>
  );
}
