import { Suspense } from "react";
import AttributionCapture from "./AttributionCapture";

/** Suspense boundary required by useSearchParams in AttributionCapture. */
export default function AttributionCaptureBoundary() {
  return (
    <Suspense fallback={null}>
      <AttributionCapture />
    </Suspense>
  );
}
