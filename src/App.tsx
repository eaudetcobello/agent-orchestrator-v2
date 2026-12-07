import { Background, BackgroundVariant, Controls, ReactFlow } from '@xyflow/react';
import { useEffect, useState } from 'react';
import { BacklogTask, TaskStatus } from './shared/types';
import { layoutTasks } from './layout';
import { TaskNode } from './components/TaskNode';
import { PlanViewDialog } from './components/PlanView';
import { ReviewContext } from './ReviewContext';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';

const nodeTypes = { task: TaskNode };

export default function App() {
  const [tasks, setTasks] = useState<BacklogTask[]>([]);
  const [reviewTaskId, setReviewTaskId] = useState<string | null>(null);
  const { nodes, edges } = layoutTasks(tasks);
  const doneCount = tasks.filter((task) => task.status === TaskStatus.DONE).length;

  useEffect(() => {
    window.electronAPI.listTasks().then(setTasks);
    return window.electronAPI.onTasksChanged(setTasks);
  }, []);

  return (
    <SidebarProvider className="h-full min-h-0">
      <Sidebar>
        {/* Empty drag area under the macOS traffic lights. */}
        <SidebarHeader className="h-9 [-webkit-app-region:drag]" />
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Projects</SidebarGroupLabel>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>

      <SidebarInset className="min-w-0">
        {/* Replaces the native title bar; dragging it moves the window. With the sidebar
            collapsed, the padding clears the macOS traffic lights. */}
        <header className="flex h-9 shrink-0 items-center gap-2 border-b px-2 text-xs font-medium [-webkit-app-region:drag] group-has-data-[collapsible=offcanvas]/sidebar-wrapper:pl-20">
          <SidebarTrigger className="[-webkit-app-region:no-drag]" />
          Agent Orchestrator
        </header>

        <div className="min-h-0 flex-1">
          <ReviewContext.Provider value={setReviewTaskId}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              fitView
              onNodeClick={(_event, node) => console.log(node)}
              onEdgeClick={(_event, edge) => console.log(edge)}
              nodeTypes={nodeTypes}
            >
              <Background variant={BackgroundVariant.Lines} gap={70} />
              <Controls></Controls>
            </ReactFlow>
          </ReviewContext.Provider>
        </div>

        <footer className="flex h-6 shrink-0 items-center gap-3 border-t px-3 text-[11px] text-muted-foreground">
          <span>{tasks.length} tasks</span>
          <span>{doneCount} done</span>
        </footer>
      </SidebarInset>

      {reviewTaskId && (
        <PlanViewDialog taskId={reviewTaskId} onClose={() => setReviewTaskId(null)} />
      )}
    </SidebarProvider>
  );
}
