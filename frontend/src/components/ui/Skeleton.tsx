import React from "react";

export const ThreadSkeleton: React.FC = () => (
  <div className="space-y-4 py-6 px-4 max-w-3xl mx-auto" aria-busy="true" aria-label="Loading conversation">
    <div className="flex justify-end">
      <div className="fc-skeleton h-12 w-2/3 rounded-[var(--fc-radius-lg)]" />
    </div>
    <div className="space-y-2.5">
      <div className="fc-skeleton h-4 w-3/4 rounded" />
      <div className="fc-skeleton h-4 w-5/6 rounded" />
      <div className="fc-skeleton h-14 w-full rounded-[var(--fc-radius-md)]" />
      <div className="fc-skeleton h-4 w-2/3 rounded" />
    </div>
  </div>
);
