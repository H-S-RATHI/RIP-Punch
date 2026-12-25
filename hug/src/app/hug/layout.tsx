import { named } from "../../lib/meta";

export const metadata = named("hug", "The Unbroken Hug", "One hug for the whole world, passed from stranger to stranger. If nobody holds it for 24 hours, it breaks.", "Five hands reaching into orange fur from all sides");
export default ({ children }: { children: React.ReactNode }) => children;
