import { Suspense } from "react";
import { PartsShopQueue } from "@/components/parts/PartsShopQueue";

export default function PartsRequestsRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <PartsShopQueue />
    </Suspense>
  );
}
