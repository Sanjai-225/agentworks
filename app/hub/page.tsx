'use client';

import RequireAuth from '@/components/RequireAuth';
import WorkflowHub from '@/components/hub/WorkflowHub';

export default function WorkflowHubPage() {
  return (
    <RequireAuth>
      <WorkflowHub />
    </RequireAuth>
  );
}
