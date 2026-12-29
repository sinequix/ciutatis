import { PublicPage, publicPageMetadata } from "../../PublicPage";

export const generateMetadata = () => publicPageMetadata("/account");

export default function Page() {
  return <PublicPage path="/account" locale="en" />;
}
