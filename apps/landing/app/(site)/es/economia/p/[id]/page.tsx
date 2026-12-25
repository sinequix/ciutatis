import { SharedPage, sharedMetadata, type SharedParams } from "../../../../../economy/shared-page";

/** It can be retired at any moment, so it is made on each request. */
export const dynamic = "force-dynamic";

export const generateMetadata = ({ params }: { params: SharedParams }) => sharedMetadata("es", params);

export default function Page({ params }: { params: SharedParams }) {
  return <SharedPage locale="es" params={params} />;
}
