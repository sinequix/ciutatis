import { PublicPage, publicPageMetadata } from "../../PublicPage";

export const generateMetadata = () => publicPageMetadata("/govops");

export default function Page() {
  return <PublicPage path="/govops" locale="en" />;
}
