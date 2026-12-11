import type { JSX } from 'react';
import {
  FolderIcon,
  FolderInputIcon,
  FolderLockIcon,
  FolderPenIcon,
  LoaderIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SettingsIcon,
  XIcon,
} from 'lucide-react';
import type { Project } from '../shared/types';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SlackIcon } from './SlackIcon';

type ProjectSidebarProps = {
  projects: Project[];
  selectedId: string | null;
  /** The error of the last import, shown under the list. */
  importError: string | null;
  /** True while Claude turns a Slack thread into a project. */
  slackImporting: boolean;
  onSelect(projectId: string): void;
  onImport(): void;
  onImportFromSlack(): void;
  onChangeFolder(project: Project): void;
  /** Opens the settings of a project: the folders outside it that its agents may use. */
  onShowFolders(project: Project): void;
  onRemove(project: Project): void;
  onOpenSettings(): void;
};

// The list of imported projects: select one to show its tasks, import a folder or a Slack thread, or change the folder of a project, show its approved folders or remove it. The footer opens the settings.
export function ProjectSidebar({
  projects,
  selectedId,
  importError,
  slackImporting,
  onSelect,
  onImport,
  onImportFromSlack,
  onChangeFolder,
  onShowFolders,
  onRemove,
  onOpenSettings,
}: ProjectSidebarProps): JSX.Element {
  return (
    <Sidebar>
      {/* Empty drag area under the macOS traffic lights. */}
      <SidebarHeader className="h-9 [-webkit-app-region:drag]" />
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Projects</SidebarGroupLabel>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarGroupAction title="New project">
                <PlusIcon />
                <span className="sr-only">New project</span>
              </SidebarGroupAction>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-auto">
              <DropdownMenuItem onSelect={onImport}>
                <FolderInputIcon />
                Import folder
              </DropdownMenuItem>
              <DropdownMenuItem disabled={slackImporting} onSelect={onImportFromSlack}>
                <SlackIcon />
                Import from Slack
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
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
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <SidebarMenuAction showOnHover title={`Actions of ${project.name}`}>
                        <MoreHorizontalIcon />
                        <span className="sr-only">Actions of {project.name}</span>
                      </SidebarMenuAction>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="right" align="start" className="w-auto">
                      <DropdownMenuItem onSelect={() => onChangeFolder(project)}>
                        <FolderPenIcon />
                        Change folder
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onShowFolders(project)}>
                        <FolderLockIcon />
                        Folders and connectors
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onRemove(project)}>
                        <XIcon />
                        Remove from the list
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
            {projects.length === 0 && (
              <p className="px-2 py-1 text-xs text-muted-foreground">
                Import a folder that holds a Backlog.md backlog.
              </p>
            )}
            {slackImporting && (
              <p className="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground">
                <LoaderIcon className="size-3 animate-spin" />
                Creating a project from Slack...
              </p>
            )}
            {importError && <p className="px-2 py-1 text-xs text-destructive">{importError}</p>}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton title="Settings of the app" onClick={onOpenSettings}>
              <SettingsIcon />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
