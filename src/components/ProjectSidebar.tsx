import type { JSX } from 'react';
import { FolderIcon, PlusIcon, XIcon } from 'lucide-react';
import type { Project } from '../shared/types';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';

type ProjectSidebarProps = {
  projects: Project[];
  selectedId: string | null;
  /** The error of the last import, shown under the list. */
  importError: string | null;
  onSelect(projectId: string): void;
  onImport(): void;
  onRemove(project: Project): void;
};

// The list of imported projects: select one to show its tasks, import a folder, or remove a project.
export function ProjectSidebar({
  projects,
  selectedId,
  importError,
  onSelect,
  onImport,
  onRemove,
}: ProjectSidebarProps): JSX.Element {
  return (
    <Sidebar>
      {/* Empty drag area under the macOS traffic lights. */}
      <SidebarHeader className="h-9 [-webkit-app-region:drag]" />
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Projects</SidebarGroupLabel>
          <SidebarGroupAction title="Import a project" onClick={onImport}>
            <PlusIcon />
            <span className="sr-only">Import a project</span>
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarMenu>
              {projects.map((project) => (
                <SidebarMenuItem key={project.id}>
                  <SidebarMenuButton
                    isActive={project.id === selectedId}
                    title={project.path}
                    onClick={() => onSelect(project.id)}
                  >
                    <FolderIcon />
                    <span>{project.name}</span>
                  </SidebarMenuButton>
                  <SidebarMenuAction
                    showOnHover
                    title={`Remove ${project.name} from the list`}
                    onClick={() => onRemove(project)}
                  >
                    <XIcon />
                    <span className="sr-only">Remove {project.name}</span>
                  </SidebarMenuAction>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
            {projects.length === 0 && (
              <p className="px-2 py-1 text-xs text-muted-foreground">
                Import a folder that holds a Backlog.md backlog.
              </p>
            )}
            {importError && <p className="px-2 py-1 text-xs text-destructive">{importError}</p>}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
