'use client';

import RequireAuth from '@/components/RequireAuth';
import WorkflowEditor from '@/components/editor/WorkflowEditor';

export default function WorkflowEditorPage({ params }: { params: { id: string } }) {
  return (
    <RequireAuth>
      <div className="h-screen w-screen">
        <WorkflowEditor workflowId={params.id === 'new' ? null : params.id} />
      </div>
    </RequireAuth>
  );
}
