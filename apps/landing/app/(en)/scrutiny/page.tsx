import { PublicPage, publicPageMetadata } from "../../PublicPage";

export const generateMetadata = () => publicPageMetadata("/scrutiny");

export default function Page() {
  return <PublicPage path="/scrutiny" locale="en" />;
}
