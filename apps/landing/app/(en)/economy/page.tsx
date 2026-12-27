import { PublicPage, publicPageMetadata } from "../../PublicPage";

export const generateMetadata = () => publicPageMetadata("/economy");

export default function Page() {
  return <PublicPage path="/economy" locale="en" />;
}
