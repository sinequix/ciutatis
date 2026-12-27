import { PublicPage, publicPageMetadata } from "../../PublicPage";

export const generateMetadata = () => publicPageMetadata("/collaborate");

export default function Page() {
  return <PublicPage path="/collaborate" locale="en" />;
}
