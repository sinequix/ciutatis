import { PublicPage, publicPageMetadata } from "../../PublicPage";

export const generateMetadata = () => publicPageMetadata("/explore");

export default function Page() {
  return <PublicPage path="/explore" locale="en" />;
}
